import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { MainLayout } from "@/components/layout/main-layout";
import { Trophy, ArrowRight, MapPin, Search, Check, CalendarDays } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { apiFetch } from "@/lib/api-base";

const HOME_CLUB_LIMIT = 6;

function ClubCard({ club, mine }: { club: any; mine?: boolean }) {
  const events = club.eventCount ?? 0;
  return (
    <Link href={`/clubs/${club.slug}`} data-testid={`home-club-${club.slug}`}>
      <Card className={`h-full transition-colors cursor-pointer ${mine ? "border-primary/40 hover:border-primary" : "hover:border-primary/40"}`}>
        <CardContent className="p-4 flex items-center gap-4">
          {club.logoUrl ? (
            <img src={club.logoUrl} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0" />
          ) : (
            <div className="w-12 h-12 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Trophy className="w-6 h-6" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold text-foreground truncate">{club.name}</h3>
            <p className="text-xs text-muted-foreground mt-1 flex items-center gap-x-3 gap-y-1 flex-wrap">
              {(club.city || club.state) && (
                <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{[club.city, club.state].filter(Boolean).join(", ")}</span>
              )}
              {club.eventCount != null && (
                <span className="flex items-center gap-1">
                  <CalendarDays className="w-3 h-3" />
                  {events === 0 ? "No events open" : `${events} ${events === 1 ? "event" : "events"} open`}
                </span>
              )}
            </p>
          </div>
          <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0" />
        </CardContent>
      </Card>
    </Link>
  );
}

export default function Home() {
  const { token } = useAuth();
  const [search, setSearch] = useState("");

  const { data: clubs, isLoading } = useQuery<any[]>({
    queryKey: ["clubs"],
    queryFn: () => apiFetch("/api/clubs"),
  });
  const { data: myClubs } = useQuery<any[]>({
    queryKey: ["my-clubs"],
    queryFn: () => apiFetch<any[]>("/api/my-clubs").catch(() => []),
    enabled: !!token,
  });

  const { data: myLeagues } = useQuery<any[]>({
    queryKey: ["my-mlp-events"],
    queryFn: () => apiFetch<any[]>("/api/my-mlp-events").catch(() => []),
    enabled: !!token,
  });

  const mySlugs = useMemo(() => new Set((myClubs ?? []).map((m) => m.club?.slug)), [myClubs]);
  // Use the public list for "my clubs" too: it carries event counts and leaves out suspended clubs.
  const mine = useMemo(() => (clubs ?? []).filter((c) => mySlugs.has(c.slug)), [clubs, mySlugs]);

  const q = search.trim().toLowerCase();
  const matches = useMemo(() => {
    const list = clubs ?? [];
    if (!q) return list;
    return list.filter((c) => [c.name, c.city, c.state].some((v) => v?.toLowerCase().includes(q)));
  }, [clubs, q]);
  const shown = q ? matches : matches.slice(0, HOME_CLUB_LIMIT);

  return (
    <MainLayout>
      <div className="flex flex-col gap-12 pb-12">
        <section className="text-center py-12 md:py-20 px-4 flex flex-col items-center relative overflow-hidden rounded-3xl bg-gradient-to-b from-primary/10 to-transparent border border-primary/10">
          <div className="absolute top-0 w-full h-1 bg-gradient-to-r from-transparent via-primary to-transparent" />
          <h1 className="text-4xl md:text-6xl font-black tracking-tight text-foreground max-w-3xl mb-4">
            Find your club. <span className="text-primary">Join the ladder or the league.</span>
          </h1>
          <p className="text-lg md:text-xl text-muted-foreground max-w-2xl mb-8">
            Pick your club, sign up for one of its events, and start playing.
          </p>
          <div className="relative w-full max-w-xl">
            <Search className="w-5 h-5 text-muted-foreground absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search your club by name or city"
              className="h-14 pl-12 text-base rounded-xl bg-background shadow-sm"
              aria-label="Search for your club"
              data-testid="input-home-club-search"
            />
          </div>
        </section>

        {(myLeagues?.length ?? 0) > 0 && !q && (
          <section className="max-w-3xl mx-auto w-full px-1">
            <h2 className="text-xl font-bold mb-3">Your leagues</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              {myLeagues!.map((l) => (
                <Link key={`${l.id}-${l.teamName}`} href={`/mlp/${l.id}`} data-testid={`home-league-${l.id}`}>
                  <Card className="h-full border-primary/40 hover:border-primary transition-colors cursor-pointer">
                    <CardContent className="p-4 flex items-center gap-4">
                      <div className="w-12 h-12 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <CalendarDays className="w-6 h-6" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-semibold text-foreground truncate">{l.name}</h3>
                        <p className="text-xs text-muted-foreground mt-1 truncate">
                          {l.clubName} · {l.isCaptain ? "Captain of" : "Team"} {l.teamName}
                        </p>
                      </div>
                      <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0" />
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        )}

        {mine.length > 0 && !q && (
          <section className="max-w-3xl mx-auto w-full px-1">
            <h2 className="text-xl font-bold mb-3">Your clubs</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              {mine.map((c) => <ClubCard key={c.id} club={c} mine />)}
            </div>
          </section>
        )}

        <section className="max-w-3xl mx-auto w-full px-1">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xl font-bold">{q ? `Clubs matching "${search.trim()}"` : "Clubs"}</h2>
            {!q && matches.length > HOME_CLUB_LIMIT && (
              <Button variant="ghost" size="sm" className="group" asChild data-testid="btn-browse-clubs">
                <Link href="/clubs" className="flex items-center gap-2">
                  All {matches.length} clubs
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </Link>
              </Button>
            )}
          </div>
          {isLoading ? (
            <div className="grid sm:grid-cols-2 gap-3">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}
            </div>
          ) : shown.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center">
                <p className="text-muted-foreground">
                  {q ? "No club matches that search. Check the spelling, or try the city." : "No clubs are listed yet."}
                </p>
                <p className="text-sm text-muted-foreground mt-2">
                  Does your club run a ladder? <Link href="/clubs/apply" className="text-primary font-medium hover:underline">Bring it here</Link>.
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3">
              {shown.map((c) => <ClubCard key={c.id} club={c} />)}
            </div>
          )}
        </section>

        <section className="max-w-5xl mx-auto w-full">
          <h2 className="text-xl font-bold mb-4 text-center">How it works</h2>
          <div className="grid sm:grid-cols-3 gap-6">
            {[
              { title: "Find your club", text: "Search by name or city and open your club's page." },
              { title: "Sign up for an event", text: "Every ladder and league your club runs is listed there. Pick one and sign up." },
              { title: "Play and climb", text: "See your court or your next match, enter scores from your phone, and follow the standings." },
            ].map((step, i) => (
              <Card key={step.title} className="bg-card">
                <CardContent className="pt-6">
                  <div className="w-9 h-9 rounded-full bg-primary text-primary-foreground font-bold flex items-center justify-center mb-4">{i + 1}</div>
                  <h3 className="font-bold text-lg mb-2">{step.title}</h3>
                  <p className="text-muted-foreground text-sm">{step.text}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        <section className="max-w-5xl mx-auto w-full rounded-3xl border border-primary/10 bg-primary/5 px-6 py-10 md:px-10 flex flex-col md:flex-row md:items-center gap-6">
          <div className="flex-1">
            <h2 className="text-2xl font-bold mb-2">Run your club's ladder here</h2>
            <p className="text-muted-foreground mb-4 max-w-xl">
              Give your club its own home on Pickleball Club Ladder. We handle the rankings, court assignments and scheduling. You run the competition.
            </p>
            <ul className="space-y-2 text-sm">
              {[
                "Your own club page that members can find and join",
                "Challenge ladders and weekly ladders, each with its own standings",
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
