// Pure scheduling and ranking logic for session ladders. "Unit" = one entry:
// a single player when partners rotate, a fixed pair otherwise.

export type PartnerMode = "rotating" | "fixed";
export type CourtMode = "updown" | "mixer";

export interface GameLike {
  sessionId: string;
  court: number;
  sideA: string[];
  sideB: string[];
  scoreA: number | null;
  scoreB: number | null;
}

export interface PlannedGame {
  court: number;
  gameNumber: number;
  sideA: string[];
  sideB: string[];
}

export interface Standing {
  entryId: string;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  played: number;
}

export const unitsPerCourt = (mode: PartnerMode) => (mode === "rotating" ? 4 : 2);

// Results are skipped for (session, entry) pairs in `excluded` (a sub played that night).
export function computeStandings(entryIds: string[], games: GameLike[], excluded: Set<string> = new Set()): Standing[] {
  const table = new Map<string, Standing>(
    entryIds.map((id) => [id, { entryId: id, wins: 0, losses: 0, pointsFor: 0, pointsAgainst: 0, played: 0 }]),
  );
  for (const g of games) {
    if (g.scoreA == null || g.scoreB == null) continue;
    const apply = (ids: string[], pf: number, pa: number) => {
      for (const id of ids) {
        const row = table.get(id);
        if (!row || excluded.has(`${g.sessionId}:${id}`)) continue;
        row.played += 1;
        row.pointsFor += pf;
        row.pointsAgainst += pa;
        if (pf > pa) row.wins += 1;
        else row.losses += 1;
      }
    };
    apply(g.sideA, g.scoreA, g.scoreB);
    apply(g.sideB, g.scoreB, g.scoreA);
  }
  // Wins first, then points won. Array.sort is stable, so the caller's order breaks remaining ties.
  return entryIds
    .map((id) => table.get(id)!)
    .sort((a, b) => b.wins - a.wins || b.pointsFor - a.pointsFor);
}

// When there are more units than court spots, the ones with the fewest byes so far sit out,
// lowest-ranked first.
export function pickByes(order: string[], mode: PartnerMode, courts: number, byeCounts: Map<string, number>): { active: string[]; byes: string[] } {
  const per = unitsPerCourt(mode);
  const capacity = Math.min(courts, Math.floor(order.length / per)) * per;
  const byeCount = order.length - capacity;
  if (byeCount <= 0) return { active: [...order], byes: [] };
  const candidates = order
    .map((id, index) => ({ id, index, byes: byeCounts.get(id) ?? 0 }))
    .sort((a, b) => a.byes - b.byes || b.index - a.index);
  const byes = new Set(candidates.slice(0, byeCount).map((c) => c.id));
  return { active: order.filter((id) => !byes.has(id)), byes: order.filter((id) => byes.has(id)) };
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i + size <= list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// Up-and-down: courts are filled in ladder order. Rotating partners play three games per
// court (once with each partner); fixed pairs play one game.
export function planUpDownRound(active: string[], mode: PartnerMode): PlannedGame[] {
  const games: PlannedGame[] = [];
  chunk(active, unitsPerCourt(mode)).forEach((units, i) => {
    const court = i + 1;
    if (mode === "fixed") {
      games.push({ court, gameNumber: 1, sideA: [units[0]], sideB: [units[1]] });
      return;
    }
    const [a, b, c, d] = units;
    games.push({ court, gameNumber: 1, sideA: [a, b], sideB: [c, d] });
    games.push({ court, gameNumber: 2, sideA: [a, c], sideB: [b, d] });
    games.push({ court, gameNumber: 3, sideA: [a, d], sideB: [b, c] });
  });
  return games;
}

// After an up-and-down round: rank each court by its results, then the top of each court
// swaps with the bottom of the court above. Units that sat out keep their ladder position.
export function nextUpDownOrder(prevOrder: string[], prevByes: string[], roundGames: GameLike[]): string[] {
  const courtNumbers = Array.from(new Set(roundGames.map((g) => g.court))).sort((a, b) => a - b);
  const ranked = courtNumbers.map((court) => {
    const games = roundGames.filter((g) => g.court === court);
    const units = prevOrder.filter((id) => games.some((g) => g.sideA.includes(id) || g.sideB.includes(id)));
    return computeStandings(units, games).map((s) => s.entryId);
  });
  const moved = ranked.map((units) => [...units]);
  for (let k = 0; k + 1 < ranked.length; k++) {
    const upper = ranked[k];
    const lower = ranked[k + 1];
    moved[k][upper.length - 1] = lower[0];
    moved[k + 1][0] = upper[upper.length - 1];
  }
  const activeNew = moved.flat();
  const sitting = new Set(prevByes);
  const played = new Set(activeNew);
  let next = 0;
  // Anything that neither played nor sat out (should not happen) keeps its slot too.
  return prevOrder.map((id) => (sitting.has(id) || !played.has(id) ? id : activeNew[next++]));
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export interface PairHistory {
  partners: Map<string, number>;
  opponents: Map<string, number>;
}

export function buildPairHistory(games: Pick<GameLike, "sideA" | "sideB">[]): PairHistory {
  const partners = new Map<string, number>();
  const opponents = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const g of games) {
    for (const side of [g.sideA, g.sideB]) {
      for (let i = 0; i < side.length; i++) for (let j = i + 1; j < side.length; j++) bump(partners, pairKey(side[i], side[j]));
    }
    for (const a of g.sideA) for (const b of g.sideB) bump(opponents, pairKey(a, b));
  }
  return { partners, opponents };
}

// Mixer: one game per court, shuffled to avoid repeating partners (and, less strictly, opponents).
export function planMixerRound(active: string[], mode: PartnerMode, history: PairHistory, random: () => number = Math.random): PlannedGame[] {
  const per = unitsPerCourt(mode);
  const partnerCost = (a: string, b: string) => (history.partners.get(pairKey(a, b)) ?? 0) * 10;
  const opponentCost = (xs: string[], ys: string[]) => {
    let c = 0;
    for (const x of xs) for (const y of ys) c += history.opponents.get(pairKey(x, y)) ?? 0;
    return c;
  };
  const bestSplit = (units: string[]): { cost: number; sideA: string[]; sideB: string[] } => {
    if (mode === "fixed") return { cost: opponentCost([units[0]], [units[1]]), sideA: [units[0]], sideB: [units[1]] };
    const [a, b, c, d] = units;
    const options: [string[], string[]][] = [[[a, b], [c, d]], [[a, c], [b, d]], [[a, d], [b, c]]];
    return options
      .map(([sideA, sideB]) => ({
        cost: partnerCost(sideA[0], sideA[1]) + partnerCost(sideB[0], sideB[1]) + opponentCost(sideA, sideB),
        sideA,
        sideB,
      }))
      .sort((x, y) => x.cost - y.cost)[0];
  };

  let best: { cost: number; games: PlannedGame[] } | null = null;
  for (let attempt = 0; attempt < 300; attempt++) {
    const shuffled = [...active];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    let cost = 0;
    const games = chunk(shuffled, per).map((units, i) => {
      const split = bestSplit(units);
      cost += split.cost;
      return { court: i + 1, gameNumber: 1, sideA: split.sideA, sideB: split.sideB };
    });
    if (!best || cost < best.cost) best = { cost, games };
    if (cost === 0) break;
  }
  return best?.games ?? [];
}
