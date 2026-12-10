import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useGetCurrentPlayer, useGetMyActiveChallenge } from "@workspace/api-client-react";
import { MainLayout } from "@/components/layout/main-layout";
import { ProtectedRoute } from "@/components/layout/protected-route";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api-base";
import { formatSessionDate } from "@/lib/session-ladder-labels";
import { ArrowRight, CalendarDays, Clock, MapPin, Search } from "lucide-react";

export default function MyEvents() {
  return (
    <ProtectedRoute>
      <MyEventsContent />
    </ProtectedRoute>
  );
}

const CHALLENGE_STATUS: Record<string, string> = {
  pending: "Waiting for an answer",
  accepted: "Accepted",
  scheduling: "Picking a time",
  scheduled: "Match scheduled",
};

function EventCard({ kind, name, club, children, actions, highlight }: {
  kind: string; name: string; club?: { name: string; slug: string } | null;
  children: React.ReactNode; actions: React.ReactNode; highlight?: boolean;
}) {
  return (
    <Card className={highlight ? "border-primary" : "border-primary/20"}>
      <CardContent className="p-5">
        <div className="flex items-center gap-2 flex-wrap">
          <Badge className="text-[10px]">{kind}</Badge>
          {club && <Link href={`/clubs/${club.slug}`} className="text-xs text-muted-foreground hover:text-primary">{club.name}</Link>}
        </div>
        <h2 className="text-lg font-bold mt-1.5">{name}</h2>
        <div className="mt-2 space-y-1.5 text-sm">{children}</div>
        <div className="mt-4 flex gap-2 flex-wrap">{actions}</div>
      </CardContent>
    </Card>
  );
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <p><span className="text-muted-foreground">{label}: </span><span className="font-medium">{children}</span></p>
);

