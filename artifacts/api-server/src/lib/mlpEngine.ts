// Pure logic for MLP-style team events. No database access here.

export type GameKey = "wd" | "md" | "mx1" | "mx2" | "db";
export type Scores = Partial<Record<GameKey, [number, number] | null>>;
export const REGULAR_GAMES: GameKey[] = ["wd", "md", "mx1", "mx2"];

export interface TieResult {
  gamesA: number; gamesB: number;
  pointsA: number; pointsB: number;
  played: number;
  needsDreambreaker: boolean;
  complete: boolean;
  winner: "A" | "B" | null;
}

export function tieResult(scores: Scores): TieResult {
  let gamesA = 0, gamesB = 0, pointsA = 0, pointsB = 0, played = 0;
  for (const k of REGULAR_GAMES) {
    const g = scores[k];
    if (!g) continue;
    played++;
    pointsA += g[0]; pointsB += g[1];
    if (g[0] > g[1]) gamesA++; else gamesB++;
  }
  const allPlayed = played === REGULAR_GAMES.length;
  const needsDreambreaker = allPlayed && gamesA === gamesB;
  const db = needsDreambreaker ? scores.db : null;
  let winner: "A" | "B" | null = null;
  if (allPlayed && !needsDreambreaker) winner = gamesA > gamesB ? "A" : "B";
  else if (db) winner = db[0] > db[1] ? "A" : "B";
  return { gamesA, gamesB, pointsA, pointsB, played, needsDreambreaker, complete: winner !== null, winner };
}

// Validates and tidies a submitted scoresheet. Returns an error message or the clean scores.
export function cleanScores(input: unknown): { error: string } | { scores: Scores } {
  if (!input || typeof input !== "object") return { error: "Scores are missing" };
  const out: Scores = {};
  for (const k of [...REGULAR_GAMES, "db"] as GameKey[]) {
    const g = (input as Record<string, unknown>)[k];
    if (g == null) continue;
    if (!Array.isArray(g) || g.length !== 2) return { error: "Each game needs two scores" };
    const [a, b] = g.map(Number);
    if (![a, b].every((n) => Number.isInteger(n) && n >= 0 && n <= 99)) return { error: "Scores must be whole numbers from 0 to 99" };
    if (a === b) return { error: "A game cannot end level. Check the scores." };
    out[k] = [a, b];
  }
  // The dreambreaker only exists when the four games are split 2-2.
  if (!tieResult({ ...out, db: null }).needsDreambreaker) delete out.db;
  return { scores: out };
}

// Circle method: every team meets every other team once. With an odd count, one team rests each round.
export function roundRobin<T>(teams: T[]): [T, T][][] {
  const list: (T | null)[] = [...teams];
  if (list.length % 2 === 1) list.push(null);
  const n = list.length;
  const rounds: [T, T][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs: [T, T][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i], b = list[n - 1 - i];
      if (a != null && b != null) pairs.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    list.splice(1, 0, list.pop()!);
  }
  return rounds;
}

// Fills a set number of weeks. Fewer teams than weeks: the round robin starts over (sides swapped),
// so teams meet again. More teams than weeks: only the first weeks of the round robin are played.
export function seasonSchedule<T>(teams: T[], weeks?: number | null): [T, T][][] {
  const base = roundRobin(teams);
  if (base.length === 0) return [];
  const total = weeks && weeks > 0 ? weeks : base.length;
  return Array.from({ length: total }, (_, i) => {
    const cycle = Math.floor(i / base.length);
    return base[i % base.length].map(([a, b]) => (cycle % 2 === 0 ? [a, b] : [b, a]) as [T, T]);
  });
}

export interface TeamStanding {
  teamId: string;
  played: number; tiesWon: number; tiesLost: number;
  gamesWon: number; gamesLost: number;
  pointsFor: number; pointsAgainst: number;
}

// Ranking: ties won, then games won, then points won. `teamIds` order breaks any remaining tie.
export function computeTeamStandings(
  teamIds: string[],
  ties: { teamAId: string; teamBId: string; scores: Scores }[],
): TeamStanding[] {
  const map = new Map<string, TeamStanding>(teamIds.map((id) => [id, {
    teamId: id, played: 0, tiesWon: 0, tiesLost: 0, gamesWon: 0, gamesLost: 0, pointsFor: 0, pointsAgainst: 0,
  }]));
  for (const t of ties) {
    const r = tieResult(t.scores);
    if (!r.complete) continue;
    const a = map.get(t.teamAId), b = map.get(t.teamBId);
    if (!a || !b) continue;
    a.played++; b.played++;
    if (r.winner === "A") { a.tiesWon++; b.tiesLost++; } else { b.tiesWon++; a.tiesLost++; }
    a.gamesWon += r.gamesA; a.gamesLost += r.gamesB; b.gamesWon += r.gamesB; b.gamesLost += r.gamesA;
    a.pointsFor += r.pointsA; a.pointsAgainst += r.pointsB; b.pointsFor += r.pointsB; b.pointsAgainst += r.pointsA;
  }
  const index = new Map(teamIds.map((id, i) => [id, i]));
  return [...map.values()].sort((x, y) =>
    y.tiesWon - x.tiesWon || y.gamesWon - x.gamesWon || y.pointsFor - x.pointsFor || index.get(x.teamId)! - index.get(y.teamId)!);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
