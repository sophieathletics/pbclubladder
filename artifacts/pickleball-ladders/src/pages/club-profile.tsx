import { API_BASE, TOKEN_KEY } from "@/lib/api-base";
import { useParams, Link } from "wouter";
import { MainLayout } from "@/components/layout/main-layout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Trophy, Users, MapPin, Calendar, DollarSign, ArrowRight, Check } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { useGetCurrentPlayer } from "@workspace/api-client-react";
import { PARTNER_LABEL, COURT_LABEL, formatSessionDate } from "@/lib/session-ladder-labels";
import { useToast } from "@/hooks/use-toast";

function useClubProfile(slug: string) {
  return useQuery<any>({
    queryKey: ["club", slug],
    queryFn: async () => {
      const r = await fetch(API_BASE + `/api/clubs/${slug}`);
      if (!r.ok) throw new Error("Club not found");
      return r.json();
    },
    enabled: !!slug,
  });
}

function useMyClubs() {
  return useQuery<any[]>({
    queryKey: ["my-clubs"],
    queryFn: async () => {
      const token = localStorage.getItem(TOKEN_KEY);
      if (!token) return [];
      const r = await fetch(API_BASE + "/api/my-clubs", { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) return [];
      return r.json();
    },
  });
}

function formatDateRange(start?: string, end?: string) {
  if (!start || !end) return "—";
  const fmt = (d: string) => new Date(d + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return `${fmt(start)} – ${fmt(end)}`;
}

export default function ClubProfile() {
  const { slug } = useParams<{ slug: string }>();
  const { token: player } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: club, isLoading, error } = useClubProfile(slug);
  const { data: myClubs } = useMyClubs();
  const { data: weeklyLadders } = useQuery<any[]>({
    queryKey: ["session-ladders", slug, "public"],
    queryFn: async () => {
      const r = await fetch(API_BASE + `/api/session-ladders?club=${encodeURIComponent(slug)}`);
      return r.ok ? r.json() : [];
    },
    enabled: !!slug,
  });
  const visibleWeekly = (weeklyLadders ?? []).filter((l: any) => l.isActive);

  const { data: mlpEvents } = useQuery<any[]>({
    queryKey: ["mlp-events", slug, "public"],
    queryFn: async () => {
      const r = await fetch(API_BASE + `/api/mlp-events?club=${encodeURIComponent(slug)}`);
      return r.ok ? r.json() : [];
    },
    enabled: !!slug,
  });
  const visibleMlp = (mlpEvents ?? []).filter((e: any) => e.isActive);

  const { data: me } = useGetCurrentPlayer({ query: { enabled: !!player, retry: false } });
  const canManage = (me as any)?.role === "admin" || myClubs?.some((m: any) => m.club?.slug === slug && m.role === "admin");

  const isMember = myClubs?.some((m: any) => m.club?.slug === slug || m.club?.id === club?.id);

  const join = useMutation({
    mutationFn: async () => {
      const token = localStorage.getItem(TOKEN_KEY);
      const r = await fetch(API_BASE + `/api/clubs/${slug}/join`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) { const d = await r.json(); throw new Error(d.error); }
      return r.json();
    },
    onSuccess: () => {
      toast({ title: "Joined!", description: `You're now a member of ${club?.name}.` });
      qc.invalidateQueries({ queryKey: ["my-clubs"] });
      qc.invalidateQueries({ queryKey: ["club", slug] });
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <MainLayout>
        <div className="max-w-3xl mx-auto py-8 px-4 space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </MainLayout>
    );
  }

  if (error || !club) {
    return (
      <MainLayout>
        <div className="max-w-3xl mx-auto py-16 px-4 text-center">
          <p className="text-muted-foreground">Club not found.</p>
          <Button asChild className="mt-4" variant="outline"><Link href="/clubs">Browse Clubs</Link></Button>
        </div>
      </MainLayout>
    );
  }

  const catLabel: Record<string, string> = { men: "Men's", women: "Women's", mixed: "Mixed", coed: "Co-ed" };

  return (
    <MainLayout>
      <div className="max-w-3xl mx-auto py-8 px-4">
        {/* Club header */}
        <div className="flex items-start gap-4 mb-8">
          {club.logoUrl ? (
            <img src={club.logoUrl} alt={club.name} className="w-24 h-24 rounded-xl object-contain bg-white border shrink-0" />
          ) : (
            <div className="w-16 h-16 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
              <Trophy className="w-8 h-8 text-primary" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <h1 className="text-2xl sm:text-3xl font-black">{club.name}</h1>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-sm text-muted-foreground">
              {(club.city || club.state) && (
                <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />
                  {club.address ? (
                    <a className="hover:text-primary underline-offset-2 hover:underline" target="_blank" rel="noreferrer"
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([club.address, club.city, club.state, club.zip].filter(Boolean).join(", "))}`}>
                      {[club.address, [club.city, club.state].filter(Boolean).join(", "), club.zip].filter(Boolean).join(", ")}
                    </a>
                  ) : [club.city, club.state].filter(Boolean).join(", ")}
                </span>
              )}
              {(club.memberCount ?? 0) >= 10 && (
                <span className="flex items-center gap-1"><Users className="w-3.5 h-3.5" />{club.memberCount} members</span>
              )}
            </div>
            {club.description && <p className="text-sm text-muted-foreground mt-2">{club.description}</p>}
          </div>
          <div className="shrink-0 flex flex-col gap-2 items-stretch">
            {canManage && (
              <Button asChild variant="outline" data-testid="btn-manage-club">
                <Link href={`/clubs/${slug}/manage`}>Manage club</Link>
              </Button>
            )}
            {isMember ? (
              <Button variant="secondary" disabled className="cursor-default">
                <Check className="w-4 h-4 mr-1" /> Member
              </Button>
            ) : player ? (
              <Button onClick={() => join.mutate()} disabled={join.isPending}>
                {join.isPending ? "Joining..." : "Join Club"}
              </Button>
            ) : (
              <Button asChild>
                <Link href="/register">Join Club</Link>
              </Button>
            )}
          </div>
        </div>

        <h2 className="text-lg font-bold mb-3">Events</h2>
        {visibleWeekly.length === 0 && visibleMlp.length === 0 && (club.ladders?.length ?? 0) === 0 && (
          <Card>
            <CardContent className="p-8 text-center text-muted-foreground">
              No events open right now. Check back soon.
            </CardContent>
          </Card>
        )}
        {visibleMlp.length > 0 && (
          <div className="space-y-3 mb-3">
            {visibleMlp.map((e: any) => (
              <Card key={e.id} className="hover:border-primary/40 transition-colors">
                <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold">{e.name}</h3>
                      <Badge className="text-[10px]">MLP league</Badge>
                      <Badge variant="outline" className="text-[10px]">Games to {e.gamePoints}</Badge>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {e.maxTeams ? `${e.teamCount} of ${e.maxTeams} teams` : `${e.teamCount} ${e.teamCount === 1 ? "team" : "teams"}`}
                        {e.maxTeams && e.teamCount >= e.maxTeams ? " (full)" : ""}
                      </span>
                      {e.firstDate && (
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5" />
                          {(e.weekCount || e.regularWeeks) ? `${(e.weekCount || e.regularWeeks) + 1} weeks from ` : "Starts "}{formatSessionDate(e.firstDate)}
                          {e.startTime ? `, ${e.startTime}` : ""}
                        </span>
                      )}
                    </div>
                  </div>
                  {e.signupOpen && e.weekCount === 0 ? (
                    <Button asChild size="sm" className="shrink-0" data-testid={`btn-event-mlp-${e.id}`}>
                      <Link href={`/mlp/${e.id}`}>{e.maxTeams && e.teamCount >= e.maxTeams ? "Join the waiting list" : "Sign up a team"} <ArrowRight className="w-3.5 h-3.5 ml-1" /></Link>
                    </Button>
                  ) : (
                    <Button asChild variant="outline" size="sm" className="shrink-0" data-testid={`btn-event-mlp-${e.id}`}>
                      <Link href={`/mlp/${e.id}`}>{e.weekCount > 0 ? "Schedule & scores" : "View"} <ArrowRight className="w-3.5 h-3.5 ml-1" /></Link>
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {visibleWeekly.length > 0 && (
          <>
            <div className="space-y-3 mb-3">
              {visibleWeekly.map((l: any) => (
                <Card key={l.id} className="hover:border-primary/40 transition-colors">
                  <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-semibold">{l.name}</h3>
                        <Badge className="text-[10px]">Weekly ladder</Badge>
                        <Badge variant="outline" className="text-[10px]">{PARTNER_LABEL[l.partnerMode]}</Badge>
                        <Badge variant="outline" className="text-[10px]">{COURT_LABEL[l.courtMode]}</Badge>
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1"><Users className="w-3.5 h-3.5" />{l.maxPlayers ? `${l.entryCount} of ${l.maxPlayers}` : l.entryCount} {l.partnerMode === "fixed" ? "pairs" : "players"}{l.full ? " · Full" : ""}</span>
                        {l.sessions.length > 0 && (
                          <span className="flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5" />
                            {l.sessions.length === 1 ? formatSessionDate(l.sessions[0].date) : `${l.sessions.length} sessions from ${formatSessionDate(l.sessions[0].date)}`}
                            {l.startTime ? `, ${l.startTime}` : ""}
                          </span>
                        )}
                      </div>
                    </div>
                    <Button asChild variant={l.signupOpen ? "default" : "outline"} size="sm" className="shrink-0" data-testid={`btn-event-weekly-${l.id}`}>
                      <Link href={`/weekly/${l.id}`}>
                        {l.signupOpen ? (l.full ? "Join the waiting list" : "Sign up") : "View"} <ArrowRight className="w-3.5 h-3.5 ml-1" />
                      </Link>
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          </>
        )}

        {(club.ladders?.length ?? 0) > 0 && (
          <div className="space-y-3">
            {club.ladders?.map((ladder: any) => (
              <Card key={ladder.id} className="hover:border-primary/40 transition-colors">
                <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold">{ladder.name}</h3>
                      <Badge className="text-[10px]">Challenge ladder</Badge>
                      <Badge variant="outline" className="text-[10px]">{catLabel[ladder.category ?? "coed"]}</Badge>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1"><Users className="w-3.5 h-3.5" />{ladder.teamCount ?? 0} teams</span>
                      {ladder.activeSeason && (
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5" />
                          {formatDateRange(ladder.activeSeason.startDate, ladder.activeSeason.endDate)}
                        </span>
                      )}
                      {ladder.entryFeeCents != null && (
                        <span className="flex items-center gap-1 font-medium text-foreground">
                          <DollarSign className="w-3.5 h-3.5" />{(ladder.entryFeeCents / 100).toFixed(2)} entry
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/leaderboard?ladder=${ladder.id}`}>Standings</Link>
                    </Button>
                    <Button asChild size="sm" data-testid={`btn-event-ladder-${ladder.id}`}>
                      <Link href={player ? `/team?ladder=${ladder.id}` : "/register"}>
                        Sign up <ArrowRight className="w-3.5 h-3.5 ml-1" />
                      </Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </MainLayout>
  );
}
