import { API_BASE } from "@/lib/api-base";
import { Link } from "wouter";
import { MainLayout } from "@/components/layout/main-layout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Trophy, Users, MapPin, ArrowRight } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useState, useMemo } from "react";

function useListClubs() {
  return useQuery<any[]>({
    queryKey: ["clubs"],
    queryFn: async () => {
      const r = await fetch(API_BASE + "/api/clubs");
      if (!r.ok) throw new Error("Failed to fetch clubs");
      return r.json();
    },
  });
}

export default function Clubs() {
  const { data: clubs, isLoading } = useListClubs();
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    if (!clubs) return [];
    const q = search.toLowerCase();
    if (!q) return clubs;
    return clubs.filter((c: any) =>
      c.name.toLowerCase().includes(q) ||
      c.city?.toLowerCase().includes(q) ||
      c.state?.toLowerCase().includes(q)
    );
  }, [clubs, search]);

  return (
    <MainLayout>
      <div className="max-w-3xl mx-auto py-8 px-4">
        <div className="text-center mb-8">
          <div className="inline-flex w-12 h-12 bg-primary/10 rounded-full items-center justify-center mb-3">
            <Trophy className="w-6 h-6 text-primary" />
          </div>
          <h1 className="text-3xl font-bold mb-2">Find a Club</h1>
          <p className="text-muted-foreground">
            Open your club's page to see its events and sign up.
          </p>
        </div>

        <div className="flex gap-2 mb-6">
          <Input
            placeholder="Search by name or city..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="flex-1"
          />
          <Button asChild variant="outline">
            <Link href="/clubs/apply">Start a Club</Link>
          </Button>
        </div>

        <div className="space-y-3">
          {isLoading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-24 w-full rounded-lg" />
            ))
          ) : filtered.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center text-muted-foreground">
                {clubs?.length === 0
                  ? "No clubs yet. Be the first to start one!"
                  : "No clubs match your search."}
              </CardContent>
            </Card>
          ) : (
            filtered.map((club: any) => (
              <Card key={club.id} className="hover:border-primary/40 transition-colors">
                <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3 mb-1">
                      {club.logoUrl ? (
                        <img src={club.logoUrl} alt={club.name} className="w-14 h-14 rounded-lg object-contain bg-white border shrink-0" />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                          <Trophy className="w-4 h-4 text-primary" />
                        </div>
                      )}
                      <h3 className="font-semibold text-lg">{club.name}</h3>
                    </div>
                    {club.description && (
                      <p className="text-sm text-muted-foreground mb-2 ml-11">{club.description}</p>
                    )}
                    <div className="flex flex-wrap gap-x-4 gap-y-1 ml-11 text-xs text-muted-foreground">
                      {(club.city || club.state) && (
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" />
                          {[club.city, club.state].filter(Boolean).join(", ")}
                        </span>
                      )}
                      {(club.memberCount ?? 0) >= 10 && (
                        <span className="flex items-center gap-1">
                          <Users className="w-3.5 h-3.5" />
                          {club.memberCount} members
                        </span>
                      )}
                      <span className="flex items-center gap-1">
                        <Trophy className="w-3.5 h-3.5" />
                        {(club.eventCount ?? 0) === 1 ? "1 event open" : `${club.eventCount ?? 0} events open`}
                      </span>
                    </div>
                  </div>
                  <Button asChild className="shrink-0">
                    <Link href={`/clubs/${club.slug}`}>
                      View Club <ArrowRight className="w-4 h-4 ml-1" />
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </div>
    </MainLayout>
  );
}
