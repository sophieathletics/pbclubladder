import { useMemo, useState } from "react";
import { useParams, Link, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MainLayout } from "@/components/layout/main-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { useGetCurrentPlayer } from "@workspace/api-client-react";
import { apiFetch } from "@/lib/api-base";
import { formatSessionDate } from "@/lib/session-ladder-labels";
import { stageLabel, stageOrder, championshipPreview, ordinal } from "@/lib/mlp-labels";
import { SkipDatesInput } from "@/components/skip-dates-input";
import { LookingForTeamCard, FreeAgentsList } from "@/components/mlp-free-agents";
import { TieLineups } from "@/components/mlp-lineups";
import { CalendarDays, MapPin, Clock, Trophy, Pencil, Trash2, Star, ArrowLeft } from "lucide-react";

type View = any;
type GameKey = "wd" | "md" | "mx1" | "mx2" | "db";
const GAMES: { key: GameKey; label: string }[] = [
  { key: "wd", label: "Women's doubles" },
  { key: "md", label: "Men's doubles" },
  { key: "mx1", label: "Mixed 1" },
  { key: "mx2", label: "Mixed 2" },
];

function useActions(id: string) {
  const qc = useQueryClient();
  const { toast } = useToast();
  return async (fn: () => Promise<unknown>, success?: string) => {
    try {
      await fn();
      if (success) toast({ title: success });
      await qc.invalidateQueries({ queryKey: ["mlp-event", id] });
      return true;
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
      return false;
    }
  };
}

export default function MlpEventPage() {
  const { id } = useParams<{ id: string }>();
  const { token } = useAuth();
  const [viewAs, setViewAs] = useState<{ as: string; team: string }>({ as: "admin", team: "" });
  const previewQuery = viewAs.as === "visitor" ? "?as=visitor"
    : viewAs.as !== "admin" && viewAs.team ? `?as=${viewAs.as}&team=${viewAs.team}` : "";
  const { data, isLoading, error } = useQuery<View>({
    queryKey: ["mlp-event", id, !!token, previewQuery],
    queryFn: () => apiFetch(`/api/mlp-events/${id}${previewQuery}`),
    placeholderData: (prev) => prev,
    enabled: !!id,
    refetchInterval: 30_000,
  });

  if (isLoading) {
    return <MainLayout><div className="max-w-3xl mx-auto py-8 px-4 space-y-4"><Skeleton className="h-20 w-full" /><Skeleton className="h-64 w-full" /></div></MainLayout>;
  }
  if (!data) {
    return (
      <MainLayout>
        <div className="max-w-3xl mx-auto py-16 px-4 text-center">
          <p className="text-muted-foreground">League not found.</p>
          <Button asChild className="mt-4" variant="outline"><Link href="/clubs">Browse Clubs</Link></Button>
        </div>
      </MainLayout>
    );
  }
  return (
    <MainLayout>
      {data.adminViewer && <ViewAsBar data={data} viewAs={viewAs} setViewAs={setViewAs} />}
      <EventView data={data} />
    </MainLayout>
  );
}

