-- Run by scripts/migrate-from-zero.sh against its disposable database. Everything here is rolled back.
-- Migration 176: two stories one outlet ran under one headline are both kept, each with its own companies.
begin;

do $$
declare
  answer text;
  pair text[];
begin
  -- What the address of a story is. tests/test_news_two_stories.py asks the worker the same list.
  foreach pair slice 1 in array array[
    ['https://desk.example/a?utm_source=mail', 'https://desk.example/a'],
    ['https://desk.example/a?id=9&utm_source=mail&GCLID=1', 'https://desk.example/a?id=9'],
    ['https://desk.example/a?utm_source=mail#part', 'https://desk.example/a#part'],
    ['https://desk.example/a?id=9', 'https://desk.example/a?id=9'],
    ['https://desk.example/?utm_source=mail', 'https://desk.example/?utm_source=mail'],
    ['not an address', 'not an address'],
    ['https://finnhub.io/api/news?id=1', 'https://finnhub.io/api/news?id=1'],
    ['', '']
  ] loop
    answer := public.news_address(pair[1]);
    if answer <> pair[2] then raise exception 'news_address(%) gave %', pair[1], answer; end if;
  end loop;
  if public.news_address(null) <> '' then raise exception 'no address is not told as none'; end if;
end;
$$;

do $$
declare
  kept jsonb;
begin
  -- The same instant, so nothing but the address tells them apart.
  perform public.publish_news_tag_snapshot('[
    {"headline":"One headline","source":"Desk","url":"https://desk.example/1","published_at":"2099-01-01","tickers":["AAA"]},
    {"headline":"One headline","source":"Desk","url":"https://desk.example/2","published_at":"2099-01-01","tickers":["BBB"]}
  ]');
  insert into public.ticker_news_map (ticker, headline, source, url) values
    ('CCC', 'One headline', 'Desk', 'https://desk.example/1?utm_source=mail'), ('CCC', 'One headline', 'Desk', 'https://desk.example/2'),
    ('DDD', 'One headline', 'Desk', 'https://desk.example/2');
  -- Read again, the first by a tracking link: neither is stored twice.
  perform public.publish_news_tag_snapshot('[
    {"headline":"One headline","source":"Desk","url":"https://desk.example/1?utm_source=mail","published_at":"2099-01-01","tickers":["AAA"]},
    {"headline":"One headline","source":"Desk","url":"https://desk.example/2","published_at":"2099-01-01","tickers":["BBB"]}
  ]');
  select jsonb_agg(jsonb_build_array(one ->> 'url', one -> 'tickers') order by one ->> 'url') into kept
  from public.news_tag_snapshot, jsonb_array_elements(articles) as one where one ->> 'headline' = 'One headline';
  if kept is distinct from '[["https://desk.example/1", ["AAA","CCC"]], ["https://desk.example/2", ["BBB","CCC","DDD"]]]'::jsonb then
    raise exception 'the two stories were not kept apart: %', kept;
  end if;
  if exists (select from public.news_tag_snapshot, jsonb_array_elements(articles) as one where one ? 'address_key') then
    raise exception 'the published stories carry the database''s own key';
  end if;

  -- With no address there is still one row for the headline and outlet.
  insert into public.news_items (title, headline, source) values ('Fed', 'Fed', 'Desk');
  begin
    insert into public.news_items (title, headline, source) values ('Fed', 'Fed', 'Desk');
    raise exception 'a story with no address was stored twice';
  exception when unique_violation then null;
  end;
  -- An address longer than an index can hold is still stored.
  insert into public.news_items (title, headline, source, url)
  select 'Long', 'Long', 'Desk', 'https://desk.example/' || string_agg(md5(i::text), '') from generate_series(1, 400) as i;

  if has_table_privilege('anon', 'public.news_rule', 'select') or has_table_privilege('authenticated', 'public.news_rule', 'select')
    or not has_table_privilege('service_role', 'public.news_rule', 'select') then
    raise exception 'news_rule is the worker''s alone';
  end if;
end;
$$;

rollback;
