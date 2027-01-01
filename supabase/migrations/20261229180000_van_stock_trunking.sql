-- Rest of the Sir Air trunking and conduit range. NOT applied by this change.
-- Massair CT only. Does not write quote prices or supplier_products.
-- Rollback: supabase/rollback/20261229180000_van_stock_trunking_rollback.sql

DO $$
DECLARE
  ct uuid := '361bf031-9cdb-4d7f-9bde-9eb95fa4725e';
  v_van uuid;
  r record;
  s public.cf_stock_items;
  v_id uuid;
BEGIN
  IF to_regclass('public.stock_location_pars') IS NULL THEN RETURN; END IF;
  IF to_regclass('public.companies') IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = ct) THEN RETURN; END IF;

  UPDATE public.stock_location_pars
     SET category = 'Trunking', updated_at = now()
   WHERE company_id = ct AND item_label = 'Trunking 40 × 40';

  FOR v_van IN SELECT id FROM public.stock_locations WHERE company_id = ct AND kind = 'van' AND active LOOP
    FOR r IN
      SELECT * FROM (VALUES
        ('Trunking 100 × 40','100 mm × 40 mm × 3 m','each',1::numeric,'3 m length',104.35::numeric,2::numeric),
        ('Trunking 16 × 16','16 mm × 16 mm × 3 m','each',1,'3 m length',17.39,2),
        ('Trunking stop end 100 × 40','Stop end for 100 mm × 40 mm trunking','each',1,'each',21.74,4),
        ('Conduit 20 mm','20 mm × 3 m','each',1,'3 m length',17.39,2),
        ('Conduit coupler 20 mm','Joiner for 20 mm conduit','each',1,'each',1.74,6),
        ('Conduit elbow 20 mm','Bend for 20 mm conduit','each',1,'each',4.35,4),
        ('Conduit tee 20 mm','Tee for 20 mm conduit','each',1,'each',5.22,2)
      ) AS d(item_label, spec, stock_unit, pack_size, pack_label, cost_excl, par_qty)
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
          'Trunking', r.spec, r.pack_size, r.pack_label, 'Sir Air'
        );
      ELSE
        UPDATE public.stock_location_pars SET
          stock_item_id = s.id, stock_unit = r.stock_unit, par_qty = r.par_qty,
          category = 'Trunking', spec = r.spec, pack_size = r.pack_size, pack_label = r.pack_label,
          supplier_ref = 'Sir Air', updated_at = now()
        WHERE id = v_id;
      END IF;
    END LOOP;
  END LOOP;
END $$;