// Final placings: a podium for the top three, then the rest of the field.
function Podium({ placings, nameOf, teams, mine }: { placings: any[]; nameOf: Map<string, string>; teams: any[]; mine: string[] }) {
  const at = (n: number) => placings.find((p) => p.place === n);
  const firstNames = (teamId: string) => (teams.find((t) => t.id === teamId)?.players ?? []).map((p: any) => p.firstName).filter(Boolean).join(", ");
  const steps = [
    { place: 2, medal: "🥈", label: "2nd", height: "h-16", box: "from-slate-200 to-slate-100 border-slate-300", order: "order-2 sm:order-1" },
    { place: 1, medal: "🥇", label: "Champions", height: "h-24", box: "from-amber-300 to-amber-100 border-amber-400", order: "order-1 sm:order-2" },
    { place: 3, medal: "🥉", label: "3rd", height: "h-10", box: "from-orange-300 to-orange-100 border-orange-300", order: "order-3" },
  ];
  const rest = placings.filter((p) => p.place > 3);
  return (
    <Card className="mb-3 overflow-hidden" data-testid="mlp-podium">
      <CardContent className="p-4 sm:p-6">
        <p className="text-center text-xs font-semibold uppercase tracking-widest text-muted-foreground mb-4">🏆 Final placings 🏆</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:items-end">
          {steps.map((st) => {
            const p = at(st.place);
            return (
              <div key={st.place} className={`${st.order} text-center`}>
                <div className={st.place === 1 ? "text-5xl" : "text-4xl"}>{st.medal}</div>
                <p className={`mt-1 font-black leading-tight ${st.place === 1 ? "text-xl" : "text-base"} ${p && mine.includes(p.teamId) ? "text-primary" : ""}`}>
                  {p ? nameOf.get(p.teamId) : <span className="font-normal text-muted-foreground text-sm">To be decided</span>}
                </p>
                {p && <p className="text-xs text-muted-foreground">{firstNames(p.teamId)}</p>}
                <div className={`mt-2 ${st.height} rounded-t-lg border bg-gradient-to-b ${st.box} hidden sm:flex items-center justify-center`}>
                  <span className="text-xs font-bold uppercase tracking-wide text-black/60">{st.label}</span>
                </div>
              </div>
            );
          })}
        </div>
        {rest.length > 0 && (
          <ol className="mt-4 pt-3 border-t grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
            {rest.map((pl) => (
              <li key={pl.teamId} className={mine.includes(pl.teamId) ? "font-bold" : ""}>
                <span className="inline-block w-10 text-muted-foreground">{ordinal(pl.place)}</span>{nameOf.get(pl.teamId)}
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

// Club admins only: look at the league the way a captain, a teammate or a visitor sees it.
function ViewAsBar({ data, viewAs, setViewAs }: { data: View; viewAs: { as: string; team: string }; setViewAs: (v: { as: string; team: string }) => void }) {
  const all: any[] = [...(data.teams ?? []), ...(data.waitlist ?? [])];
  const needsTeam = viewAs.as === "captain" || viewAs.as === "player";
  const cls = "h-8 rounded-md border border-input bg-background px-2 text-sm";
  return (
    <div className="max-w-3xl mx-auto px-4 pt-4">
      <div className={`rounded-md border p-3 text-sm ${viewAs.as === "admin" ? "bg-muted/30" : "border-amber-400 bg-amber-50"}`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">View as</span>
          <select className={cls} value={viewAs.as} data-testid="select-view-as"
            onChange={(e) => setViewAs({ as: e.target.value, team: viewAs.team || all[0]?.id || "" })}>
            <option value="admin">Club admin (me)</option>
            <option value="captain" disabled={all.length === 0}>A team captain</option>
            <option value="player" disabled={all.length === 0}>A teammate</option>
            <option value="visitor">Someone not on a team</option>
          </select>
          {needsTeam && (
            <select className={cls} value={viewAs.team} data-testid="select-view-team" onChange={(e) => setViewAs({ ...viewAs, team: e.target.value })}>
              {all.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          )}
          {viewAs.as !== "admin" && <Button size="sm" variant="outline" onClick={() => setViewAs({ as: "admin", team: "" })}>Back to my view</Button>}
        </div>
        {viewAs.as !== "admin" && (
          <p className="text-xs text-muted-foreground mt-2">
            This is a preview of what that person sees. Anything you change from here is real{!data.event.isActive ? ". This league is hidden, so real players can't open it until you show it" : ""}.
          </p>
        )}
      </div>
    </div>
  );
}

function EventView({ data }: { data: View }) {
  const { event, club, canManage, myTeamIds, teams, ties, standings, regularComplete } = data;
  const run = useActions(event.id);
  const [, goTo] = useLocation();
  const nameOf = useMemo(() => new Map<string, string>(teams.map((t: any) => [t.id, t.name])), [teams]);
  const regular = ties.filter((t: any) => t.stage === "regular");
  const playoffs = ties.filter((t: any) => t.stage !== "regular");
  const weeks = Array.from(new Set<number>(regular.map((t: any) => t.round))).sort((a, b) => a - b);
  const final = playoffs.find((t: any) => t.stage === "final");
  const bronze = playoffs.find((t: any) => t.stage === "bronze");
  const loserOf = (t: any) => (t.winnerId === t.teamAId ? t.teamBId : t.teamAId);
  const myTeams: string[] = myTeamIds ?? [];
  const { token } = useAuth();
  const { data: me } = useGetCurrentPlayer({ query: { enabled: !!token } } as any);
  const [signingUp, setSigningUp] = useState(false);
  const waitlist: any[] = data.waitlist ?? [];
  const myWaitlist: string[] = data.myWaitlistTeamIds ?? [];
  const activeTeams = teams.filter((t: any) => !t.withdrawn);
  const unpaidTeams = canManage ? activeTeams.filter((t: any) => !t.paid) : [];
  const spotsLeft: number | null = event.maxTeams != null ? Math.max(0, event.maxTeams - teams.length) : null;
  const signupAvailable = event.signupOpen && event.isActive && ties.length === 0;
  // New teams queue behind any team already waiting, even when a spot is free for a moment.
  const full = spotsLeft === 0 || waitlist.length > 0;
  const myUnpaid = ties.length === 0 ? teams.filter((t: any) => myTeams.includes(t.id) && t.paid === false) : [];
  // Teams I play for (as captain or player); used for the banner and highlights.
  const memberTeams: string[] = Array.from(new Set([...(data.myMemberTeamIds ?? []), ...myTeams]));
  const myNext = ties.find((t: any) => !t.winnerId && (memberTeams.includes(t.teamAId) || memberTeams.includes(t.teamBId)));

  return (
    <div className="max-w-3xl mx-auto py-6 px-4">
      <div className="mb-5">
        <button type="button" data-testid="btn-mlp-back"
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-primary mb-2 -ml-1"
          onClick={() => {
            // Back to wherever you came from; opened directly (a shared link), go to the club instead.
            if (window.history.length > 1) window.history.back();
            else goTo(club ? (canManage ? `/clubs/${club.slug}/manage?tab=mlp` : `/clubs/${club.slug}`) : "/clubs");
          }}>
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        {club && <Link href={`/clubs/${club.slug}`} className="block text-xs text-muted-foreground hover:text-primary">{club.name}</Link>}
        <h1 className="text-2xl sm:text-3xl font-black">{event.name}</h1>
        <div className="flex flex-wrap gap-2 mt-2">
          <Badge>MLP league</Badge>
          <Badge variant="outline">Rally scoring to {event.gamePoints}</Badge>
          {signupAvailable && <Badge variant="outline">{full ? "Full: waiting list open" : "Sign-up open"}</Badge>}
          <Badge variant="outline">{event.maxTeams ? `${teams.length} of ${event.maxTeams} teams` : `${teams.length} ${teams.length === 1 ? "team" : "teams"}`}</Badge>
          {event.regularWeeks && <Badge variant="outline">{event.regularWeeks} weeks + championship day</Badge>}
          {!event.isActive && <Badge variant="secondary">Hidden from players</Badge>}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-sm text-muted-foreground">
          {event.firstDate && <span className="flex items-center gap-1"><CalendarDays className="w-3.5 h-3.5" />Starts {formatSessionDate(event.firstDate)}</span>}
          {event.startTime && <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{event.startTime}</span>}
          {event.location && <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{event.location}</span>}
        </div>
        {event.description && <p className="text-sm text-muted-foreground mt-2">{event.description}</p>}
      </div>

      {final?.winnerId && (
        <Card className="mb-5 border-primary/40 bg-primary/5">
          <CardContent className="p-4 flex items-center gap-3">
            <Trophy className="w-8 h-8 text-primary shrink-0" />
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Champions</p>
              <p className="text-xl font-black">{nameOf.get(final.winnerId)}</p>
              <p className="text-sm text-muted-foreground">
                Runner-up: {nameOf.get(loserOf(final))}
                {bronze?.winnerId && ` · Third: ${nameOf.get(bronze.winnerId)}`}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {memberTeams.length > 0 && (
        <div className="mb-5 rounded-xl bg-primary text-primary-foreground p-4" data-testid="mlp-captain-banner">
          <p className="text-xs uppercase tracking-wide opacity-80">
            {myTeams.length > 0 ? "You are captain of" : "You play for"} {memberTeams.map((id) => nameOf.get(id)).join(", ")}
          </p>
          {myNext ? (
            <p className="text-lg font-bold mt-0.5">
              Next: {nameOf.get(myNext.teamAId)} vs {nameOf.get(myNext.teamBId)}
              {myNext.date && ` · ${formatSessionDate(myNext.date)}`}
            </p>
          ) : (
            <p className="text-lg font-bold mt-0.5">{ties.length === 0 ? "The schedule is not out yet." : "No match left to play."}</p>
          )}
          {myTeams.length > 0 && ties.length > 0 && <p className="text-sm opacity-90 mt-1">Enter the scores on your match below once you've played. One entry is enough for both teams.</p>}
          {myUnpaid.length > 0 && <p className="text-sm opacity-90 mt-1">Payment not confirmed yet for every player (see the Teams tab). The club adds your team to the schedule once all players are marked as paid.</p>}
        </div>
      )}

      {myWaitlist.length > 0 && (
        <div className="mb-5 rounded-xl border border-primary/40 bg-primary/5 p-4" data-testid="mlp-waitlist-banner">
          {waitlist.filter((t: any) => myWaitlist.includes(t.id)).map((t: any) => (
            <p key={t.id} className="font-semibold">{t.name} is number {waitlist.indexOf(t) + 1} on the waiting list.</p>
          ))}
          <p className="text-sm text-muted-foreground mt-1">If a spot opens, the first team on the list gets it automatically and you receive an email. You can change your roster or leave the list in the Teams tab.</p>
        </div>
      )}

      {signupAvailable && myTeams.length === 0 && myWaitlist.length === 0 && (
        <Card className="mb-5 border-primary/40" data-testid="mlp-signup-card">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{full ? "This league is full: join the waiting list" : "Sign up your team"}</CardTitle>
          </CardHeader>
          <CardContent>
            {!token ? (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {full ? "If a spot opens, the first team on the waiting list gets it. " : spotsLeft != null ? `${spotsLeft} of ${event.maxTeams} spots left. ` : ""}The captain signs up the whole team. Log in or create an account to start.
                </p>
                <div className="flex gap-2 flex-wrap">
                  <Button asChild><Link href={`/login?redirect=${encodeURIComponent(`/mlp/${event.id}`)}`}>{full ? "Log in to join the list" : "Log in to sign up"}</Link></Button>
                  <Button asChild variant="outline"><Link href={`/register?redirect=${encodeURIComponent(`/mlp/${event.id}`)}`}>Create an account</Link></Button>
                </div>
              </div>
            ) : !signingUp ? (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {full
                    ? `${waitlist.length === 0 ? "No team is waiting yet" : waitlist.length === 1 ? "1 team is waiting" : `${waitlist.length} teams are waiting`}. If a spot opens, the first team on the list gets it automatically and its captain receives an email. `
                    : spotsLeft != null ? `${spotsLeft} of ${event.maxTeams} spots left. ` : ""}
                  As captain you sign up the whole team: a team name, and each player's name, gender and email. A team needs at least 2 women and 2 men.
                </p>
                <Button onClick={() => setSigningUp(true)} data-testid="btn-mlp-signup">{full ? "Join the waiting list" : "Sign up a team"}</Button>
              </div>
            ) : (
              <TeamForm
                submitLabel={full ? "Join the waiting list" : "Sign up team"} captainLocked onCancel={() => setSigningUp(false)}
                team={{ name: "", players: [{ isCaptain: true, firstName: me?.firstName ?? "", lastName: me?.lastName ?? "", gender: (me as any)?.sex === "male" ? "M" : (me as any)?.sex === "female" ? "F" : "", email: me?.email ?? "" }] }}
                onSubmit={async (values) => {
                  const ok = await run(() => apiFetch(`/api/mlp-events/${event.id}/signup`, { method: "POST", body: JSON.stringify(values) }), full ? "Your team is on the waiting list" : "Your team is signed up!");
                  if (ok) setSigningUp(false);
                  return ok;
                }}
              />
            )}
          </CardContent>
        </Card>
      )}

      {event.signupOpen && event.isActive && memberTeams.length === 0 && myWaitlist.length === 0 && (
        <LookingForTeamCard eventId={event.id} mine={data.myFreeAgent ?? null} loggedIn={!!token} run={run}
          defaultGender={(me as any)?.sex === "male" ? "M" : (me as any)?.sex === "female" ? "F" : ""} />
      )}

      <Tabs defaultValue="schedule">
        <TabsList className="mb-4 flex-wrap h-auto">
          <TabsTrigger value="schedule">Schedule</TabsTrigger>
          <TabsTrigger value="standings">Standings</TabsTrigger>
          <TabsTrigger value="teams">Teams ({teams.length})</TabsTrigger>
          {canManage && <TabsTrigger value="settings">Settings</TabsTrigger>}
        </TabsList>

        <TabsContent value="schedule" className="space-y-5">
          {canManage && regular.length === 0 && (
            <Card className="border-primary/30">
              <CardContent className="p-4 space-y-2">
                <p className="font-semibold text-sm">Set up the league</p>
                <p className="text-sm text-muted-foreground">
                  1. Add every team in the Teams tab ({teams.length}{event.maxTeams ? ` of ${event.maxTeams}` : ""} so far). 2. Create the schedule: one match a week per team
                  {event.regularWeeks ? ` over ${event.regularWeeks} weeks.` : ", each team meeting every other team once."}
                </p>
                {unpaidTeams.length > 0 && (
                  <p className="text-sm text-amber-700" data-testid="mlp-unpaid-warning">
                    Players not marked as paid in: {unpaidTeams.map((t: any) => t.name).join(", ")}. Only fully paid teams go into the schedule: tick the players as paid in the Teams tab, or remove the team.
                  </p>
                )}
                <Button
                  disabled={teams.length < 2 || unpaidTeams.length > 0}
                  onClick={() => run(() => apiFetch(`/api/mlp-events/${event.id}/schedule`, { method: "POST" }), "Schedule created")}
                  data-testid="btn-mlp-create-schedule"
                >
                  Create the schedule
                </Button>
                {teams.length >= 2 && <p className="text-xs text-muted-foreground">{schedulePreview(teams.length, event.regularWeeks)}</p>}
                {(event.skipDates ?? []).length > 0 && (
                  <p className="text-xs text-muted-foreground">No play on {event.skipDates.map(formatSessionDate).join(", ")}: the weeks after move back.</p>
                )}
              </CardContent>
            </Card>
          )}
          {canManage && event.name.startsWith("Demo league") && ties.some((t: any) => !t.winnerId) && (
            <Card className="border-dashed">
              <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="font-semibold text-sm">Demo: skip the typing</p>
                  <p className="text-xs text-muted-foreground">Gives every match without a result a made-up score. Use it again on championship day.</p>
                </div>
                <Button variant="outline" size="sm" data-testid="btn-mlp-demo-scores"
                  onClick={() => run(() => apiFetch(`/api/mlp-events/${event.id}/demo-scores`, { method: "POST" }), "Scores filled in")}>
                  Fill in the missing scores
                </Button>
              </CardContent>
            </Card>
          )}
          {!canManage && regular.length === 0 && (
            <Card><CardContent className="p-8 text-center text-muted-foreground">The schedule will appear here once the teams are set.</CardContent></Card>
          )}

          {canManage && regular.length > 0 && (
            <Card className="border-primary/20" data-testid="mlp-notify-card">
              <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="font-semibold text-sm">Send the schedule to the players</p>
                  <p className="text-xs text-muted-foreground">
                    Every player gets an email with their own team's matches, the start time and the club's address.{" "}
                    {event.scheduleNotifiedAt ? `Last sent ${new Date(event.scheduleNotifiedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}. Send it again after you change a date.` : "Not sent yet."}
                  </p>
                </div>
                <Confirm title={event.scheduleNotifiedAt ? "Send the schedule again?" : "Send the schedule to every player?"}
                  text={`Each player on the ${activeTeams.length} teams gets one email with their team's schedule and where to go. Check the dates and the club address (Club details) first: this cannot be unsent.`}
                  action="Send the emails"
                  onConfirm={async () => {
                    try {
                      const r: any = await apiFetch(`/api/mlp-events/${event.id}/notify-schedule`, { method: "POST" });
                      await run(async () => r, `Sent to ${r.players} ${r.players === 1 ? "player" : "players"} on ${r.teams} ${r.teams === 1 ? "team" : "teams"}${r.hasAddress ? "" : ". Tip: add your street address in Club details"}`);
                    } catch (err: any) { await run(async () => { throw err; }); }
                  }}
                  trigger={<Button size="sm" variant={event.scheduleNotifiedAt ? "outline" : "default"} data-testid="btn-mlp-notify">{event.scheduleNotifiedAt ? "Send again" : "Notify the players"}</Button>} />
              </CardContent>
            </Card>
          )}

          {canManage && regularComplete && playoffs.length === 0 && (
            <Card className="border-primary/30">
              <CardContent className="p-4 space-y-2">
                <p className="font-semibold text-sm">The regular season is complete</p>
                <p className="text-sm text-muted-foreground">Set up championship day from the standings:</p>
                <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-0.5">
                  {championshipPreview(activeTeams.length).map((line) => <li key={line}>{line}</li>)}
                </ul>
                <Button onClick={() => run(() => apiFetch(`/api/mlp-events/${event.id}/playoffs`, { method: "POST" }), "Championship day is set")} data-testid="btn-mlp-start-playoffs">
                  Set up championship day
                </Button>
              </CardContent>
            </Card>
          )}

          {playoffs.length > 0 && (
            <section>
              {(data.placings ?? []).length > 0 && <Podium placings={data.placings} nameOf={nameOf} teams={teams} mine={memberTeams} />}
              <WeekHeader title="Championship day" date={playoffs[0].date} canManage={canManage}
                onDate={(date) => run(() => apiFetch(`/api/mlp-events/${event.id}/round-date`, { method: "PATCH", body: JSON.stringify({ round: "playoffs", date }) }))} />
              <div className="space-y-3">
                {[...playoffs].sort((a: any, b: any) => stageOrder(a.stage) - stageOrder(b.stage) || a.round - b.round).map((t: any) => (
                  <TieCard key={t.id} tie={t} label={stageLabel(t.stage)} nameOf={nameOf} canManage={canManage} teams={teams} captainOf={myTeams} canScore={canManage || myTeams.includes(t.teamAId) || myTeams.includes(t.teamBId)} run={run} myTeams={memberTeams} />
                ))}
                {playoffs.some((t: any) => !t.winnerId && /^(semi|playin)/.test(t.stage)) && (
                  <p className="text-sm text-muted-foreground">The second matches of the day appear here as soon as the first ones have a result.</p>
                )}
              </div>
            </section>
          )}

          {(() => {
            // A match moves to "Past games" once it has a result and its date is behind us.
            const now = new Date();
            const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
            const isPast = (t: any) => !!t.winnerId && !!t.date && t.date < today;
            const weekSection = (w: number, past: boolean) => {
              const all = regular.filter((t: any) => t.round === w);
              const weekTies = all.filter((t: any) => isPast(t) === past);
              if (weekTies.length === 0) return null;
              const playing = new Set(all.flatMap((t: any) => [t.teamAId, t.teamBId]));
              const resting = past ? [] : activeTeams.filter((t: any) => !playing.has(t.id));
              return (
                <section key={`${past ? "past" : "next"}-${w}`}>
                  <WeekHeader title={`Week ${w}`} date={all[0]?.date} canManage={canManage}
                    onDate={(date) => run(() => apiFetch(`/api/mlp-events/${event.id}/round-date`, { method: "PATCH", body: JSON.stringify({ round: w, date }) }))} />
                  <div className="space-y-3">
                    {weekTies.map((t: any) => (
                      <TieCard key={t.id} tie={t} nameOf={nameOf} run={run} myTeams={memberTeams} canManage={canManage} teams={teams} captainOf={myTeams}
                        canScore={canManage || (playoffs.length === 0 && (myTeams.includes(t.teamAId) || myTeams.includes(t.teamBId)))} />
                    ))}
                    {resting.length > 0 && <p className="text-sm text-muted-foreground">Resting this week: {resting.map((t: any) => t.name).join(", ")}</p>}
                  </div>
                </section>
              );
            };
            const hasPast = regular.some(isPast);
            return (
              <>
                {weeks.map((w) => weekSection(w, false))}
                {hasPast && (
                  <div className="flex items-center gap-3 pt-4" data-testid="mlp-past-games">
                    <div className="h-px flex-1 bg-border" />
                    <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Past games</span>
                    <div className="h-px flex-1 bg-border" />
                  </div>
                )}
                {hasPast && [...weeks].reverse().map((w) => weekSection(w, true))}
              </>
            );
          })()}
        </TabsContent>

        <TabsContent value="standings">
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted-foreground border-b">
                    <th className="text-left font-medium p-3 w-8">#</th>
                    <th className="text-left font-medium p-3">Team</th>
                    <th className="font-medium p-3">Played</th>
                    <th className="font-medium p-3">Matches won</th>
                    <th className="font-medium p-3">Games won</th>
                    <th className="font-medium p-3">Points won</th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map((s: any, i: number) => (
                    <tr key={s.teamId} className={`border-b last:border-0 ${memberTeams.includes(s.teamId) ? "bg-primary/5" : ""}`}>
                      <td className="p-3 font-bold">{s.withdrawn ? "–" : i + 1}</td>
                      <td className="p-3 font-medium">
                        <span className={s.withdrawn ? "text-muted-foreground" : ""}>{nameOf.get(s.teamId)}</span>
                        <span className="block text-xs font-normal text-muted-foreground">
                          {(teams.find((t: any) => t.id === s.teamId)?.players ?? []).map((p: any) => p.firstName).filter(Boolean).join(", ")}
                        </span>
                        {s.withdrawn && <Badge variant="secondary" className="ml-2 text-[10px]">Withdrawn</Badge>}
                      </td>
                      <td className="p-3 text-center">{s.played}</td>
                      <td className="p-3 text-center font-semibold">{s.tiesWon}</td>
                      <td className="p-3 text-center">{s.gamesWon}</td>
                      <td className="p-3 text-center">{s.pointsFor}</td>
                    </tr>
                  ))}
                  {standings.length === 0 && <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">No teams yet.</td></tr>}
                </tbody>
              </table>
            </CardContent>
          </Card>
          <p className="text-xs text-muted-foreground mt-2">
            Ranked by matches won, then games won, then points won, over the regular season. Dreambreaker points are not counted.
            {" "}A forfeit counts as a match won 4 games to 0 at the full score ({event.gamePoints}-0 each).
            {" "}On championship day every team plays for its final place.
          </p>
        </TabsContent>

        <TabsContent value="teams" className="space-y-3">
          {teams.length === 0 && !canManage && <Card><CardContent className="p-8 text-center text-muted-foreground">No teams yet.</CardContent></Card>}
          {teams.map((t: any) => (
            <TeamCard key={t.id} team={t} canManage={canManage} locked={ties.length > 0} hasPlayoffs={playoffs.length > 0} run={run} mine={memberTeams.includes(t.id)} isCaptain={myTeams.includes(t.id)} />
          ))}
          {waitlist.length > 0 && (
            <>
              <h3 className="font-semibold pt-2">Waiting list ({waitlist.length})</h3>
              <p className="text-xs text-muted-foreground -mt-2">
                {ties.length > 0
                  ? "The schedule is made, so these teams did not get a spot."
                  : "In order of sign-up. When a team is removed or the maximum is raised, the first team moves in automatically and its captain gets an email."}
              </p>
              {waitlist.map((t: any, i: number) => (
                <TeamCard key={t.id} team={t} canManage={canManage} locked={false} hasPlayoffs={false} run={run} waitPosition={i + 1}
                  mine={myWaitlist.includes(t.id)} isCaptain={myWaitlist.includes(t.id)} />
              ))}
            </>
          )}
          <FreeAgentsList agents={data.freeAgents ?? []} teams={[...teams, ...waitlist]} canManage={canManage} canInvite={ties.length === 0} run={run} />
          {canManage && ties.length === 0 && event.maxTeams != null && teams.length >= event.maxTeams && (
            <p className="text-sm text-muted-foreground">This league is full: {teams.length} of {event.maxTeams} teams. Raise the maximum in Settings to add more.</p>
          )}
          {canManage && (ties.length > 0 || event.maxTeams == null || teams.length < event.maxTeams) && (ties.length === 0 ? (
            <Card className="border-primary/30">
              <CardHeader className="pb-2"><CardTitle className="text-base">Add a team</CardTitle></CardHeader>
              <CardContent>
                <TeamForm submitLabel="Add team" onSubmit={(values) => run(() => apiFetch(`/api/mlp-events/${event.id}/teams`, { method: "POST", body: JSON.stringify(values) }), "Team added")} />
              </CardContent>
            </Card>
          ) : (
            <p className="text-xs text-muted-foreground">The schedule is made, so teams can no longer be added or removed. You can still edit names, players and captains. If a team leaves the league, use "Withdraw team": its results stay and its remaining matches become forfeits.</p>
          ))}
        </TabsContent>

        {canManage && (
          <TabsContent value="settings">
            <SettingsPanel event={event} club={club} hasSchedule={regular.length > 0} hasPlayoffs={playoffs.length > 0} run={run} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

function schedulePreview(teamCount: number, regularWeeks: number | null): string {
  const full = teamCount % 2 === 0 ? teamCount - 1 : teamCount;
  const weeks = regularWeeks ?? full;
  const parts = [`${teamCount} teams, ${weeks} round-robin ${weeks === 1 ? "week" : "weeks"}, then championship day.`];
  if (weeks > full) parts.push("There are fewer teams than weeks, so some teams meet more than once.");
  if (weeks < full) parts.push("There are more teams than weeks, so not every team meets every other team.");
  if (teamCount % 2 === 1) parts.push("With an odd number of teams, one team rests each week.");
  if (teamCount % 2 === 1 && weeks % full !== 0) parts.push("Teams will not all play the same number of matches.");
  return parts.join(" ");
}

function WeekHeader({ title, date, canManage, onDate }: { title: string; date?: string | null; canManage: boolean; onDate: (d: string) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 mb-2 flex-wrap">
      <h2 className="text-lg font-bold">
        {title}
        {date && <span className="text-sm font-normal text-muted-foreground ml-2">{formatSessionDate(date)}</span>}
      </h2>
      {canManage && (
        <Input type="date" className="w-40 h-8 text-xs" value={date ?? ""} aria-label={`Date of ${title}`}
          onChange={(e) => e.target.value && onDate(e.target.value)} />
      )}
    </div>
  );
}

function TieCard({ tie, label, nameOf, canScore, canManage, run, myTeams, teams, captainOf }: {
  tie: any; label?: string; nameOf: Map<string, string>; canScore: boolean; canManage: boolean; myTeams: string[]; teams: any[]; captainOf: string[];
  run: (fn: () => Promise<unknown>, success?: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [forfeiting, setForfeiting] = useState(false);
  const forfeit: string | null = tie.forfeitBy ?? null;
  const setForfeit = (teamId: string | null) =>
    run(() => apiFetch(`/api/mlp-ties/${tie.id}/forfeit`, { method: "PUT", body: JSON.stringify({ teamId }) }), teamId ? "Forfeit recorded" : "Forfeit removed")
      .then((ok) => { if (ok) setForfeiting(false); });
  const cell = (teamId: string, games: number) => (forfeit ? (forfeit === teamId ? "F" : "W") : started ? games : "–");
  const scores = tie.scores ?? {};
  const r = tie.result;
  const started = r.played > 0;
  const a = nameOf.get(tie.teamAId) ?? "Team", b = nameOf.get(tie.teamBId) ?? "Team";
  const mine = myTeams.includes(tie.teamAId) || myTeams.includes(tie.teamBId);
  const aWon = tie.winnerId === tie.teamAId, bWon = tie.winnerId === tie.teamBId;
  const dbA = scores.db && scores.db[0] > scores.db[1] ? 1 : 0, dbB = scores.db && scores.db[1] > scores.db[0] ? 1 : 0;

  return (
    <Card className={mine ? "border-primary/40" : ""} data-testid={`mlp-tie-${tie.id}`}>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          {label && <Badge className="text-[10px]">{label}</Badge>}
          {forfeit ? <Badge variant="secondary" className="text-[10px]">Forfeit</Badge>
            : tie.winnerId ? <Badge variant="outline" className="text-[10px]">Final score</Badge>
            : started ? <Badge variant="secondary" className="text-[10px]">In progress</Badge> : null}
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 items-center">
          <span className={`${aWon ? "font-bold" : "font-medium"} truncate`}>{a}{aWon && <Star className="inline w-3.5 h-3.5 ml-1 text-primary fill-primary" />}</span>
          <span className={`text-lg tabular-nums ${aWon ? "font-black" : "font-semibold"}`}>{cell(tie.teamAId, r.gamesA + dbA)}</span>
          <span className={`${bWon ? "font-bold" : "font-medium"} truncate`}>{b}{bWon && <Star className="inline w-3.5 h-3.5 ml-1 text-primary fill-primary" />}</span>
          <span className={`text-lg tabular-nums ${bWon ? "font-black" : "font-semibold"}`}>{cell(tie.teamBId, r.gamesB + dbB)}</span>
        </div>

        {editing ? (
          <ScoreForm tie={tie} a={a} b={b}
            onCancel={() => setEditing(false)}
            onSave={async (next) => {
              if (await run(() => apiFetch(`/api/mlp-ties/${tie.id}/score`, { method: "PUT", body: JSON.stringify({ scores: next }) }), "Score saved")) setEditing(false);
            }} />
        ) : (
          <>
            {started && (
              <div className="mt-3 pt-3 border-t grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm text-muted-foreground">
                {[...GAMES, { key: "db" as GameKey, label: "Dreambreaker" }].filter((g) => scores[g.key]).map((g) => (
                  <div key={g.key} className="contents">
                    <span>{g.label}</span>
                    <span className="tabular-nums text-foreground">{scores[g.key][0]} – {scores[g.key][1]}</span>
                  </div>
                ))}
                {r.needsDreambreaker && !scores.db && <span className="col-span-2 text-amber-700">2-2: waiting for the dreambreaker score.</span>}
              </div>
            )}
            {forfeit && (
              <p className="mt-3 pt-3 border-t text-sm text-muted-foreground">
                {forfeit === tie.teamAId ? a : b} forfeited. {forfeit === tie.teamAId ? b : a} wins the match 4 games to 0, at the full score.
              </p>
            )}
            <TieLineups tie={tie} a={a} b={b} teams={teams} captainOf={captainOf} canManage={canManage} run={run} />
            {forfeiting ? (
              <div className="mt-3 pt-3 border-t space-y-2">
                <p className="text-sm">Which team forfeits? The other team wins 4 games to 0, at the full score for each game.</p>
                <div className="flex gap-2 flex-wrap">
                  <Button size="sm" variant="outline" onClick={() => setForfeit(tie.teamAId)} data-testid={`btn-mlp-forfeit-a-${tie.id}`}>{a} forfeits</Button>
                  <Button size="sm" variant="outline" onClick={() => setForfeit(tie.teamBId)} data-testid={`btn-mlp-forfeit-b-${tie.id}`}>{b} forfeits</Button>
                  <Button size="sm" variant="ghost" onClick={() => setForfeiting(false)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex gap-2 flex-wrap">
                {canScore && !forfeit && (
                  <Button size="sm" variant={tie.winnerId ? "ghost" : "default"} onClick={() => setEditing(true)} data-testid={`btn-mlp-score-${tie.id}`}>
                    {tie.winnerId ? <><Pencil className="w-3.5 h-3.5 mr-1" /> Correct the score</> : started ? "Continue the scoresheet" : "Enter scores"}
                  </Button>
                )}
                {canManage && !forfeit && !tie.winnerId && (
                  <Button size="sm" variant="ghost" onClick={() => setForfeiting(true)} data-testid={`btn-mlp-forfeit-${tie.id}`}>Record a forfeit</Button>
                )}
                {canManage && forfeit && (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => setForfeit(null)} data-testid={`btn-mlp-unforfeit-${tie.id}`}>Undo the forfeit</Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Enter scores instead</Button>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ScoreForm({ tie, a, b, onSave, onCancel }: { tie: any; a: string; b: string; onSave: (s: any) => void; onCancel: () => void }) {
  const init: Record<string, [string, string]> = {};
  for (const k of ["wd", "md", "mx1", "mx2", "db"]) {
    const g = tie.scores?.[k];
    init[k] = g ? [String(g[0]), String(g[1])] : ["", ""];
  }
  const [vals, setVals] = useState(init);
  const set = (k: string, side: 0 | 1, v: string) =>
    setVals((cur) => ({ ...cur, [k]: side === 0 ? [v.replace(/\D/g, ""), cur[k][1]] : [cur[k][0], v.replace(/\D/g, "")] }));
  const filled = (k: string) => vals[k][0] !== "" && vals[k][1] !== "";
  const half = (k: string) => (vals[k][0] !== "") !== (vals[k][1] !== "");
  const level = (k: string) => filled(k) && vals[k][0] === vals[k][1];
  const winsA = GAMES.filter((g) => filled(g.key) && Number(vals[g.key][0]) > Number(vals[g.key][1])).length;
  const winsB = GAMES.filter((g) => filled(g.key) && Number(vals[g.key][1]) > Number(vals[g.key][0])).length;
  const needsDb = winsA === 2 && winsB === 2;
  const keys = needsDb ? ["wd", "md", "mx1", "mx2", "db"] : ["wd", "md", "mx1", "mx2"];
  const problem = keys.some(half) ? "Fill in both scores of each game you enter." : keys.some(level) ? "A game cannot end level." : null;

  const submit = () => {
    const out: any = {};
    for (const k of keys) out[k] = filled(k) ? [Number(vals[k][0]), Number(vals[k][1])] : null;
    onSave(out);
  };
  const row = (k: string, label: string) => (
    <div key={k} className="grid grid-cols-[1fr_3.5rem_3.5rem] gap-2 items-center">
      <span className="text-sm">{label}</span>
      <Input inputMode="numeric" maxLength={2} className="h-10 text-center px-1" value={vals[k][0]} onChange={(e) => set(k, 0, e.target.value)} aria-label={`${label}, ${a}`} data-testid={`mlp-score-${k}-a`} />
      <Input inputMode="numeric" maxLength={2} className="h-10 text-center px-1" value={vals[k][1]} onChange={(e) => set(k, 1, e.target.value)} aria-label={`${label}, ${b}`} data-testid={`mlp-score-${k}-b`} />
    </div>
  );

  return (
    <div className="mt-3 pt-3 border-t space-y-2">
      <div className="grid grid-cols-[1fr_3.5rem_3.5rem] gap-2 text-[11px] text-muted-foreground">
        <span />
        <span className="text-center truncate" title={a}>{a}</span>
        <span className="text-center truncate" title={b}>{b}</span>
      </div>
      {GAMES.map((g) => row(g.key, g.label))}
      {needsDb && (
        <>
          <p className="text-sm font-medium text-amber-700 pt-1">It's 2-2: enter the singles dreambreaker.</p>
          {row("db", "Dreambreaker")}
        </>
      )}
      {problem && <p className="text-xs text-destructive">{problem}</p>}
      <div className="flex gap-2 pt-1">
        <Button size="sm" onClick={submit} disabled={!!problem} data-testid="btn-mlp-save-score">Save</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
      <p className="text-xs text-muted-foreground">You can save part of the scoresheet and finish it later. The saved score is final for both teams.</p>
    </div>
  );
}

type Person = { firstName: string; lastName: string; gender: string; email: string };
const blankPerson = (): Person => ({ firstName: "", lastName: "", gender: "", email: "" });
const personEmpty = (p: Person) => !p.firstName.trim() && !p.lastName.trim() && !p.email.trim() && !p.gender;
const personComplete = (p: Person, emailRequired: boolean) =>
  !!p.firstName.trim() && !!p.lastName.trim() && !!p.gender && (!emailRequired || !!p.email.trim());

function PersonRow({ value, onChange, label, emailRequired, testId, emailLocked }: {
  value: Person; onChange: (p: Person) => void; label: string; emailRequired: boolean; testId: string; emailLocked?: boolean;
}) {
  const set = (k: keyof Person) => (v: string) => onChange({ ...value, [k]: v });
  return (
    <div className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_7rem_1.4fr] gap-2" data-testid={testId}>
      <Input value={value.firstName} onChange={(e) => set("firstName")(e.target.value)} placeholder="First name" aria-label={`${label}, first name`} />
      <Input value={value.lastName} onChange={(e) => set("lastName")(e.target.value)} placeholder="Last name" aria-label={`${label}, last name`} />
      <Select value={value.gender} onValueChange={set("gender")}>
        <SelectTrigger aria-label={`${label}, gender`}><SelectValue placeholder="Gender" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="F">Woman</SelectItem>
          <SelectItem value="M">Man</SelectItem>
        </SelectContent>
      </Select>
      <Input type="email" value={value.email} disabled={emailLocked} onChange={(e) => set("email")(e.target.value)}
        placeholder={emailRequired ? "Email" : "Email (optional)"} aria-label={`${label}, email`} />
    </div>
  );
}

function TeamForm({ team, submitLabel, onSubmit, onCancel, captainLocked }: {
  team?: any; submitLabel: string; onCancel?: () => void; captainLocked?: boolean;
  onSubmit: (v: { name: string; captain: Person; players: Person[] }) => Promise<boolean>;
}) {
  const toPerson = (p: any): Person => ({ firstName: p.firstName ?? "", lastName: p.lastName ?? "", gender: p.gender ?? "", email: p.email ?? "" });
  const existing: any[] = team?.players ?? [];
  const initial = () => ({
    name: team?.name ?? "",
    captain: existing.find((p) => p.isCaptain) ? toPerson(existing.find((p) => p.isCaptain)) : blankPerson(),
    players: team?.id ? existing.filter((p) => !p.isCaptain).map(toPerson) : [blankPerson(), blankPerson(), blankPerson()],
  });
  const [f, setF] = useState(initial);
  const others = f.players.filter((p) => !personEmpty(p));
  const roster = [f.captain, ...others];
  const women = roster.filter((p) => p.gender === "F").length, men = roster.filter((p) => p.gender === "M").length;
  const rosterShort = women < 2 || men < 2
    ? `A team needs at least 2 women and 2 men. This one has ${women} ${women === 1 ? "woman" : "women"} and ${men} ${men === 1 ? "man" : "men"}.`
    : null;
  // Captains must enter a playable roster; a club admin may save an incomplete one and finish it later.
  const problem = !f.name.trim() ? "Give the team a name."
    : !personComplete(f.captain, true) ? "The captain needs a first name, last name, gender and email."
    : others.some((p) => !personComplete(p, true)) ? "Each player needs a first name, last name, gender and email."
    : captainLocked ? rosterShort
    : null;

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (problem) return;
        const ok = await onSubmit({ name: f.name, captain: f.captain, players: others });
        if (ok && !team?.id) setF(initial());
      }}
    >
      <div>
        <Label className="text-xs">Team name</Label>
        <Input className="mt-1" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. The Dinkers" data-testid="input-mlp-team-name" />
      </div>
      <div>
        <Label className="text-xs">Captain</Label>
        <div className="mt-1">
          <PersonRow value={f.captain} onChange={(captain) => setF({ ...f, captain })} label="Captain" emailRequired emailLocked={captainLocked} testId="mlp-captain-row" />
        </div>
        <p className="text-xs text-muted-foreground mt-1">
          {captainLocked ? "You are the captain: you enter the scores, logged in with this account." : "The captain enters the scores, logged in with this email."}
        </p>
      </div>
      <div>
        <Label className="text-xs">Other players</Label>
        <div className="mt-1 space-y-2">
          {f.players.map((p, i) => (
            <div key={i} className="flex gap-2 items-start">
              <div className="flex-1">
                <PersonRow value={p} label={`Player ${i + 2}`} emailRequired testId={`mlp-player-row-${i}`}
                  onChange={(next) => setF({ ...f, players: f.players.map((x, k) => (k === i ? next : x)) })} />
              </div>
              <Button type="button" size="icon" variant="ghost" aria-label={`Remove player ${i + 2}`}
                onClick={() => setF({ ...f, players: f.players.filter((_, k) => k !== i) })}>
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          ))}
        </div>
        <Button type="button" size="sm" variant="outline" className="mt-2" disabled={f.players.length >= 11}
          onClick={() => setF({ ...f, players: [...f.players, blankPerson()] })} data-testid="btn-mlp-add-player">
          Add a player
        </Button>
        <p className="text-xs text-muted-foreground mt-1">
          A player who logs in with this email sees their team and next match. Emails are only visible to club admins.
        </p>
      </div>
      {problem && <p className="text-xs text-muted-foreground">{problem}</p>}
      {!problem && rosterShort && <p className="text-xs text-amber-700">{rosterShort} You can save now and complete the roster later.</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!!problem} data-testid="btn-mlp-save-team">{submitLabel}</Button>
        {onCancel && <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}

function TeamCard({ team, canManage, locked, hasPlayoffs, run, mine, isCaptain, waitPosition }: {
  team: any; canManage: boolean; locked: boolean; hasPlayoffs: boolean; mine: boolean; isCaptain?: boolean; waitPosition?: number;
  run: (fn: () => Promise<unknown>, success?: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const waiting = waitPosition != null;
  const roster: any[] = team.players ?? [];
  const showPaid = !waiting && !team.withdrawn && team.paid !== undefined;
  const paidCount = roster.filter((p) => p.paid).length;
  const post = (path: string, success: string, body?: unknown, method = "POST") =>
    run(() => apiFetch(`/api/mlp-teams/${team.id}/${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }), success);
  return (
    <Card className={mine ? "border-primary/40" : ""} data-testid={`mlp-team-${team.id}`}>
      <CardContent className="p-4">
        {editing ? (
          <TeamForm team={team} submitLabel="Save" captainLocked={!canManage} onCancel={() => setEditing(false)}
            onSubmit={async (values) => {
              const ok = await run(() => apiFetch(`/api/mlp-teams/${team.id}`, { method: "PATCH", body: JSON.stringify(values) }), "Team saved");
              if (ok) setEditing(false);
              return ok;
            }} />
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className={`font-semibold flex items-center gap-2 flex-wrap ${team.withdrawn ? "text-muted-foreground" : ""}`}>
                  {waiting && <span className="text-muted-foreground font-normal">{waitPosition}.</span>}
                  {team.name}
                  {team.withdrawn && <Badge variant="secondary" className="text-[10px]">Withdrawn</Badge>}
                  {showPaid && team.paid && <Badge variant="outline" className="text-[10px] border-green-600 text-green-700">All paid</Badge>}
                  {showPaid && !team.paid && <Badge variant="outline" className="text-[10px] border-amber-600 text-amber-700">{paidCount} of {roster.length} paid</Badge>}
                </p>
                <ul className="mt-1 space-y-0.5">
                  {(team.players ?? []).map((p: any, i: number) => (
                    <li key={i} className="text-sm flex items-center gap-2 flex-wrap">
                      <span>{p.firstName} {p.lastName}</span>
                      <span className="text-xs text-muted-foreground">{p.gender === "M" ? "Man" : "Woman"}</span>
                      {p.isCaptain && <Badge variant="outline" className="text-[10px]">Captain</Badge>}
                      {canManage && p.email && <span className="text-xs text-muted-foreground">{p.email}</span>}
                      {showPaid && canManage && p.email && (
                        <button type="button"
                          className={`text-[11px] rounded-full border px-2 py-0.5 ${p.paid ? "border-green-600 text-green-700" : "border-amber-600 text-amber-700"} hover:bg-muted`}
                          aria-label={`${p.firstName} ${p.lastName}: ${p.paid ? "paid, click to mark as not paid" : "not paid, click to mark as paid"}`}
                          onClick={() => post("paid", p.paid ? `${p.firstName} marked as not paid` : `${p.firstName} marked as paid`, { paid: !p.paid, email: p.email }, "PUT")}>
                          {p.paid ? "✓ Paid" : "Mark paid"}
                        </button>
                      )}
                      {showPaid && !canManage && <span className={`text-[11px] ${p.paid ? "text-green-700" : "text-amber-700"}`}>{p.paid ? "Paid" : "Not paid yet"}</span>}
                    </li>
                  ))}
                </ul>
                {canManage && !team.captainEmail && <p className="text-xs text-amber-700 mt-1">Add the captain's details so they can enter scores.</p>}
                {team.rosterProblem && !team.withdrawn && <p className="text-xs text-amber-700 mt-1">{team.rosterProblem}</p>}
              </div>
              {(canManage || (isCaptain && !locked)) && (
                <div className="flex gap-1 shrink-0">
                  <Button size="icon" variant="ghost" aria-label={`Edit ${team.name}`} onClick={() => setEditing(true)}><Pencil className="w-4 h-4" /></Button>
                  {!locked && (
                    <Button size="icon" variant="ghost" className="text-destructive hover:text-destructive" aria-label={`Remove ${team.name}`}
                      onClick={() => {
                        const q = waiting ? `Take ${team.name} off the waiting list?` : canManage ? `Remove ${team.name}?` : `Withdraw ${team.name} from this league?`;
                        if (window.confirm(q)) run(() => apiFetch(`/api/mlp-teams/${team.id}`, { method: "DELETE" }), "Team removed");
                      }}>
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              )}
            </div>
            {canManage && !waiting && (
              <div className="mt-3 pt-3 border-t flex gap-2 flex-wrap">
                {!team.withdrawn && (
                  <Button size="sm" variant="outline" onClick={() => post("paid", team.paid ? "All players marked as not paid" : "All players marked as paid", { paid: !team.paid }, "PUT")} data-testid={`btn-mlp-paid-${team.id}`}>
                    {team.paid ? "Mark all as not paid" : "Mark all as paid"}
                  </Button>
                )}
                {locked && !team.withdrawn && (
                  <Confirm
                    trigger={<Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" data-testid={`btn-mlp-withdraw-${team.id}`}>Withdraw team</Button>}
                    title={`Withdraw ${team.name}?`}
                    text="The team leaves the league. Its results so far stay in the standings. Every match it still had to play becomes a forfeit: the other team wins 4 games to 0, at the full score. The team is left out of championship day."
                    action="Withdraw team"
                    onConfirm={() => post("withdraw", "Team withdrawn")}
                  />
                )}
                {team.withdrawn && !hasPlayoffs && (
                  <Button size="sm" variant="outline" onClick={() => post("reinstate", "Team is back in the league")} data-testid={`btn-mlp-reinstate-${team.id}`}>Bring the team back</Button>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Confirm({ trigger, title, text, action, onConfirm }: { trigger: React.ReactNode; title: string; text: string; action: string; onConfirm: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function SettingsPanel({ event, club, hasSchedule, hasPlayoffs, run }: {
  event: any; club: any; hasSchedule: boolean; hasPlayoffs: boolean;
  run: (fn: () => Promise<unknown>, success?: string) => Promise<boolean>;
}) {
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const [f, setF] = useState({
    name: event.name, description: event.description ?? "", location: event.location ?? "", startTime: event.startTime ?? "",
    gamePoints: String(event.gamePoints), firstDate: event.firstDate ?? "",
    regularWeeks: event.regularWeeks ? String(event.regularWeeks) : "", maxTeams: event.maxTeams ? String(event.maxTeams) : "",
  });
  const [skipDates, setSkipDates] = useState<string[]>(event.skipDates ?? []);
  const skipChanged = JSON.stringify(skipDates) !== JSON.stringify(event.skipDates ?? []);
  const set = (k: keyof typeof f) => (v: string) => setF((cur) => ({ ...cur, [k]: v }));
  const patch = (body: any, msg: string) => run(() => apiFetch(`/api/mlp-events/${event.id}`, { method: "PATCH", body: JSON.stringify(body) }), msg);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">League details</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div>
            <Label className="text-xs">Name</Label>
            <Input className="mt-1" value={f.name} onChange={(e) => set("name")(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">Description (optional)</Label>
            <Textarea className="mt-1" rows={2} value={f.description} onChange={(e) => set("description")(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">Games to (rally scoring)</Label>
              <Select value={f.gamePoints} onValueChange={set("gamePoints")}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="15">15</SelectItem><SelectItem value="21">21</SelectItem></SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">First week</Label>
              <Input type="date" className="mt-1" value={f.firstDate} disabled={hasSchedule} onChange={(e) => set("firstDate")(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Round-robin weeks</Label>
              <Input type="number" min="1" max="30" className="mt-1" value={f.regularWeeks} disabled={hasSchedule} onChange={(e) => set("regularWeeks")(e.target.value)} placeholder="Each pair once" />
            </div>
            <div>
              <Label className="text-xs">Maximum teams</Label>
              <Input type="number" min="2" max="64" className="mt-1" value={f.maxTeams} onChange={(e) => set("maxTeams")(e.target.value)} placeholder="No limit" />
            </div>
            <div>
              <Label className="text-xs">Start time</Label>
              <Input className="mt-1" value={f.startTime} onChange={(e) => set("startTime")(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Location</Label>
              <Input className="mt-1" value={f.location} onChange={(e) => set("location")(e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Championship day comes one week after the last round-robin week.
            {hasSchedule && " To change the number of weeks, reset the schedule first. Change a week's date directly on the Schedule tab."}
          </p>
          <SkipDatesInput value={skipDates} onChange={setSkipDates} />
          {hasSchedule && skipChanged && (
            <p className="text-xs text-amber-700">Saving will recalculate the date of every week and of championship day from the first week. Dates you moved by hand are replaced.</p>
          )}
          <Button size="sm" disabled={!f.name.trim()} onClick={() => patch({ ...f, gamePoints: Number(f.gamePoints), skipDates }, "Saved")}>Save</Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <p className="font-medium text-sm">{event.isActive ? "Visible to players" : "Hidden from players"}</p>
              <p className="text-xs text-muted-foreground">A hidden league is only visible to club admins.</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => patch({ isActive: !event.isActive }, event.isActive ? "League hidden" : "League visible")}>
              {event.isActive ? "Hide" : "Show"}
            </Button>
          </div>
          <div className="flex items-center justify-between gap-3 flex-wrap border-t pt-3">
            <div>
              <p className="font-medium text-sm">{event.signupOpen ? "Team sign-up is open" : "Team sign-up is closed"}</p>
              <p className="text-xs text-muted-foreground">
                {hasSchedule
                  ? "The schedule is made, so no team can sign up any more."
                  : event.signupOpen
                    ? "Captains can sign up their team on the league page until it is full. You can still add teams yourself."
                    : "Only club admins add teams. Open it to let captains sign up their team on the league page."}
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => patch({ signupOpen: !event.signupOpen }, event.signupOpen ? "Sign-up closed" : "Sign-up open")} data-testid="btn-mlp-toggle-signup">
              {event.signupOpen ? "Close sign-up" : "Open sign-up"}
            </Button>
          </div>
          {hasPlayoffs && (
            <div className="flex items-center justify-between gap-3 flex-wrap border-t pt-3">
              <div>
                <p className="font-medium text-sm">Reset championship day</p>
                <p className="text-xs text-muted-foreground">Removes the championship matches and their scores. The round-robin weeks stay.</p>
              </div>
              <Confirm title="Reset championship day?" text="Every championship day match will be deleted with its score." action="Reset"
                onConfirm={() => run(() => apiFetch(`/api/mlp-events/${event.id}/playoffs`, { method: "DELETE" }), "Championship day reset")}
                trigger={<Button size="sm" variant="outline">Reset</Button>} />
            </div>
          )}
          {hasSchedule && (
            <div className="flex items-center justify-between gap-3 flex-wrap border-t pt-3">
              <div>
                <p className="font-medium text-sm">Reset the schedule</p>
                <p className="text-xs text-muted-foreground">Deletes every match and score so you can change the teams and start again.</p>
              </div>
              <Confirm title="Reset the whole schedule?" text="Every match and every score in this league will be deleted. Teams are kept. This cannot be undone." action="Delete all matches"
                onConfirm={() => run(() => apiFetch(`/api/mlp-events/${event.id}/schedule`, { method: "DELETE" }), "Schedule reset")}
                trigger={<Button size="sm" variant="outline" className="text-destructive">Reset schedule</Button>} />
            </div>
          )}
          <div className="flex items-center justify-between gap-3 flex-wrap border-t pt-3">
            <div>
              <p className="font-medium text-sm">Delete this league</p>
              <p className="text-xs text-muted-foreground">Removes the league with its teams, matches and scores.</p>
            </div>
            <Confirm title="Delete this league?" text="The league, its teams, matches and scores will be deleted. This cannot be undone." action="Delete league"
              onConfirm={async () => {
                if (await run(() => apiFetch(`/api/mlp-events/${event.id}`, { method: "DELETE" }), "League deleted")) { await qc.invalidateQueries({ queryKey: ["mlp-events"] }); setLocation(club ? `/clubs/${club.slug}/manage?tab=mlp` : "/clubs"); }
              }}
              trigger={<Button size="sm" variant="destructive">Delete</Button>} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
