-- 162_company_story_days.sql
-- How many stories named each scanned company on each day, and from how many outlets, kept after the stories themselves
-- are deleted at 10 days. A stock's news page needs it to say what is usual for that company.
--
-- One row a company a day, only for a day a read vouches for (workers/intelligence_worker/story_days.py):
--   no row       Finnhub was not asked, or did not answer, for that company: missing, never a quiet day
--   stories 0    it answered, and no story named the company
-- A day is New York's, and is counted once it is over. Each read counts the last week again, so a late story is added;
-- after that the row stands. `rule` is the number of the rule that says which stories name a company: days under two
-- rules are never set against each other.
--
-- Numbers only: no headline, link or words of a publisher's, and nothing about a reader. No policy: the server reads it
-- with the service role.
-- Size: about 90 bytes a row with its key, so about 3 MB a year for 99 companies. Kept.
-- Until this is applied the worker says so and carries on. Idempotent + additive: no existing table or row is changed.
create table if not exists public.company_story_days (
  symbol   text not null check (symbol = upper(symbol) and char_length(symbol) between 1 and 20),
  day      date not null,
  stories  integer not null check (stories >= 0),
  outlets  integer not null check (outlets >= 0 and outlets <= stories),
  rule     integer not null check (rule >= 1),
  primary key (symbol, day)
);

alter table public.company_story_days enable row level security;
revoke all on public.company_story_days from public, anon, authenticated;
grant select, insert, update on public.company_story_days to service_role;

-- Counts the saved stories of `names` for each day from first_day to last_day, and returns the rows added or changed.
-- It counts what ticker_news_map holds, which is what the page lists, so the two can never disagree.
create or replace function public.count_company_story_days(names text[], first_day date, last_day date, counting_rule integer)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  today constant date := (now() at time zone 'America/New_York')::date;
  written integer;
begin
  if last_day >= today then
    raise exception 'count_company_story_days: % is not over in New York', last_day;
  end if;
  -- Stories are deleted at 10 days. An older day would be counted from what is left of it.
  if first_day < today - 9 then
    raise exception 'count_company_story_days: stories of % may already be deleted', first_day;
  end if;

  insert into public.company_story_days as kept (symbol, day, stories, outlets, rule)
  select company.symbol, one.day, count(story.headline)::integer, count(distinct story.source)::integer, counting_rule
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

revoke execute on function public.count_company_story_days(text[], date, date, integer) from public, anon, authenticated;
grant execute on function public.count_company_story_days(text[], date, date, integer) to service_role;
