ALTER TABLE public.mandy_handoffs DROP CONSTRAINT IF EXISTS mandy_handoffs_kind_chk;
ALTER TABLE public.mandy_handoffs DROP COLUMN IF EXISTS kind;
