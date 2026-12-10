import { API_BASE, TOKEN_KEY } from "@/lib/api-base";
import { useState, useEffect } from "react";
import { Link } from "wouter";
import {
  useGetAdminStats, useListAdminPlayers, useListDisputes, useResolveDispute,
  useCreateSeason, useActivateSeason, useDeactivateSeason, useGetInactivityLog,
  useListLadders, useListSeasons,
  useDeactivatePlayer, useListAllTeamsAdmin, useAdminRemoveTeam, useGetAdminRoster,
} from "@workspace/api-client-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { MainLayout } from "@/components/layout/main-layout";
import { LaddersManager } from "@/components/ladders-manager";
import { ProtectedRoute } from "@/components/layout/protected-route";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Shield, Users, BarChart3, CheckCircle, AlertTriangle, Activity, Loader2, Layers, Edit3, Plus, Minus, ChevronDown, ChevronRight, Mail, Phone, Trophy, Building2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { US_STATES, STATE_NAME } from "@/lib/us-states";

export default function Admin() {
  return (
    <ProtectedRoute adminOnly>
      <AdminContent />
    </ProtectedRoute>
  );
}

function AdminContent() {
  const { data: stats } = useGetAdminStats();
  const { data: players } = useListAdminPlayers({});
  const { toast } = useToast();
  const qc = useQueryClient();

  const playerList = (players as any[]) ?? [];
  const s = stats as any;

  return (
    <MainLayout>
      <div className="max-w-5xl mx-auto py-8 px-4">
        <h1 className="text-3xl font-black mb-6 flex items-center gap-2">
          <Shield className="w-8 h-8 text-destructive" />
          Platform
        </h1>
        <p className="text-sm text-muted-foreground -mt-4 mb-6">
          For the owner of PB Club Ladder: clubs and accounts across the whole site. To run a club (ladders, leagues, teams, disputes), use My Clubs.
        </p>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          {[
            { label: "Active Players", value: s?.totalPlayers ?? "—", icon: <Users className="w-5 h-5" /> },
            { label: "Teams (All Ladders)", value: s?.totalTeams ?? "—", icon: <Users className="w-5 h-5" /> },
            { label: "Matches Completed", value: s?.matchesThisSeason ?? "—", icon: <BarChart3 className="w-5 h-5" /> },
            { label: "Open Disputes", value: s?.openDisputes ?? "—", icon: <AlertTriangle className="w-5 h-5" />, danger: (s?.openDisputes ?? 0) > 0 },
          ].map(({ label, value, icon, danger }) => (
            <Card key={label} className={`border-${danger ? "destructive/20" : "primary/10"}`}>
              <CardContent className="pt-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">{label}</p>
                    <p className={`text-3xl font-black ${danger ? "text-destructive" : "text-primary"}`}>{value}</p>
                  </div>
                  <span className={danger ? "text-destructive/30" : "text-primary/30"}>{icon}</span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Tabs defaultValue="clubs">
          <TabsList className="mb-6 flex-wrap h-auto">
            <TabsTrigger value="clubs">Clubs</TabsTrigger>
            <TabsTrigger value="players">Players</TabsTrigger>
            <TabsTrigger value="roster">All challenge ladders</TabsTrigger>
          </TabsList>

          {/* Players */}
          <TabsContent value="players">
            <Card className="border-primary/10">
              <CardContent className="p-0">
                <div className="divide-y max-h-[500px] overflow-y-auto">
                  {playerList.map((p: any) => (
                    <PlayerRow key={p.id} player={p} />
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>


          {/* Inactivity Log */}
          <TabsContent value="roster"><AdminRosterPanel /></TabsContent>

          <TabsContent value="clubs">
            <AdminClubsPanel />
          </TabsContent>
        </Tabs>
      </div>
    </MainLayout>
  );
}

function PlayerRow({ player }: { player: any }) {
  const deactivate = useDeactivatePlayer();
  const { toast } = useToast();
  const qc = useQueryClient();

  const handleRemove = () => {
    if (!confirm(`Remove ${player.fullName}? They will no longer be able to log in.`)) return;
    deactivate.mutate(
      { id: player.id },
      {
        onSuccess: () => { toast({ title: `${player.fullName} removed` }); qc.invalidateQueries(); },
        onError: (err: any) => toast({ title: "Error", description: err?.data?.error, variant: "destructive" }),
      }
    );
  };

  const sexLabel: Record<string, string> = { male: "M", female: "F", other: "—" };

  return (
    <div className="p-3 flex items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="font-medium text-sm truncate">{player.fullName}</p>
        <p className="text-xs text-muted-foreground truncate">{player.email}</p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {player.sex && <Badge variant="outline" className="text-[10px]">{sexLabel[player.sex] ?? player.sex}</Badge>}
        <Badge variant={player.role === "admin" ? "default" : "outline"} className="text-[10px]">{player.role}</Badge>
        {!player.isActive ? (
          <Badge variant="destructive" className="text-[10px]">Inactive</Badge>
        ) : (
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10"
            onClick={handleRemove}
            disabled={deactivate.isPending || player.role === "admin"}
            data-testid={`btn-remove-player-${player.id}`}
          >
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}

function AdminRosterPanel() {
  const { data, isLoading } = useGetAdminRoster();
  const roster = (data as any[]) ?? [];
  const [expandedTeams, setExpandedTeams] = useState<Set<string>>(new Set());

  const toggleTeam = (id: string) =>
    setExpandedTeams(prev => { const s = new Set(prev); s.has(id) ? s.delete(id) : s.add(id); return s; });

  const catLabel: Record<string, string> = { men: "Men's", women: "Women's", mixed: "Mixed", coed: "Co-ed" };

  const fmtScore = (match: any) => {
    const scores: any[] = match.scores ?? [];
    return scores.length > 0 ? scores.map((s: any) => `${s.team1Score}–${s.team2Score}`).join(", ") : "—";
  };

  if (isLoading) return <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  if (roster.length === 0) return <Card className="border-primary/10"><CardContent className="py-10 text-center text-muted-foreground">No players signed up yet.</CardContent></Card>;

  return (
    <div className="space-y-6">
      {roster.map(({ ladder, activeSeason, teams }: any) => (
        <Card key={ladder.id} className="border-primary/10">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="w-4 h-4 text-primary" />
              {ladder.name}
              <Badge variant="outline" className="text-[10px]">{catLabel[ladder.category ?? "coed"]}</Badge>
              <Badge variant="outline" className="text-[10px]">{teams.length} team{teams.length !== 1 ? "s" : ""}</Badge>
            </CardTitle>
            {activeSeason && (
              <p className="text-xs text-muted-foreground">{activeSeason.startDate} – {activeSeason.endDate}</p>
            )}
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {teams.map((team: any) => {
                const isExpanded = expandedTeams.has(team.id);
                const pos = team.standing?.position;
                return (
                  <div key={team.id}>
                    {/* Team row */}
                    <button
                      type="button"
                      className="w-full text-left p-3 hover:bg-muted/30 transition-colors flex items-center gap-3"
                      onClick={() => toggleTeam(team.id)}
                    >
                      {pos && (
                        <span className="w-7 h-7 rounded-full bg-primary/10 text-primary text-xs font-bold flex items-center justify-center shrink-0">
                          #{pos}
                        </span>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm">{team.teamName}</p>
                        <p className="text-xs text-muted-foreground">
                          {team.player1?.fullName ?? "?"} &amp; {team.player2?.fullName ?? "?"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs text-muted-foreground">{team.matches?.length ?? 0} match{team.matches?.length !== 1 ? "es" : ""}</span>
                        {isExpanded ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                      </div>
                    </button>

                    {/* Expanded: player info + matches */}
                    {isExpanded && (
                      <div className="bg-muted/20 px-4 pb-4 pt-2 space-y-4">
                        {/* Players */}
                        <div className="grid sm:grid-cols-2 gap-3">
                          {[team.player1, team.player2].filter(Boolean).map((p: any) => (
                            <div key={p.id} className="bg-background rounded-lg border p-3 text-xs space-y-1">
                              <p className="font-semibold text-sm">{p.fullName}</p>
                              <p className="flex items-center gap-1 text-muted-foreground"><Mail className="w-3 h-3" />{p.email}</p>
                              {p.phone && <p className="flex items-center gap-1 text-muted-foreground"><Phone className="w-3 h-3" />{p.phone}</p>}
                              <div className="flex gap-2 flex-wrap pt-1">
                                {p.selfRating && <Badge variant="outline" className="text-[10px]">Rating {p.selfRating}</Badge>}
                                {p.sex && <Badge variant="outline" className="text-[10px] capitalize">{p.sex}</Badge>}
                                {p.emailVerified ? <Badge variant="outline" className="text-[10px] text-green-600">Verified</Badge> : <Badge variant="outline" className="text-[10px] text-yellow-600">Unverified</Badge>}
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Matches */}
                        {team.matches?.length > 0 ? (
                          <div>
                            <p className="text-xs font-semibold text-muted-foreground mb-2">Match History</p>
                            <div className="space-y-1.5">
                              {team.matches.map((m: any) => {
                                const result = m.result;
                                const won = result?.winnerTeamId === team.id;
                                const lost = result?.loserTeamId === team.id;
                                const opponentId = m.challengerTeamId === team.id ? m.challengedTeamId : m.challengerTeamId;
                                return (
                                  <div key={m.id} className="flex items-center justify-between text-xs bg-background rounded border px-3 py-2">
                                    <div className="flex items-center gap-2">
                                      {result?.confirmedAt ? (
                                        won
                                          ? <Trophy className="w-3 h-3 text-yellow-500" />
                                          : <span className="w-3 h-3 rounded-full bg-red-400 inline-block" />
                                      ) : (
                                        <span className="w-3 h-3 rounded-full bg-muted-foreground/30 inline-block" />
                                      )}
                                      <span className="text-muted-foreground">{m.scheduledDate ?? "TBD"}</span>
                                    </div>
                                    <span className="font-mono">{fmtScore(m)}</span>
                                    <Badge variant="outline" className={`text-[10px] ${won ? "text-green-600" : lost ? "text-red-500" : "text-muted-foreground"}`}>
                                      {result?.confirmedAt ? (won ? "W" : "L") : "Pending"}
                                    </Badge>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground italic">No matches played yet.</p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function AdminClubsPanel() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: clubs, isLoading } = useQuery<any[]>({
    queryKey: ["admin-clubs"],
    queryFn: async () => {
      const token = localStorage.getItem(TOKEN_KEY);
      const r = await fetch(API_BASE + "/api/admin/clubs", { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
  });

  const approve = useMutation({
    mutationFn: async (id: string) => {
      const token = localStorage.getItem(TOKEN_KEY);
      const r = await fetch(API_BASE + `/api/admin/clubs/${id}/approve`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) { const d = await r.json(); throw new Error(d.error); }
      return r.json();
    },
    onSuccess: (_, id) => {
      toast({ title: "Club approved!" });
      qc.invalidateQueries({ queryKey: ["admin-clubs"] });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const reject = useMutation({
    mutationFn: async (id: string) => {
      const token = localStorage.getItem(TOKEN_KEY);
      const r = await fetch(API_BASE + `/api/admin/clubs/${id}/reject`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) { const d = await r.json(); throw new Error(d.error); }
      return r.json();
    },
    onSuccess: () => { toast({ title: "Club rejected" }); qc.invalidateQueries({ queryKey: ["admin-clubs"] }); },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const clubAction = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "suspend" | "reactivate" | "delete" }) => {
      const token = localStorage.getItem(TOKEN_KEY);
      const r = await fetch(
        API_BASE + (action === "delete" ? `/api/admin/clubs/${id}` : `/api/admin/clubs/${id}/${action}`),
        { method: action === "delete" ? "DELETE" : "POST", headers: { Authorization: `Bearer ${token}` } },
      );
      if (!r.ok) { const d = await r.json(); throw new Error(d.error); }
      return r.json();
    },
    onSuccess: (_, { action }) => {
      toast({ title: action === "suspend" ? "Club suspended" : action === "reactivate" ? "Club reactivated" : "Club deleted" });
      qc.invalidateQueries({ queryKey: ["admin-clubs"] });
      qc.invalidateQueries({ queryKey: ["clubs"] });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const [newClub, setNewClub] = useState({ name: "", city: "", state: "" });
  const createClub = useMutation({
    mutationFn: async () => {
      const token = localStorage.getItem(TOKEN_KEY);
      const r = await fetch(API_BASE + "/api/admin/clubs", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(newClub),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "Something went wrong");
      return d;
    },
    onSuccess: (club: any) => {
      toast({ title: `${club.name} created`, description: "Open Manage to add its admins and events." });
      setNewClub({ name: "", city: "", state: "" });
      qc.invalidateQueries({ queryKey: ["admin-clubs"] });
      qc.invalidateQueries({ queryKey: ["clubs"] });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const statusColor: Record<string, string> = {
    suspended: "bg-gray-200 text-gray-700",
    pending: "bg-yellow-100 text-yellow-800",
    approved: "bg-green-100 text-green-800",
    rejected: "bg-red-100 text-red-800",
  };

  if (isLoading) return <div className="py-8 text-center text-muted-foreground">Loading...</div>;

  return (
    <div className="space-y-3">
      <Card className="border-primary/10">
        <CardContent className="p-4">
          <p className="font-semibold mb-2">Add a club</p>
          <form
            className="flex gap-2 flex-wrap"
            onSubmit={(e) => { e.preventDefault(); if (newClub.name.trim()) createClub.mutate(); }}
          >
            <Input className="flex-1 min-w-[180px]" placeholder="Club name" aria-label="Club name" value={newClub.name}
              onChange={(e) => setNewClub({ ...newClub, name: e.target.value })} data-testid="input-new-club-name" />
            <Input className="w-36" placeholder="City" aria-label="City" value={newClub.city}
              onChange={(e) => setNewClub({ ...newClub, city: e.target.value })} />
            <Input className="w-20" placeholder="State" aria-label="State" maxLength={2} value={newClub.state}
              onChange={(e) => setNewClub({ ...newClub, state: e.target.value.toUpperCase() })} />
            <Button type="submit" disabled={createClub.isPending || !newClub.name.trim()} data-testid="btn-create-club">Add club</Button>
          </form>
          <p className="text-xs text-muted-foreground mt-2">
            The club goes live at once. Then open Manage to add its admins.
          </p>
        </CardContent>
      </Card>
      {(!clubs || clubs.length === 0) && (
        <Card className="border-primary/10">
          <CardContent className="py-8 text-center text-muted-foreground">No club applications yet.</CardContent>
        </Card>
      )}
      {clubs?.map((club: any) => (
        <Card key={club.id} className="border-primary/10">
          <CardContent className="p-4">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <p className="font-semibold">{club.name}</p>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${statusColor[club.status] ?? ""}`}>
                    {club.status}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {club.contactName} · {club.contactEmail}
                </p>
                {(club.city || club.state) && (
                  <p className="text-xs text-muted-foreground">{[club.city, club.state].filter(Boolean).join(", ")}</p>
                )}
                {club.description && <p className="text-sm mt-1">{club.description}</p>}
                <p className="text-xs text-muted-foreground mt-1">
                  Applied {new Date(club.createdAt).toLocaleDateString()} · {club.memberCount ?? 0} members · {club.ladderCount ?? 0} ladders
                </p>
              </div>
              {club.status === "pending" && (
                <div className="flex gap-2 shrink-0">
                  <Button size="sm" onClick={() => approve.mutate(club.id)} disabled={approve.isPending}>
                    Approve
                  </Button>
                  <Button size="sm" variant="destructive" onClick={() => reject.mutate(club.id)} disabled={reject.isPending}>
                    Reject
                  </Button>
                </div>
              )}
              {club.status !== "pending" && (
                <div className="flex gap-2 shrink-0 flex-wrap">
                  {club.status !== "rejected" && (
                    <Button size="sm" asChild data-testid={`btn-manage-club-${club.slug}`}>
                      <Link href={`/clubs/${club.slug}/manage`}>Manage</Link>
                    </Button>
                  )}
                  {club.status === "approved" && (
                    <>
                      <Button size="sm" variant="outline" asChild>
                        <a href={`/clubs/${club.slug}`} target="_blank" rel="noopener noreferrer">View page</a>
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => clubAction.mutate({ id: club.id, action: "suspend" })} disabled={clubAction.isPending} data-testid={`btn-suspend-club-${club.slug}`}>
                        Suspend
                      </Button>
                    </>
                  )}
                  {club.status === "suspended" && (
                    <Button size="sm" variant="outline" onClick={() => clubAction.mutate({ id: club.id, action: "reactivate" })} disabled={clubAction.isPending} data-testid={`btn-reactivate-club-${club.slug}`}>
                      Reactivate
                    </Button>
                  )}
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button size="sm" variant="destructive" disabled={clubAction.isPending || (club.ladderCount ?? 0) > 0} title={(club.ladderCount ?? 0) > 0 ? "Delete this club's ladders first" : undefined} data-testid={`btn-delete-club-${club.slug}`}>
                        Delete
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete {club.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          This permanently removes the club and its {club.memberCount ?? 0} memberships. Player accounts are kept. This cannot be undone.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => clubAction.mutate({ id: club.id, action: "delete" })}>
                          Delete club
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              )}
              {club.status !== "pending" && (club.ladderCount ?? 0) > 0 && (
                <p className="w-full text-xs text-muted-foreground">
                  Delete is available once the club has no ladders left.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
