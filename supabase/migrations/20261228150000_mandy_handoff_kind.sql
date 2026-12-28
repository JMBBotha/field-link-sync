-- Mandy hand-offs: tenant users may only store a feature/support request.
-- Code / Grok Bot webhook dispatch stays platform-owner only (edge function).
-- Apply by hand. Do not run from this PR.

ALTER TABLE public.mandy_handoffs
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'feature_request';

ALTER TABLE public.mandy_handoffs
  DROP CONSTRAINT IF EXISTS mandy_handoffs_kind_chk;
ALTER TABLE public.mandy_handoffs
  ADD CONSTRAINT mandy_handoffs_kind_chk CHECK (kind IN ('feature_request', 'code'));

COMMENT ON COLUMN public.mandy_handoffs.kind IS
  'feature_request = tenant feedback, never webhooked. code = platform-owner operational hand-off.';
