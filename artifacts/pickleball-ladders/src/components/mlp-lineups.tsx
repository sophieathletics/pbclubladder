import { useState } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-base";
import { Check, Clock, EyeOff, Lock } from "lucide-react";

type GameKey = "wd" | "md" | "mx1" | "mx2";
const GAMES: { key: GameKey; label: string; needs: ("F" | "M")[] }[] = [
  { key: "wd", label: "Women's doubles", needs: ["F", "F"] },
  { key: "md", label: "Men's doubles", needs: ["M", "M"] },
  { key: "mx1", label: "Mixed 1", needs: ["F", "M"] },
  { key: "mx2", label: "Mixed 2", needs: ["F", "M"] },
];
type Person = { firstName: string; lastName: string; email?: string | null; gender?: string };
type Picks = Record<GameKey, [string, string]>;
type Run = (fn: () => Promise<unknown>, success?: string) => Promise<boolean>;

const short = (p: Person) => `${p.firstName} ${p.lastName ? `${p.lastName[0]}.` : ""}`.trim();

// With exactly two women and two men there is only one choice to make (who pairs up in mixed),
// so everything else is filled in.
function startingPicks(roster: Person[], current?: Record<GameKey, Person[]> | null): Picks {
  if (current && GAMES.every((g) => current[g.key]?.length === 2 && current[g.key].every((p) => p.email))) {
    return Object.fromEntries(GAMES.map((g) => [g.key, current[g.key].map((p) => p.email!.toLowerCase())])) as Picks;
  }
  const women = roster.filter((p) => p.gender === "F" && p.email).map((p) => p.email!.toLowerCase());
  const men = roster.filter((p) => p.gender === "M" && p.email).map((p) => p.email!.toLowerCase());
  const exact = women.length === 2 && men.length === 2;
  return {
    wd: exact ? [women[0], women[1]] : ["", ""],
    md: exact ? [men[0], men[1]] : ["", ""],
    mx1: exact ? [women[0], men[0]] : ["", ""],
    mx2: exact ? [women[1], men[1]] : ["", ""],
  };
}

function problemWith(picks: Picks): string | null {
  for (const g of GAMES) {
    if (picks[g.key].some((e) => !e)) return `${g.label}: choose two players.`;
    if (picks[g.key][0] === picks[g.key][1]) return `${g.label}: choose two different players.`;
  }
  const mixed = [...picks.mx1, ...picks.mx2];
  if (new Set(mixed).size !== mixed.length) return "A player can only be in one of the two mixed games.";
  return null;
}

