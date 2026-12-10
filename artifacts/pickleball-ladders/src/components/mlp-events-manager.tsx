import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Users, ArrowRight } from "lucide-react";
import { apiFetch } from "@/lib/api-base";
import { formatSessionDate } from "@/lib/session-ladder-labels";
import { seasonDates } from "@/lib/mlp-labels";
import { SkipDatesInput } from "@/components/skip-dates-input";

const emptyForm = { name: "", gamePoints: "15", firstDate: "", startTime: "", location: "", regularWeeks: "7", maxTeams: "8", signup: "admin" };

export function MlpEventsManager({ clubId, clubSlug }: { clubId: string; clubSlug: string }) {
  const [creating, setCreating] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState(emptyForm);
  const [skipDates, setSkipDates] = useState<string[]>([]);
  const set = (k: keyof typeof emptyForm) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const { data: events } = useQuery<any[]>({
    queryKey: ["mlp-events", clubSlug],
    queryFn: () => apiFetch(`/api/mlp-events?club=${encodeURIComponent(clubSlug)}`),
  });

  const create = useMutation({
    mutationFn: () => apiFetch("/api/mlp-events", {
      method: "POST",
      body: JSON.stringify({ clubId, ...form, gamePoints: Number(form.gamePoints), skipDates, signupOpen: form.signup === "open" }),
    }),
    onSuccess: () => {
      setCreating(false);
      // closed after a successful create
      toast({ title: "League created", description: "Open it to add the teams." });
      setForm(emptyForm);
      setSkipDates([]);
      qc.invalidateQueries({ queryKey: ["mlp-events", clubSlug] });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const [, setLocation] = useLocation();
  const demo = useMutation({
    mutationFn: () => apiFetch("/api/mlp-events/demo", { method: "POST", body: JSON.stringify({ clubId }) }),
    onSuccess: (e: any) => {
      qc.invalidateQueries({ queryKey: ["mlp-events", clubSlug] });
      setLocation(`/mlp/${e.id}`);
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  return (
    <div className="space-y-4">
      <Card className="border-primary/10">
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0"><CardTitle className="text-base flex items-center gap-2"><Users className="w-4 h-4" /> MLP leagues</CardTitle>
          {!creating && <Button size="sm" onClick={() => setCreating(true)} data-testid="btn-open-create-mlp">Create an MLP league</Button>}
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y">
            {(events ?? []).length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No MLP leagues yet.</p>
            ) : events!.map((e) => (
              <div key={e.id} className="p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-medium text-sm">{e.name}</p>
                    <Badge variant="outline" className="text-xs">Games to {e.gamePoints}</Badge>
                    {!e.isActive && <Badge variant="secondary" className="text-xs">Hidden</Badge>}
                    {e.signupOpen && e.weekCount === 0 && <Badge variant="outline" className="text-xs">Sign-up open</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {e.maxTeams ? `${e.teamCount} of ${e.maxTeams} teams` : `${e.teamCount} ${e.teamCount === 1 ? "team" : "teams"}`}
                    {e.weekCount > 0 ? ` · ${e.weekCount} weeks + championship day` : " · schedule not made yet"}
                    {e.firstDate ? ` · starts ${formatSessionDate(e.firstDate)}${e.startTime ? `, ${e.startTime}` : ""}` : e.startTime ? ` · ${e.startTime}` : ""}
                  </p>
                </div>
                <Button size="sm" variant="outline" asChild className="shrink-0" data-testid={`btn-open-mlp-${e.id}`}>
                  <Link href={`/mlp/${e.id}`} className="flex items-center gap-1">Open <ArrowRight className="w-3.5 h-3.5" /></Link>
                </Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

{creating && (<>
      <Card>
        <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <p className="font-medium text-sm">Try it first with a demo league</p>
            <p className="text-xs text-muted-foreground">Creates a practice league with 8 made-up teams. Players can't see it and no email is sent. Delete it when you are done.</p>
          </div>
          <Button variant="outline" size="sm" disabled={demo.isPending} onClick={() => demo.mutate()} data-testid="btn-mlp-demo">Create a demo league</Button>
        </CardContent>
      </Card>

      <Card className="border-primary/10">
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0"><CardTitle className="text-base">Create an MLP league</CardTitle>
          <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>Cancel</Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Teams of four or more play one match a week: women's doubles, men's doubles and two mixed games, with a singles dreambreaker at 2-2.
            You choose the number of round-robin weeks. Championship day follows: every team plays for its final place, from the final and bronze match down.
          </p>
          <div>
            <Label className="text-xs">Name</Label>
            <Input className="mt-1" value={form.name} onChange={(e) => set("name")(e.target.value)} placeholder="e.g. Spring MLP League" data-testid="input-mlp-name" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">Games to (rally scoring)</Label>
              <Select value={form.gamePoints} onValueChange={set("gamePoints")}>
                <SelectTrigger className="mt-1" data-testid="select-mlp-points"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="15">15</SelectItem>
                  <SelectItem value="21">21</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">First week</Label>
              <Input type="date" className="mt-1" value={form.firstDate} onChange={(e) => set("firstDate")(e.target.value)} data-testid="input-mlp-date" />
            </div>
            <div>
              <Label className="text-xs">Round-robin weeks</Label>
              <Input type="number" min="1" max="30" className="mt-1" value={form.regularWeeks} onChange={(e) => set("regularWeeks")(e.target.value)} data-testid="input-mlp-weeks" />
            </div>
            <div>
              <Label className="text-xs">Maximum teams</Label>
              <Input type="number" min="2" max="64" className="mt-1" value={form.maxTeams} onChange={(e) => set("maxTeams")(e.target.value)} data-testid="input-mlp-max-teams" />
            </div>
            <div>
              <Label className="text-xs">Start time (optional)</Label>
              <Input className="mt-1" value={form.startTime} onChange={(e) => set("startTime")(e.target.value)} placeholder="e.g. 7:00 PM" />
            </div>
            <div>
              <Label className="text-xs">Location (optional)</Label>
              <Input className="mt-1" value={form.location} onChange={(e) => set("location")(e.target.value)} placeholder="e.g. Courts 1 to 4" />
            </div>
          </div>
          <div>
            <Label className="text-xs">Team sign-up</Label>
            <Select value={form.signup} onValueChange={set("signup")}>
              <SelectTrigger className="mt-1" data-testid="select-mlp-signup"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="admin">Only club admins add teams</SelectItem>
                <SelectItem value="open">Captains can sign up their team on the site</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground mt-1">Club admins can always add teams. You can open or close sign-up later in the league's Settings. No payment is taken on the site.</p>
          </div>
          <SkipDatesInput value={skipDates} onChange={setSkipDates} />
          {form.firstDate && Number(form.regularWeeks) > 0 && (() => {
            const d = seasonDates(form.firstDate, Math.min(30, Number(form.regularWeeks)), skipDates);
            return (
              <p className="text-xs rounded-md bg-muted px-3 py-2" data-testid="mlp-dates-preview">
                Round-robin weeks: {d.weeks.map(formatSessionDate).join(", ")}. Championship day: {formatSessionDate(d.championship)}.
              </p>
            );
          })()}
          <p className="text-xs text-muted-foreground">
            {form.regularWeeks ? `${form.regularWeeks} round-robin ${form.regularWeeks === "1" ? "week" : "weeks"}, then championship day: ${Number(form.regularWeeks) + 1} play dates in all.` : "Leave the weeks empty to have every team meet every other team once."}
            {" "}With fewer teams than weeks, teams meet more than once.
          </p>
          <Button onClick={() => create.mutate()} disabled={create.isPending || !form.name.trim() || !form.firstDate} data-testid="btn-create-mlp">
            {create.isPending ? "Creating..." : "Create league"}
          </Button>
        </CardContent>
      </Card>
      </>)}
    </div>
  );
}
