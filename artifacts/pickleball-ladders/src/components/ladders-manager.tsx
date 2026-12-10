import { useState, useEffect } from "react";
import { useCreateLadder, useUpdateLadder, useDeleteLadder } from "@workspace/api-client-react";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Layers } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { US_STATES } from "@/lib/us-states";

export function LaddersManager({ ladders, clubId }: { ladders: any[]; clubId?: string }) {
  const [creating, setCreating] = useState(false);
  const ladderList = ladders;
  const createLadder = useCreateLadder();
  const updateLadder = useUpdateLadder();
  const deleteLadder = useDeleteLadder();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [newLadder, setNewLadder] = useState<{ name: string; description: string; category: "men" | "women" | "mixed" | "coed"; location: string; address: string; city: string; state: string; level: string; isPaid: boolean; entryFeeDollars: string; startDate: string; endDate: string; signupDeadline: string }>({ name: "", description: "", category: "coed", location: "", address: "", city: "", state: "", level: "", isPaid: false, entryFeeDollars: "", startDate: "", endDate: "", signupDeadline: "" });

  const handleCreateLadder = () => {
    if (!newLadder.name) {
      toast({ title: "Ladder name is required", variant: "destructive" });
      return;
    }
    if (!newLadder.city.trim()) {
      toast({ title: "City is required", variant: "destructive" });
      return;
    }
    if (!newLadder.state) {
      toast({ title: "State is required", variant: "destructive" });
      return;
    }
    let entryFeeCents: number | null = null;
    if (newLadder.isPaid) {
      const parsed = parseFloat(newLadder.entryFeeDollars);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        toast({ title: "Enter an entry fee greater than $0, or choose Free.", variant: "destructive" });
        return;
      }
      entryFeeCents = Math.round(parsed * 100);
    }
    createLadder.mutate(
      {
        data: {
          name: newLadder.name,
          description: newLadder.description,
          category: newLadder.category,
          location: newLadder.location || undefined,
          address: newLadder.address || undefined,
          city: newLadder.city.trim(),
          state: newLadder.state,
          level: newLadder.level || undefined,
          entryFeeCents,
          startDate: newLadder.startDate || undefined,
          endDate: newLadder.endDate || undefined,
          signupDeadline: newLadder.signupDeadline || undefined,
          ...(clubId ? { clubId } : {}),
        } as any,
      },
      {
        onSuccess: () => { toast({ title: "Ladder created!" }); qc.invalidateQueries(); setCreating(false); setNewLadder({ name: "", description: "", category: "coed", location: "", address: "", city: "", state: "", level: "", isPaid: false, entryFeeDollars: "", startDate: "", endDate: "", signupDeadline: "" }); },
        onError: (err: any) => toast({ title: "Error", description: err?.data?.error, variant: "destructive" }),
      }
    );
  };

  return (
    <div className="space-y-4">
        <Card className="border-primary/10">
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0"><CardTitle className="text-base flex items-center gap-2"><Layers className="w-4 h-4" /> Ladders</CardTitle>
          {!creating && <Button size="sm" onClick={() => setCreating(true)} data-testid="btn-open-create-ladder">Create a ladder</Button>}
        </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {ladderList.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">No ladders yet.</p>
              ) : ladderList.map((l: any) => (
                <LadderRow key={l.id} ladder={l} onUpdate={updateLadder} onDelete={deleteLadder} />
              ))}
            </div>
          </CardContent>
        </Card>

