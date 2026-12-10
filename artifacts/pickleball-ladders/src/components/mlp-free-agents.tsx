import { useState } from "react";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiFetch } from "@/lib/api-base";

type Run = (fn: () => Promise<unknown>, success?: string) => Promise<boolean>;
const genderLabel = (g: string) => (g === "M" ? "Man" : "Woman");

// For a player without a team: put yourself on the list, answer invitations, or leave the list.
export function LookingForTeamCard({ eventId, mine, loggedIn, defaultGender, run }: {
  eventId: string; mine: any | null; loggedIn: boolean; defaultGender: string; run: Run;
}) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ gender: mine?.gender ?? defaultGender, level: mine?.level ?? "", note: mine?.note ?? "" });
  const base = `/api/mlp-events/${eventId}/free-agents`;

  if (mine && !open) {
    return (
      <Card className="mb-5 border-primary/40" data-testid="mlp-free-agent-mine">
        <CardContent className="p-4 space-y-3">
          <div>
            <p className="font-semibold">You are on the list of players looking for a team</p>
            <p className="text-sm text-muted-foreground">
              {genderLabel(mine.gender)}, level {mine.level}. The club can place you on a team, and captains can invite you. Captains see your first name, gender and level only.
            </p>
          </div>
          {(mine.invites ?? []).map((inv: any) => (
            <div key={inv.id} className="rounded-lg bg-primary/5 border border-primary/30 p-3 flex items-center justify-between gap-3 flex-wrap">
              <p className="text-sm font-medium">{inv.teamName} invites you to join their team.</p>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => run(() => apiFetch(`/api/mlp-invites/${inv.id}/accept`, { method: "POST" }), `You joined ${inv.teamName}`)} data-testid={`btn-mlp-invite-accept-${inv.id}`}>Accept</Button>
                <Button size="sm" variant="outline" onClick={() => run(() => apiFetch(`/api/mlp-invites/${inv.id}/decline`, { method: "POST" }), "Invitation declined")}>Decline</Button>
              </div>
            </div>
          ))}
          <div className="flex gap-2 flex-wrap">
            <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Change my details</Button>
            <Button size="sm" variant="ghost" onClick={() => run(() => apiFetch(`${base}/me`, { method: "DELETE" }), "You are off the list")}>Take me off the list</Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="mb-5" data-testid="mlp-free-agent-card">
      <CardHeader className="pb-2"><CardTitle className="text-base">No team yet? Get on the list</CardTitle></CardHeader>
      <CardContent>
        {!loggedIn ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Tell the club you are looking for a team. The club can place you, and captains can invite you.</p>
            <div className="flex gap-2 flex-wrap">
              <Button asChild variant="outline"><Link href={`/login?redirect=${encodeURIComponent(`/mlp/${eventId}`)}`}>Log in</Link></Button>
              <Button asChild variant="outline"><Link href={`/register?redirect=${encodeURIComponent(`/mlp/${eventId}`)}`}>Create an account</Link></Button>
            </div>
          </div>
        ) : !open ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Tell the club you are looking for a team. The club can place you, and captains can invite you.</p>
            <Button variant="outline" onClick={() => setOpen(true)} data-testid="btn-mlp-free-agent">I'm looking for a team</Button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            if (await run(() => apiFetch(base, { method: "POST", body: JSON.stringify(f) }), mine ? "Details saved" : "You are on the list")) setOpen(false);
          }}>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Gender</Label>
                <Select value={f.gender} onValueChange={(gender) => setF({ ...f, gender })}>
                  <SelectTrigger className="mt-1" aria-label="Gender"><SelectValue placeholder="Choose" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="F">Woman</SelectItem>
                    <SelectItem value="M">Man</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Your level</Label>
                <Input className="mt-1" value={f.level} maxLength={40} onChange={(e) => setF({ ...f, level: e.target.value })} placeholder="e.g. 3.5 or Intermediate" data-testid="input-mlp-free-agent-level" />
              </div>
            </div>
            <div>
              <Label className="text-xs">Note for the club (optional)</Label>
              <Input className="mt-1" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. I can sub if no team has a spot" />
            </div>
            <p className="text-xs text-muted-foreground">Captains see your first name, gender and level only. Your email, last name and note are for the club.</p>
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={!f.gender || !f.level.trim()} data-testid="btn-mlp-free-agent-save">{mine ? "Save" : "Add me to the list"}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

