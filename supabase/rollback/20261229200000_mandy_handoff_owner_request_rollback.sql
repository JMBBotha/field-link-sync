DROP INDEX IF EXISTS public.mandy_handoffs_owner_retry_idx;
ALTER TABLE public.mandy_handoffs DROP CONSTRAINT IF EXISTS mandy_handoffs_kind_chk;
ALTER TABLE public.mandy_handoffs
  ADD CONSTRAINT mandy_handoffs_kind_chk CHECK (kind IN ('feature_request', 'code'));
