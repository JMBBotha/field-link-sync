-- Van stock item details from the Sir Air list (valid 2–9 Nov 2026).
-- NOT applied by this change. Massair CT only. Does not write supplier_products or quote prices.
-- Rollback: supabase/rollback/20261229160000_van_stock_sir_air_items_rollback.sql

ALTER TABLE public.stock_location_pars
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS spec text,
  ADD COLUMN IF NOT EXISTS pack_size numeric,
  ADD COLUMN IF NOT EXISTS pack_label text,
  ADD COLUMN IF NOT EXISTS supplier_ref text;

COMMENT ON COLUMN public.stock_location_pars.spec IS 'Size or spec shown on van screens, such as 15 m coil or 450 mm.';
COMMENT ON COLUMN public.stock_location_pars.supplier_ref IS 'Supplier list this default came from. Sir Air for the Nov 2026 seed.';

CREATE OR REPLACE FUNCTION public._van_stock_item(
  p_company uuid, p_label text, p_unit text, p_pack numeric, p_cost numeric, p_spec text
) RETURNS public.cf_stock_items
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.cf_stock_items;
BEGIN
  SELECT * INTO s FROM public.cf_stock_items
   WHERE company_id = p_company AND active AND lower(item) = lower(trim(p_label))
   ORDER BY created_at LIMIT 1;
  IF s.id IS NULL THEN
    INSERT INTO public.cf_stock_items (company_id, item, model_code, qty_on_hand, unit_cost_excl, stock_unit, pack_size)
    VALUES (p_company, left(trim(p_label), 160), left(coalesce(p_spec, ''), 80), 0, coalesce(p_cost, 0), coalesce(p_unit, 'each'), coalesce(nullif(p_pack, 0), 1))
    RETURNING * INTO s;
  ELSE
    UPDATE public.cf_stock_items SET
      stock_unit = coalesce(p_unit, stock_unit),
      pack_size = coalesce(nullif(p_pack, 0), pack_size),
      model_code = coalesce(nullif(model_code, ''), left(coalesce(p_spec, ''), 80)),
      unit_cost_excl = CASE WHEN coalesce(unit_cost_excl, 0) = 0 THEN coalesce(p_cost, 0) ELSE unit_cost_excl END,
      updated_at = now()
    WHERE id = s.id
    RETURNING * INTO s;
  END IF;
  RETURN s;
END $$;
REVOKE ALL ON FUNCTION public._van_stock_item(uuid, text, text, numeric, numeric, text) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  ct uuid := '361bf031-9cdb-4d7f-9bde-9eb95fa4725e';
  v_van uuid;
  r record;
  s public.cf_stock_items;
  v_id uuid;
