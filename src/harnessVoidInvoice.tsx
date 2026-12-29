// Screenshot harness. Sample invoice only. Nothing is written and no live invoice is voided.
import "./index.css";
import "./components/v8/v8.css";
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";

function Harness() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view") || "void";
  const [open, setOpen] = useState(params.get("dialog") === "1" || view === "dialog");
  const [wait, setWait] = useState(params.get("wait") === "1");

  if (view === "setting") {
    return (
      <main className="v8-scope mx-auto min-h-screen max-w-md bg-background p-4" data-testid="wait-harness">
        <p className="mb-3 rounded-lg bg-[#136386] px-3 py-2 text-sm font-semibold text-white">Demo harness. Sample setting only.</p>
        <label className="flex items-center justify-between gap-3 rounded-xl border p-3" data-testid="mandy-wait-for-finish">
          <span>
            <span className="block text-sm font-medium">Don't interrupt me</span>
            <span className="block text-xs text-muted-foreground">Mandy waits until you finish speaking. Off keeps the current barge-in.</span>
          </span>
          <Switch checked={wait} onCheckedChange={(v) => setWait(v === true)} aria-label="Don't interrupt me" />
        </label>
      </main>
    );
  }

  if (view === "voided") {
    return (
      <main className="v8-scope mx-auto min-h-screen max-w-md bg-background p-4" data-testid="voided-harness">
        <p className="mb-3 rounded-lg bg-[#136386] px-3 py-2 text-sm font-semibold text-white">Demo harness. Sample voided invoice. Nothing was written.</p>
        <div className="mb-3 flex items-center gap-2">
          <h1 className="text-lg font-bold">Invoice INV-DEMO-1</h1>
          <Badge className="bg-muted text-xs text-muted-foreground">Void</Badge>
        </div>
        <div className="rounded-lg border bg-muted/40 px-3 py-2 text-sm" data-testid="invoice-voided-banner">
          <p className="font-medium">Void invoice INV-DEMO-1</p>
          <p className="text-muted-foreground">Duplicate draft created in error · 29 December 2026</p>
        </div>
      </main>
    );
  }

  return (
    <main className="v8-scope mx-auto min-h-screen max-w-md bg-background p-4" data-testid="void-harness">
      <p className="mb-3 rounded-lg bg-[#136386] px-3 py-2 text-sm font-semibold text-white">Demo harness. Sample invoice. Void is not sent to the database.</p>
      <div className="mb-3 flex items-center gap-2">
        <h1 className="text-lg font-bold">Invoice INV-DEMO-1</h1>
        <Badge className="bg-blue-500 text-xs text-white">Sent</Badge>
      </div>
      <Button type="button" variant="outline" className="h-11 w-full rounded-lg" data-testid="invoice-void" onClick={() => setOpen(true)}>
        <Ban className="mr-2 h-4 w-4" /> Void invoice
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="invoice-void-dialog">
          <DialogHeader>
            <DialogTitle>Void invoice INV-DEMO-1?</DialogTitle>
            <DialogDescription>The invoice number stays. It drops out of receivables, reminders and dashboards.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="void-reason">Reason</Label>
            <Textarea id="void-reason" data-testid="invoice-void-reason" defaultValue="Duplicate draft created in error" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" data-testid="invoice-void-confirm">Void invoice</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
