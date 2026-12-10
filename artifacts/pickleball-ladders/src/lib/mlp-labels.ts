import { formatSessionDate } from "@/lib/session-ladder-labels";

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// Mirrors the server: one date per week, jumping over no-play dates. The extra last date is championship day.
export function seasonDates(first: string, weeks: number, skip: string[]): { weeks: string[]; championship: string } {
  const out: string[] = [];
  let d = first;
  for (let guard = 0; out.length < weeks + 1 && guard < 200; guard++) {
    if (!skip.includes(d)) out.push(d);
    d = addDays(d, 7);
  }
  return { weeks: out.slice(0, weeks), championship: out[weeks] };
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function stageLabel(stage: string): string {
  if (stage === "semi") return "Semi-final (winner plays the final, loser plays for 3rd place)";
  if (stage === "final") return "Final";
  if (stage === "bronze") return "Bronze match (3rd place)";
  let m = /^semi(\d+)$/.exec(stage);
  if (m) return `Lower bracket semi-final (winner plays for ${ordinal(Number(m[1]))} place, loser for ${ordinal(Number(m[1]) + 2)} place)`;
  m = /^place(\d+)$/.exec(stage);
  if (m) return `${ordinal(Number(m[1]))} place match`;
  m = /^playin(\d+)$/.exec(stage);
  if (m) return Number(m[1]) === 1 ? "Play-in for the final" : `Play-in for the ${ordinal(Number(m[1]))} place match`;
  return "Championship match";
}

// Display order on championship day: title matches first, then lower places; deciding matches before first matches.
export function stageOrder(stage: string): number {
  if (stage === "final") return 0;
  if (stage === "bronze") return 1;
  if (stage === "semi") return 2;
  const n = Number(/\d+/.exec(stage)?.[0] ?? 99);
  return n * 10 + (stage.startsWith("place") ? 0 : 5);
}

// Plain-language description of championship day for a number of teams.
export function championshipPreview(n: number): string[] {
  const out: string[] = [];
  let i = 0;
  for (; n - i >= 4; i += 4) {
    const p = i + 1;
    out.push(p === 1
      ? "1st plays 4th and 2nd plays 3rd. The winners play the final, the losers play the bronze match."
      : `${ordinal(p)} plays ${ordinal(p + 3)} and ${ordinal(p + 1)} plays ${ordinal(p + 2)}. The winners play for ${ordinal(p)} place, the losers for ${ordinal(p + 2)} place.`);
  }
  const left = n - i, p = i + 1;
  const prize = p === 1 ? "in the final" : `for ${ordinal(p)} place`;
  if (left === 2) out.push(`${ordinal(p)} plays ${ordinal(p + 1)} ${prize}.`);
  if (left === 3) out.push(`${ordinal(p + 1)} plays ${ordinal(p + 2)}, and the winner plays ${ordinal(p)} ${prize}.`);
  if (left === 1 && n > 1) out.push(`The ${ordinal(p)}-ranked team has no opponent that day.`);
  if (n >= 4 && left !== 1 && left !== 3) out.push("Every team plays two matches.");
  return out;
}

export const formatDates = (dates: string[]) => dates.map(formatSessionDate).join(", ");
