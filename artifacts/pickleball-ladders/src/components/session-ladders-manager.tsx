import { useState } from "react";
import { Link } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { CalendarDays, ArrowRight } from "lucide-react";
import { apiFetch } from "@/lib/api-base";
import { PARTNER_LABEL, COURT_LABEL, formatSessionDate } from "@/lib/session-ladder-labels";
import { seasonDates } from "@/lib/mlp-labels";
import { SkipDatesInput } from "@/components/skip-dates-input";

const emptyForm = {
  name: "", location: "", startTime: "", partnerMode: "rotating", courtMode: "updown",
  courts: "4", gamePoints: "11", firstDate: "", weeks: "1", maxPlayers: "",
};

export function SessionLaddersManager({ clubId, clubSlug }: { clubId: string; clubSlug: string }) {
  const [creating, setCreating] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState(emptyForm);
  const [skipDates, setSkipDates] = useState<string[]>([]);
  const set = (k: keyof typeof emptyForm) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const { data: ladders } = useQuery<any[]>({
    queryKey: ["session-ladders", clubSlug],
    queryFn: () => apiFetch(`/api/session-ladders?club=${encodeURIComponent(clubSlug)}`),
  });

  const weeks = Math.max(1, Math.min(52, parseInt(form.weeks, 10) || 1));
  const dates = form.firstDate ? seasonDates(form.firstDate, weeks, skipDates).weeks : [];

  const create = useMutation({
    mutationFn: () => apiFetch("/api/session-ladders", {
      method: "POST",
      body: JSON.stringify({
        clubId, name: form.name, location: form.location, startTime: form.startTime,
        partnerMode: form.partnerMode, courtMode: form.courtMode,
        courts: Number(form.courts), gamePoints: Number(form.gamePoints), dates,
        maxPlayers: form.maxPlayers.trim() === "" ? null : Number(form.maxPlayers),
      }),
    }),
    onSuccess: () => {
      setCreating(false);
      // closed after a successful create
      toast({ title: "Weekly ladder created" });
      setForm(emptyForm);
      setSkipDates([]);
      qc.invalidateQueries({ queryKey: ["session-ladders", clubSlug] });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  return (
    <div className="space-y-4">
      <Card className="border-primary/10">
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0"><CardTitle className="text-base flex items-center gap-2"><CalendarDays className="w-4 h-4" /> Weekly ladders</CardTitle>
          {!creating && <Button size="sm" onClick={() => setCreating(true)} data-testid="btn-open-create-weekly">Create a weekly ladder</Button>}
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y">
            {(ladders ?? []).length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No weekly ladders yet.</p>
            ) : ladders!.map((l) => (
              <div key={l.id} className="p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-medium text-sm">{l.name}</p>
                    <Badge variant="outline" className="text-xs">{PARTNER_LABEL[l.partnerMode]}</Badge>
                    <Badge variant="outline" className="text-xs">{COURT_LABEL[l.courtMode]}</Badge>
                    {!l.isActive && <Badge variant="secondary" className="text-xs">Inactive</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {l.maxPlayers ? `${l.entryCount} of ${l.maxPlayers}` : l.entryCount} {l.partnerMode === "fixed" ? "pairs" : "players"}{l.waitingCount > 0 ? ` (+${l.waitingCount} waiting)` : ""} · {l.sessions.length} {l.sessions.length === 1 ? "session" : "sessions"}
                    {l.sessions[0] ? ` · starts ${formatSessionDate(l.sessions[0].date)}${l.startTime ? `, ${l.startTime}` : ""}` : l.startTime ? ` · ${l.startTime}` : ""}
                  </p>
                </div>
                <Button size="sm" variant="outline" asChild className="shrink-0" data-testid={`btn-open-weekly-${l.id}`}>
                  <Link href={`/weekly/${l.id}`} className="flex items-center gap-1">Open <ArrowRight className="w-3.5 h-3.5" /></Link>
                </Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

{creating && (<>
      <Card className="border-primary/10">
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0"><CardTitle className="text-base">Create a weekly ladder</CardTitle>
          <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>Cancel</Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Everyone meets at a set time. The app assigns courts each round and keeps the standings. Use one week for a single event, or several for a series.
          </p>
          <div>
            <Label className="text-xs">Name</Label>
            <Input className="mt-1" value={form.name} onChange={(e) => set("name")(e.target.value)} placeholder="e.g. Tuesday Night Ladder" data-testid="input-weekly-name" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">Partners</Label>
              <Select value={form.partnerMode} onValueChange={set("partnerMode")}>
                <SelectTrigger className="mt-1" data-testid="select-weekly-partner"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="rotating">Rotating partners (individual ranking)</SelectItem>
                  <SelectItem value="fixed">Fixed partner (pairs ranking)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Format</Label>
              <Select value={form.courtMode} onValueChange={set("courtMode")}>
                <SelectTrigger className="mt-1" data-testid="select-weekly-court"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="updown">Up-and-down courts (winners move up)</SelectItem>
                  <SelectItem value="mixer">Mixer (shuffled every round)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {form.courtMode === "updown" && form.partnerMode === "rotating" && "Four players per court play three games, one with each partner. The best of each court moves up, the last moves down."}
            {form.courtMode === "updown" && form.partnerMode === "fixed" && "Two pairs per court play one game. The winner moves up a court, the loser moves down."}
            {form.courtMode === "mixer" && form.partnerMode === "rotating" && "One game per round. Partners and opponents are reshuffled each round, avoiding repeats."}
            {form.courtMode === "mixer" && form.partnerMode === "fixed" && "One game per round. Each pair meets a new pair every round."}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <Label className="text-xs">First date</Label>
              <Input type="date" className="mt-1" value={form.firstDate} onChange={(e) => set("firstDate")(e.target.value)} data-testid="input-weekly-date" />
            </div>
            <div>
              <Label className="text-xs">Number of weeks</Label>
              <Input type="number" min="1" max="52" className="mt-1" value={form.weeks} onChange={(e) => set("weeks")(e.target.value)} data-testid="input-weekly-weeks" />
            </div>
            <div>
              <Label className="text-xs">Courts available</Label>
              <Input type="number" min="1" max="50" className="mt-1" value={form.courts} onChange={(e) => set("courts")(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Games to</Label>
              <Input type="number" min="1" max="99" className="mt-1" value={form.gamePoints} onChange={(e) => set("gamePoints")(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <Label className="text-xs">Maximum {form.partnerMode === "fixed" ? "pairs" : "players"} <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input type="number" min="2" max="500" className="mt-1" value={form.maxPlayers} onChange={(e) => set("maxPlayers")(e.target.value)}
                placeholder="No limit" data-testid="input-weekly-max" />
              <p className="text-xs text-muted-foreground mt-1">
                {Number(form.courts) > 0 && `${form.courts} ${Number(form.courts) === 1 ? "court holds" : "courts hold"} ${Number(form.courts) * (form.partnerMode === "fixed" ? 2 : 4)} ${form.partnerMode === "fixed" ? "pairs" : "players"} at a time. `}
                Once the maximum is reached, people join a waiting list and move in automatically when a spot opens. Anyone above what the courts hold sits out a round in turn.
              </p>
            </div>
          </div>
          {weeks > 1 && <SkipDatesInput value={skipDates} onChange={setSkipDates} />}
          {dates.length > 1 && (
            <p className="text-xs text-muted-foreground">Sessions: {dates.map(formatSessionDate).join(", ")}. You can change dates later.</p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">Start time (optional)</Label>
              <Input className="mt-1" value={form.startTime} onChange={(e) => set("startTime")(e.target.value)} placeholder="e.g. 6:30 PM" />
            </div>
            <div>
              <Label className="text-xs">Location (optional)</Label>
              <Input className="mt-1" value={form.location} onChange={(e) => set("location")(e.target.value)} placeholder="e.g. Courts 1 to 4" />
            </div>
          </div>
          <Button onClick={() => create.mutate()} disabled={create.isPending || !form.name.trim() || dates.length === 0} data-testid="btn-create-weekly">
            {create.isPending ? "Creating..." : "Create weekly ladder"}
          </Button>
        </CardContent>
      </Card>
      </>)}
    </div>
  );
}
