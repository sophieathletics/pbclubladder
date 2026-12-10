import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, Link, useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { MainLayout } from "@/components/layout/main-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { apiFetch } from "@/lib/api-base";
import { PARTNER_LABEL, COURT_LABEL, formatSessionDate } from "@/lib/session-ladder-labels";
import { ArrowLeft, CalendarDays, MapPin, Clock, Check, ChevronUp, ChevronDown, Trash2 } from "lucide-react";

type View = any;

function useLadderActions(id: string) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const refresh = () => qc.invalidateQueries({ queryKey: ["session-ladder", id] });
  const run = async (fn: () => Promise<unknown>, success?: string) => {
    try {
      await fn();
      if (success) toast({ title: success });
      await refresh();
      return true;
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
      return false;
    }
  };
  return { run, refresh };
}

export default function SessionLadderPage() {
  const { id } = useParams<{ id: string }>();
  const { token } = useAuth();
  const { data, isLoading, error } = useQuery<View>({
    queryKey: ["session-ladder", id, !!token],
    queryFn: () => apiFetch(`/api/session-ladders/${id}`),
    enabled: !!id,
    // Keep courts and scores fresh on everyone's phone while a session is running.
    refetchInterval: (q) => ((q.state.data as View)?.sessions?.some((s: any) => s.status === "live") ? 10_000 : false),
  });

  if (isLoading) {
    return <MainLayout><div className="max-w-3xl mx-auto py-8 px-4 space-y-4"><Skeleton className="h-20 w-full" /><Skeleton className="h-64 w-full" /></div></MainLayout>;
  }
  if (!data) {
    return (
      <MainLayout>
        <div className="max-w-3xl mx-auto py-16 px-4 text-center">
          <p className="text-muted-foreground">Ladder not found.</p>
          <Button asChild className="mt-4" variant="outline"><Link href="/clubs">Browse Clubs</Link></Button>
        </div>
      </MainLayout>
    );
  }
  return <MainLayout><LadderView data={data} /></MainLayout>;
}

