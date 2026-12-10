import { useEffect, useState } from "react";
import { useParams, Link } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { MainLayout } from "@/components/layout/main-layout";
import { ProtectedRoute } from "@/components/layout/protected-route";
import { LaddersManager } from "@/components/ladders-manager";
import { SessionLaddersManager } from "@/components/session-ladders-manager";
import { MlpEventsManager } from "@/components/mlp-events-manager";
import { ClubChallengeAdmin, RemoveLadderTeamButton } from "@/components/club-challenge-admin";
import { useGetCurrentPlayer } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Building2, ExternalLink } from "lucide-react";
import { API_BASE, TOKEN_KEY, apiFetch } from "@/lib/api-base";
import { US_STATES } from "@/lib/us-states";

export default function ClubManage() {
  return (
    <ProtectedRoute>
      <ClubManageContent />
    </ProtectedRoute>
  );
}

async function manageFetch(slug: string, init?: RequestInit) {
  const r = await fetch(API_BASE + `/api/clubs/${slug}/manage`, {
    ...init,
    headers: { ...(init?.headers ?? {}), Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? "Something went wrong");
  return data;
}

function AddLadderTeamForm({ ladderId, slug }: { ladderId: string; slug: string }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const blank = { teamName: "", player1Email: "", player2Email: "" };
  const [f, setF] = useState(blank);
  const add = useMutation({
    mutationFn: () => apiFetch(`/api/ladders/${ladderId}/teams`, { method: "POST", body: JSON.stringify(f) }),
    onSuccess: () => {
      toast({ title: "Team added" });
      setF(blank); setOpen(false);
      qc.invalidateQueries({ queryKey: ["club-manage", slug] });
    },
    onError: (err: any) => toast({ title: "Couldn't add the team", description: err.message, variant: "destructive" }),
  });
  if (!open) {
    return (
      <div className="p-3 border-t">
        <Button size="sm" variant="outline" onClick={() => setOpen(true)} data-testid={`btn-add-ladder-team-${ladderId}`}>Add a team</Button>
      </div>
    );
  }
  return (
    <form className="p-3 border-t space-y-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
      <Input value={f.teamName} onChange={(e) => setF({ ...f, teamName: e.target.value })} placeholder="Team name" aria-label="Team name" />
      <div className="grid sm:grid-cols-2 gap-2">
        <Input type="email" value={f.player1Email} onChange={(e) => setF({ ...f, player1Email: e.target.value })} placeholder="Player 1 email" aria-label="Player 1 email" />
        <Input type="email" value={f.player2Email} onChange={(e) => setF({ ...f, player2Email: e.target.value })} placeholder="Player 2 email" aria-label="Player 2 email" />
      </div>
      <p className="text-xs text-muted-foreground">
        Both players need an account on the site with these emails. The team joins at the bottom of the ladder, with no entry fee charged on the site.
      </p>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={add.isPending || !f.teamName.trim() || !f.player1Email.trim() || !f.player2Email.trim()}>Add team</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

function MembersPanel({ slug, members }: { slug: string; members: any[] }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["club-manage", slug] });
    qc.invalidateQueries({ queryKey: ["my-clubs"] });
  };
  const onError = (err: any) => toast({ title: "Couldn't do that", description: err.message, variant: "destructive" });

  const addAdmin = useMutation({
    mutationFn: (addr: string) => apiFetch(`/api/clubs/${slug}/admins`, { method: "POST", body: JSON.stringify({ email: addr }) }),
    onSuccess: (d: any) => { toast({ title: `${d.fullName} is now an admin` }); setEmail(""); refresh(); },
    onError,
  });
  const change = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: "admins" | "members" }) =>
      apiFetch(`/api/clubs/${slug}/${kind}/${id}`, { method: "DELETE" }),
    onSuccess: (_d, { kind }) => { toast({ title: kind === "admins" ? "Admin rights removed" : "Removed from the club" }); refresh(); },
    onError,
  });

  const admins = members.filter((m) => m.role === "admin");

  return (
    <div className="space-y-4">
      <Card className="border-primary/10">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Club admins ({admins.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Admins can create events, run sessions, enter scores and edit the club. Add as many as you need.
          </p>
          <form
            className="flex gap-2"
            onSubmit={(e) => { e.preventDefault(); if (email.trim()) addAdmin.mutate(email.trim()); }}
          >
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email of the person's account"
              aria-label="Email of the new admin"
              data-testid="input-add-admin-email"
            />
            <Button type="submit" disabled={addAdmin.isPending || !email.trim()} data-testid="btn-add-admin">Add admin</Button>
          </form>
          <p className="text-xs text-muted-foreground">The person needs an account on the site first.</p>
        </CardContent>
      </Card>

      <Card className="border-primary/10">
        <CardContent className="p-0">
          {members.length === 0 && (
            <p className="p-6 text-center text-sm text-muted-foreground">No members or admins yet.</p>
          )}
          <div className="divide-y">
            {members.map((m: any) => (
              <div key={m.id} className="p-3 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="font-medium text-sm truncate flex items-center gap-2">
                    {m.fullName}
                    {m.role === "admin" && <Badge className="text-xs">Admin</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground truncate">{m.email}{m.phone ? ` · ${m.phone}` : ""} · Joined {new Date(m.joinedAt).toLocaleDateString()}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {m.role === "admin" ? (
                    <Button size="sm" variant="outline" disabled={change.isPending} onClick={() => change.mutate({ id: m.id, kind: "admins" })} data-testid={`btn-remove-admin-${m.id}`}>
                      Remove admin rights
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" disabled={addAdmin.isPending} onClick={() => addAdmin.mutate(m.email)}>
                      Make admin
                    </Button>
                  )}
                  <Button
                    size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={change.isPending}
                    onClick={() => { if (window.confirm(`Remove ${m.fullName} from this club?`)) change.mutate({ id: m.id, kind: "members" }); }}
                    data-testid={`btn-remove-member-${m.id}`}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function ClubManageContent() {
  const [tabState, setTab] = useState(() => new URLSearchParams(window.location.search).get("tab") ?? "ladders");
  const { slug } = useParams<{ slug: string }>();
  const { data: me } = useGetCurrentPlayer();
  // LaddersManager invalidates every query after a change, which refreshes this one too.
  const { data, isLoading, error } = useQuery<any>({
    queryKey: ["club-manage", slug],
    queryFn: () => manageFetch(slug),
    enabled: !!slug,
  });

  if (isLoading) {
    return (
      <MainLayout>
        <div className="max-w-4xl mx-auto py-8 px-4 space-y-4">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </MainLayout>
    );
  }

  if (error || !data) {
    return (
      <MainLayout>
        <div className="max-w-3xl mx-auto py-16 px-4 text-center">
          <p className="text-muted-foreground">{(error as Error)?.message ?? "Club not found."}</p>
          <Button asChild className="mt-4" variant="outline"><Link href="/clubs">Browse Clubs</Link></Button>
        </div>
      </MainLayout>
    );
  }

  const { club, ladders, members, teams } = data;
  // The open tab lives in the address (?tab=mlp), so Back from a league or ladder returns to the same tab.
  const TABS = ["ladders", "weekly", "mlp", "teams", "members", "details"];
  const changeTab = (v: string) => {
    setTab(v);
    const url = new URL(window.location.href);
    if (v === "ladders") url.searchParams.delete("tab"); else url.searchParams.set("tab", v);
    window.history.replaceState(window.history.state, "", url.pathname + url.search);
  };
  const tab = TABS.includes(tabState) ? tabState : "ladders";

  return (
    <MainLayout>
      <div className="max-w-4xl mx-auto py-8 px-4">
        <div className="flex items-start justify-between gap-4 flex-wrap mb-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black flex items-center gap-2">
              <Building2 className="w-7 h-7 text-primary" />
              {club.name}
            </h1>
            <div className="text-sm text-muted-foreground mt-1 flex items-center gap-2">
              Club admin
              {club.status !== "approved" && <Badge variant="secondary">{club.status}</Badge>}
            </div>
          </div>
          {club.status === "approved" && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/clubs/${club.slug}`} className="flex items-center gap-1">
                View public page <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </Button>
          )}
        </div>

        <Tabs value={tab} onValueChange={changeTab}>
          <TabsList className="mb-6 flex-wrap h-auto">
            <TabsTrigger value="ladders">Challenge ladders ({ladders.length})</TabsTrigger>
            <TabsTrigger value="weekly">Weekly ladders</TabsTrigger>
            <TabsTrigger value="mlp">MLP leagues</TabsTrigger>
            <TabsTrigger value="teams">Teams ({teams.length})</TabsTrigger>
            <TabsTrigger value="members">Members ({members.length})</TabsTrigger>
            <TabsTrigger value="details">Club details</TabsTrigger>
          </TabsList>

          <TabsContent value="ladders">
            <LaddersManager ladders={ladders} clubId={club.id} />
            {ladders.length > 0 && <ClubChallengeAdmin slug={club.slug} />}
          </TabsContent>

          <TabsContent value="weekly">
            <SessionLaddersManager clubId={club.id} clubSlug={club.slug} />
          </TabsContent>

          <TabsContent value="mlp">
            <MlpEventsManager clubId={club.id} clubSlug={club.slug} />
          </TabsContent>

          <TabsContent value="teams" className="space-y-4">
            {ladders.length === 0 && (
              <Card><CardContent className="py-8 text-center text-muted-foreground">Create a ladder first.</CardContent></Card>
            )}
            {ladders.map((l: any) => {
              const ladderTeams = teams.filter((t: any) => t.ladderId === l.id);
              return (
                <Card key={l.id} className="border-primary/10">
                  <CardHeader><CardTitle className="text-base">{l.name} ({ladderTeams.length})</CardTitle></CardHeader>
                  <CardContent className="p-0">
                    {ladderTeams.length === 0 ? (
                      <p className="p-4 text-sm text-muted-foreground">
                        {l.activeSeason ? "No teams have joined yet." : "No dates set for this ladder yet."}
                      </p>
                    ) : (
                      <div className="divide-y">
                        {ladderTeams.map((t: any) => (
                          <div key={t.id} className="p-3 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="font-medium text-sm truncate">{t.teamName}</p>
                              <p className="text-xs text-muted-foreground truncate">
                                {[t.player1?.fullName, t.player2?.fullName].filter(Boolean).join(" & ")}
                              </p>
                            </div>
                            <div className="flex gap-2 shrink-0 items-center">
                              <Badge variant="outline" className="text-xs">{t.status}</Badge>
                              {t.paymentStatus !== "not_required" && (
                                <Badge variant="outline" className="text-xs">{String(t.paymentStatus).replace(/_/g, " ")}</Badge>
                              )}
                              {t.status !== "withdrawn" && <RemoveLadderTeamButton team={t} slug={club.slug} canRefund={(me as any)?.role === "admin"} />}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {l.activeSeason && <AddLadderTeamForm ladderId={l.id} slug={club.slug} />}
                  </CardContent>
                </Card>
              );
            })}
          </TabsContent>

          <TabsContent value="members">
            <MembersPanel slug={club.slug} members={members} />
          </TabsContent>

          <TabsContent value="details">
            <ClubDetailsForm club={club} />
          </TabsContent>
        </Tabs>
      </div>
    </MainLayout>
  );
}

// Shrinks the chosen picture in the browser (longest side 400 px) so any phone photo or large logo fits.
// Cuts the empty margin around the logo, then saves it large enough to stay
// sharp on high-density screens (and under the server's 400 KB limit).
function shrinkImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const png = file.type === "image/png";
        const pre = Math.min(1, 2000 / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * pre));
        const h = Math.max(1, Math.round(img.height * pre));
        const src = document.createElement("canvas");
        src.width = w; src.height = h;
        const sctx = src.getContext("2d")!;
        sctx.drawImage(img, 0, 0, w, h);
        const d = sctx.getImageData(0, 0, w, h).data;
        const bg = [d[0], d[1], d[2], d[3]];
        const corner = (x: number, y: number) => { const i = (y * w + x) * 4; return d[i + 3] < 16 ? bg[3] < 16 : bg[3] >= 16 && Math.abs(d[i] - bg[0]) < 20 && Math.abs(d[i + 1] - bg[1]) < 20 && Math.abs(d[i + 2] - bg[2]) < 20; };
        const plain = corner(w - 1, 0) && corner(0, h - 1) && corner(w - 1, h - 1);
        const isBg = (i: number) => d[i + 3] < 16 || (bg[3] >= 16
          && Math.abs(d[i] - bg[0]) < 20 && Math.abs(d[i + 1] - bg[1]) < 20 && Math.abs(d[i + 2] - bg[2]) < 20);
        let x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          if (!isBg((y * w + x) * 4)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        }
        if (!plain || x1 < x0 || y1 < y0) { x0 = 0; y0 = 0; x1 = w - 1; y1 = h - 1; }
        const pad = plain ? Math.round(Math.max(x1 - x0, y1 - y0) * 0.04) : 0;
        x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
        x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
        const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
        let out = "";
        for (const max of [800, 600, 400, 300]) {
          const scale = Math.min(1, max / Math.max(cw, ch));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(cw * scale));
          canvas.height = Math.max(1, Math.round(ch * scale));
          const ctx = canvas.getContext("2d")!;
          ctx.imageSmoothingQuality = "high";
          if (!png) { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height); }
          ctx.drawImage(src, x0, y0, cw, ch, 0, 0, canvas.width, canvas.height);
          out = png ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.92);
          if (out.length < 500_000) break;
        }
        resolve(out);
      } catch { reject(new Error("That file could not be read as an image")); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file could not be read as an image")); };
    img.src = url;
  });
}

function LogoUploader({ club }: { club: any }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["club-manage", club.slug] }); qc.invalidateQueries({ queryKey: ["club", club.slug] }); qc.invalidateQueries({ queryKey: ["clubs"] }); };
  const send = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); toast({ title: done }); refresh(); }
    catch (err: any) { toast({ title: "Error", description: err.message, variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type)) { toast({ title: "Choose a PNG or JPG image", variant: "destructive" }); return; }
    send(async () => apiFetch(`/api/clubs/${club.slug}/logo`, { method: "PUT", body: JSON.stringify({ dataUrl: await shrinkImage(file) }) }), "Logo saved");
  };
  return (
    <div>
      <Label className="text-xs">Logo</Label>
      <div className="mt-1 flex items-center gap-3">
        {club.logoUrl
          ? <img src={club.logoUrl} alt="" className="w-24 h-24 rounded-xl object-contain border bg-white" data-testid="club-logo-preview" />
          : <div className="w-16 h-16 rounded-xl border border-dashed flex items-center justify-center text-[10px] text-muted-foreground">No logo</div>}
        <div className="flex gap-2 flex-wrap">
          <Button asChild variant="outline" size="sm" disabled={busy}>
            <label className="cursor-pointer">
              {busy ? "Saving..." : club.logoUrl ? "Change logo" : "Upload a logo"}
              <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={pick} disabled={busy} data-testid="input-club-logo" />
            </label>
          </Button>
          {club.logoUrl && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => send(() => apiFetch(`/api/clubs/${club.slug}/logo`, { method: "DELETE" }), "Logo removed")}>Remove</Button>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground mt-1">PNG or JPG. Empty space around the logo is trimmed automatically. It is saved as soon as you choose it.</p>
    </div>
  );
}

function ClubDetailsForm({ club }: { club: any }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const initial = () => ({
    name: club.name ?? "", description: club.description ?? "",
    city: club.city ?? "", state: club.state ?? "", address: club.address ?? "", zip: club.zip ?? "",
  });
  const [form, setForm] = useState(initial);
  useEffect(() => { setForm(initial()); }, [club.id]);

  const save = useMutation({
    mutationFn: () => manageFetch(club.slug, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    }),
    onSuccess: () => {
      toast({ title: "Club details saved" });
      qc.invalidateQueries({ queryKey: ["club-manage", club.slug] });
      qc.invalidateQueries({ queryKey: ["club", club.slug] });
      qc.invalidateQueries({ queryKey: ["clubs"] });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const set = (k: keyof ReturnType<typeof initial>) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }));

  return (
    <Card className="border-primary/10">
      <CardContent className="pt-6 space-y-3">
        <div>
          <Label className="text-xs">Club name</Label>
          <Input className="mt-1" value={form.name} onChange={set("name")} data-testid="input-club-name" />
        </div>
        <div>
          <Label className="text-xs">Description</Label>
          <Input className="mt-1" value={form.description} onChange={set("description")} placeholder="A sentence about your club" />
        </div>
        <div>
          <Label className="text-xs">Street address</Label>
          <Input className="mt-1" value={form.address} onChange={set("address")} placeholder="123 Court St" data-testid="input-club-address" />
          <p className="text-xs text-muted-foreground mt-1">Shown on your club page and in the schedule emails sent to players.</p>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <Label className="text-xs">City</Label>
            <Input className="mt-1" value={form.city} onChange={set("city")} />
          </div>
          <div>
            <Label className="text-xs">State</Label>
            <Select value={form.state} onValueChange={(v) => setForm(f => ({ ...f, state: v }))}>
              <SelectTrigger className="mt-1"><SelectValue placeholder="Select state" /></SelectTrigger>
              <SelectContent className="max-h-72">
                {US_STATES.map(s => <SelectItem key={s.code} value={s.code}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">ZIP code</Label>
            <Input className="mt-1" value={form.zip} onChange={set("zip")} data-testid="input-club-zip" />
          </div>
        </div>
        <LogoUploader club={club} />
        <p className="text-xs text-muted-foreground">Page address: pbclubladder.com/clubs/{club.slug}</p>
        <Button onClick={() => save.mutate()} disabled={save.isPending || !form.name.trim()} data-testid="btn-save-club">
          {save.isPending ? "Saving..." : "Save"}
        </Button>
      </CardContent>
    </Card>
  );
}
