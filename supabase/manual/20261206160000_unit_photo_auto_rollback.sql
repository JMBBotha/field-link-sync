-- MANUAL ROLLBACK - DO NOT RUN AS MIGRATION
-- Rollback for 20261206160000_unit_photo_auto.sql. Run by hand (not a migration). Drops only the four bookkeeping columns;
-- it does not touch images, status or any other data.
ALTER TABLE public.product_media DROP CONSTRAINT IF EXISTS product_media_photo_confidence_check;
ALTER TABLE public.product_media DROP CONSTRAINT IF EXISTS product_media_photo_origin_check;
ALTER TABLE public.product_media DROP CONSTRAINT IF EXISTS product_media_photo_source_kind_check;
ALTER TABLE public.product_media
  DROP COLUMN IF EXISTS photo_confidence,
  DROP COLUMN IF EXISTS photo_origin,
  DROP COLUMN IF EXISTS photo_source_kind,
  DROP COLUMN IF EXISTS last_checked_at;
