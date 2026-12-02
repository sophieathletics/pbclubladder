import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MainLayout } from "@/components/layout/main-layout";
import { Trophy, ArrowRight, Activity, Users, MapPin, Tag, DollarSign, Check } from "lucide-react";
import { useGetLadder, useGetCurrentPlayer, useListLadders, useGetMyTeams } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { STATE_NAME } from "@/lib/us-states";
import { useQuery } from "@tanstack/react-query";
import { API_BASE } from "@/lib/api-base";

function isLadderEligible(sex: string | null | undefined, category: string | null | undefined): boolean {
  const cat = category ?? "coed";
  if (!sex) return true;
  if (cat === "men") return sex === "male";
  if (cat === "women") return sex === "female";
  if (cat === "mixed") return sex === "male" || sex === "female";
  return true;
}

function parseLocalDate(d: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const [y, m, day] = d.split("-").map(Number);
    return new Date(y, m - 1, day);
  }
  return new Date(d);
}

function isSignupOpen(season: { endDate?: string | null; signupDeadline?: string | null } | null | undefined): boolean {
  if (!season) return false;
  // Use explicit signup deadline if set, otherwise fall back to end date
  const cutoffStr = season.signupDeadline || season.endDate;
  if (!cutoffStr) return false;
  const cutoff = parseLocalDate(cutoffStr);
  if (isNaN(cutoff.getTime())) return false;
  return Date.now() <= cutoff.getTime();
}

