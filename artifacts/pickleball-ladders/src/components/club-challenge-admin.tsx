import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiFetch } from "@/lib/api-base";
import { DisputeCard } from "@/components/dispute-card";

// Challenge ladder upkeep for a club's own admins: score disputes and automatic inactivity drops.
export function ClubChallengeAdmin({ slug }: { slug: string }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: disputes } = useQuery<any[]>({ queryKey: ["club-disputes", slug], queryFn: () => apiFetch(`/api/clubs/${slug}/disputes`) });
  const { data: drops } = useQuery<any[]>({ queryKey: ["club-inactivity", slug], queryFn: () => apiFetch(`/api/clubs/${slug}/inactivity`) });
  const resolve = useMutation({
    mutationFn: ({ matchId, body }: { matchId: string; body: any }) =>
      apiFetch(`/api/admin/disputes/${matchId}/resolve`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => { toast({ title: "Dispute resolved" }); qc.invalidateQueries(); },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });
  const list = disputes ?? [];
  const dropList = drops ?? [];

  return (
    <div className="space-y-4 mt-4">
      <Card className={list.length > 0 ? "border-orange-300" : "border-primary/10"}>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            Score disputes {list.length > 0 && <Badge variant="destructive">{list.length}</Badge>}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {list.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open disputes. When a team contests a challenge ladder score, it shows up here for you to settle.</p>
          ) : list.map((d: any) => (
            <DisputeCard
              key={d.matchResult?.id}
              dispute={d}
              isPending={resolve.isPending}
              onResolve={(matchId, action) => resolve.mutate({ matchId, body: { action } })}
              onOverride={(matchId, correctedGames, winnerTeamId) => resolve.mutate({ matchId, body: { action: "correct", correctedGames, winnerTeamId } })}
            />
          ))}
        </CardContent>
      </Card>

      {dropList.length > 0 && (
        <Card className="border-primary/10">
          <CardHeader><CardTitle className="text-base">Dropped for inactivity</CardTitle></CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {dropList.map((d: any) => (
                <div key={d.id} className="p-3 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-medium">{d.teamName}</p>
                    <p className="text-xs text-muted-foreground">{new Date(d.droppedAt).toLocaleDateString()}</p>
                  </div>
                  <p className="text-muted-foreground">#{d.oldPosition} → #{d.newPosition}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// "Remove" on a challenge ladder team. Refunds are for the platform owner only.
export function RemoveLadderTeamButton({ team, slug, canRefund }: { team: any; slug: string; canRefund: boolean }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: (refund: boolean) => apiFetch(`/api/admin/teams/${team.id}/remove`, { method: "POST", body: JSON.stringify({ refund }) }),
    onSuccess: () => { toast({ title: `${team.teamName} removed`, description: "Both players were told by email." }); qc.invalidateQueries({ queryKey: ["club-manage", slug] }); qc.invalidateQueries(); },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });
  const paid = team.paymentStatus && team.paymentStatus !== "not_required" && team.paymentStatus !== "unpaid";
  return (
    <Button size="sm" variant="outline" className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10" disabled={remove.isPending}
      data-testid={`btn-remove-ladder-team-${team.id}`}
      onClick={() => {
        if (!confirm(`Remove ${team.teamName} from the ladder? The team loses its position and both players are told by email.`)) return;
        const refund = canRefund && paid ? confirm("Also refund the entry fees this team paid? OK = refund, Cancel = no refund.") : false;
        remove.mutate(refund);
      }}>
      Remove
    </Button>
  );
}