function LadderView({ data }: { data: View }) {
  const { ladder, club, canManage, myEntryId, entries, standings, sessions } = data;
  const { token } = useAuth();
  const { run } = useLadderActions(ladder.id);
  const [partnerName, setPartnerName] = useState("");
  const [, goBackTo] = useLocation();
  const fixed = ladder.partnerMode === "fixed";
  const unitWord = fixed ? "pairs" : "players";
  const nameOf = useMemo(() => new Map<string, string>(entries.map((e: any) => [e.id, e.name])), [entries]);

  const defaultSession = sessions.find((s: any) => s.status === "live") ?? sessions.find((s: any) => s.status === "scheduled") ?? sessions[sessions.length - 1];
  const [sessionId, setSessionId] = useState<string | undefined>(defaultSession?.id);
  const session = sessions.find((s: any) => s.id === sessionId) ?? defaultSession;

  return (
    <div className="max-w-3xl mx-auto py-6 px-4">
      <div className="mb-5">
        <button type="button" data-testid="btn-weekly-back"
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-primary mb-2 -ml-1"
          onClick={() => {
            if (window.history.length > 1) window.history.back();
            else goBackTo(club ? (canManage ? `/clubs/${club.slug}/manage?tab=weekly` : `/clubs/${club.slug}`) : "/clubs");
          }}>
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        {club && <Link href={`/clubs/${club.slug}`} className="text-xs text-muted-foreground hover:text-primary block">{club.name}</Link>}
        <h1 className="text-2xl sm:text-3xl font-black">{ladder.name}</h1>
        <div className="flex flex-wrap gap-2 mt-2">
          <Badge variant="outline">{PARTNER_LABEL[ladder.partnerMode]}</Badge>
          <Badge variant="outline">{COURT_LABEL[ladder.courtMode]}</Badge>
          <Badge variant="outline">Games to {ladder.gamePoints}</Badge>
          {!ladder.isActive && <Badge variant="secondary">Inactive</Badge>}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-sm text-muted-foreground">
          {sessions.length > 0 && (
            <span className="flex items-center gap-1"><CalendarDays className="w-3.5 h-3.5" />
              {sessions.length === 1 ? formatSessionDate(sessions[0].date) : `${sessions.length} sessions from ${formatSessionDate(sessions[0].date)}`}
            </span>
          )}
          {ladder.startTime && <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{ladder.startTime}</span>}
          {ladder.location && <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{ladder.location}</span>}
        </div>
        {ladder.description && <p className="text-sm text-muted-foreground mt-2">{ladder.description}</p>}

        <div className="mt-4">
          {data.myWaitlistPosition ? (
            <div className="flex items-center gap-3 flex-wrap" data-testid="weekly-on-waitlist">
              <span className="inline-flex items-center gap-1 text-sm font-semibold text-amber-800 bg-amber-100 px-3 py-1.5 rounded-md">
                You're number {data.myWaitlistPosition} on the waiting list
              </span>
              <Button size="sm" variant="ghost" onClick={() => run(() => apiFetch(`/api/session-ladders/${ladder.id}/leave`, { method: "POST" }), "You've left the waiting list")}>
                Leave the waiting list
              </Button>
              <p className="w-full text-xs text-muted-foreground">You move in automatically, and get an email, when a spot opens.</p>
            </div>
          ) : myEntryId ? (
            <div className="flex items-center gap-3 flex-wrap">
              <span className="inline-flex items-center gap-1 text-sm font-semibold text-green-700 bg-green-500/10 px-3 py-1.5 rounded-md">
                <Check className="w-4 h-4" /> You're in: {nameOf.get(myEntryId)}
              </span>
              {ladder.signupOpen && sessions.every((s: any) => s.rounds.length === 0) && (
                <Button size="sm" variant="ghost" onClick={() => run(() => apiFetch(`/api/session-ladders/${ladder.id}/leave`, { method: "POST" }), "You've left the ladder")} data-testid="btn-leave-weekly">
                  Leave
                </Button>
              )}
            </div>
          ) : ladder.signupOpen && ladder.isActive ? (
            token ? (
              <div className="flex gap-2 flex-wrap items-end">
                {fixed && (
                  <div>
                    <Label className="text-xs">Your partner's name</Label>
                    <Input className="mt-1 w-56" value={partnerName} onChange={(e) => setPartnerName(e.target.value)} placeholder="First and last name" data-testid="input-partner-name" />
                  </div>
                )}
                <Button
                  disabled={fixed && !partnerName.trim()}
                  onClick={() => run(() => apiFetch(`/api/session-ladders/${ladder.id}/join`, { method: "POST", body: JSON.stringify({ partnerName }) }), data.full ? "You're on the waiting list" : "You're signed up!")}
                  data-testid="btn-join-weekly"
                >
                  {data.full ? "Join the waiting list" : "Sign up"}
                </Button>
                {data.full && <p className="w-full text-xs text-muted-foreground">This ladder is full ({ladder.maxPlayers} {fixed ? "pairs" : "players"}). You move in automatically when a spot opens.</p>}
              </div>
            ) : (
              <Button asChild><Link href={`/register?redirect=${encodeURIComponent(`/weekly/${ladder.id}`)}`}>Create an account to sign up</Link></Button>
            )
          ) : (
            !canManage && <p className="text-sm text-muted-foreground">Sign-up is closed.</p>
          )}
        </div>
      </div>

      <Tabs defaultValue="play">
        <TabsList className="mb-4 flex-wrap h-auto">
          <TabsTrigger value="play">Courts</TabsTrigger>
          <TabsTrigger value="standings">Standings</TabsTrigger>
          <TabsTrigger value="players">{fixed ? "Pairs" : "Players"} ({ladder.maxPlayers ? `${entries.length} of ${ladder.maxPlayers}` : entries.length})</TabsTrigger>
          {canManage && <TabsTrigger value="settings">Settings</TabsTrigger>}
        </TabsList>

        <TabsContent value="play" className="space-y-4">
          {sessions.length > 1 && (
            <div className="flex gap-2 flex-wrap">
              {sessions.map((s: any) => (
                <Button key={s.id} size="sm" variant={s.id === session?.id ? "default" : "outline"} onClick={() => setSessionId(s.id)} data-testid={`btn-session-${s.sessionNumber}`}>
                  Week {s.sessionNumber} · {formatSessionDate(s.date)}
                  {s.status === "live" && <span className="ml-1.5 w-2 h-2 rounded-full bg-green-400 inline-block" />}
                </Button>
              ))}
            </div>
          )}
          {session ? (
            <SessionPanel key={session.id} data={data} session={session} nameOf={nameOf} />
          ) : (
            <Card><CardContent className="py-8 text-center text-muted-foreground">No sessions scheduled yet.</CardContent></Card>
          )}
        </TabsContent>

        <TabsContent value="standings">
          <Card className="border-primary/10">
            <CardContent className="p-0">
              {standings.length === 0 ? (
                <p className="p-6 text-sm text-center text-muted-foreground">No {unitWord} yet.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-muted-foreground border-b">
                      <th className="text-left font-medium p-3 w-10">#</th>
                      <th className="text-left font-medium p-3">{fixed ? "Pair" : "Player"}</th>
                      <th className="text-right font-medium p-3">W</th>
                      <th className="text-right font-medium p-3">L</th>
                      <th className="text-right font-medium p-3">Points</th>
                    </tr>
                  </thead>
                  <tbody>
                    {standings.map((s: any, i: number) => (
                      <tr key={s.entryId} className={`border-b last:border-0 ${s.entryId === myEntryId ? "bg-primary/5 font-semibold" : ""}`}>
                        <td className="p-3 text-muted-foreground">{i + 1}</td>
                        <td className="p-3">{nameOf.get(s.entryId)}</td>
                        <td className="p-3 text-right tabular-nums">{s.wins}</td>
                        <td className="p-3 text-right tabular-nums">{s.losses}</td>
                        <td className="p-3 text-right tabular-nums">{s.pointsFor}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
          <p className="text-xs text-muted-foreground mt-2">Ranked by wins, then by points won.</p>
        </TabsContent>

        <TabsContent value="players">
          {canManage ? <EntriesAdmin data={data} /> : (
            <Card className="border-primary/10">
              <CardContent className="p-0 divide-y">
                {entries.length === 0 && <p className="p-6 text-sm text-center text-muted-foreground">Nobody has signed up yet.</p>}
                {entries.map((e: any) => <p key={e.id} className="p-3 text-sm">{e.name}</p>)}
              </CardContent>
            </Card>
          )}
          {(data.waitlist ?? []).length > 0 && (
            <Card className="border-amber-300 mt-4" data-testid="weekly-waitlist">
              <CardHeader>
                <CardTitle className="text-base">Waiting list ({data.waitlist.length})</CardTitle>
                <p className="text-xs text-muted-foreground">In order of sign-up. The first one moves in automatically when a spot opens{canManage ? ", or when you raise the maximum in Settings" : ""}.</p>
              </CardHeader>
              <CardContent className="p-0 divide-y">
                {data.waitlist.map((e: any, i: number) => (
                  <div key={e.id} className="p-3 flex items-center justify-between gap-2 text-sm">
                    <span><span className="inline-block w-6 text-muted-foreground">{i + 1}.</span>{e.name}</span>
                    {canManage && (
                      <Button size="sm" variant="ghost" className="h-7 text-xs text-destructive"
                        onClick={() => run(() => apiFetch(`/api/session-ladders/${ladder.id}/entries/${e.id}`, { method: "DELETE" }), "Removed from the waiting list")}>
                        Remove
                      </Button>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {canManage && <TabsContent value="settings"><SettingsAdmin data={data} /></TabsContent>}
      </Tabs>
    </div>
  );
}

// ── One session: check-in, rounds, courts, scores ────────────────────────────

function SessionPanel({ data, session, nameOf }: { data: View; session: any; nameOf: Map<string, string> }) {
  const { ladder, canManage, myEntryId, entries } = data;
  const { run } = useLadderActions(ladder.id);
  const fixed = ladder.partnerMode === "fixed";
  const rounds: any[] = session.rounds;
  const latest = rounds[rounds.length - 1];
  const [showRound, setShowRound] = useState<number | null>(null);
  const round = rounds.find((r) => r.roundNumber === showRound) ?? latest;
  const attendance = session.attendance ?? {};

  const label = (entryId: string) => {
    const a = attendance[entryId];
    const name = nameOf.get(entryId) ?? "Former player";
    return a?.status === "sub" ? `${a.subName} (sub for ${name})` : name;
  };
  const allScored = latest ? latest.games.every((g: any) => g.scoreA != null && g.scoreB != null) : true;
  const presentCount = entries.filter((e: any) => attendance[e.id]?.status !== "absent").length;
  const myCourt = myEntryId && latest ? latest.games.find((g: any) => [...g.sideA, ...g.sideB].includes(myEntryId))?.court : null;
  const mySitOut = myEntryId && latest?.byes.includes(myEntryId);
  const post = (path: string, method = "POST", body?: unknown) => apiFetch(path, { method, body: body ? JSON.stringify(body) : undefined });

  return (
    <div className="space-y-4">
      {session.status === "live" && myCourt && round === latest && (
        <div className="rounded-xl bg-primary text-primary-foreground p-4 text-center" data-testid="my-court-banner">
          <p className="text-xs uppercase tracking-wide opacity-80">Round {latest.roundNumber}</p>
          <p className="text-2xl font-black">You're on Court {myCourt}</p>
        </div>
      )}
      {session.status === "live" && mySitOut && round === latest && (
        <div className="rounded-xl bg-muted p-4 text-center">
          <p className="text-lg font-bold">You sit out round {latest.roundNumber}</p>
        </div>
      )}

      {canManage && (
        <Card className="border-primary/20">
          <CardContent className="pt-5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-sm font-semibold">
                Run this session
                <Badge variant="outline" className="ml-2 text-xs">{session.status === "live" ? "Live" : session.status === "done" ? "Finished" : "Not started"}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">{presentCount} of {entries.length} {fixed ? "pairs" : "players"} checked in</p>
            </div>
            {session.status !== "done" && <CheckIn ladderId={ladder.id} session={session} entries={entries} />}
            <div className="flex gap-2 flex-wrap">
              {session.status !== "done" && (
                <Button
                  onClick={() => run(() => post(`/api/ladder-sessions/${session.id}/rounds`), `Round ${(latest?.roundNumber ?? 0) + 1} started`)}
                  disabled={!allScored}
                  data-testid="btn-start-round"
                >
                  {latest ? `Start round ${latest.roundNumber + 1}` : "Start round 1"}
                </Button>
              )}
              {latest && session.status !== "done" && (
                <Button variant="outline" onClick={() => run(() => post(`/api/ladder-sessions/${session.id}`, "PATCH", { status: "done" }), "Session finished")} disabled={!allScored} data-testid="btn-finish-session">
                  Finish session
                </Button>
              )}
              {session.status === "done" && (
                <Button variant="outline" onClick={() => run(() => post(`/api/ladder-sessions/${session.id}`, "PATCH", { status: "live" }), "Session reopened")}>
                  Reopen session
                </Button>
              )}
              {latest && session.status !== "done" && (
                <AlertDialog>
                  <AlertDialogTrigger asChild><Button variant="ghost" data-testid="btn-undo-round">Undo round {latest.roundNumber}</Button></AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Undo round {latest.roundNumber}?</AlertDialogTitle>
                      <AlertDialogDescription>This removes the round's court assignments and any scores entered for it.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => run(() => post(`/api/ladder-sessions/${session.id}/rounds/latest`, "DELETE"), "Round removed")}>Undo round</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </div>
            {latest && !allScored && session.status !== "done" && (
              <p className="text-xs text-muted-foreground">Enter every score for round {latest.roundNumber} to start the next one.</p>
            )}
          </CardContent>
        </Card>
      )}

      {rounds.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-muted-foreground text-sm">
          {session.status === "done" ? "This session had no rounds." : `Courts will appear here when the session starts on ${formatSessionDate(session.date)}.`}
        </CardContent></Card>
      ) : (
        <>
          {rounds.length > 1 && (
            <div className="flex gap-1.5 flex-wrap">
              {rounds.map((r) => (
                <Button key={r.id} size="sm" variant={r === round ? "secondary" : "ghost"} onClick={() => setShowRound(r.roundNumber)}>
                  Round {r.roundNumber}
                </Button>
              ))}
            </div>
          )}
          <h2 className="text-lg font-bold">Round {round.roundNumber}</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {Array.from(new Set<number>(round.games.map((g: any) => g.court))).map((court) => {
              const games = round.games.filter((g: any) => g.court === court);
              const mine = myEntryId && games.some((g: any) => [...g.sideA, ...g.sideB].includes(myEntryId));
              return (
                <Card key={court} className={mine ? "border-primary shadow-md" : "border-primary/10"} data-testid={`court-${court}`}>
                  <CardHeader className="pb-2"><CardTitle className="text-base">Court {court}</CardTitle></CardHeader>
                  <CardContent className="space-y-3">
                    {games.map((g: any) => (
                      <GameRow
                        key={g.id} ladderId={ladder.id} game={g} label={label} showNumber={games.length > 1}
                        canScore={canManage || (session.status === "live" && round === latest && !!myEntryId && [...g.sideA, ...g.sideB].includes(myEntryId))}
                      />
                    ))}
                  </CardContent>
                </Card>
              );
            })}
          </div>
          {round.byes.length > 0 && (
            <p className="text-sm text-muted-foreground">Sitting out this round: {round.byes.map(label).join(", ")}</p>
          )}
        </>
      )}
    </div>
  );
}

function GameRow({ ladderId, game, label, canScore, showNumber }: { ladderId: string; game: any; label: (id: string) => string; canScore: boolean; showNumber: boolean }) {
  const { run } = useLadderActions(ladderId);
  const scored = game.scoreA != null && game.scoreB != null;
  const [editing, setEditing] = useState(false);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [saving, setSaving] = useState(false);
  const open = canScore && (!scored || editing);

  const save = async () => {
    setSaving(true);
    const ok = await run(() => apiFetch(`/api/session-games/${game.id}/score`, { method: "PUT", body: JSON.stringify({ scoreA: a === "" ? null : Number(a), scoreB: b === "" ? null : Number(b) }) }));
    setSaving(false);
    if (ok) setEditing(false);
  };
  const side = (ids: string[], won: boolean) => (
    <span className={won ? "font-semibold" : ""}>{ids.map(label).join(" & ")}</span>
  );
  const scoreInput = (value: string, onChange: (v: string) => void, testId: string) => (
    <Input type="number" inputMode="numeric" min="0" max="99" value={value} onChange={(e) => onChange(e.target.value)} className="w-16 h-9 text-center" data-testid={testId} />
  );

  return (
    <div className="text-sm border-t first:border-0 pt-2 first:pt-0" data-testid={`game-${game.court}-${game.gameNumber}`}>
      {showNumber && <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Game {game.gameNumber}</p>}
      <div className="flex items-center justify-between gap-2">
        {side(game.sideA, scored && game.scoreA > game.scoreB)}
        {open ? scoreInput(a, setA, `score-a-${game.id}`) : <span className="tabular-nums font-bold w-8 text-right">{scored ? game.scoreA : "–"}</span>}
      </div>
      <div className="flex items-center justify-between gap-2 mt-1">
        {side(game.sideB, scored && game.scoreB > game.scoreA)}
        {open ? scoreInput(b, setB, `score-b-${game.id}`) : <span className="tabular-nums font-bold w-8 text-right">{scored ? game.scoreB : "–"}</span>}
      </div>
      {open && (
        <div className="flex gap-2 justify-end mt-2">
          {editing && <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
          <Button size="sm" onClick={save} disabled={saving || a === "" || b === ""} data-testid={`save-score-${game.id}`}>Save score</Button>
        </div>
      )}
      {canScore && scored && !editing && (
        <button type="button" className="text-xs text-muted-foreground underline mt-1" onClick={() => { setA(String(game.scoreA)); setB(String(game.scoreB)); setEditing(true); }}>
          Edit score
        </button>
      )}
    </div>
  );
}

function CheckIn({ ladderId, session, entries }: { ladderId: string; session: any; entries: any[] }) {
  const { run } = useLadderActions(ladderId);
  const [open, setOpen] = useState(session.rounds.length === 0);
  const [local, setLocal] = useState<Record<string, any> | null>(null);
  const latest = useRef<Record<string, any>>(session.attendance ?? {});
  const pending = useRef(0);
  if (pending.current === 0) latest.current = session.attendance ?? {};
  const attendance: Record<string, any> = local ?? session.attendance ?? {};
  const [subFor, setSubFor] = useState<string | null>(null);
  const [subName, setSubName] = useState("");

  const update = (entryId: string, value: { status: "absent" } | { status: "sub"; subName: string } | null) => {
    const next = { ...latest.current };
    if (value) next[entryId] = value; else delete next[entryId];
    latest.current = next;
    setLocal(next);
    pending.current += 1;
    return run(() => apiFetch(`/api/ladder-sessions/${session.id}`, { method: "PATCH", body: JSON.stringify({ attendance: next }) }))
      .finally(() => { pending.current -= 1; if (pending.current === 0) setLocal(null); });
  };

  return (
    <div className="border rounded-lg">
      <button type="button" className="w-full flex items-center justify-between p-3 text-sm font-medium" onClick={() => setOpen(!open)} data-testid="btn-toggle-checkin">
        Check-in
        {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>
      {open && (
        <div className="divide-y border-t">
          {entries.length === 0 && <p className="p-3 text-sm text-muted-foreground">Add players in the Players tab first.</p>}
          {entries.map((e) => {
            const a = attendance[e.id];
            const status = a?.status ?? "present";
            return (
              <div key={e.id} className="p-2.5 flex items-center justify-between gap-2 flex-wrap" data-testid={`checkin-${e.id}`}>
                <div className="min-w-0">
                  <p className={`text-sm truncate ${status === "absent" ? "line-through text-muted-foreground" : ""}`}>{e.name}</p>
                  {status === "sub" && <p className="text-xs text-muted-foreground">Sub: {a.subName}. Tonight's results won't count for {e.name}.</p>}
                </div>
                {subFor === e.id ? (
                  <div className="flex gap-1.5">
                    <Input className="h-8 w-36" autoFocus value={subName} onChange={(ev) => setSubName(ev.target.value)} placeholder="Sub's name" />
                    <Button size="sm" disabled={!subName.trim()} onClick={async () => { await update(e.id, { status: "sub", subName: subName.trim() }); setSubFor(null); setSubName(""); }}>OK</Button>
                    <Button size="sm" variant="ghost" onClick={() => setSubFor(null)}>Cancel</Button>
                  </div>
                ) : (
                  <div className="flex gap-1">
                    <Button size="sm" variant={status === "present" ? "default" : "outline"} onClick={() => update(e.id, null)}>Here</Button>
                    <Button size="sm" variant={status === "absent" ? "default" : "outline"} onClick={() => update(e.id, { status: "absent" })}>Absent</Button>
                    <Button size="sm" variant={status === "sub" ? "default" : "outline"} onClick={() => { setSubFor(e.id); setSubName(a?.subName ?? ""); }}>Sub</Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Admin: players / pairs ───────────────────────────────────────────────────

function EntriesAdmin({ data }: { data: View }) {
  const { ladder, entries } = data;
  const { run } = useLadderActions(ladder.id);
  const qc = useQueryClient();
  const fixed = ladder.partnerMode === "fixed";
  const [name, setName] = useState("");
  const [email1, setEmail1] = useState("");
  const [email2, setEmail2] = useState("");
  const { data: detailed } = useQuery<any[]>({
    queryKey: ["session-ladder", ladder.id, "entries", entries.map((e: any) => e.id).join()],
    queryFn: () => apiFetch(`/api/session-ladders/${ladder.id}/entries`),
  });
  const emailsOf = new Map((detailed ?? []).map((e) => [e.id, e.emails as string[]]));
  const started = data.sessions.some((s: any) => s.rounds.length > 0);

  const add = async () => {
    const ok = await run(() => apiFetch(`/api/session-ladders/${ladder.id}/entries`, { method: "POST", body: JSON.stringify({ name, email1, email2 }) }));
    if (ok) { setName(""); setEmail1(""); setEmail2(""); }
  };
  const move = (index: number, delta: number) => {
    const order = entries.map((e: any) => e.id);
    [order[index], order[index + delta]] = [order[index + delta], order[index]];
    return run(() => apiFetch(`/api/session-ladders/${ladder.id}/seeds`, { method: "PUT", body: JSON.stringify({ order }) }));
  };
  const remove = (entryId: string) =>
    run(() => apiFetch(`/api/session-ladders/${ladder.id}/entries/${entryId}`, { method: "DELETE" }), "Removed")
      .then(() => qc.invalidateQueries({ queryKey: ["session-ladder", ladder.id, "entries"] }));

  return (
    <div className="space-y-4">
      <Card className="border-primary/10">
        <CardHeader><CardTitle className="text-base">Add a {fixed ? "pair" : "player"}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div>
            <Label className="text-xs">{fixed ? "Pair name" : "Name"}</Label>
            <Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} placeholder={fixed ? "e.g. Anna Lee & Ben Cruz" : "e.g. Anna Lee"} data-testid="input-entry-name"
              onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) add(); }} />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">{fixed ? "Player 1 email (optional)" : "Email (optional)"}</Label>
              <Input className="mt-1" type="email" value={email1} onChange={(e) => setEmail1(e.target.value)} placeholder="Their PB Club Ladder account" />
            </div>
            {fixed && (
              <div>
                <Label className="text-xs">Player 2 email (optional)</Label>
                <Input className="mt-1" type="email" value={email2} onChange={(e) => setEmail2(e.target.value)} />
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">An email links the entry to that player's account so they can see their court and enter their own scores. Without it, you enter the scores.</p>
          <Button onClick={add} disabled={!name.trim()} data-testid="btn-add-entry">Add</Button>
        </CardContent>
      </Card>

      <Card className="border-primary/10">
        <CardHeader>
          <CardTitle className="text-base">{fixed ? "Pairs" : "Players"} ({entries.length})</CardTitle>
          {!started && entries.length > 1 && <p className="text-xs text-muted-foreground">This order decides the courts for the first round: strongest at the top.</p>}
        </CardHeader>
        <CardContent className="p-0 divide-y">
          {entries.length === 0 && <p className="p-4 text-sm text-muted-foreground">Nobody yet.</p>}
          {entries.map((e: any, i: number) => (
            <div key={e.id} className="p-2.5 flex items-center justify-between gap-2" data-testid={`entry-${e.id}`}>
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{!started && <span className="text-muted-foreground mr-2">{i + 1}</span>}{e.name}</p>
                {(emailsOf.get(e.id) ?? []).length > 0 && <p className="text-xs text-muted-foreground truncate">{emailsOf.get(e.id)!.join(", ")}</p>}
              </div>
              <div className="flex gap-1 shrink-0">
                {!started && (
                  <>
                    <Button size="icon" variant="ghost" className="h-8 w-8" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ChevronUp className="w-4 h-4" /></Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8" disabled={i === entries.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ChevronDown className="w-4 h-4" /></Button>
                  </>
                )}
                <AlertDialog>
                  <AlertDialogTrigger asChild><Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" aria-label="Remove"><Trash2 className="w-4 h-4" /></Button></AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Remove {e.name}?</AlertDialogTitle>
                      <AlertDialogDescription>They leave the ladder and the standings. Games already played keep their scores for the other players.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => remove(e.id)}>Remove</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

// ── Admin: settings ──────────────────────────────────────────────────────────

function SettingsAdmin({ data }: { data: View }) {
  const qc = useQueryClient();
  const { ladder, sessions, club } = data;
  const { run } = useLadderActions(ladder.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const initial = () => ({
    name: ladder.name ?? "", description: ladder.description ?? "", location: ladder.location ?? "", startTime: ladder.startTime ?? "",
    courts: String(ladder.courts), gamePoints: String(ladder.gamePoints), maxPlayers: ladder.maxPlayers == null ? "" : String(ladder.maxPlayers),
  });
  const [form, setForm] = useState(initial);
  useEffect(() => { setForm(initial()); }, [ladder.id]);
  const [newDate, setNewDate] = useState("");
  const set = (k: keyof ReturnType<typeof initial>) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const patch = (body: unknown, success: string) =>
    run(() => apiFetch(`/api/session-ladders/${ladder.id}`, { method: "PATCH", body: JSON.stringify(body) }), success);

  const remove = async () => {
    try {
      await apiFetch(`/api/session-ladders/${ladder.id}`, { method: "DELETE" });
      toast({ title: "Ladder deleted" });
      await qc.invalidateQueries({ queryKey: ["session-ladders"] });
      setLocation(club ? `/clubs/${club.slug}/manage?tab=weekly` : "/clubs");
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  return (
    <div className="space-y-4">
      <Card className="border-primary/10">
        <CardContent className="pt-6 space-y-3">
          <div><Label className="text-xs">Name</Label><Input className="mt-1" value={form.name} onChange={set("name")} /></div>
          <div><Label className="text-xs">Description</Label><Input className="mt-1" value={form.description} onChange={set("description")} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label className="text-xs">Start time</Label><Input className="mt-1" value={form.startTime} onChange={set("startTime")} placeholder="6:30 PM" /></div>
            <div><Label className="text-xs">Location</Label><Input className="mt-1" value={form.location} onChange={set("location")} /></div>
            <div><Label className="text-xs">Courts available</Label><Input type="number" min="1" className="mt-1" value={form.courts} onChange={set("courts")} /></div>
            <div><Label className="text-xs">Games to</Label><Input type="number" min="1" className="mt-1" value={form.gamePoints} onChange={set("gamePoints")} /></div>
            <div className="col-span-2">
              <Label className="text-xs">Maximum {ladder.partnerMode === "fixed" ? "pairs" : "players"}</Label>
              <Input type="number" min="2" className="mt-1" value={form.maxPlayers} onChange={set("maxPlayers")} placeholder="No limit" data-testid="input-weekly-max-edit" />
              <p className="text-xs text-muted-foreground mt-1">Leave empty for no limit. When full, people join a waiting list. Raising the number moves the first ones in. Lowering it never removes anyone already in.</p>
            </div>
          </div>
          <Button onClick={() => patch({ ...form, courts: Number(form.courts), gamePoints: Number(form.gamePoints), maxPlayers: form.maxPlayers.trim() === "" ? null : Number(form.maxPlayers) }, "Saved")} disabled={!form.name.trim()} data-testid="btn-save-weekly">Save</Button>
        </CardContent>
      </Card>

      <Card className="border-primary/10">
        <CardContent className="pt-6 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Sign-up {ladder.signupOpen ? "open" : "closed"}</p>
              <p className="text-xs text-muted-foreground">When open, players with an account can sign themselves up. You can always add players yourself.</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => patch({ signupOpen: !ladder.signupOpen }, ladder.signupOpen ? "Sign-up closed" : "Sign-up opened")}>
              {ladder.signupOpen ? "Close sign-up" : "Open sign-up"}
            </Button>
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">{ladder.isActive ? "Visible to players" : "Hidden from players"}</p>
              <p className="text-xs text-muted-foreground">Hidden ladders only appear in your club dashboard.</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => patch({ isActive: !ladder.isActive }, ladder.isActive ? "Ladder hidden" : "Ladder visible")}>
              {ladder.isActive ? "Hide" : "Show"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="border-primary/10">
        <CardHeader><CardTitle className="text-base">Session dates</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {sessions.map((s: any) => (
            <div key={s.id} className="flex items-center gap-2">
              <span className="text-sm w-16 shrink-0">Week {s.sessionNumber}</span>
              <Input type="date" className="w-44" defaultValue={s.date} disabled={s.rounds.length > 0}
                onChange={(e) => { if (e.target.value && e.target.value !== s.date) run(() => apiFetch(`/api/ladder-sessions/${s.id}`, { method: "PATCH", body: JSON.stringify({ date: e.target.value }) }), "Date updated"); }} />
              {s.rounds.length === 0 && sessions.length > 1 && (
                <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" aria-label="Remove session"
                  onClick={() => run(() => apiFetch(`/api/ladder-sessions/${s.id}`, { method: "DELETE" }), "Session removed")}><Trash2 className="w-4 h-4" /></Button>
              )}
            </div>
          ))}
          <div className="flex items-center gap-2 pt-2">
            <span className="text-sm w-16 shrink-0">Add</span>
            <Input type="date" className="w-44" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
            <Button size="sm" variant="outline" disabled={!newDate}
              onClick={async () => { if (await run(() => apiFetch(`/api/session-ladders/${ladder.id}/sessions`, { method: "POST", body: JSON.stringify({ date: newDate }) }), "Session added")) setNewDate(""); }}>
              Add session
            </Button>
          </div>
        </CardContent>
      </Card>

      <AlertDialog>
        <AlertDialogTrigger asChild><Button variant="destructive" size="sm" data-testid="btn-delete-weekly">Delete this ladder</Button></AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{ladder.name}"?</AlertDialogTitle>
            <AlertDialogDescription>This permanently removes the ladder with its players, sessions and scores. If results have been entered, hide it instead.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={remove}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
