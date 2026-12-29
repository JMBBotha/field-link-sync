-- Mandy hand-offs: platform-owner requests are owner_request and may be webhooked.
-- Tenant rows stay feature_request and are never forwarded.
-- Apply by hand. Do not run from this PR.
-- Does not change RLS.

ALTER TABLE public.mandy_handoffs
  DROP CONSTRAINT IF EXISTS mandy_handoffs_kind_chk;
ALTER TABLE public.mandy_handoffs
  ADD CONSTRAINT mandy_handoffs_kind_chk CHECK (kind IN ('feature_request', 'code', 'owner_request'));

COMMENT ON COLUMN public.mandy_handoffs.kind IS
  'feature_request = tenant feedback, never webhooked. owner_request (or legacy code) = platform-owner hand-off to Grok Bot Prime.';

CREATE INDEX IF NOT EXISTS mandy_handoffs_owner_retry_idx
  ON public.mandy_handoffs (created_at)
  WHERE status = 'open'
    AND kind IN ('owner_request', 'code')
    AND webhook_status IN ('pending', 'failed');
