import { API_BASE } from "@/lib/api-base";
import { useState } from "react";
import { Link } from "wouter";
import { MainLayout } from "@/components/layout/main-layout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Trophy, CheckCircle2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { STATE_NAME } from "@/lib/us-states";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export default function ClubApply() {
  const { toast } = useToast();
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    name: "", slug: "", city: "", state: "", description: "",
    contactName: "", contactEmail: "",
  });

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }));

  const autoSlug = (name: string) =>
    name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const name = e.target.value;
    setForm(f => ({ ...f, name, slug: f.slug || autoSlug(name) }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const r = await fetch(API_BASE + "/api/clubs/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await r.json();
      if (!r.ok) { toast({ title: "Error", description: data.error, variant: "destructive" }); return; }
      setSubmitted(true);
    } catch {
      toast({ title: "Error", description: "Something went wrong. Please try again.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <MainLayout>
        <div className="max-w-lg mx-auto py-16 px-4 text-center">
          <div className="inline-flex w-16 h-16 bg-primary/10 rounded-full items-center justify-center mb-4">
            <CheckCircle2 className="w-8 h-8 text-primary" />
          </div>
          <h1 className="text-2xl font-bold mb-2">Application submitted!</h1>
          <p className="text-muted-foreground mb-6">
            We'll review your application and get back to you by email within 1–2 business days.
          </p>
          <Button asChild variant="outline">
            <Link href="/clubs">Browse Clubs</Link>
          </Button>
        </div>
      </MainLayout>
    );
  }

  const states = Object.entries(STATE_NAME).sort((a, b) => a[1].localeCompare(b[1]));

  return (
    <MainLayout>
      <div className="max-w-lg mx-auto py-8 px-4">
        <div className="text-center mb-8">
          <div className="inline-flex w-12 h-12 bg-primary/10 rounded-full items-center justify-center mb-3">
            <Trophy className="w-6 h-6 text-primary" />
          </div>
          <h1 className="text-2xl font-bold mb-1">Start a Club</h1>
          <p className="text-muted-foreground text-sm">
            Create your own ladder community on PB Club Ladder. $50/month after approval.
          </p>
        </div>

        <Card>
          <CardContent className="p-6">
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="name">Club name *</Label>
                <Input id="name" value={form.name} onChange={handleNameChange} placeholder="Riverside Pickleball Club" required />
              </div>

              <div className="space-y-2">
                <Label htmlFor="slug">Club URL *</Label>
                <div className="flex items-center gap-1">
                  <span className="text-sm text-muted-foreground whitespace-nowrap">pbclubladder.com/clubs/</span>
                  <Input
                    id="slug"
                    value={form.slug}
                    onChange={e => setForm(f => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") }))}
                    placeholder="riverside"
                    required
                    className="flex-1"
                  />
                </div>
                <p className="text-xs text-muted-foreground">Only lowercase letters, numbers and hyphens.</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="city">City</Label>
                  <Input id="city" value={form.city} onChange={set("city")} placeholder="Springfield" />
                </div>
                <div className="space-y-2">
                  <Label>State</Label>
                  <Select value={form.state} onValueChange={v => setForm(f => ({ ...f, state: v }))}>
                    <SelectTrigger><SelectValue placeholder="State" /></SelectTrigger>
                    <SelectContent className="max-h-72">
                      {states.map(([code, name]) => (
                        <SelectItem key={code} value={code}>{name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="description">Description</Label>
                <Textarea id="description" value={form.description} onChange={set("description")} placeholder="Tell players about your club..." rows={3} />
              </div>

              <div className="border-t pt-4 space-y-4">
                <p className="text-sm font-medium text-foreground">Your contact info</p>
                <div className="space-y-2">
                  <Label htmlFor="contactName">Your name *</Label>
                  <Input id="contactName" value={form.contactName} onChange={set("contactName")} placeholder="Sophie Stevens" required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="contactEmail">Your email *</Label>
                  <Input id="contactEmail" type="email" value={form.contactEmail} onChange={set("contactEmail")} placeholder="sophie@example.com" required />
                </div>
              </div>

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Submitting..." : "Submit Application"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </MainLayout>
  );
}
