-- 165_circle_destination_slots.sql
-- One chat gets one scheduled read for each Sydney day and slot, whichever sender gets there first: the personal
-- edition, the friends read or the account read. A sender reserves the slot here before it sends
-- (src/lib/circle/destination-slot.ts), and gives it back only when the message cannot have left.
--
-- 1. reserve_circle_destination_slot: keeps the slot and answers with the caller's own token, or null if it is taken.
-- 2. release_circle_destination_slot: gives back the slot held by exactly that token. A stale token changes nothing.
--
-- What a row holds: a keyed hash of the chat id (the key is the app's setting CIRCLE_DESTINATION_SLOT_KEY and is never
-- stored here), the day, the slot, the token and when. No chat id, account id or message text.
--
-- Service role only: no policy, and no reader, signed in or not, can reach the table or run either function.
-- Apply this BEFORE the app that calls it. Without it that app sends no scheduled private read, and says so.
-- The app that is live today does not call it, so applying it changes nothing there.
--
-- Idempotent + additive: no existing table or row is changed.
create table if not exists public.circle_destination_slots (
  destination_hash text not null check (destination_hash ~ '^[0-9a-f]{64}$'),
  day              date not null,
  slot             text not null check (slot in ('morning', 'noon', 'evening')),
  token            uuid not null unique,
  reserved_at      timestamptz not null default now(),
  primary key (destination_hash, day, slot)
);

alter table public.circle_destination_slots enable row level security;
revoke all on public.circle_destination_slots from public, anon, authenticated;
grant select, insert, delete on public.circle_destination_slots to service_role;

create or replace function public.reserve_circle_destination_slot(p_destination_hash text, p_day date, p_slot text, p_token uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_token uuid;
begin
  -- The primary key decides between two senders at the same moment: one inserts, the other gets no row.
  insert into public.circle_destination_slots (destination_hash, day, slot, token)
  values (p_destination_hash, p_day, p_slot, p_token)
  on conflict (destination_hash, day, slot) do nothing
  returning token into v_token;
  return v_token;
end;
$$;

create or replace function public.release_circle_destination_slot(p_token uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.circle_destination_slots where token = p_token;
$$;

revoke all on function public.reserve_circle_destination_slot(text, date, text, uuid) from public, anon, authenticated;
revoke all on function public.release_circle_destination_slot(uuid) from public, anon, authenticated;
grant execute on function public.reserve_circle_destination_slot(text, date, text, uuid) to service_role;
grant execute on function public.release_circle_destination_slot(uuid) to service_role;
