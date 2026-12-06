-- Automatic unit photos (Johan 6 Dec 2026). Adds internal bookkeeping columns to product_media. No data is changed.
--   photo_confidence : 'exact' = the source page names the exact model code, 'not_sure' = same series or near match.
--                      INTERNAL: never shown on quotes, invoices, client views, PDFs or emails. It only decides when to search again.
--   photo_origin     : 'auto' = found by the finder, 'manual' = uploaded or approved by staff. A manual photo is never replaced.
--                      Older rows have no origin and are treated like manual.
--   photo_source_kind: 'manufacturer' or 'dealer' (a not-sure dealer photo is replaced when a manufacturer photo turns up).
--   last_checked_at  : last lookup, so a not-sure photo is searched again at most every 30 days.
ALTER TABLE public.product_media
  ADD COLUMN IF NOT EXISTS photo_confidence text,
  ADD COLUMN IF NOT EXISTS photo_origin text,
  ADD COLUMN IF NOT EXISTS photo_source_kind text,
  ADD COLUMN IF NOT EXISTS last_checked_at timestamptz;

ALTER TABLE public.product_media DROP CONSTRAINT IF EXISTS product_media_photo_confidence_check;
ALTER TABLE public.product_media ADD CONSTRAINT product_media_photo_confidence_check CHECK (photo_confidence IS NULL OR photo_confidence IN ('exact', 'not_sure'));
ALTER TABLE public.product_media DROP CONSTRAINT IF EXISTS product_media_photo_origin_check;
ALTER TABLE public.product_media ADD CONSTRAINT product_media_photo_origin_check CHECK (photo_origin IS NULL OR photo_origin IN ('auto', 'manual'));
ALTER TABLE public.product_media DROP CONSTRAINT IF EXISTS product_media_photo_source_kind_check;
ALTER TABLE public.product_media ADD CONSTRAINT product_media_photo_source_kind_check CHECK (photo_source_kind IS NULL OR photo_source_kind IN ('manufacturer', 'dealer'));
