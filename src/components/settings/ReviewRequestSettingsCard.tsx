import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/components/ui/sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { useCompanyReviewSettings } from "@/hooks/useCompanyReviewSettings";
import { normalizeReviewUrl, reviewUrlError } from "@/lib/reviewRequest";

type FormProps = {
  url: string;
  autoSend: boolean;
  saving?: boolean;
  error?: string | null;
  onUrl: (v: string) => void;
  onAutoSend: (v: boolean) => void;
  onSave: () => void;
};

/** Presentational Company Settings block. Real labels, 44px targets, default auto-send OFF. */
export function ReviewRequestSettingsForm({ url, autoSend, saving, error, onUrl, onAutoSend, onSave }: FormProps) {
  return (
    <Card className="mt-4 rounded-[20px] shadow-[0_8px_24px_rgba(15,42,68,0.08)]" data-testid="review-request-settings">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Google review requests</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">
          After a job is marked Completed, the office can send one review request. Each contractor pastes their own Google Business Profile review link.
        </p>
        <div className="space-y-1.5">
          <Label htmlFor="google-review-url">Google Review URL</Label>
          <Input
            id="google-review-url"
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder="https://"
            value={url}
            onChange={(e) => onUrl(e.target.value)}
            className="min-h-11"
            data-testid="google-review-url"
            aria-invalid={!!error}
          />
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : (
            <p className="text-xs text-muted-foreground">Must start with https://. Leave blank to hide review requests.</p>
          )}
        </div>
        <div className="flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-border/70 px-3 py-2">
          <div className="min-w-0">
            <Label htmlFor="auto-review-request">Auto-send 2 hours after job marked Completed</Label>
            <p className="mt-1 text-xs text-muted-foreground">
              Off unless you turn it on. Sends once per job, and only when a review link and a customer email are on file.
            </p>
          </div>
          <Switch
            id="auto-review-request"
            checked={autoSend}
            onCheckedChange={onAutoSend}
            data-testid="auto-review-request"
            aria-label="Auto-send 2 hours after job marked Completed"
          />
        </div>
        <Button type="button" className="min-h-11" onClick={onSave} disabled={saving} data-testid="review-settings-save">
          {saving ? "Saving…" : "Save review settings"}
        </Button>
      </CardContent>
    </Card>
  );
}

/** Live Company Settings card. Writes only this company's google_review_url and auto-send flag. */
export default function ReviewRequestSettingsCard() {
  const qc = useQueryClient();
  const { data, isLoading } = useCompanyReviewSettings();
  const [url, setUrl] = useState("");
  const [autoSend, setAutoSend] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setUrl(data.googleReviewUrl || "");
    setAutoSend(!!data.autoReviewRequestEnabled);
  }, [data]);

  const save = async () => {
    const nextError = reviewUrlError(url);
    setError(nextError);
    if (nextError) return toast.error(nextError);
    if (!data?.companyId) return;
    setSaving(true);
    const { error: saveError } = await (supabase.from("companies") as any)
      .update({
        google_review_url: normalizeReviewUrl(url),
        auto_review_request_enabled: autoSend,
      })
      .eq("id", data.companyId);
    setSaving(false);
    if (saveError) return toast.error(saveError.message);
    toast.success("Review settings saved");
    qc.invalidateQueries({ queryKey: ["company-review-settings"] });
  };

  if (isLoading) return null;
  return (
    <ReviewRequestSettingsForm
      url={url}
      autoSend={autoSend}
      saving={saving}
      error={error}
      onUrl={(v) => { setUrl(v); setError(reviewUrlError(v)); }}
      onAutoSend={setAutoSend}
      onSave={() => void save()}
    />
  );
}
