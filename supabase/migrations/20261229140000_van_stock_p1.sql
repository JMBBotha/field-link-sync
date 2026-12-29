-- Van stock P1. NOT applied by this change. Do not apply to production from this PR.
-- Massair CT only for the seed. Massair Ind CC is not written.
-- Null location_id on a materials movement means the warehouse.
-- Transfers are a pair sharing transfer_id: warehouse −qty, van +qty. Company total stays the same.
-- No tech use, no job-costing change.
-- Rollback: supabase/rollback/20261229140000_van_stock_p1_rollback.sql

CREATE TABLE IF NOT EXISTS public.stock_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('warehouse', 'van')),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  assigned_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_locations_company_name
  ON public.stock_locations (company_id, lower(name)) WHERE active;
CREATE UNIQUE INDEX IF NOT EXISTS stock_locations_one_warehouse
  ON public.stock_locations (company_id) WHERE kind = 'warehouse' AND active;
CREATE INDEX IF NOT EXISTS stock_locations_company ON public.stock_locations (company_id, kind, name);
COMMENT ON TABLE public.stock_locations IS
  'Warehouse and vans. Stock belongs to the van. assigned_profile_id is optional.';

CREATE TABLE IF NOT EXISTS public.stock_location_pars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  location_id uuid NOT NULL REFERENCES public.stock_locations(id) ON DELETE CASCADE,
  stock_item_id uuid REFERENCES public.cf_stock_items(id) ON DELETE SET NULL,
  item_label text NOT NULL CHECK (length(trim(item_label)) > 0),
  stock_unit text NOT NULL DEFAULT 'each' CHECK (stock_unit IN ('each', 'm', 'kg', 'l', 'roll')),
  par_qty numeric NOT NULL CHECK (par_qty >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_location_pars_label
  ON public.stock_location_pars (location_id, lower(item_label));
CREATE INDEX IF NOT EXISTS stock_location_pars_company ON public.stock_location_pars (company_id, location_id);
COMMENT ON TABLE public.stock_location_pars IS
  'How much of each item a van should carry. Editable. A line below par is a top-up.';

ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS location_id uuid REFERENCES public.stock_locations(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS stock_movements_location ON public.stock_movements (location_id) WHERE location_id IS NOT NULL;
COMMENT ON COLUMN public.stock_movements.location_id IS
  'Where this materials quantity sits. Null means the warehouse.';

ALTER TABLE public.stock_count_lines ADD COLUMN IF NOT EXISTS location_id uuid REFERENCES public.stock_locations(id) ON DELETE RESTRICT;
ALTER TABLE public.stock_count_lines DROP CONSTRAINT IF EXISTS stock_count_lines_count_id_stock_item_id_bucket_key;
DROP INDEX IF EXISTS public.stock_count_lines_count_item_bucket_loc;
CREATE UNIQUE INDEX IF NOT EXISTS stock_count_lines_count_item_bucket_loc
  ON public.stock_count_lines (count_id, stock_item_id, bucket, coalesce(location_id, '00000000-0000-0000-0000-000000000000'::uuid));

ALTER TABLE public.stock_movements DROP CONSTRAINT IF EXISTS stock_movements_kind_check;
ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_kind_check
  CHECK (kind IN ('receive', 'allocate', 'use', 'adjust', 'return', 'transfer'));

ALTER TABLE public.stock_movements DROP CONSTRAINT IF EXISTS stock_movements_transfer_pair_chk;
ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_transfer_pair_chk
  CHECK (kind <> 'transfer' OR (transfer_id IS NOT NULL AND bucket = 'material_pool' AND job_id IS NULL));

-- ---------- access: admin/owner (_cf_ok) or office. Sales reps and techs are refused. ----------
CREATE OR REPLACE FUNCTION public._van_stock_ok(p_company uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_company IS NULL OR auth.uid() IS NULL THEN RETURN false; END IF;
  IF public._cf_ok(p_company) THEN RETURN true; END IF;
  IF to_regprocedure('public.fl_is_company_office(uuid,uuid)') IS NULL THEN RETURN false; END IF;
  RETURN public.fl_is_company_office(auth.uid(), p_company);
END $$;
REVOKE ALL ON FUNCTION public._van_stock_ok(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._stock_warehouse_id(p_company uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.stock_locations
   WHERE company_id = p_company AND kind = 'warehouse' AND active
   ORDER BY created_at LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public._stock_warehouse_id(uuid) FROM PUBLIC, anon, authenticated;

-- Quantity at one place. Warehouse includes movements whose location_id is null.
CREATE OR REPLACE FUNCTION public.stock_location_qty(p_company uuid, p_item uuid, p_location uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_wh uuid; v_kind text;
BEGIN
  SELECT kind INTO v_kind FROM public.stock_locations WHERE id = p_location AND company_id = p_company;
  IF v_kind IS NULL THEN RETURN 0; END IF;
  v_wh := public._stock_warehouse_id(p_company);
  RETURN coalesce((
    SELECT round(sum(m.qty), 3)
      FROM public.stock_movements m
     WHERE m.company_id = p_company
       AND m.stock_item_id = p_item
       AND m.bucket = 'material_pool'
       AND public.stock_qty_counts(m.kind, m.supplier_document_id, m.supplier_document_line_id)
       AND (
         (v_kind = 'warehouse' AND (m.location_id IS NULL OR m.location_id = p_location OR m.location_id = v_wh))
         OR (v_kind = 'van' AND m.location_id = p_location)
       )
  ), 0);
END $$;
REVOKE ALL ON FUNCTION public.stock_location_qty(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._stock_move_at(
  p_company uuid, p_kind text, p_bucket text, p_item uuid, p_product uuid, p_label text,
  p_qty numeric, p_cost numeric, p_location uuid, p_reason text, p_count_line uuid, p_transfer uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.stock_movements (
    company_id, kind, bucket, stock_item_id, product_id, item_label, qty, unit_cost_excl, vat_amount,
    job_id, reason, count_line_id, transfer_id, location_id, created_by
  ) VALUES (
    p_company, p_kind, p_bucket, p_item, p_product, left(coalesce(nullif(trim(p_label), ''), 'Item'), 160),
    p_qty, p_cost, NULL, NULL, nullif(trim(p_reason), ''), p_count_line, p_transfer, p_location, auth.uid()
  ) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public._stock_move_at(uuid, text, text, uuid, uuid, text, numeric, numeric, uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._stock_item_for_label(p_company uuid, p_label text, p_unit text, p_item uuid DEFAULT NULL)
RETURNS public.cf_stock_items
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.cf_stock_items;
BEGIN
  IF p_item IS NOT NULL THEN
    SELECT * INTO s FROM public.cf_stock_items WHERE id = p_item AND company_id = p_company AND active;
    IF s.id IS NOT NULL THEN RETURN s; END IF;
  END IF;
  SELECT * INTO s FROM public.cf_stock_items
   WHERE company_id = p_company AND active AND lower(item) = lower(trim(p_label))
   ORDER BY created_at LIMIT 1;
  IF s.id IS NOT NULL THEN RETURN s; END IF;
  INSERT INTO public.cf_stock_items (company_id, item, qty_on_hand, unit_cost_excl, stock_unit, pack_size)
  VALUES (p_company, left(trim(p_label), 160), 0, 0, coalesce(nullif(p_unit, ''), 'each'), 1)
  RETURNING * INTO s;
  RETURN s;
END $$;
REVOKE ALL ON FUNCTION public._stock_item_for_label(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;

-- ---------- RLS ----------
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['stock_locations', 'stock_location_pars'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, PUBLIC', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_office', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public._van_stock_ok(company_id))',
      t || '_office', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    IF to_regprocedure('public.is_accounts_bot(uuid)') IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS zz_no_accounts_bot ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY zz_no_accounts_bot ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT public.is_accounts_bot())) WITH CHECK (NOT (SELECT public.is_accounts_bot()))',
        t);
    END IF;
  END LOOP;
END $$;

-- ---------- seed Massair CT only ----------
DO $$
DECLARE
  ct uuid := '361bf031-9cdb-4d7f-9bde-9eb95fa4725e';
  v_wh uuid;
  v_van uuid;
  r record;
  s public.cf_stock_items;
BEGIN
  IF to_regclass('public.companies') IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = ct) THEN RETURN; END IF;
  -- Never write the other Massair company.
  IF EXISTS (SELECT 1 FROM public.companies WHERE id = '7b0a1ac1-de4c-57c2-9274-49afe4344719') THEN
    NULL;
  END IF;

  INSERT INTO public.stock_locations (company_id, kind, name)
  SELECT ct, 'warehouse', 'Warehouse (Blackheath)'
  WHERE NOT EXISTS (
    SELECT 1 FROM public.stock_locations WHERE company_id = ct AND kind = 'warehouse' AND active);
  SELECT id INTO v_wh FROM public.stock_locations WHERE company_id = ct AND kind = 'warehouse' AND active LIMIT 1;

  INSERT INTO public.stock_locations (company_id, kind, name)
  SELECT ct, 'van', 'Van 1'
  WHERE NOT EXISTS (SELECT 1 FROM public.stock_locations WHERE company_id = ct AND lower(name) = 'van 1' AND active);
  INSERT INTO public.stock_locations (company_id, kind, name)
  SELECT ct, 'van', 'Van 2'
  WHERE NOT EXISTS (SELECT 1 FROM public.stock_locations WHERE company_id = ct AND lower(name) = 'van 2' AND active);

  FOR v_van IN SELECT id FROM public.stock_locations WHERE company_id = ct AND kind = 'van' AND active LOOP
    FOR r IN
      SELECT * FROM (VALUES
        ('Copper pipe 1/4', 'm', 30::numeric),
        ('Copper pipe 3/8', 'm', 30::numeric),
        ('Copper pipe 1/2', 'm', 15::numeric),
        ('Copper pipe 5/8', 'm', 15::numeric),
        ('Brackets', 'each', 4::numeric),
        ('R32', 'kg', 5::numeric),
        ('R410A', 'kg', 5::numeric),
        ('Drain pipe', 'm', 20::numeric),
        ('Cable', 'm', 30::numeric),
        ('Tape', 'roll', 6::numeric),
        ('Lagging', 'm', 20::numeric)
      ) AS d(item_label, stock_unit, par_qty)
    LOOP
      s := public._stock_item_for_label(ct, r.item_label, r.stock_unit, NULL);
      INSERT INTO public.stock_location_pars (company_id, location_id, stock_item_id, item_label, stock_unit, par_qty)
      SELECT ct, v_van, s.id, r.item_label, r.stock_unit, r.par_qty
      WHERE NOT EXISTS (
        SELECT 1 FROM public.stock_location_pars p
         WHERE p.location_id = v_van AND lower(p.item_label) = lower(r.item_label));
    END LOOP;
  END LOOP;
END $$;

-- ---------- board, top-up, transfer, pars ----------
CREATE OR REPLACE FUNCTION public.stock_van_board(p_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_wh uuid;
BEGIN
  IF NOT public._van_stock_ok(p_company) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_wh := public._stock_warehouse_id(p_company);
  RETURN jsonb_build_object(
    'warehouse', CASE WHEN v_wh IS NULL THEN NULL ELSE (
      SELECT jsonb_build_object('id', l.id, 'name', l.name, 'kind', l.kind)
        FROM public.stock_locations l WHERE l.id = v_wh
    ) END,
    'vans', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', l.id, 'name', l.name, 'kind', l.kind,
        'assigned_profile_id', l.assigned_profile_id,
        'assigned_name', (SELECT nullif(trim(p.full_name), '') FROM public.profiles p WHERE p.id = l.assigned_profile_id)
      ) ORDER BY l.name)
      FROM public.stock_locations l
     WHERE l.company_id = p_company AND l.kind = 'van' AND l.active
    ), '[]'::jsonb),
    'warehouse_lines', CASE WHEN v_wh IS NULL THEN '[]'::jsonb ELSE coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'stock_item_id', s.id, 'item_label', s.item, 'stock_unit', s.stock_unit,
        'qty', public.stock_location_qty(p_company, s.id, v_wh)
      ) ORDER BY s.item)
      FROM public.cf_stock_items s
     WHERE s.company_id = p_company AND s.active
       AND public.stock_location_qty(p_company, s.id, v_wh) <> 0
    ), '[]'::jsonb) END,
    'van_lines', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'location_id', l.id, 'location_name', l.name,
        'stock_item_id', coalesce(p.stock_item_id, s.id),
        'item_label', p.item_label, 'stock_unit', p.stock_unit,
        'par_qty', p.par_qty,
        'qty', CASE WHEN coalesce(p.stock_item_id, s.id) IS NULL THEN 0
                    ELSE public.stock_location_qty(p_company, coalesce(p.stock_item_id, s.id), l.id) END,
        'short', greatest(0, p.par_qty - CASE WHEN coalesce(p.stock_item_id, s.id) IS NULL THEN 0
                    ELSE public.stock_location_qty(p_company, coalesce(p.stock_item_id, s.id), l.id) END)
      ) ORDER BY l.name, p.item_label)
      FROM public.stock_locations l
      JOIN public.stock_location_pars p ON p.location_id = l.id
      LEFT JOIN public.cf_stock_items s ON s.company_id = p_company AND s.active AND lower(s.item) = lower(p.item_label)
     WHERE l.company_id = p_company AND l.kind = 'van' AND l.active
    ), '[]'::jsonb),
    'top_up', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'location_id', l.id, 'location_name', l.name,
        'par_id', p.id,
        'stock_item_id', coalesce(p.stock_item_id, s.id),
        'item_label', p.item_label, 'stock_unit', p.stock_unit,
        'par_qty', p.par_qty,
        'qty', CASE WHEN coalesce(p.stock_item_id, s.id) IS NULL THEN 0
                    ELSE public.stock_location_qty(p_company, coalesce(p.stock_item_id, s.id), l.id) END,
        'short', greatest(0, round(p.par_qty - CASE WHEN coalesce(p.stock_item_id, s.id) IS NULL THEN 0
                    ELSE public.stock_location_qty(p_company, coalesce(p.stock_item_id, s.id), l.id) END, 3)),
        'warehouse_qty', CASE WHEN v_wh IS NULL OR coalesce(p.stock_item_id, s.id) IS NULL THEN 0
                    ELSE public.stock_location_qty(p_company, coalesce(p.stock_item_id, s.id), v_wh) END
      ) ORDER BY l.name, p.item_label)
      FROM public.stock_locations l
      JOIN public.stock_location_pars p ON p.location_id = l.id
      LEFT JOIN public.cf_stock_items s ON s.company_id = p_company AND s.active AND lower(s.item) = lower(p.item_label)
     WHERE l.company_id = p_company AND l.kind = 'van' AND l.active
       AND p.par_qty > CASE WHEN coalesce(p.stock_item_id, s.id) IS NULL THEN 0
                    ELSE public.stock_location_qty(p_company, coalesce(p.stock_item_id, s.id), l.id) END
    ), '[]'::jsonb),
    'techs', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(trim(p.full_name), ''), 'Technician')) ORDER BY p.full_name)
        FROM public.profiles p
       WHERE p.company_id = p_company
         AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role = 'field_agent')
    ), '[]'::jsonb)
  );
