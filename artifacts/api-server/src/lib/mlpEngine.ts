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
export function cleanScores(input: unknown, gamePoints = 0): { error: string } | { scores: Scores } {
  if (!input || typeof input !== "object") return { error: "Scores are missing" };
  const out: Scores = {};
  for (const k of [...REGULAR_GAMES, "db"] as GameKey[]) {
    const g = (input as Record<string, unknown>)[k];
    if (g == null) continue;
    if (!Array.isArray(g) || g.length !== 2) return { error: "Each game needs two scores" };
    if (g.some((v) => v === null || v === "" || typeof v === "boolean")) return { error: "Each game needs two scores" };
    const [a, b] = g.map(Number);
    if (![a, b].every((n) => Number.isInteger(n) && n >= 0 && n <= 99)) return { error: "Scores must be whole numbers from 0 to 99" };
    if (a === b) return { error: "A game cannot end level. Check the scores." };
    // Catches typos such as 1-5 for 15-5: nobody wins a game without reaching the target.
    const target = k === "db" ? Math.min(gamePoints, 21) : gamePoints;
    if (target > 0 && Math.max(a, b) < target) return { error: `${a}-${b} cannot be right: games are played to ${target}, so the winner needs at least ${target} points.` };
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

export const FORFEIT_GAMES = REGULAR_GAMES.length;

// Ranking: ties won, then games won, then points won. `teamIds` order breaks any remaining tie.
// A forfeit counts as a match won 4 games to 0 at the full score (e.g. 21-0 each), so the team
// that turned up is not behind on points for a match it could not play.
export function computeTeamStandings(
  teamIds: string[],
  ties: { teamAId: string; teamBId: string; scores: Scores; forfeitBy?: string | null }[],
  gamePoints = 0,
): TeamStanding[] {
  const map = new Map<string, TeamStanding>(teamIds.map((id) => [id, {
    teamId: id, played: 0, tiesWon: 0, tiesLost: 0, gamesWon: 0, gamesLost: 0, pointsFor: 0, pointsAgainst: 0,
  }]));
  for (const t of ties) {
    if (t.forfeitBy) {
      const w = map.get(t.forfeitBy === t.teamAId ? t.teamBId : t.teamAId), l = map.get(t.forfeitBy);
      if (!w || !l) continue;
      w.played++; l.played++; w.tiesWon++; l.tiesLost++;
      w.gamesWon += FORFEIT_GAMES; l.gamesLost += FORFEIT_GAMES;
      w.pointsFor += FORFEIT_GAMES * gamePoints; l.pointsAgainst += FORFEIT_GAMES * gamePoints;
      continue;
    }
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

// ── Dates ─────────────────────────────────────────────────────────────────────

// First play date strictly after `after`, one week at a time, jumping over no-play dates.
export function nextPlayDate(after: string, skip: string[] = []): string {
  let d = addDays(after, 7);
  for (let guard = 0; skip.includes(d) && guard < 60; guard++) d = addDays(d, 7);
  return d;
}

// One date per week from `first`, jumping over no-play dates (the weeks after a skip move back).
export function scheduleDates(first: string, count: number, skip: string[] = []): string[] {
  const out: string[] = [];
  let d = first;
  for (let guard = 0; skip.includes(d) && guard < 60; guard++) d = addDays(d, 7);
  while (out.length < count) { out.push(d); d = nextPlayDate(d, skip); }
  return out;
}

// ── Championship day: every team plays ────────────────────────────────────────
// Teams are taken four at a time from the top of the standings. Each group of four plays
// two semi-finals, then a match between the winners and one between the losers:
// places 1-4 give the final and the bronze match, places 5-8 the 5th and 7th place matches, etc.
// Left over at the bottom: two teams play one placement match; three teams play a play-in
// (the lower two), whose winner meets the third; a single team has no opponent.

export interface PlannedTie { stage: string; round: number; teamAId: string; teamBId: string }
const semiStage = (p: number) => (p === 1 ? "semi" : `semi${p}`);
const winnersStage = (p: number) => (p === 1 ? "final" : `place${p}`);
const losersStage = (p: number) => (p === 1 ? "bronze" : `place${p + 2}`);

export function championshipOpeners(ranked: string[]): PlannedTie[] {
  const out: PlannedTie[] = [];
  let i = 0;
  for (; ranked.length - i >= 4; i += 4) {
    out.push({ stage: semiStage(i + 1), round: 1, teamAId: ranked[i], teamBId: ranked[i + 3] });
    out.push({ stage: semiStage(i + 1), round: 2, teamAId: ranked[i + 1], teamBId: ranked[i + 2] });
  }
  const left = ranked.length - i;
  if (left === 2) out.push({ stage: winnersStage(i + 1), round: 2, teamAId: ranked[i], teamBId: ranked[i + 1] });
  if (left === 3) out.push({ stage: `playin${i + 1}`, round: 1, teamAId: ranked[i + 1], teamBId: ranked[i + 2] });
  return out;
}

type DoneTie = { stage: string; round: number; teamAId: string; teamBId: string; winnerId: string | null };
const loserOf = (t: DoneTie) => (t.winnerId === t.teamAId ? t.teamBId : t.teamAId);

// Second matches of the day, given the results so far. `wanted` must exist with these teams;
// `waiting` are stages whose first matches are not all decided yet.
export function championshipFollowUps(ranked: string[], ties: DoneTie[]): { wanted: PlannedTie[]; waiting: string[] } {
  const wanted: PlannedTie[] = [], waiting: string[] = [];
  const stages = Array.from(new Set(ties.map((t) => t.stage)));
  for (const s of stages) {
    const semi = /^semi(\d*)$/.exec(s);
    if (semi) {
      const p = semi[1] ? Number(semi[1]) : 1;
      const pair = ties.filter((t) => t.stage === s).sort((a, b) => a.round - b.round);
      if (pair.length !== 2) continue;
      if (pair.every((t) => t.winnerId)) {
        wanted.push({ stage: winnersStage(p), round: 2, teamAId: pair[0].winnerId!, teamBId: pair[1].winnerId! });
        wanted.push({ stage: losersStage(p), round: 2, teamAId: loserOf(pair[0]), teamBId: loserOf(pair[1]) });
      } else waiting.push(winnersStage(p), losersStage(p));
    }
    const playin = /^playin(\d+)$/.exec(s);
    if (playin) {
      const p = Number(playin[1]);
      const t = ties.find((x) => x.stage === s)!;
      if (t.winnerId && ranked[p - 1]) wanted.push({ stage: winnersStage(p), round: 2, teamAId: ranked[p - 1], teamBId: t.winnerId });
      else waiting.push(winnersStage(p));
    }
  }
  return { wanted, waiting };
}

// Final placings known so far, from the championship results.
export function finalPlacings(ranked: string[], ties: DoneTie[]): { place: number; teamId: string }[] {
  if (ties.length === 0) return [];
  const out: { place: number; teamId: string }[] = [];
  for (const t of ties) {
    if (!t.winnerId) continue;
    const place = t.stage === "final" ? 1 : t.stage === "bronze" ? 3 : /^place(\d+)$/.test(t.stage) ? Number(t.stage.slice(5)) : null;
    if (place) out.push({ place, teamId: t.winnerId }, { place: place + 1, teamId: loserOf(t) });
    const playin = /^playin(\d+)$/.exec(t.stage);
    if (playin) out.push({ place: Number(playin[1]) + 2, teamId: loserOf(t) });
  }
  if (ranked.length >= 5 && ranked.length % 4 === 1) out.push({ place: ranked.length, teamId: ranked[ranked.length - 1] });
  return out.sort((a, b) => a.place - b.place);
}