function MyEventsContent() {
  const { data: player } = useGetCurrentPlayer();
  const { data, isLoading } = useQuery<any>({
    queryKey: ["my-events"],
    queryFn: () => apiFetch("/api/my-events"),
    refetchInterval: 30_000,
  });
  const { data: activeChallengeRaw } = useGetMyActiveChallenge();
  const activeChallenge = activeChallengeRaw as any;

  const challenge: any[] = data?.challenge ?? [];
  const weekly: any[] = data?.weekly ?? [];
  const mlp: any[] = data?.mlp ?? [];
  const total = challenge.length + weekly.length + mlp.length;

  return (
    <MainLayout>
      <div className="max-w-3xl mx-auto py-8 px-4">
        <div className="mb-6">
          <h1 className="text-3xl font-black">My Events</h1>
          <p className="text-muted-foreground mt-1">
            {player?.fullName ? `Hi ${player.fullName.split(" ")[0]}. ` : ""}Everything you're playing in, in one place.
          </p>
        </div>

        {isLoading ? (
          <div className="space-y-4"><Skeleton className="h-40 w-full" /><Skeleton className="h-40 w-full" /></div>
        ) : total === 0 ? (
          <Card>
            <CardContent className="p-10 text-center">
              <Search className="w-8 h-8 text-primary mx-auto mb-3" />
              <p className="font-semibold">You're not in any event yet.</p>
              <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
                Find your club and sign up for one of its ladders or leagues. If your club added you to a team, make sure your account uses the same email they have for you.
              </p>
              <Button asChild className="mt-5" data-testid="btn-my-events-find-club"><Link href="/clubs">Find your club</Link></Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {weekly.map((w) => (
              <EventCard key={`w-${w.id}`} kind="Weekly ladder" name={w.name} club={w.club} highlight={!!w.live}
                actions={<Button asChild size="sm"><Link href={`/weekly/${w.id}`}>{w.live ? "Courts & scores" : "Open"} <ArrowRight className="w-3.5 h-3.5 ml-1" /></Link></Button>}>
                {w.waitlisted ? (
                  <p className="text-amber-700">You are on the waiting list. You move in automatically, and get an email, when a spot opens.</p>
                ) : w.live ? (
                  <div className="rounded-lg bg-primary text-primary-foreground px-4 py-3">
                    <p className="text-xs uppercase tracking-wide opacity-80">Live now{w.live.roundNumber ? ` · Round ${w.live.roundNumber}` : ""}</p>
                    <p className="text-lg font-bold">
                      {w.live.court ? `You're on Court ${w.live.court}` : w.live.sittingOut ? "You sit out this round" : "Waiting for the first round"}
                    </p>
                  </div>
                ) : w.nextDate ? (
                  <Fact label="Next session"><CalendarDays className="inline w-3.5 h-3.5 mr-1" />{formatSessionDate(w.nextDate)}{w.startTime ? `, ${w.startTime}` : ""}</Fact>
                ) : (
                  <p className="text-muted-foreground">All sessions are finished.</p>
                )}
                {w.partnerMode === "fixed" && <Fact label="Your pair">{w.entryName}</Fact>}
                {w.location && <p className="text-muted-foreground"><MapPin className="inline w-3.5 h-3.5 mr-1" />{w.location}</p>}
                {w.sessionCount > 1 && <p className="text-muted-foreground">{w.sessionsDone} of {w.sessionCount} sessions played</p>}
              </EventCard>
            ))}

            {mlp.map((m) => (
              <EventCard key={`m-${m.id}-${m.teamName}`} kind="MLP league" name={m.name} club={m.club}
                actions={<Button asChild size="sm"><Link href={`/mlp/${m.id}`}>{m.isCaptain ? "Schedule & enter scores" : "Schedule & standings"} <ArrowRight className="w-3.5 h-3.5 ml-1" /></Link></Button>}>
                <Fact label="Your team">{m.teamName}{m.isCaptain ? " (you are captain)" : ""}</Fact>
                {m.next ? (
                  <Fact label={m.next.stage === "regular" ? `Next match, week ${m.next.week}` : "Championship day"}>
                    vs {m.next.opponent ?? "to be decided"}
                    {m.next.date ? ` · ${formatSessionDate(m.next.date)}` : ""}{m.startTime ? `, ${m.startTime}` : ""}
                  </Fact>
                ) : (
                  <p className="text-muted-foreground">{m.waitlisted ? "Your team is on the waiting list." : m.withdrawn ? "Your team has withdrawn from this league." : m.scheduled ? "No match left to play." : "The schedule is not out yet."}</p>
                )}
                {(m.won + m.lost) > 0 && <Fact label="Record">{m.won} won, {m.lost} lost</Fact>}
                {m.location && <p className="text-muted-foreground"><MapPin className="inline w-3.5 h-3.5 mr-1" />{m.location}</p>}
              </EventCard>
            ))}

            {challenge.map((c) => {
              const mine = activeChallenge?.seasonId === c.seasonId ? activeChallenge : null;
              const needsPayment = c.paymentStatus === "unpaid" || c.paymentStatus === "partial";
              return (
                <EventCard key={`c-${c.teamId}`} kind="Challenge ladder" name={c.name} club={c.club}
                  actions={<>
                    {needsPayment && <Button asChild size="sm"><Link href={`/pay/${c.teamId}`}>Pay entry fee</Link></Button>}
                    {mine
                      ? <Button asChild size="sm"><Link href={`/challenges/${mine.id}`}>Open my challenge</Link></Button>
                      : <Button asChild size="sm" variant={needsPayment ? "outline" : "default"}><Link href="/challenge">Challenge a team</Link></Button>}
                    <Button asChild size="sm" variant="outline"><Link href={`/leaderboard?ladder=${c.ladderId}`}>Standings</Link></Button>
                    <Button asChild size="sm" variant="outline"><Link href={`/team?ladder=${c.ladderId}`}>My team</Link></Button>
                    <Button asChild size="sm" variant="ghost"><Link href="/dashboard">Match history</Link></Button>
                  </>}>
                  <Fact label="Your team">{c.teamName}{c.partnerName ? ` (with ${c.partnerName})` : ""}</Fact>
                  {c.position
                    ? <Fact label="Rank">{c.position} of {c.teamCount} · {c.wins} won, {c.losses} lost</Fact>
                    : <p className="text-muted-foreground">Not ranked yet{c.teamStatus !== "active" ? ": your team is not active yet" : ""}.</p>}
                  {mine && <Fact label="Active challenge"><Clock className="inline w-3.5 h-3.5 mr-1" />{CHALLENGE_STATUS[mine.status] ?? mine.status}</Fact>}
                  {needsPayment && <p className="text-amber-700">Entry fee not fully paid yet.</p>}
                </EventCard>
              );
            })}

            <p className="text-sm text-muted-foreground text-center pt-2">
              Looking for something else to play? <Link href="/clubs" className="text-primary font-medium hover:underline">Browse clubs</Link>.
            </p>
          </div>
        )}
      </div>
    </MainLayout>
  );
}
