-- 171_story_days_count_once.sql
-- One story, several outlets: a headline another outlet also ran that day counts once in company_story_days (162).
--
-- The rule is the one the "Most talked about" counts use (workers/intelligence_worker/main.py, _is_copy) and the news
-- page's own count of the last days (src/lib/news/story-days.ts): newest first, a headline of six words or more is a
-- copy when a different outlet's, already counted that New York day, is within six hours of it. A shorter headline
-- ("Micron shares rise") can be about two different stories, so it always counts.
-- Outlets are still every outlet that ran a story that day, so there can be more outlets than stories.
--
-- A new function beside the old one, so a worker on either version is right: rows of the two rules carry their own
-- number and are never set against each other. The table was empty when this was written, so no history starts again.
-- Idempotent. No row is changed. One check on the table is relaxed.
alter table public.company_story_days drop constraint if exists company_story_days_check;
alter table public.company_story_days drop constraint if exists company_story_days_outlets_known;
alter table public.company_story_days add constraint company_story_days_outlets_known
  check (outlets >= 0 and (stories = 0) = (outlets = 0));

-- Counts the saved stories of `names` for each day from first_day to last_day, and returns the rows added or changed.
create or replace function public.count_company_story_days_once(names text[], first_day date, last_day date, counting_rule integer)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  today constant date := (now() at time zone 'America/New_York')::date;
  told record;
  open_key text[];
  kept_sources text[];
  kept_times timestamptz[];
  counts jsonb := '{}';
  place text;
  written integer;
begin
  if last_day >= today then
    raise exception 'count_company_story_days_once: % is not over in New York', last_day;
  end if;
  -- Stories are deleted at 10 days. An older day would be counted from what is left of it.
  if first_day < today - 9 then
    raise exception 'count_company_story_days_once: stories of % may already be deleted', first_day;
  end if;

  for told in
    select story.symbol, story.day, story.title, story.source, story.published_at
    from (
      select one.ticker as symbol, (one.published_at at time zone 'America/New_York')::date as day, one.source, one.published_at,
        regexp_replace(lower(btrim(regexp_replace(normalize(one.headline, NFKC), '\s+', ' ', 'g'))), '[.!]$', '') as title
      from public.ticker_news_map as one
      where one.ticker in (select upper(given.name) from unnest(names) as given(name) where given.name is not null)
        and one.headline <> '' and one.source <> ''
        and one.published_at >= (first_day::timestamp at time zone 'America/New_York')
        and one.published_at < ((last_day + 1)::timestamp at time zone 'America/New_York')
    ) as story
    order by story.symbol, story.day, story.title collate "C", story.published_at desc, story.source collate "C"
  loop
    if open_key is distinct from array[told.symbol, told.day::text, told.title] then
      open_key := array[told.symbol, told.day::text, told.title];
      kept_sources := '{}';
      kept_times := '{}';
    end if;
    continue when cardinality(string_to_array(told.title, ' ')) >= 6 and exists (
      select 1 from unnest(kept_sources, kept_times) as kept(source, at)
      where kept.source <> told.source and kept.at - told.published_at <= interval '6 hours');
    kept_sources := kept_sources || told.source;
    kept_times := kept_times || told.published_at;
    place := told.symbol || ' ' || told.day;
    counts := jsonb_set(counts, array[place], to_jsonb(coalesce((counts ->> place)::integer, 0) + 1));
  end loop;

  insert into public.company_story_days as kept (symbol, day, stories, outlets, rule)
  select company.symbol, one.day, coalesce((counts ->> (company.symbol || ' ' || one.day))::integer, 0), count(distinct story.source)::integer, counting_rule
  from (select distinct upper(given.name) as symbol from unnest(names) as given(name) where given.name is not null) as company
  cross join (select first_day + step as day from generate_series(0, last_day - first_day) as step) as one
  left join public.ticker_news_map as story
    on story.ticker = company.symbol
    and story.headline <> ''
    and story.source <> ''
    and story.published_at >= (one.day::timestamp at time zone 'America/New_York')
    and story.published_at < ((one.day + 1)::timestamp at time zone 'America/New_York')
  group by company.symbol, one.day
  on conflict (symbol, day) do update
    set stories = excluded.stories, outlets = excluded.outlets, rule = excluded.rule
    where (kept.stories, kept.outlets, kept.rule) is distinct from (excluded.stories, excluded.outlets, excluded.rule);
  get diagnostics written = row_count;
  return written;
end;
$$;

revoke execute on function public.count_company_story_days_once(text[], date, date, integer) from public, anon, authenticated;
grant execute on function public.count_company_story_days_once(text[], date, date, integer) to service_role;
