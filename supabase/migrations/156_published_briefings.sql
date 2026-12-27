-- 156_published_briefings.sql
-- The evening briefing, kept in the database on a night the shared cache does not answer.
--
-- Why: the free evening briefing is stored only in that cache (lyra:updates:briefing:<date>). On 25 and
-- 26 Dec 2026 the cache did not answer, so the job stopped at its first question and neither evening had
-- a briefing. With this table the job asks here instead, publishes here, and the pages read it from here.
-- A night the cache answers writes nothing here. When the cache answers again, the evenings held here are
-- put back into it, so they stay on the page and their stories count in the repeat check.
--
-- What a row holds: the briefing as every reader sees it (headlines, what happened, source links), one
-- row per Sydney date. Public news. No account, no chat, no holding, nothing personal.
--
-- Size and keeping: a few KB a row, and only for evenings the cache was away, so it is kept.
--
-- Service role only: row security is on and no policy is created.
-- Idempotent + additive. Until it is applied every read and write of it is refused, and the app answers
-- as it did before: no briefing on a night the cache is away.
create table if not exists public.published_briefings (
  briefing_date date primary key,
  briefing jsonb not null,
  published_at timestamptz not null,
  saved_at timestamptz not null default now()
);

alter table public.published_briefings enable row level security;
revoke all on public.published_briefings from public, anon, authenticated;
-- No policies: the service role only.
