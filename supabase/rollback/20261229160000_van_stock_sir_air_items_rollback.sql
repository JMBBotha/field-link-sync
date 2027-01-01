-- Undo the Sir Air van-item detail columns. Does not delete stock items or movements.
DROP FUNCTION IF EXISTS public._van_stock_item(uuid, text, text, numeric, numeric, text);
ALTER TABLE public.stock_location_pars
  DROP COLUMN IF EXISTS category,
  DROP COLUMN IF EXISTS spec,
  DROP COLUMN IF EXISTS pack_size,
  DROP COLUMN IF EXISTS pack_label,
  DROP COLUMN IF EXISTS supplier_ref;
-- Re-apply stock_van_board from 20261229140000_van_stock_p1.sql if this rollback is used.
