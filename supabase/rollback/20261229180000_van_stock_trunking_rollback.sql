-- Remove the extra trunking pars added for Massair CT. Stock items and movements stay.
DELETE FROM public.stock_location_pars
 WHERE company_id = '361bf031-9cdb-4d7f-9bde-9eb95fa4725e'
   AND item_label IN (
     'Trunking 100 × 40',
     'Trunking 16 × 16',
     'Trunking stop end 100 × 40',
     'Conduit 20 mm',
     'Conduit coupler 20 mm',
     'Conduit elbow 20 mm',
     'Conduit tee 20 mm'
   );
UPDATE public.stock_location_pars
   SET category = 'Consumables', updated_at = now()
 WHERE company_id = '361bf031-9cdb-4d7f-9bde-9eb95fa4725e'
   AND item_label = 'Trunking 40 × 40';
