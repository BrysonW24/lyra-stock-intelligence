-- 181_two_more_companies.sql
-- MercadoLibre (MELI, Nasdaq) and Eli Lilly (LLY, New York) join the scanned list, on the founder's yes of 1 January 2027.
-- Nothing wider: no other company, and no change to a weight or to the score.
--
-- The next hourly scan reads their prices and scores them, and the nightly jobs that follow this table take them in.
-- So the code that knows their sector, group and news names has to be live first.
--
-- Idempotent + additive: two rows at most, and no row already there is changed. A reader who saved one of them first
-- would leave a row with scanning off; this then stops and says so, for a person to decide.
do $$
begin
  insert into public.stock_tickers
    (symbol, provider_symbol, company_name, sector, industry, category, exchange, country, currency, is_active, scan_enabled)
  values
    ('MELI', 'MELI', 'MercadoLibre', 'Consumer', 'Online Marketplace', 'consumer_internet', 'NASDAQ', 'US', 'USD', true, true),
    ('LLY', 'LLY', 'Eli Lilly', 'Health Care', 'Pharmaceuticals', 'healthcare', 'NYSE', 'US', 'USD', true, true)
  on conflict (symbol) do nothing;

  if (select count(*) from public.stock_tickers where symbol in ('MELI', 'LLY') and is_active and scan_enabled) <> 2 then
    raise exception 'MELI or LLY was already in stock_tickers with scanning off; nothing was added';
  end if;
end $$;
