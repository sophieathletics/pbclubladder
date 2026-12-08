import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { X } from "lucide-react";
import { formatSessionDate } from "@/lib/session-ladder-labels";

export function SkipDatesInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    if (!draft || value.includes(draft)) return;
    onChange([...value, draft].sort());
    setDraft("");
  };
  return (
    <div>
      <Label className="text-xs">Weeks with no play (optional)</Label>
      <div className="flex gap-2 mt-1">
        <Input type="date" className="w-44" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="No-play date" data-testid="input-mlp-skip-date" />
        <Button type="button" variant="outline" onClick={add} disabled={!draft} data-testid="btn-mlp-add-skip">Add no-play date</Button>
      </div>
      {value.length > 0 && (
        <div className="flex gap-2 flex-wrap mt-2">
          {value.map((d) => (
            <span key={d} className="inline-flex items-center gap-1 text-xs bg-muted rounded-full pl-3 pr-1 py-1">
              No play {formatSessionDate(d)}
              <button type="button" className="rounded-full p-0.5 hover:bg-background" aria-label={`Remove ${formatSessionDate(d)}`} onClick={() => onChange(value.filter((x) => x !== d))}>
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground mt-1">The weeks after a no-play date move back by one week.</p>
    </div>
  );
}
