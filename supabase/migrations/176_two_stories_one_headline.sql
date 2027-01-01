-- 176_two_stories_one_headline.sql
-- One outlet can run two different stories under one headline ("Micron shares rise", twice in a week). 049 keeps one
-- row for each headline and outlet, so the news worker could not tell whose tags were whose and held both back.
-- The address joins the rule on both tables, so each story has its own row, its own companies and its own summary.
--
-- Finnhub gives its own link for every story (finnhub.io/api/news?id=...). It is the same link on each read and for each
-- company: of 2,282 stories read again on 31 Dec 2026, none had changed its link. So the link says which story it is.
-- A story with no address keeps the old rule. Tracking words (utm_, gclid and so on) are not part of an address. The
-- worker's _address (workers/intelligence_worker/main.py) is the same rule, and scripts/two-stories-one-headline.sql holds
-- the two together.
--
-- ORDER: the worker that reads news_rule must be on main before this is applied. That worker is right on
-- either side of it. The one before it names the old rule in every write, so its writes would be refused.
-- Idempotent. No story is changed or removed. Tags gain the address of the story they belong to.

create or replace function public.news_address(raw text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when raw is null then ''
    -- No path, or not a web address: nothing to take apart.
    when raw !~* '^https?://[^/?#]+/[^?#]' then raw
    else regexp_replace(raw, '[?#].*$', '')
      || coalesce('?' || nullif((
        select string_agg(part.word, '&' order by part.place)
        from unnest(string_to_array(substring(raw from '^[^?#]*\?([^#]*)'), '&')) with ordinality as part(word, place)
        where part.word !~* '^(utm_[^=]+|fbclid|gclid|msclkid|mc_cid|mc_eid)='
      ), ''), '')
      || coalesce('#' || nullif(substring(raw from '#(.*)$'), ''), '')
  end
$$;

-- A tag has only ever named its story by headline and outlet. While those are still enough, give it the address too.
alter table public.ticker_news_map add column if not exists url text;
update public.ticker_news_map as tag set url = story.url
from public.news_items as story
where tag.url is null and story.url is not null and story.headline = tag.headline and story.source = tag.source
  and not exists (select 1 from public.news_items as other
    where other.headline = story.headline and other.source = story.source and other.id <> story.id);

-- Made by the database from the address, so nothing that writes a row can get it wrong. Its length is fixed because a
-- long address would not fit in an index.
alter table public.news_items add column if not exists address_key text generated always as (md5(public.news_address(url))) stored;
alter table public.ticker_news_map add column if not exists address_key text generated always as (md5(public.news_address(url))) stored;

create unique index if not exists ux_news_items_headline_source_address
  on public.news_items (headline, source, address_key);
create unique index if not exists ux_ticker_news_map_ticker_headline_source_address
  on public.ticker_news_map (ticker, headline, source, address_key);
drop index if exists public.ux_news_items_headline_source;
drop index if exists public.ux_ticker_news_map_ticker_headline_source;
-- A database that began from sql/007_intelligence.sql has the same rule a second time, written on the table itself.
alter table public.news_items drop constraint if exists news_items_headline_source_key;
alter table public.ticker_news_map drop constraint if exists ticker_news_map_ticker_headline_source_key;

comment on table public.news_items is
  'News stories written by workers/intelligence_worker, one row for each headline, outlet and address (176). title, payload and
   relevance_score are left from migration 014.';

-- As 105, with the address wherever a tag is matched to its story: by headline and outlet alone, each of two stories
-- would be given the other's companies.
create or replace function public.publish_news_tag_snapshot(batch jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  inserted integer;
begin
  if jsonb_array_length(batch) = 0 then
    return 0;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(105, 1);

  insert into public.news_items
    (title, headline, summary, source, source_domain, category, published_at, sentiment, relevance, url)
  select b.headline, b.headline, b.summary, b.source, b.source_domain, b.category,
         b.published_at, b.sentiment, b.relevance, b.url
  from jsonb_to_recordset(batch) as b(
    headline text, summary text, source text, source_domain text, category text,
    published_at timestamptz, sentiment text, relevance text, url text
  )
  on conflict (headline, source, address_key) do nothing;
  get diagnostics inserted = row_count;

  with latest as materialized (
    select id, headline, summary, source, source_domain, url, category, published_at,
           sentiment, relevance, updated_at, address_key
    from public.news_items
    order by published_at desc, id
    limit 120
  ), tag_inputs as (
    select l.id, tag.value as ticker
    from jsonb_to_recordset(batch) as b(headline text, source text, url text, tickers jsonb)
    join latest l on l.headline = b.headline and l.source = b.source and l.address_key = md5(public.news_address(b.url))
    cross join lateral jsonb_array_elements_text(b.tickers) as tag(value)
    union
    select l.id, tag.value
    from public.news_tag_snapshot s
    cross join lateral jsonb_to_recordset(s.articles) as old(id uuid, tickers jsonb)
    join latest l on l.id = old.id
    cross join lateral jsonb_array_elements_text(old.tickers) as tag(value)
    union
    select l.id, m.ticker
    from public.ticker_news_map m
    join latest l using (headline, source, address_key)
    where m.ticker is not null
  ), tags as (
    select id, jsonb_agg(ticker order by ticker) as tickers from tag_inputs group by id
  )
  insert into public.news_tag_snapshot (singleton, articles)
  select true, jsonb_agg((to_jsonb(l) - 'address_key') || jsonb_build_object('tickers', coalesce(t.tickers, '[]'::jsonb))
                        order by l.published_at desc, l.id)
  from latest l left join tags t using (id)
  having count(*) > 0
  on conflict (singleton) do update set articles = excluded.articles
    where news_tag_snapshot.articles is distinct from excluded.articles;

  return inserted;
end;
$$;

revoke execute on function public.publish_news_tag_snapshot(jsonb) from public, anon, authenticated;
grant execute on function public.publish_news_tag_snapshot(jsonb) to service_role;

-- How the worker knows which rule its writes must name. Before this file it does not exist, which is the answer no.
create or replace view public.news_rule with (security_invoker = true) as select true as by_address;
revoke all on public.news_rule from public, anon, authenticated;
grant select on public.news_rule to service_role;