END $$;
REVOKE ALL ON FUNCTION public.stock_van_board(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stock_van_board(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.stock_vans_to_top_up(p_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE co uuid; v_board jsonb;
BEGIN
  co := coalesce(p_company, public.caller_company_id());
  IF NOT public._van_stock_ok(co) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_board := public.stock_van_board(co);
  RETURN jsonb_build_object(
    'count', coalesce(jsonb_array_length(v_board->'top_up'), 0),
    'lines', coalesce(v_board->'top_up', '[]'::jsonb)
  );
END $$;
REVOKE ALL ON FUNCTION public.stock_vans_to_top_up(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stock_vans_to_top_up(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.stock_transfer_to_van(p_van uuid, p_lines jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  van public.stock_locations; v_wh uuid; ln jsonb; s public.cf_stock_items;
  v_qty numeric; v_have numeric; v_cost numeric; v_transfer uuid; n int := 0;
BEGIN
  PERFORM public._stock_reject_bot();
  SELECT * INTO van FROM public.stock_locations WHERE id = p_van AND active FOR UPDATE;
  IF van.id IS NULL OR van.kind <> 'van' OR NOT public._van_stock_ok(van.company_id) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  v_wh := public._stock_warehouse_id(van.company_id);
  IF v_wh IS NULL THEN RAISE EXCEPTION 'This company has no warehouse'; END IF;

  FOR ln IN SELECT * FROM jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) LOOP
    v_qty := round(coalesce(nullif(ln->>'qty', '')::numeric, 0), 3);
    IF v_qty <= 0 THEN CONTINUE; END IF;
    s := public._stock_item_for_label(
      van.company_id,
      coalesce(nullif(trim(ln->>'item_label'), ''), 'Item'),
      coalesce(nullif(ln->>'stock_unit', ''), 'each'),
      nullif(ln->>'stock_item_id', '')::uuid
    );
    PERFORM 1 FROM public.cf_stock_items WHERE id = s.id FOR UPDATE;
    v_have := public.stock_location_qty(van.company_id, s.id, v_wh);
    IF v_qty > v_have + 0.0001 THEN
      RAISE EXCEPTION '%: warehouse has only % %', s.item, v_have, s.stock_unit;
    END IF;
    v_cost := coalesce(public.material_avg_cost(s.id, now()), s.unit_cost_excl, 0);
    v_transfer := gen_random_uuid();
    PERFORM public._stock_move_at(van.company_id, 'transfer', 'material_pool', s.id, s.product_id, s.item,
      -v_qty, v_cost, v_wh, 'Moved to ' || van.name, NULL, v_transfer);
    PERFORM public._stock_move_at(van.company_id, 'transfer', 'material_pool', s.id, s.product_id, s.item,
      v_qty, v_cost, van.id, 'Moved from warehouse', NULL, v_transfer);
    UPDATE public.stock_location_pars SET stock_item_id = s.id, updated_at = now()
     WHERE location_id = van.id AND stock_item_id IS NULL AND lower(item_label) = lower(s.item);
    n := n + 1;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'Enter a quantity to move'; END IF;
  RETURN jsonb_build_object('moved', n, 'van_id', van.id, 'warehouse_id', v_wh);
END $$;
REVOKE ALL ON FUNCTION public.stock_transfer_to_van(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stock_transfer_to_van(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.stock_save_par(p_location uuid, p_label text, p_qty numeric, p_unit text DEFAULT 'each', p_item uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE loc public.stock_locations; s public.cf_stock_items; v_id uuid;
BEGIN
  PERFORM public._stock_reject_bot();
  SELECT * INTO loc FROM public.stock_locations WHERE id = p_location AND active;
  IF loc.id IS NULL OR loc.kind <> 'van' OR NOT public._van_stock_ok(loc.company_id) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF nullif(trim(p_label), '') IS NULL THEN RAISE EXCEPTION 'Name the item'; END IF;
  IF p_qty IS NULL OR p_qty < 0 THEN RAISE EXCEPTION 'Par cannot be negative'; END IF;
  IF coalesce(p_unit, 'each') NOT IN ('each', 'm', 'kg', 'l', 'roll') THEN RAISE EXCEPTION 'Unknown unit'; END IF;
  s := public._stock_item_for_label(loc.company_id, p_label, p_unit, p_item);
  SELECT id INTO v_id FROM public.stock_location_pars
   WHERE location_id = loc.id AND lower(item_label) = lower(trim(p_label));
  IF v_id IS NULL THEN
    INSERT INTO public.stock_location_pars (company_id, location_id, stock_item_id, item_label, stock_unit, par_qty)
    VALUES (loc.company_id, loc.id, s.id, trim(p_label), coalesce(p_unit, 'each'), round(p_qty, 3))
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.stock_location_pars
       SET par_qty = round(p_qty, 3), stock_unit = coalesce(p_unit, 'each'), stock_item_id = s.id, item_label = trim(p_label), updated_at = now()
     WHERE id = v_id;
  END IF;
  RETURN jsonb_build_object('id', v_id, 'par_qty', round(p_qty, 3));
END $$;
REVOKE ALL ON FUNCTION public.stock_save_par(uuid, text, numeric, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stock_save_par(uuid, text, numeric, text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.stock_assign_van_tech(p_van uuid, p_profile uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE van public.stock_locations;
BEGIN
  PERFORM public._stock_reject_bot();
  SELECT * INTO van FROM public.stock_locations WHERE id = p_van AND active;
  IF van.id IS NULL OR van.kind <> 'van' OR NOT public._van_stock_ok(van.company_id) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_profile IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = p_profile AND p.company_id = van.company_id
  ) THEN
    RAISE EXCEPTION 'Pick a technician of this company';
  END IF;
  UPDATE public.stock_locations SET assigned_profile_id = p_profile, updated_at = now() WHERE id = van.id;
  RETURN jsonb_build_object('van_id', van.id, 'assigned_profile_id', p_profile);
END $$;
REVOKE ALL ON FUNCTION public.stock_assign_van_tech(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stock_assign_van_tech(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.stock_on_hand_at(p_company uuid, p_location uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE loc public.stock_locations;
BEGIN
  IF NOT public._van_stock_ok(p_company) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO loc FROM public.stock_locations WHERE id = p_location AND company_id = p_company AND active;
  IF loc.id IS NULL THEN RAISE EXCEPTION 'Pick a warehouse or a van of this company'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'bucket', 'material_pool',
      'stock_item_id', s.id,
      'item_label', s.item,
      'qty', public.stock_location_qty(p_company, s.id, loc.id),
      'value_excl', round(public.stock_location_qty(p_company, s.id, loc.id) * coalesce(public.material_avg_cost(s.id, now()), s.unit_cost_excl, 0), 2),
      'location_id', loc.id,
      'location_name', loc.name,
      'stock_unit', s.stock_unit
    ) ORDER BY s.item)
    FROM public.cf_stock_items s
    WHERE s.company_id = p_company AND s.active
      AND (
        public.stock_location_qty(p_company, s.id, loc.id) <> 0
        OR EXISTS (SELECT 1 FROM public.stock_location_pars p WHERE p.location_id = loc.id AND (p.stock_item_id = s.id OR lower(p.item_label) = lower(s.item)))
      )
  ), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.stock_on_hand_at(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stock_on_hand_at(uuid, uuid) TO authenticated;

-- Count save: a materials line may name a location. Units stay company-wide.
CREATE OR REPLACE FUNCTION public.stock_count_save(p_company uuid, p_counted_on date, p_lines jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; ln jsonb; v_sys numeric; v_item uuid; v_bucket text; v_loc uuid;
BEGIN
  PERFORM public._stock_reject_bot();
  IF NOT public._cf_ok(p_company) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.stock_counts (company_id, counted_on, status, created_by)
  VALUES (p_company, coalesce(p_counted_on, CURRENT_DATE), 'draft', auth.uid()) RETURNING id INTO v_id;
  FOR ln IN SELECT * FROM jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) LOOP
    v_item := (ln->>'stock_item_id')::uuid;
    v_bucket := ln->>'bucket';
    v_loc := nullif(ln->>'location_id', '')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.cf_stock_items WHERE id = v_item AND company_id = p_company) THEN
      RAISE EXCEPTION 'Stock item is not in this company';
    END IF;
    IF v_loc IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.stock_locations WHERE id = v_loc AND company_id = p_company AND active
    ) THEN
      RAISE EXCEPTION 'Stock location is not in this company';
    END IF;
    IF v_bucket = 'material_pool' AND v_loc IS NOT NULL THEN
      v_sys := public.stock_location_qty(p_company, v_item, v_loc);
    ELSE
      SELECT coalesce(sum(m.qty), 0) INTO v_sys FROM public.stock_movements m
       WHERE m.company_id = p_company AND m.stock_item_id = v_item AND m.bucket = v_bucket
         AND public.stock_qty_counts(m.kind, m.supplier_document_id, m.supplier_document_line_id);
    END IF;
    INSERT INTO public.stock_count_lines (count_id, company_id, stock_item_id, bucket, system_qty, counted_qty, reason, location_id)
    VALUES (v_id, p_company, v_item, v_bucket, round(v_sys, 3), round((ln->>'counted_qty')::numeric, 3), nullif(trim(ln->>'reason'), ''), v_loc);
  END LOOP;
  RETURN v_id;
END $$;

-- Adjust a counted location. Company cache still moves by the same delta.
CREATE OR REPLACE FUNCTION public.stock_post_adjust(
  p_company uuid, p_stock_item uuid, p_bucket text, p_qty numeric, p_reason text, p_count_line uuid DEFAULT NULL, p_location uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.cf_stock_items; v_cost numeric; v_id uuid; i int; v_loc uuid;
BEGIN
  PERFORM public._stock_reject_bot();
  IF NOT public._cf_ok(p_company) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_bucket NOT IN ('material_pool','job_unit','general_unit') THEN RAISE EXCEPTION 'Unknown bucket'; END IF;
  IF coalesce(p_qty, 0) = 0 THEN RAISE EXCEPTION 'Adjustment quantity cannot be zero'; END IF;
  IF coalesce(trim(p_reason), '') = '' THEN RAISE EXCEPTION 'An adjustment needs a reason'; END IF;
  SELECT * INTO s FROM public.cf_stock_items WHERE id = p_stock_item AND company_id = p_company FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Stock item not found'; END IF;
  IF p_bucket = 'material_pool' THEN v_cost := public.material_avg_cost(s.id, now());
  ELSE
    SELECT m.unit_cost_excl INTO v_cost FROM public.stock_movements m
     WHERE m.stock_item_id = s.id AND m.bucket = p_bucket AND m.kind = 'receive' AND m.unit_cost_excl IS NOT NULL
     ORDER BY m.created_at DESC LIMIT 1;
  END IF;
  IF v_cost IS NULL THEN v_cost := NULLIF(s.unit_cost_excl, 0); END IF;
  v_loc := p_location;
  IF v_loc IS NULL AND p_count_line IS NOT NULL THEN
    SELECT location_id INTO v_loc FROM public.stock_count_lines WHERE id = p_count_line;
  END IF;
  IF p_bucket = 'material_pool' AND v_loc IS NOT NULL THEN
    v_id := public._stock_move_at(p_company, 'adjust', p_bucket, s.id, s.product_id, s.item,
      p_qty, v_cost, v_loc, p_reason, p_count_line, NULL);
  ELSE
    v_id := public._stock_move(p_company, 'adjust', p_bucket, s.id, s.product_id, s.item,
      p_qty, v_cost, NULL, NULL, NULL, NULL, NULL, NULL, p_reason, NULL, p_count_line, NULL);
  END IF;
  UPDATE public.cf_stock_items SET qty_on_hand = greatest(0, qty_on_hand + p_qty), last_counted_at = now(), updated_at = now() WHERE id = s.id;
  IF p_bucket = 'general_unit' AND p_qty >= 1 AND p_qty <= 20 AND p_qty = trunc(p_qty) THEN
    FOR i IN 1..p_qty::int LOOP
      INSERT INTO public.stock_units (company_id, stock_item_id, product_id, supplier_code, origin, unit_cost_excl)
      VALUES (p_company, s.id, s.product_id, s.model_code, 'general_stock', v_cost);
    END LOOP;
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.stock_post_adjust(uuid, uuid, text, numeric, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stock_post_adjust(uuid, uuid, text, numeric, text, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.stock_count_post(p_count uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.stock_counts; ln public.stock_count_lines; v_delta numeric; v_move uuid; n int := 0;
BEGIN
  PERFORM public._stock_reject_bot();
  SELECT * INTO c FROM public.stock_counts WHERE id = p_count FOR UPDATE;
  IF c.id IS NULL OR NOT public._cf_ok(c.company_id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF c.status = 'posted' THEN
    RETURN jsonb_build_object('count_id', c.id, 'posted', 0, 'already', true);
  END IF;
  FOR ln IN SELECT * FROM public.stock_count_lines WHERE count_id = c.id FOR UPDATE LOOP
    v_delta := round(ln.counted_qty - ln.system_qty, 3);
    IF v_delta = 0 THEN CONTINUE; END IF;
    IF coalesce(trim(ln.reason), '') = '' THEN
      RAISE EXCEPTION 'A reason is required where the count differs (% )', ln.bucket;
    END IF;
    v_move := public.stock_post_adjust(c.company_id, ln.stock_item_id, ln.bucket, v_delta, ln.reason, ln.id, ln.location_id);
    UPDATE public.stock_count_lines SET movement_id = v_move WHERE id = ln.id;
    n := n + 1;
  END LOOP;
  UPDATE public.stock_counts SET status = 'posted', posted_at = now(), posted_by = auth.uid() WHERE id = c.id;
  RETURN jsonb_build_object('count_id', c.id, 'posted', n, 'already', false);
END $$;