function LineupForm({ tieId, team, current, otherName, onDone, run }: {
  tieId: string; team: any; current?: Record<GameKey, Person[]> | null; otherName: string; onDone: () => void; run: Run;
}) {
  const roster: Person[] = team.players ?? [];
  const [picks, setPicks] = useState<Picks>(() => startingPicks(roster, current));
  const [saving, setSaving] = useState(false);
  const noEmails = roster.some((p) => !p.email);
  const problem = problemWith(picks);
  const set = (g: GameKey, i: 0 | 1, email: string) => setPicks((p) => ({ ...p, [g]: i === 0 ? [email, p[g][1]] : [p[g][0], email] }));
  // Choosing the first mixed pair of a 2+2 team fixes the second one.
  const setMixed = (g: GameKey, i: 0 | 1, email: string) => setPicks((p) => {
    const next = { ...p, [g]: i === 0 ? [email, p[g][1]] : [p[g][0], email] } as Picks;
    const women = roster.filter((x) => x.gender === "F").map((x) => x.email!.toLowerCase());
    const men = roster.filter((x) => x.gender === "M").map((x) => x.email!.toLowerCase());
    if (women.length === 2 && men.length === 2) {
      const other: GameKey = g === "mx1" ? "mx2" : "mx1";
      next[other] = [women.find((w) => w !== next[g][0]) ?? "", men.find((m) => m !== next[g][1]) ?? ""];
    }
    return next;
  });

  const save = async () => {
    setSaving(true);
    const ok = await run(() => apiFetch(`/api/mlp-ties/${tieId}/lineup`, { method: "PUT", body: JSON.stringify({ teamId: team.id, lineup: picks }) }), "Lineup sent");
    setSaving(false);
    if (ok) onDone();
  };

  if (noEmails) return <p className="text-sm text-muted-foreground">This team's player details are not available here, so its lineup cannot be set.</p>;
  return (
    <div className="space-y-3" data-testid={`mlp-lineup-form-${tieId}`}>
      <p className="text-sm font-medium">Lineup for {team.name}</p>
      {GAMES.map((g) => (
        <div key={g.key} className="grid grid-cols-1 sm:grid-cols-[9rem_1fr_1fr] gap-2 items-center">
          <span className="text-sm text-muted-foreground">{g.label}</span>
          {([0, 1] as const).map((i) => (
            <select key={i} value={picks[g.key][i]} aria-label={`${g.label}, player ${i + 1}`}
              onChange={(e) => (g.key === "mx1" || g.key === "mx2" ? setMixed : set)(g.key, i, e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm" data-testid={`select-lineup-${g.key}-${i}`}>
              <option value="">{g.needs[i] === "F" ? "Choose a woman" : "Choose a man"}</option>
              {roster.filter((p) => p.gender === g.needs[i]).map((p) => (
                <option key={p.email!} value={p.email!.toLowerCase()}>{p.firstName} {p.lastName}</option>
              ))}
            </select>
          ))}
        </div>
      ))}
      <p className="text-xs text-muted-foreground flex items-start gap-1.5">
        <EyeOff className="w-3.5 h-3.5 mt-0.5 shrink-0" />
        {otherName} cannot see this until they have sent their own. Once both are in, both are shown and locked.
      </p>
      {problem && <p className="text-xs text-amber-700">{problem}</p>}
      <div className="flex gap-2">
        <Button size="sm" disabled={!!problem || saving} onClick={save} data-testid={`btn-lineup-save-${tieId}`}>{saving ? "Sending..." : "Send lineup"}</Button>
        <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </div>
  );
}

// The lineup part of a match card.
export function TieLineups({ tie, a, b, teams, captainOf, canManage, run }: {
  tie: any; a: string; b: string; teams: any[]; captainOf: string[]; canManage: boolean; run: Run;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const l = tie.lineups;
  if (!l) return null;
  const decided = !!tie.winnerId || !!tie.forfeitBy;
  const sides = [
    { id: tie.teamAId as string, name: a, sent: l.sentA as boolean, lineup: l.a as Record<GameKey, Person[]> | null },
    { id: tie.teamBId as string, name: b, sent: l.sentB as boolean, lineup: l.b as Record<GameKey, Person[]> | null },
  ];
  const mySide = sides.find((s) => captainOf.includes(s.id));
  const anything = l.sentA || l.sentB;
  // A finished match with no lineups has nothing to show.
  if (decided && !l.revealed) return null;
  if (!anything && !mySide && !canManage) return null;

  const editingSide = sides.find((s) => s.id === editing);
  if (editingSide) {
    const team = teams.find((t) => t.id === editingSide.id);
    const other = sides.find((s) => s.id !== editingSide.id)!;
    return (
      <div className="mt-3 pt-3 border-t">
        <LineupForm tieId={tie.id} team={team} current={editingSide.lineup} otherName={other.name} run={run} onDone={() => setEditing(null)} />
      </div>
    );
  }

  const remove = (teamId: string) => run(() => apiFetch(`/api/mlp-ties/${tie.id}/lineup?teamId=${teamId}`, { method: "DELETE" }), "Lineup removed");

  return (
    <div className="mt-3 pt-3 border-t space-y-2" data-testid={`mlp-lineups-${tie.id}`}>
      {l.revealed ? (
        <>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5"><Lock className="w-3 h-3" /> Lineups</p>
          <div className="grid grid-cols-[auto_1fr_1fr] gap-x-3 gap-y-1 text-sm">
            <span />
            <span className="text-xs text-muted-foreground truncate">{a}</span>
            <span className="text-xs text-muted-foreground truncate">{b}</span>
            {GAMES.map((g) => (
              <div key={g.key} className="contents">
                <span className="text-muted-foreground">{g.label}</span>
                <span>{(l.a?.[g.key] ?? []).map(short).join(" / ")}</span>
                <span>{(l.b?.[g.key] ?? []).map(short).join(" / ")}</span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5"><EyeOff className="w-3 h-3" /> Blind lineups</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {sides.map((s) => (
              <span key={s.id} className="flex items-center gap-1" data-testid={`lineup-status-${tie.id}-${s.id}`}>
                {s.sent ? <Check className="w-3.5 h-3.5 text-primary" /> : <Clock className="w-3.5 h-3.5 text-muted-foreground" />}
                {s.name}: {s.sent ? "sent" : "not sent yet"}
              </span>
            ))}
          </div>
          {mySide?.lineup && (
            <div className="rounded-md bg-muted/50 p-2 text-sm space-y-0.5">
              <p className="text-xs text-muted-foreground">Your lineup (hidden from the other team until theirs is in):</p>
              {GAMES.map((g) => <p key={g.key}><span className="text-muted-foreground">{g.label}:</span> {mySide.lineup![g.key].map(short).join(" / ")}</p>)}
            </div>
          )}
        </>
      )}
      {!decided && (
        <div className="flex gap-2 flex-wrap">
          {mySide && !l.revealed && !canManage && (
            <>
              <Button size="sm" variant={mySide.sent ? "outline" : "default"} onClick={() => setEditing(mySide.id)} data-testid={`btn-lineup-${tie.id}`}>
                {mySide.sent ? "Change my lineup" : "Send my lineup"}
              </Button>
              {mySide.sent && <Button size="sm" variant="ghost" onClick={() => remove(mySide.id)}>Remove</Button>}
            </>
          )}
          {mySide && l.revealed && !canManage && <p className="text-xs text-muted-foreground">Both lineups are locked. Ask a club admin if a player cannot make it.</p>}
          {canManage && sides.map((s) => (
            <Button key={s.id} size="sm" variant="ghost" onClick={() => setEditing(s.id)} data-testid={`btn-lineup-admin-${tie.id}-${s.id}`}>
              {s.sent ? `Change lineup: ${s.name}` : `Enter lineup: ${s.name}`}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