BEGIN
  IF to_regclass('public.companies') IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = ct) THEN RETURN; END IF;

  DELETE FROM public.stock_location_pars
   WHERE company_id = ct
     AND item_label IN ('Brackets', 'Drain pipe', 'Cable', 'Tape', 'Lagging');

  FOR v_van IN SELECT id FROM public.stock_locations WHERE company_id = ct AND kind = 'van' AND active LOOP
    FOR r IN
      SELECT * FROM (VALUES
        ('Copper pipe 1/4','Soft drawn, 15 m coil','Pipe','m',15::numeric,'15 m coil',51.8840::numeric,30::numeric),
        ('Copper pipe 3/8','Soft drawn, 18 m coil','Pipe','m',18,'18 m coil',80.9178,36),
        ('Copper pipe 1/2','Soft drawn, 15 m coil','Pipe','m',15,'15 m coil',111.0147,15),
        ('Copper pipe 5/8','Soft drawn, 15 m coil','Pipe','m',15,'15 m coil',142.0287,15),
        ('Aluminium pipe 1/4','3003, 25 m coil','Pipe','m',25,'25 m coil',8.6956,25),
        ('Aluminium pipe 3/8','3003, 25 m coil','Pipe','m',25,'25 m coil',12.1740,25),
        ('Aluminium pipe 1/2','3003, 25 m coil','Pipe','m',25,'25 m coil',20.8696,15),
        ('Aluminium pipe 5/8','3003, 25 m coil','Pipe','m',25,'25 m coil',26.0868,15),
        ('3 m copper kit 1/4 + 3/8','1/4 (0.7 mm) + 3/8 (0.75 mm)','Pipe','each',1,'kit',434.78,2),
        ('3 m copper kit 1/4 + 1/2','1/4 (0.7 mm) + 1/2 (0.75 mm)','Pipe','each',1,'kit',565.22,1),
        ('3 m copper kit 1/4 + 5/8','1/4 (0.7 mm) + 5/8 (0.8 mm)','Pipe','each',1,'kit',652.17,1),
        ('3 m copper kit 3/8 + 5/8','3/8 (0.75 mm) + 5/8 (0.8 mm)','Pipe','each',1,'kit',739.13,1),
        ('Insulation 1/4 × 3/8','1/4 pipe, 3/8 wall','Insulation','each',1,'length',11.30,8),
        ('Insulation 1/4 × 1/4','1/4 pipe, 1/4 wall','Insulation','each',1,'length',13.04,4),
        ('Insulation 3/8 × 1/4','3/8 pipe, 1/4 wall','Insulation','each',1,'length',15.65,6),
        ('Insulation 3/8 × 3/8','3/8 pipe, 3/8 wall','Insulation','each',1,'length',15.65,6),
        ('Insulation 1/2 × 1/4','1/2 pipe, 1/4 wall','Insulation','each',1,'length',17.39,4),
        ('Insulation 1/2 × 3/8','1/2 pipe, 3/8 wall','Insulation','each',1,'length',19.13,4),
        ('Insulation 5/8 × 1/4','5/8 pipe, 1/4 wall','Insulation','each',1,'length',21.74,3),
        ('Insulation 5/8 × 3/8','5/8 pipe, 3/8 wall','Insulation','each',1,'length',21.74,3),
        ('Flare nut 1/4','Copper nut 1/4','Fittings','each',1,'each',8.70,10),
        ('Flare nut 3/8','Copper nut 3/8','Fittings','each',1,'each',15.65,10),
        ('Flare nut 1/2','Copper nut 1/2','Fittings','each',1,'each',17.39,6),
        ('Flare nut 5/8','Copper nut 5/8','Fittings','each',1,'each',29.57,6),
        ('Copper union 1/4','Union 1/4','Fittings','each',1,'each',10.43,4),
        ('Copper union 3/8','Union 3/8','Fittings','each',1,'each',17.39,4),
        ('Copper union 1/2','Union 1/2','Fittings','each',1,'each',21.74,2),
        ('Copper union 5/8','Union 5/8','Fittings','each',1,'each',34.78,2),
        ('Cantilever bracket 450','Powder-coated 450 mm wrap-around','Brackets','each',1,'each',200.00,2),
        ('Cantilever bracket 550','Powder-coated 550 mm wrap-around','Brackets','each',1,'each',226.09,2),
        ('Cantilever bracket 650','Powder-coated 650 mm wrap-around','Brackets','each',1,'each',252.17,1),
        ('R32','Cylinders 3 kg and 9.5 kg','Gas','kg',9.5,'9.5 kg cylinder',233.4095,3),
        ('R410A','Cylinders 2.8 kg and 11.3 kg, 800 g can','Gas','kg',11.3,'11.3 kg cylinder',188.5336,3),
        ('Condensate pump SP1000E','Up to 30 000 BTU','Drain','each',1,'each',826.09,1),
        ('Condensate tubing 6 mm','Clear tubing, price per metre','Drain','m',1,'metre',13.04,10),
        ('Cabtyre 3 core','White, 50 m roll','Electrical','m',50,'50 m roll',18.2608,20),
        ('Cabtyre 5 core','Black, 50 m roll','Electrical','m',50,'50 m roll',33.9130,10),
        ('Circuit breaker 20A','20A 1 pole DIN rail','Electrical','each',1,'each',23.04,2),
        ('Circuit breaker 25A','25A 1 pole DIN rail','Electrical','each',1,'each',23.91,1),
        ('Connector strip 15A','Black 15A','Electrical','each',1,'each',8.70,4),
        ('Connector strip 30A','Black 30A','Electrical','each',1,'each',13.04,2),
        ('Plug top 3 pin','3 pin','Electrical','each',1,'each',20.87,2),
        ('Cable ties 198 mm','T50R 198 × 4.7 mm, pack of 100','Consumables','each',100,'pack of 100',0.4348,50),
        ('Cable ties 300 mm','T50R 300 × 4.7 mm, pack of 100','Consumables','each',100,'pack of 100',0.6522,20),
        ('Nail-in anchor 6 × 55','6 × 55 mm, Sir Air list price is the pack','Consumables','each',1,'pack',138.26,40),
        ('Cable saddle 8 mm','PVC round clip 8 mm, Sir Air list price is the pack','Consumables','each',1,'pack',33.91,20),
        ('Cable saddle 20 mm','PVC round clip 20 mm, Sir Air list price is the pack','Consumables','each',1,'pack',43.48,10),
        ('Insulation tape black','Black, 20 m roll','Consumables','roll',1,'20 m roll',21.74,3),
        ('Insulation tape white','White, 20 m roll','Consumables','roll',1,'20 m roll',21.74,2),
        ('Aluminium foil tape','50 mm × 30 m','Consumables','roll',1,'30 m roll',86.96,2),
        ('Trunking 40 × 40','40 mm × 40 mm × 3 m','Consumables','each',1,'3 m length',42.61,2),
        ('MAPP gas','453.6 g can','Consumables','each',1,'can',104.35,2),
        ('Silver solder','1.5 mm flux coated','Consumables','each',1,'rod',169.57,2),
        ('Coil cleaner 1 L','Acid condenser cleaner, 1 L','Consumables','each',1,'1 L bottle',100.00,1)
      ) AS d(item_label, spec, category, stock_unit, pack_size, pack_label, cost_excl, par_qty)
    LOOP
      s := public._van_stock_item(ct, r.item_label, r.stock_unit, r.pack_size, r.cost_excl, r.spec);
      SELECT id INTO v_id FROM public.stock_location_pars
       WHERE location_id = v_van AND lower(item_label) = lower(r.item_label);
      IF v_id IS NULL THEN
        INSERT INTO public.stock_location_pars (
          company_id, location_id, stock_item_id, item_label, stock_unit, par_qty,
          category, spec, pack_size, pack_label, supplier_ref
        ) VALUES (
          ct, v_van, s.id, r.item_label, r.stock_unit, r.par_qty,
          r.category, r.spec, r.pack_size, r.pack_label, 'Sir Air'
        );
      ELSE
        UPDATE public.stock_location_pars SET
          stock_item_id = s.id, stock_unit = r.stock_unit, par_qty = r.par_qty,
          category = r.category, spec = r.spec, pack_size = r.pack_size, pack_label = r.pack_label,
          supplier_ref = 'Sir Air', updated_at = now()
        WHERE id = v_id;
      END IF;
    END LOOP;
  END LOOP;
