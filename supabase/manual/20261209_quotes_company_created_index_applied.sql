-- A plain (company_id, created_at DESC) index so company-scoped quote lists do not walk every other company's quotes.
SET lock_timeout='3s'; SET statement_timeout='20s';
CREATE INDEX IF NOT EXISTS idx_quotes_company_created ON public.quotes (company_id, created_at DESC);
ANALYZE public.quotes;
ANALYZE public.quote_items;
