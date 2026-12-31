-- 179_news_theme_days.sql
-- How many stories each theme had in each New York session, counted to that session's close. Stories go at ten days and a
-- theme's usual share is worked out from the twenty like sessions before, so without this there is nothing to compare with.
--
-- One row a session:
--   session      the New York trading day
--   minutes      minutes after midnight in New York that stories were counted to: 960, or 780 on a short day
--   complete     every company's news was read after the close, and every story had a time that could be read
--   stories      stories counted, a headline several outlets ran being one
--   themes       {theme: {weight, stories, mostlyOne}}, as src/lib/news/theme-share.ts counts them. Counts only: no headline,
--                no outlet, no link
--   companies    US companies followed that day
--   unread       the ones with no whole read after the close, by ticker. That is a company the news source did not answer
--                for, or one with a story the news job could not store as it was sent: the two are not told apart here
--   app_version  the release that counted it
--   saved_at     when the row was written, by the database's clock
--
-- A WHOLE COUNT IS NEVER CHANGED OR DELETED. A count that was not whole gives way to a whole one, or to one with fewer
-- companies unread. Only a recent session can be saved, since its stories are deleted soon after.
--
-- The same for everyone: nothing about a reader. No policy: the server reads and writes it with the service role.
-- Size: under 1 KB a row, so about 0.2 MB a year. Kept.
-- Until this is applied the job says so and carries on. Idempotent + additive: no existing table or row is changed.
create table if not exists public.news_theme_days (
  session     date primary key,
  minutes     smallint not null check (minutes in (780, 960)),
  complete    boolean not null,
  stories     integer not null check (stories >= 0),
  themes      jsonb not null check (jsonb_typeof(themes) = 'object'),
  companies   integer not null check (companies > 0),
  unread      text[] not null check (cardinality(unread) <= companies and array_position(unread, null) is null),
  app_version text not null check (char_length(app_version) between 1 and 40),
  saved_at    timestamptz not null default now(),
  constraint news_theme_days_whole_is_read check (not complete or cardinality(unread) = 0),
  constraint news_theme_days_stories_have_themes check ((stories = 0) = (themes = '{}'::jsonb))
);

alter table public.news_theme_days enable row level security;
revoke all on public.news_theme_days from public, anon, authenticated, service_role;
grant select, insert, update on public.news_theme_days to service_role;

create or replace function public.news_theme_days_keep()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then
    raise exception 'news_theme_days: a saved count is never deleted';
  end if;
  if old.complete or new.session <> old.session or not (new.complete or cardinality(new.unread) < cardinality(old.unread)) then
    raise exception 'news_theme_days: only a count that was not whole can be replaced, and by a fuller one';
  end if;
  new.saved_at := now();
  return new;
end;
$$;

revoke execute on function public.news_theme_days_keep() from public, anon, authenticated;

drop trigger if exists news_theme_days_keep on public.news_theme_days;
create trigger news_theme_days_keep
  before update or delete on public.news_theme_days
  for each row execute function public.news_theme_days_keep();

drop trigger if exists news_theme_days_keep_all on public.news_theme_days;
create trigger news_theme_days_keep_all
  before truncate on public.news_theme_days
  for each statement execute function public.news_theme_days_keep();

-- Saves one session's count and returns how many rows were added or replaced: 0 when the one already kept stands.
create or replace function public.save_news_theme_day(
  session_day date, to_minutes smallint, whole boolean, story_count integer, by_theme jsonb, followed integer, not_read text[], app text)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  today constant date := (now() at time zone 'America/New_York')::date;
  written integer;
begin
  -- Four days cover a run that is late after a long weekend.
  if session_day is null or session_day > today or session_day < today - 4 then
    raise exception 'save_news_theme_day: % is not a recent session', session_day;
  end if;
  insert into public.news_theme_days as kept (session, minutes, complete, stories, themes, companies, unread, app_version)
  values (session_day, to_minutes, whole, story_count, by_theme, followed, not_read, app)
  on conflict (session) do update
    set minutes = excluded.minutes, complete = excluded.complete, stories = excluded.stories, themes = excluded.themes,
        companies = excluded.companies, unread = excluded.unread, app_version = excluded.app_version
    where not kept.complete and (excluded.complete or cardinality(excluded.unread) < cardinality(kept.unread));
  get diagnostics written = row_count;
  return written;
end;
$$;

revoke execute on function public.save_news_theme_day(date, smallint, boolean, integer, jsonb, integer, text[], text) from public, anon, authenticated;
grant execute on function public.save_news_theme_day(date, smallint, boolean, integer, jsonb, integer, text[], text) to service_role;