END $$;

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
        'qty', public.stock_location_qty(p_company, s.id, v_wh),
        'spec', d.spec, 'category', d.category, 'pack_size', coalesce(d.pack_size, s.pack_size),
        'pack_label', d.pack_label, 'supplier_ref', d.supplier_ref
      ) ORDER BY d.category NULLS LAST, s.item)
      FROM public.cf_stock_items s
      LEFT JOIN LATERAL (
        SELECT p.spec, p.category, p.pack_size, p.pack_label, p.supplier_ref
          FROM public.stock_location_pars p
         WHERE p.company_id = p_company AND (p.stock_item_id = s.id OR lower(p.item_label) = lower(s.item))
         ORDER BY p.updated_at DESC LIMIT 1
      ) d ON true
     WHERE s.company_id = p_company AND s.active
       AND public.stock_location_qty(p_company, s.id, v_wh) <> 0
    ), '[]'::jsonb) END,
    'van_lines', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'location_id', l.id, 'location_name', l.name,
        'stock_item_id', coalesce(p.stock_item_id, s.id),
        'item_label', p.item_label, 'stock_unit', p.stock_unit,
        'par_qty', p.par_qty,
        'spec', p.spec, 'category', p.category, 'pack_size', p.pack_size,
        'pack_label', p.pack_label, 'supplier_ref', p.supplier_ref,
        'qty', CASE WHEN coalesce(p.stock_item_id, s.id) IS NULL THEN 0
                    ELSE public.stock_location_qty(p_company, coalesce(p.stock_item_id, s.id), l.id) END,
        'short', greatest(0, p.par_qty - CASE WHEN coalesce(p.stock_item_id, s.id) IS NULL THEN 0
                    ELSE public.stock_location_qty(p_company, coalesce(p.stock_item_id, s.id), l.id) END)
      ) ORDER BY l.name, p.category NULLS LAST, p.item_label)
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
        'spec', p.spec, 'category', p.category, 'pack_size', p.pack_size,
        'pack_label', p.pack_label, 'supplier_ref', p.supplier_ref,
        'qty', CASE WHEN coalesce(p.stock_item_id, s.id) IS NULL THEN 0
                    ELSE public.stock_location_qty(p_company, coalesce(p.stock_item_id, s.id), l.id) END,
        'short', greatest(0, round(p.par_qty - CASE WHEN coalesce(p.stock_item_id, s.id) IS NULL THEN 0
                    ELSE public.stock_location_qty(p_company, coalesce(p.stock_item_id, s.id), l.id) END, 3)),
        'warehouse_qty', CASE WHEN v_wh IS NULL OR coalesce(p.stock_item_id, s.id) IS NULL THEN 0
                    ELSE public.stock_location_qty(p_company, coalesce(p.stock_item_id, s.id), v_wh) END
      ) ORDER BY l.name, p.category NULLS LAST, p.item_label)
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
