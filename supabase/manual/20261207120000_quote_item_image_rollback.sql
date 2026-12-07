-- MANUAL ROLLBACK - DO NOT RUN AS MIGRATION
-- Rollback for 20261207120000_quote_item_image.sql. Drops quote_items.image_url only.
ALTER TABLE public.quote_items DROP COLUMN IF EXISTS image_url;