{creating && (<>
        <Card className="border-primary/10">
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0"><CardTitle className="text-base">Create New Ladder</CardTitle>
          <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>Cancel</Button>
        </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Label className="text-xs">Name</Label>
              <Input value={newLadder.name} onChange={e => setNewLadder(p => ({ ...p, name: e.target.value }))} placeholder="e.g. Men's 3.5" className="mt-1" data-testid="input-new-ladder-name" />
            </div>
            <div>
              <Label className="text-xs">Description (optional)</Label>
              <Input value={newLadder.description} onChange={e => setNewLadder(p => ({ ...p, description: e.target.value }))} placeholder="Short description of this ladder" className="mt-1" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">City <span className="text-destructive">*</span></Label>
                <Input value={newLadder.city} onChange={e => setNewLadder(p => ({ ...p, city: e.target.value }))} placeholder="e.g. Austin" className="mt-1" data-testid="input-new-ladder-city" />
              </div>
              <div>
                <Label className="text-xs">State <span className="text-destructive">*</span></Label>
                <Select value={newLadder.state} onValueChange={(v) => setNewLadder(p => ({ ...p, state: v }))}>
                  <SelectTrigger className="mt-1" data-testid="select-new-ladder-state"><SelectValue placeholder="Select state" /></SelectTrigger>
                  <SelectContent className="max-h-72">
                    {US_STATES.map(s => <SelectItem key={s.code} value={s.code}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Location name (optional)</Label>
                <Input value={newLadder.location} onChange={e => setNewLadder(p => ({ ...p, location: e.target.value }))} placeholder="e.g. Westside Courts" className="mt-1" data-testid="input-new-ladder-location" />
              </div>
              <div>
                <Label className="text-xs">Level (optional)</Label>
                <Input value={newLadder.level} onChange={e => setNewLadder(p => ({ ...p, level: e.target.value }))} placeholder="e.g. 3.5, 4.0, Beginner" className="mt-1" data-testid="input-new-ladder-level" />
              </div>
            </div>
            <div>
              <Label className="text-xs">Street address (optional, opens in Google Maps)</Label>
              <Input value={newLadder.address} onChange={e => setNewLadder(p => ({ ...p, address: e.target.value }))} placeholder="123 Court St" className="mt-1" data-testid="input-new-ladder-address" />
            </div>
            <div>
              <Label className="text-xs">Pricing</Label>
              <div className="grid grid-cols-2 gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => setNewLadder(p => ({ ...p, isPaid: false, entryFeeDollars: "" }))}
                  className={`px-3 py-2 rounded-md border text-sm font-medium transition-colors ${!newLadder.isPaid ? "border-primary bg-primary/10 text-primary" : "border-input bg-background hover:bg-muted/50"}`}
                  data-testid="btn-ladder-free"
                >
                  Free
                </button>
                <button
                  type="button"
                  onClick={() => setNewLadder(p => ({ ...p, isPaid: true }))}
                  className={`px-3 py-2 rounded-md border text-sm font-medium transition-colors ${newLadder.isPaid ? "border-primary bg-primary/10 text-primary" : "border-input bg-background hover:bg-muted/50"}`}
                  data-testid="btn-ladder-paid"
                >
                  Paid Entry
                </button>
              </div>
              {newLadder.isPaid && (
                <div className="mt-2">
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={newLadder.entryFeeDollars}
                      onChange={e => setNewLadder(p => ({ ...p, entryFeeDollars: e.target.value }))}
                      placeholder="25.00"
                      className="pl-7"
                      data-testid="input-new-ladder-fee"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">Players will be charged this amount via Stripe to join.</p>
                </div>
              )}
            </div>
            <div>
              <Label className="text-xs">Category</Label>
              <Select value={newLadder.category} onValueChange={(v) => setNewLadder(p => ({ ...p, category: v as any }))}>
                <SelectTrigger className="mt-1" data-testid="select-new-ladder-category"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="men">Men's</SelectItem>
                  <SelectItem value="women">Women's</SelectItem>
                  <SelectItem value="mixed">Mixed (1 man + 1 woman per team)</SelectItem>
                  <SelectItem value="coed">Co-ed (any combination)</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground mt-1">
                {newLadder.category === "men" && "Only male players can join."}
                {newLadder.category === "women" && "Only female players can join."}
                {newLadder.category === "mixed" && "Each team must have one man and one woman."}
                {newLadder.category === "coed" && "Open to any combination of players."}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs">Start Date</Label>
                <Input type="date" className="mt-1" value={newLadder.startDate} onChange={e => setNewLadder(p => ({ ...p, startDate: e.target.value }))} />
              </div>
              <div>
                <Label className="text-xs">End Date</Label>
                <Input type="date" className="mt-1" value={newLadder.endDate} onChange={e => setNewLadder(p => ({ ...p, endDate: e.target.value }))} />
              </div>
              <div>
                <Label className="text-xs">Signup Deadline</Label>
                <Input type="date" className="mt-1" value={newLadder.signupDeadline} onChange={e => setNewLadder(p => ({ ...p, signupDeadline: e.target.value }))} />
                <p className="text-xs text-muted-foreground mt-1">Last day players can join.</p>
              </div>
            </div>
            <Button onClick={handleCreateLadder} disabled={createLadder.isPending} data-testid="btn-create-ladder">
              {createLadder.isPending && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
              Create Ladder
            </Button>
          </CardContent>
        </Card>
      </>)}
    </div>
  );
}

function LadderRow({ ladder, onUpdate, onDelete }: { ladder: any; onUpdate: ReturnType<typeof useUpdateLadder>; onDelete: ReturnType<typeof useDeleteLadder> }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(ladder.name);
  const [description, setDescription] = useState(ladder.description ?? "");
  const [category, setCategory] = useState<"men" | "women" | "mixed" | "coed">(ladder.category ?? "coed");
  const [location, setLocation] = useState(ladder.location ?? "");
  const [address, setAddress] = useState(ladder.address ?? "");
  const [city, setCity] = useState(ladder.city ?? "");
  const [stateCode, setStateCode] = useState(ladder.state ?? "");
  const [level, setLevel] = useState(ladder.level ?? "");
  const [feeDollars, setFeeDollars] = useState(ladder.entryFeeCents != null ? (ladder.entryFeeCents / 100).toFixed(2) : "");
  const [isActive, setIsActive] = useState(ladder.isActive);
  const [startDate, setStartDate] = useState(ladder.activeSeason?.startDate ?? "");
  const [endDate, setEndDate] = useState(ladder.activeSeason?.endDate ?? "");
  const [signupDeadline, setSignupDeadline] = useState(ladder.activeSeason?.signupDeadline ?? "");
  const { toast } = useToast();
  const qc = useQueryClient();

  // Sync date fields when the ladder prop refreshes after a save
  useEffect(() => {
    setStartDate(ladder.activeSeason?.startDate ?? "");
    setEndDate(ladder.activeSeason?.endDate ?? "");
    setSignupDeadline(ladder.activeSeason?.signupDeadline ?? "");
  }, [ladder.activeSeason?.startDate, ladder.activeSeason?.endDate, ladder.activeSeason?.signupDeadline]);

  const handleSave = () => {
    if (!city.trim()) { toast({ title: "City is required", variant: "destructive" }); return; }
    if (!stateCode) { toast({ title: "State is required", variant: "destructive" }); return; }
    onUpdate.mutate(
      {
        id: ladder.id,
        data: {
          name, description, isActive, category,
          location: location || undefined,
          address: address || undefined,
          city: city.trim(),
          state: stateCode,
          level: level || undefined,
          entryFeeCents: feeDollars === "" ? null : Math.round(parseFloat(feeDollars) * 100),
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          signupDeadline: signupDeadline || undefined,
        } as any,
      },
      {
        onSuccess: () => { toast({ title: "Ladder updated" }); qc.invalidateQueries(); setEditing(false); },
        onError: (err: any) => toast({ title: "Error", description: err?.data?.error, variant: "destructive" }),
      }
    );
  };

  if (editing) {
    return (
      <div className="p-3 space-y-2">
        <Input value={name} onChange={e => setName(e.target.value)} placeholder="Name" />
        <Input value={description} onChange={e => setDescription(e.target.value)} placeholder="Description" />
        <div className="grid grid-cols-2 gap-2">
          <Input value={city} onChange={e => setCity(e.target.value)} placeholder="City *" />
          <Select value={stateCode} onValueChange={setStateCode}>
            <SelectTrigger><SelectValue placeholder="State *" /></SelectTrigger>
            <SelectContent className="max-h-72">
              {US_STATES.map(s => <SelectItem key={s.code} value={s.code}>{s.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Input value={location} onChange={e => setLocation(e.target.value)} placeholder="Location name" />
          <Input value={level} onChange={e => setLevel(e.target.value)} placeholder="Level" />
        </div>
        <Input value={address} onChange={e => setAddress(e.target.value)} placeholder="Street address (opens in Google Maps)" />
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setFeeDollars("")}
            className={`px-3 py-2 rounded-md border text-sm font-medium ${feeDollars === "" ? "border-primary bg-primary/10 text-primary" : "border-input bg-background"}`}
          >Free</button>
          <button
            type="button"
            onClick={() => setFeeDollars(feeDollars === "" ? "25.00" : feeDollars)}
            className={`px-3 py-2 rounded-md border text-sm font-medium ${feeDollars !== "" ? "border-primary bg-primary/10 text-primary" : "border-input bg-background"}`}
          >Paid</button>
        </div>
        {feeDollars !== "" && (
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
            <Input type="number" min="0" step="0.01" value={feeDollars} onChange={e => setFeeDollars(e.target.value)} placeholder="25.00" className="pl-7" />
          </div>
        )}
        <Select value={category} onValueChange={(v) => setCategory(v as any)}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="men">Men's</SelectItem>
            <SelectItem value="women">Women's</SelectItem>
            <SelectItem value="mixed">Mixed (1 man + 1 woman)</SelectItem>
            <SelectItem value="coed">Co-ed</SelectItem>
          </SelectContent>
        </Select>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <Label className="text-xs">Start Date</Label>
            <Input type="date" className="mt-1" value={startDate} onChange={e => setStartDate(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">End Date</Label>
            <Input type="date" className="mt-1" value={endDate} onChange={e => setEndDate(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">Signup Deadline</Label>
            <Input type="date" className="mt-1" value={signupDeadline} onChange={e => setSignupDeadline(e.target.value)} />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} />
          Active
        </label>
        <div className="flex gap-2">
          <Button size="sm" onClick={handleSave} disabled={onUpdate.isPending}>Save</Button>
          <Button size="sm" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
        </div>
      </div>
    );
  }

  const categoryLabel: Record<string, string> = { men: "Men's", women: "Women's", mixed: "Mixed", coed: "Co-ed" };
  const cat = ladder.category ?? "coed";

  return (
    <div className="p-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="font-medium text-sm">{ladder.name}</p>
          <Badge variant="outline" className="text-xs">{categoryLabel[cat]}</Badge>
          {ladder.level && <Badge variant="outline" className="text-xs">Level {ladder.level}</Badge>}
          {ladder.entryFeeCents != null && <Badge variant="outline" className="text-xs">${(ladder.entryFeeCents / 100).toFixed(2)}</Badge>}
          {!ladder.isActive && <Badge variant="secondary" className="text-xs">Inactive</Badge>}
          {ladder.activeSeason && <Badge variant="outline" className="text-xs">{ladder.activeSeason.name}</Badge>}
        </div>
        {(ladder.city || ladder.state) && (
          <p className="text-xs text-muted-foreground">📍 {[ladder.city, ladder.state].filter(Boolean).join(", ")}{ladder.location ? ` — ${ladder.location}` : ""}</p>
        )}
        {!ladder.city && !ladder.state && ladder.location && <p className="text-xs text-muted-foreground">📍 {ladder.location}</p>}
        {ladder.address && <p className="text-xs text-muted-foreground truncate">🗺️ {ladder.address}</p>}
        {ladder.description && <p className="text-xs text-muted-foreground truncate">{ladder.description}</p>}
        {ladder.activeSeason && (
          <p className="text-xs text-muted-foreground">
            📅 {ladder.activeSeason.startDate} → {ladder.activeSeason.endDate}
            {ladder.activeSeason.signupDeadline && ` · Signup closes ${ladder.activeSeason.signupDeadline}`}
          </p>
        )}
      </div>
      <div className="flex gap-2 shrink-0">
        <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Edit</Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button size="sm" variant="destructive">Delete</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete "{ladder.name}"?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently delete the ladder and all its seasons, teams, challenges and matches. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => onDelete.mutate({ id: ladder.id }, {
                  onSuccess: () => { toast({ title: "Ladder deleted" }); qc.invalidateQueries(); },
                  onError: (err: any) => toast({ title: "Error", description: err?.data?.error, variant: "destructive" }),
                })}
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

