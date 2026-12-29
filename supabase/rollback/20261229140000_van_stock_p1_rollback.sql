-- Undo van stock P1. Does not delete historical stock_movements rows.
-- Transfer rows stay; dropping location_id leaves them as company-pool movements.

DROP FUNCTION IF EXISTS public.stock_on_hand_at(uuid, uuid);
DROP FUNCTION IF EXISTS public.stock_assign_van_tech(uuid, uuid);
DROP FUNCTION IF EXISTS public.stock_save_par(uuid, text, numeric, text, uuid);
DROP FUNCTION IF EXISTS public.stock_transfer_to_van(uuid, jsonb);
DROP FUNCTION IF EXISTS public.stock_vans_to_top_up(uuid);
DROP FUNCTION IF EXISTS public.stock_van_board(uuid);
DROP FUNCTION IF EXISTS public._stock_item_for_label(uuid, text, text, uuid);
DROP FUNCTION IF EXISTS public._stock_move_at(uuid, text, text, uuid, uuid, text, numeric, numeric, uuid, text, uuid, uuid);
DROP FUNCTION IF EXISTS public.stock_location_qty(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._stock_warehouse_id(uuid);
DROP FUNCTION IF EXISTS public._van_stock_ok(uuid);

-- Restore the previous count and adjust signatures from 20261105150000 / 20261105140000.
-- Re-apply those function bodies from the earlier migrations if this rollback is used.

ALTER TABLE public.stock_count_lines DROP COLUMN IF EXISTS location_id;
DROP INDEX IF EXISTS public.stock_count_lines_count_item_bucket_loc;

ALTER TABLE public.stock_movements DROP CONSTRAINT IF EXISTS stock_movements_transfer_pair_chk;
ALTER TABLE public.stock_movements DROP CONSTRAINT IF EXISTS stock_movements_kind_check;
ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_kind_check
  CHECK (kind IN ('receive', 'allocate', 'use', 'adjust', 'return'));
ALTER TABLE public.stock_movements DROP COLUMN IF EXISTS location_id;

DROP TABLE IF EXISTS public.stock_location_pars;
DROP TABLE IF EXISTS public.stock_locations;