// In the Teams tab: the club sees and places every listed player; a captain sees first name, gender and level and can invite.
export function FreeAgentsList({ agents, teams, canManage, canInvite, run }: {
  agents: any[]; teams: any[]; canManage: boolean; canInvite: boolean; run: Run;
}) {
  if (agents.length === 0) return null;
  return (
    <div className="space-y-2 pt-2" data-testid="mlp-free-agents">
      <h3 className="font-semibold">Players looking for a team ({agents.length})</h3>
      <p className="text-xs text-muted-foreground">
        {canManage
          ? "Place a player on a team, or start a new team with that player as captain. A placed player is not marked as paid. Captains see first name, gender and level only, and can send an invitation."
          : canInvite
            ? "Invite a player to your team. They get an email and accept or decline."
            : "The schedule is made: ask the club to add one of these players to your team."}
      </p>
      <Card>
        <CardContent className="p-0 divide-y">
          {agents.map((a) => (canManage
            ? <AdminRow key={a.id} agent={a} teams={teams} run={run} />
            : (
              <div key={a.id} className="p-3 flex items-center justify-between gap-3 flex-wrap">
                <p className="text-sm"><span className="font-medium">{a.firstName}</span> <span className="text-muted-foreground">· {genderLabel(a.gender)} · level {a.level}</span></p>
                {a.myInvite === "pending" ? <Badge variant="outline">Invited</Badge>
                  : a.myInvite === "declined" ? <Badge variant="secondary">Declined</Badge>
                  : canInvite ? (
                    <Button size="sm" variant="outline" onClick={() => run(() => apiFetch(`/api/mlp-free-agents/${a.id}/invite`, { method: "POST" }), `${a.firstName} is invited`)} data-testid={`btn-mlp-invite-${a.id}`}>
                      Invite to my team
                    </Button>
                  ) : null}
              </div>
            )))}
        </CardContent>
      </Card>
    </div>
  );
}

function AdminRow({ agent, teams, run }: { agent: any; teams: any[]; run: Run }) {
  const [target, setTarget] = useState("");
  const [newName, setNewName] = useState("");
  const place = () => run(
    () => apiFetch(`/api/mlp-free-agents/${agent.id}/place`, { method: "POST", body: JSON.stringify(target === "new" ? { newTeamName: newName } : { teamId: target }) }),
    `${agent.firstName} is placed`,
  );
  return (
    <div className="p-3 space-y-2" data-testid={`mlp-free-agent-${agent.id}`}>
      <div>
        <p className="text-sm"><span className="font-medium">{agent.firstName} {agent.lastName}</span> <span className="text-muted-foreground">· {genderLabel(agent.gender)} · level {agent.level}</span></p>
        <p className="text-xs text-muted-foreground">{agent.email}{agent.note ? ` · "${agent.note}"` : ""}</p>
        {(agent.invites ?? []).length > 0 && (
          <p className="text-xs text-muted-foreground">Invited by: {agent.invites.map((i: any) => `${i.teamName}${i.status === "declined" ? " (declined)" : ""}`).join(", ")}</p>
        )}
      </div>
      <div className="flex gap-2 flex-wrap items-center">
        <Select value={target} onValueChange={setTarget}>
          <SelectTrigger className="w-48 h-9" aria-label={`Team for ${agent.firstName}`}><SelectValue placeholder="Place on a team" /></SelectTrigger>
          <SelectContent>
            {teams.filter((t) => !t.withdrawn).map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
            <SelectItem value="new">New team…</SelectItem>
          </SelectContent>
        </Select>
        {target === "new" && <Input className="w-44 h-9" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New team name" aria-label="New team name" />}
        <Button size="sm" disabled={!target || (target === "new" && !newName.trim())} onClick={place} data-testid={`btn-mlp-place-${agent.id}`}>Place</Button>
        <Button size="sm" variant="ghost" onClick={() => { if (window.confirm(`Take ${agent.firstName} off the list?`)) run(() => apiFetch(`/api/mlp-free-agents/${agent.id}`, { method: "DELETE" }), "Removed from the list"); }}>Remove</Button>
      </div>
    </div>
  );
}