export default function Home() {
  const { data: currentPlayer } = useGetCurrentPlayer();
  const { data: laddersData, isLoading: isLoadingLadders } = useListLadders();
  const { data: myTeamsData } = useGetMyTeams();
  const { data: clubs } = useQuery<any[]>({
    queryKey: ["clubs"],
    queryFn: async () => {
      const r = await fetch(API_BASE + "/api/clubs");
      if (!r.ok) throw new Error("Failed to fetch clubs");
      return r.json();
    },
  });
  const playerSex = (currentPlayer as any)?.sex as string | undefined;
  const myLadderIds = useMemo(
    () => new Set(((myTeamsData as any[]) ?? []).map((t: any) => t.season?.ladderId).filter(Boolean)),
    [myTeamsData]
  );

  // Pick default standings ladder — prefer the one with an active season, then first
  const activeWithSeason = useMemo(() => {
    const list = ((laddersData as any[]) ?? []).filter(l => l.isActive && l.activeSeason);
    return list[0] ?? ((laddersData as any[]) ?? [])[0];
  }, [laddersData]);

  const [standingsLadderId, setStandingsLadderId] = useState<string | undefined>(undefined);
  const resolvedLadderId = standingsLadderId ?? activeWithSeason?.id;

  const { data: ladderResponse, isLoading: isLoadingStandings } = useGetLadder(
    { ladder_id: resolvedLadderId },
    { query: { enabled: !!resolvedLadderId } }
  );

  const [filterState, setFilterState] = useState<string>("all");
  const [filterCity, setFilterCity] = useState<string>("all");
  const ladders = useMemo(() => {
    const list = ((laddersData as any[]) ?? []).filter(l => {
      if (!l.isActive) return false;
      if (filterState !== "all" && l.state !== filterState) return false;
      if (filterCity !== "all" && l.city !== filterCity) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const aElig = isLadderEligible(playerSex, a.category) ? 0 : 1;
      const bElig = isLadderEligible(playerSex, b.category) ? 0 : 1;
      if (aElig !== bElig) return aElig - bElig;
      const aIn = myLadderIds.has(a.id) ? 1 : 0;
      const bIn = myLadderIds.has(b.id) ? 1 : 0;
      return aIn - bIn;
    });
  }, [laddersData, playerSex, myLadderIds, filterState, filterCity]);
  const joinHref = currentPlayer ? "/ladders" : "/register";
  const hasStandings = !!ladderResponse?.standings?.length;
  const isLoading = isLoadingStandings || (!hasStandings && isLoadingLadders);

  const allActiveLadders = useMemo(
    () => ((laddersData as any[]) ?? []).filter(l => l.isActive && l.activeSeason && isSignupOpen(l.activeSeason)),
    [laddersData]
  );
  const availableStates = useMemo(() => {
    const s = new Set<string>();
    allActiveLadders.forEach(l => { if (l.state) s.add(l.state); });
    return Array.from(s).sort();
  }, [allActiveLadders]);
  const availableCities = useMemo(() => {
    const s = new Set<string>();
    allActiveLadders.forEach(l => {
      if (!l.city) return;
      if (filterState !== "all" && l.state !== filterState) return;
      s.add(l.city);
    });
    return Array.from(s).sort();
  }, [allActiveLadders, filterState]);

  const hasFilters = filterState !== "all" || filterCity !== "all";
  const showOpenLadders = !isLoadingLadders && (ladders.length > 0 || hasFilters) && (!currentPlayer || !hasStandings || hasFilters);

  return (
    <MainLayout>
      <div className="flex flex-col gap-12 pb-12">
        {/* Hero Section */}
        <section className="text-center py-16 md:py-24 px-4 flex flex-col items-center justify-center relative overflow-hidden rounded-3xl bg-gradient-to-b from-primary/10 to-transparent border border-primary/10">
          <div className="absolute top-0 w-full h-1 bg-gradient-to-r from-transparent via-primary to-transparent" />
          <Badge className="mb-6 px-3 py-1 bg-primary/20 text-primary hover:bg-primary/30 border-none">
            Competitive Ladder Season Active
          </Badge>
          <h1 className="text-4xl md:text-6xl font-black tracking-tight text-foreground max-w-3xl mb-6">
            <span className="text-primary">Pickleball Club Ladder</span>
          </h1>
          <p className="text-lg md:text-xl text-muted-foreground max-w-2xl mb-10">
            Challenge teams, record scores, and climb the ranks.
          </p>
          <div className="flex flex-col sm:flex-row gap-4">
            <Button size="lg" asChild className="font-semibold px-8" data-testid="hero-btn-join">
              <Link href={joinHref}>Join a Ladder</Link>
            </Button>
            <Button size="lg" variant="outline" asChild className="font-semibold px-8" data-testid="hero-btn-leaderboard">
              <Link href="/leaderboard">View Leaderboard</Link>
            </Button>
            <Button size="lg" variant="outline" asChild className="font-semibold px-8" data-testid="hero-btn-clubs">
              <Link href="/clubs">Find a Club</Link>
            </Button>
          </div>
        </section>

        {/* Standings or Open Ladders panel — on top */}
        <section className="max-w-3xl mx-auto w-full">
            <div className="flex items-center justify-between mb-4 px-2 sm:px-4">
              <h2 className="text-2xl font-bold flex items-center gap-2">
                <Trophy className="w-6 h-6 text-primary" />
                {isLoading ? "Top 10 Standings" : hasStandings ? "Top 10 Standings" : "Open Ladders"}
              </h2>
              <Button variant="ghost" size="sm" className="group" asChild data-testid="btn-view-all-ladder">
                <Link href={hasStandings ? `/leaderboard${resolvedLadderId ? `?ladder=${resolvedLadderId}` : ""}` : "/ladders"} className="flex items-center gap-2">
                  {hasStandings ? "Full Ladder" : "Browse all"}
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </Link>
              </Button>
            </div>

            {/* Ladder selector — only shown when there are standings */}
            {hasStandings && (laddersData as any[])?.filter(l => l.isActive && l.activeSeason).length > 1 && (
              <div className="mb-4 px-2 sm:px-4">
                <Select value={resolvedLadderId} onValueChange={setStandingsLadderId}>
                  <SelectTrigger className="w-full sm:w-64">
                    <SelectValue placeholder="Select ladder" />
                  </SelectTrigger>
                  <SelectContent>
                    {((laddersData as any[]) ?? []).filter(l => l.isActive && l.activeSeason).map((l: any) => {
                      const catLabel: Record<string, string> = { men: "Men's", women: "Women's", mixed: "Mixed", coed: "Co-ed" };
                      return (
                        <SelectItem key={l.id} value={l.id}>
                          {l.name} — {catLabel[l.category ?? "coed"]}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
            )}

            {!isLoading && !hasStandings && availableStates.length > 0 && (
              <LadderFilterBar
                filterState={filterState}
                filterCity={filterCity}
                availableStates={availableStates}
                availableCities={availableCities}
                setFilterState={(v) => { setFilterState(v); setFilterCity("all"); }}
                setFilterCity={setFilterCity}
              />
            )}

            <Card className="border-primary/10 shadow-lg shadow-primary/5">
            <CardContent className="p-0">
              <div className="divide-y">
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="p-4 flex items-center gap-4">
                      <Skeleton className="w-8 h-8 rounded-full" />
                      <div className="space-y-2 flex-1">
                        <Skeleton className="h-4 w-1/3" />
                        <Skeleton className="h-3 w-1/4" />
                      </div>
                    </div>
                  ))
                ) : !hasStandings ? (
                  ladders.length === 0 ? (
                    <div className="p-10 text-center flex flex-col items-center">
                      <Trophy className="w-12 h-12 mb-4 text-muted-foreground/50" />
                      <p className="font-semibold">{hasFilters ? "No ladders match your filters" : "No ladders open yet"}</p>
                      <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                        {hasFilters ? "Try clearing the state or city filter." : "Once an admin creates a ladder and starts a season, teams and standings will appear here."}
                      </p>
                    </div>
                  ) : (
                    <>
                      {ladders.slice(0, 5).map((l: any) => {
                        const cat = l.category ?? "coed";
                        const catLabel: Record<string, string> = { men: "Men's", women: "Women's", mixed: "Mixed", coed: "Co-ed" };
                        const eligible = isLadderEligible(playerSex, cat);
                        const alreadyIn = myLadderIds.has(l.id);
                        return (
                          <div key={l.id} className={`p-4 flex items-center gap-4 transition-colors ${eligible ? "hover:bg-muted/50" : "opacity-60"}`}>
                            <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                              <Trophy className="w-5 h-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <h3 className="font-semibold text-foreground truncate flex items-center gap-2 flex-wrap">
                                {l.name}
                                <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold bg-muted text-muted-foreground">{catLabel[cat]}</span>
                              </h3>
                              <p className="text-xs text-muted-foreground flex items-center gap-3 mt-1 flex-wrap">
                                {(l.city || l.state) && (
                                  <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{[l.city, l.state].filter(Boolean).join(", ")}</span>
                                )}
                                {l.location && (
                                  l.address ? (
                                    <a
                                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(l.address)}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="hover:text-primary hover:underline"
                                      data-testid={`link-map-${l.id}`}
                                    >
                                      {l.location}
                                    </a>
                                  ) : (
                                    <span>{l.location}</span>
                                  )
                                )}
                                {l.level && <span className="flex items-center gap-1"><Tag className="w-3 h-3" />Level {l.level}</span>}
                                <span className="flex items-center gap-1">
                                  <DollarSign className="w-3 h-3" />
                                  {l.entryFeeCents != null ? `$${(l.entryFeeCents / 100).toFixed(2)}` : "Free"}
                                </span>
                              </p>
                            </div>
                            {alreadyIn ? (
                              <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-green-700 bg-green-500/10 px-2.5 py-1.5 rounded-md">
                                <Check className="w-3.5 h-3.5" /> Joined
                              </span>
                            ) : eligible ? (
                              <Button size="sm" asChild className="shrink-0" data-testid={`btn-join-${l.id}`}>
                                <Link href={currentPlayer ? `/team?ladder=${l.id}` : "/register"}>Join</Link>
                              </Button>
                            ) : (
                              <span className="shrink-0 text-[11px] text-muted-foreground italic">Not your category</span>
                            )}
                          </div>
                        );
                      })}
                    </>
                  )
                ) : (
                  ladderResponse!.standings!.map((standing) => (
                    <div key={standing.id} className="p-4 flex items-center gap-4 hover:bg-muted/50 transition-colors">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold ${
                        standing.position === 1 ? 'bg-yellow-400/20 text-yellow-600' :
                        standing.position === 2 ? 'bg-gray-300/20 text-gray-500' :
                        standing.position === 3 ? 'bg-amber-600/20 text-amber-700' :
                        'bg-primary/10 text-primary'
                      }`}>
                        {standing.position}
                      </div>
                      <div className="flex-1">
                        <h3 className="font-semibold text-foreground">
                          {standing.team?.teamName || "Unknown Team"}
                        </h3>
                        <p className="text-sm text-muted-foreground flex items-center gap-1">
                          <Users className="w-3 h-3" />
                          {standing.team?.player1?.fullName} & {standing.team?.player2?.fullName}
                        </p>
                      </div>
                      <div className="text-right hidden sm:block">
                        <div className="font-medium text-sm">
                          {standing.wins}W - {standing.losses}L
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Open Ladders — additionally shown to logged-out visitors when standings are above */}
        {showOpenLadders && hasStandings && (
          <section className="max-w-3xl mx-auto w-full">
            <div className="flex items-center justify-between mb-6 px-2 sm:px-4">
              <h2 className="text-2xl font-bold flex items-center gap-2">
                <Trophy className="w-6 h-6 text-primary" />
                Open Ladders
              </h2>
              <Button variant="ghost" size="sm" className="group" asChild data-testid="btn-browse-ladders">
                <Link href="/ladders" className="flex items-center gap-2">
                  Browse all
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </Link>
              </Button>
            </div>
            {availableStates.length > 0 && (
              <LadderFilterBar
                filterState={filterState}
                filterCity={filterCity}
                availableStates={availableStates}
                availableCities={availableCities}
                setFilterState={(v) => { setFilterState(v); setFilterCity("all"); }}
                setFilterCity={setFilterCity}
              />
            )}
            <Card className="border-primary/10 shadow-lg shadow-primary/5">
              <CardContent className="p-0">
                <div className="divide-y">
                  {ladders.length === 0 ? (
                    <div className="p-10 text-center text-sm text-muted-foreground">
                      No ladders match your filters. Try clearing the state or city.
                    </div>
                  ) : ladders.slice(0, 5).map((l: any) => {
                    const cat = l.category ?? "coed";
                    const catLabel: Record<string, string> = { men: "Men's", women: "Women's", mixed: "Mixed", coed: "Co-ed" };
                    const eligible = isLadderEligible(playerSex, cat);
                    const alreadyIn = myLadderIds.has(l.id);
                    return (
                      <div key={l.id} className={`p-4 flex items-center gap-4 transition-colors ${eligible ? "hover:bg-muted/50" : "opacity-60"}`}>
                        <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                          <Trophy className="w-5 h-5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-foreground truncate flex items-center gap-2 flex-wrap">
                            {l.name}
                            <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold bg-muted text-muted-foreground">{catLabel[cat]}</span>
                          </h3>
                          <p className="text-xs text-muted-foreground flex items-center gap-3 mt-1 flex-wrap">
                            {(l.city || l.state) && (
                              <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{[l.city, l.state].filter(Boolean).join(", ")}</span>
                            )}
                            {l.location && (
                              l.address ? (
                                <a
                                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(l.address)}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="hover:text-primary hover:underline"
                                >
                                  {l.location}
                                </a>
                              ) : (
                                <span>{l.location}</span>
                              )
                            )}
                            {l.level && <span className="flex items-center gap-1"><Tag className="w-3 h-3" />Level {l.level}</span>}
                            <span className="flex items-center gap-1">
                              <DollarSign className="w-3 h-3" />
                              {l.entryFeeCents != null ? `$${(l.entryFeeCents / 100).toFixed(2)}` : "Free"}
                            </span>
                          </p>
                        </div>
                        {alreadyIn ? (
                          <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-green-700 bg-green-500/10 px-2.5 py-1.5 rounded-md">
                            <Check className="w-3.5 h-3.5" /> Joined
                          </span>
                        ) : eligible ? (
                          <Button size="sm" asChild className="shrink-0" data-testid={`btn-join-open-${l.id}`}>
                            <Link href={currentPlayer ? `/team?ladder=${l.id}` : "/register"}>Join</Link>
                          </Button>
                        ) : (
                          <span className="shrink-0 text-[11px] text-muted-foreground italic">Not your category</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </section>
        )}

        {clubs && clubs.length > 0 && (
          <section className="max-w-3xl mx-auto w-full">
            <div className="flex items-center justify-between mb-4 px-2 sm:px-4">
              <h2 className="text-2xl font-bold flex items-center gap-2">
                <Users className="w-6 h-6 text-primary" />
                Clubs on the platform
              </h2>
              <Button variant="ghost" size="sm" className="group" asChild data-testid="btn-browse-clubs">
                <Link href="/clubs" className="flex items-center gap-2">
                  Browse all
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </Link>
              </Button>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              {clubs.slice(0, 4).map((c: any) => (
                <Link key={c.id} href={`/clubs/${c.slug}`} data-testid={`home-club-${c.slug}`}>
                  <Card className="h-full hover:border-primary/40 transition-colors cursor-pointer">
                    <CardContent className="p-5 flex items-center gap-4">
                      {c.logoUrl ? (
                        <img src={c.logoUrl} alt={c.name} className="w-12 h-12 rounded-lg object-cover shrink-0" />
                      ) : (
                        <div className="w-12 h-12 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                          <Trophy className="w-6 h-6" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3 className="font-semibold text-foreground truncate">{c.name}</h3>
                        <p className="text-xs text-muted-foreground mt-1">
                          {[
                            [c.city, c.state].filter(Boolean).join(", "),
                            `${c.ladderCount ?? 0} active ${c.ladderCount === 1 ? "ladder" : "ladders"}`,
                          ].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Feature cards — below */}
        <section className="max-w-5xl mx-auto w-full grid sm:grid-cols-3 gap-6">
          <Card className="bg-card">
            <CardContent className="pt-6">
              <Trophy className="w-10 h-10 text-primary mb-4" />
              <h3 className="font-bold text-lg mb-2">Dynamic Rankings</h3>
              <p className="text-muted-foreground text-sm">
                Challenge teams up to 3 spots above you. Win to take their place, lose and drop down.
              </p>
            </CardContent>
          </Card>
          <Card className="bg-card">
            <CardContent className="pt-6">
              <Activity className="w-10 h-10 text-primary mb-4" />
              <h3 className="font-bold text-lg mb-2">Automated Scheduling</h3>
              <p className="text-muted-foreground text-sm">
                Submit availability, find overlapping times, and book matches without the back-and-forth text messages.
              </p>
            </CardContent>
          </Card>
          <Card className="bg-card">
            <CardContent className="pt-6">
              <Users className="w-10 h-10 text-primary mb-4" />
              <h3 className="font-bold text-lg mb-2">Player Profiles</h3>
              <p className="text-muted-foreground text-sm">
                Track your personal and team stats across multiple seasons. Build your reputation on the courts.
              </p>
            </CardContent>
          </Card>
        </section>

        <section className="max-w-5xl mx-auto w-full rounded-3xl border border-primary/10 bg-primary/5 px-6 py-10 md:px-10 flex flex-col md:flex-row md:items-center gap-6">
          <div className="flex-1">
            <h2 className="text-2xl font-bold mb-2">Run your club's ladder here</h2>
            <p className="text-muted-foreground mb-4 max-w-xl">
              Give your club its own home on Pickleball Club Ladder. We handle the rankings, challenges and scheduling. You run the competition.
            </p>
            <ul className="space-y-2 text-sm">
              {[
                "Your own club page that members can find and join",
                "As many ladders as you need, each with its own leaderboard",
                "You set the entry fees, and your club keeps them",
              ].map((line) => (
                <li key={line} className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
          <Button size="lg" asChild className="font-semibold px-8 shrink-0" data-testid="home-btn-start-club">
            <Link href="/clubs/apply">Start a Club</Link>
          </Button>
        </section>
      </div>
    </MainLayout>
  );
}

function Badge({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 ${className}`}>{children}</span>;
}

function LadderFilterBar({
  filterState,
  filterCity,
  availableStates,
  availableCities,
  setFilterState,
  setFilterCity,
}: {
  filterState: string;
  filterCity: string;
  availableStates: string[];
  availableCities: string[];
  setFilterState: (v: string) => void;
  setFilterCity: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2 mb-4 px-2 sm:px-4" data-testid="ladder-filter-bar">
      <div className="flex-1 min-w-[140px]">
        <Select value={filterState} onValueChange={setFilterState}>
          <SelectTrigger data-testid="filter-state"><SelectValue placeholder="All states" /></SelectTrigger>
          <SelectContent className="max-h-72">
            <SelectItem value="all">All states</SelectItem>
            {availableStates.map(code => <SelectItem key={code} value={code}>{STATE_NAME[code] ?? code}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="flex-1 min-w-[140px]">
        <Select value={filterCity} onValueChange={setFilterCity} disabled={availableCities.length === 0}>
          <SelectTrigger data-testid="filter-city"><SelectValue placeholder="All cities" /></SelectTrigger>
          <SelectContent className="max-h-72">
            <SelectItem value="all">All cities</SelectItem>
            {availableCities.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {(filterState !== "all" || filterCity !== "all") && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => { setFilterState("all"); setFilterCity("all"); }}
          data-testid="btn-clear-filters"
        >
          Clear
        </Button>
      )}
    </div>
  );
}
