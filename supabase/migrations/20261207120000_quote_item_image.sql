-- Custom / lump-sum quote lines can carry their own product photo (Johan 7 Dec 2026, Q-2026-0073).
-- Catalogue units still use product_media. This column is only for the line itself.
ALTER TABLE public.quote_items
  ADD COLUMN IF NOT EXISTS image_url text;
