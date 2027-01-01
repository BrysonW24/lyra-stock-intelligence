"""Reserve and record the operator's scheduled Telegram reads.

The shared destination reservation decides who may send. The older message log is
also read to cover deliveries made before reservations were introduced.
"""

from __future__ import annotations

import hmac
import logging
import os
import re
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Callable, Sequence
from uuid import uuid4
from zoneinfo import ZoneInfo

from workers.stock_scanner.alert_engine import in_quiet_hours
from workers.stock_scanner.config import Settings
from workers.stock_scanner.delivery_kind import recovery_on, tag_reason, tagged_kind
from workers.stock_scanner.message_ledger import count_send
from workers.stock_scanner.message_log import NOT_DELIVERED, log_not_delivered, log_send
from workers.stock_scanner.telegram import TelegramResult, send_telegram_message

LOGGER = logging.getLogger(__name__)

DEFAULT_ZONE = "Australia/Sydney"
CAPPED = "capped"
NOT_DUE = "not_due"
# The existing scheduled-reader allowance (preferences/schedule.ts and reader_guide.py).
SEND_WINDOW = timedelta(hours=3)
_OPERATOR_SCHEDULES = {
    "morning_guide": ("morning", "MORNING_SEND_AT", time(8, 30)),
    "daily_read": ("evening", "SUMMARY_SEND_AT", time(20)),
    "ai_briefing": ("evening", "BRIEFING_SEND_AT", time(20)),
}


def reserve_destination(
    client: Any, chat_id: str, now: datetime, slot: str, on_taken: Callable[[], None] | None = None,
) -> str | None:
    """Use the same durable reservation as the web edition, with the same key and Sydney date.

    Only our own token authorizes sending. A lost database reply never authorizes a send.
    """
    key = os.getenv("CIRCLE_DESTINATION_SLOT_KEY", "")
    chat = chat_id.strip()
    if len(key) < 32 or not re.fullmatch(r"-?[1-9][0-9]{0,19}", chat) or slot not in {"morning", "noon", "evening"}:
        return None
    token = str(uuid4())
    try:
        result = client.rpc("reserve_circle_destination_slot", {
            "p_destination_hash": hmac.digest(key.encode(), chat.encode(), "sha256").hex(),
            "p_day": now.astimezone(ZoneInfo(DEFAULT_ZONE)).date().isoformat(),
            "p_slot": slot,
            "p_token": token,
        }).execute()
        answer = result.data
    except Exception:
        # The reservation may have committed before its reply was lost. We have
        # not contacted Telegram, so giving back only our own token is safe.
        LOGGER.warning("Scheduled Telegram reservation could not be read")
        release_destination(client, token)
        return None
    if answer is None and on_taken:
        on_taken()
    return token if answer == token else None


def release_destination(client: Any, token: str) -> None:
    """Use only when no part can have reached Telegram."""
    try:
        client.rpc("release_circle_destination_slot", {"p_token": token}).execute()
    except Exception:
        LOGGER.warning("Scheduled Telegram reservation release could not be read")


def _local_day_start(now: datetime, zone: str) -> datetime:
    tz = ZoneInfo(zone)
    local = now.astimezone(tz)
    return datetime.combine(local.date(), time.min, tzinfo=tz).astimezone(timezone.utc)


def sent_today(client: Any, user_id: str | None, message_type: str, *, now: datetime | None = None, zone: str | None = None) -> int | None:
    """How many of this type the account has been sent on its own calendar day; None when that cannot be read."""
    if client is None or not user_id:
        return None
    moment = now or datetime.now(timezone.utc)
    start = _local_day_start(moment, zone or os.getenv("SUMMARY_TIMEZONE", "").strip() or DEFAULT_ZONE)
    try:
        rows = (
            client.table("message_log")
            .select("id")
            .eq("user_id", user_id)
            .eq("type", message_type)
            .gte("sent_at", start.isoformat())
            .execute()
            .data
        )
    except Exception:  # noqa: BLE001 - an unreadable log never blocks a read
        return None
    return len(rows or []) + _may_have_arrived(client, user_id, message_type, start)


def _may_have_arrived(client: Any, user_id: str, message_type: str, start: datetime) -> int:
    """How many of today's failed tries of this type may have arrived: every not-delivered row that an
    event does not say was refused. Never raises; with no such rows it is 0."""
    try:
        tries = (
            client.table("message_log")
            .select("id")
            .eq("user_id", user_id)
            .eq("type", f"{message_type}{NOT_DELIVERED}")
            .gte("sent_at", start.isoformat())
            .execute()
            .data
        ) or []
    except Exception:  # noqa: BLE001 - an unreadable log never blocks a read
        return 0
    ids = [row["id"] for row in tries if isinstance(row, dict) and row.get("id")]
    if not ids:
        return len(tries)
    try:
        events = client.table("message_events").select("message_id,value").eq("kind", "not_delivered").in_("message_id", ids).execute().data or []
    except Exception:  # noqa: BLE001 - a kind that cannot be read is unknown: never send it twice
        return len(tries)
    refused = {event.get("message_id") for event in events if event.get("value") in ("refused_retry", "refused_final")}
    return len(tries) - len(refused & set(ids))


def scheduled_result(result: TelegramResult) -> TelegramResult:
    if result.sent_status == "sent" and (type(result.message_id) is not int or result.message_id <= 0):
        return TelegramResult("failed", tag_reason("unknown", "Telegram returned no message number"))
    return result


def _open_window(now: datetime, zone: ZoneInfo, start: time) -> bool:
    local = now.astimezone(zone)
    opens = datetime.combine(local.date(), start, tzinfo=zone).astimezone(timezone.utc)
    return opens <= now < opens + SEND_WINDOW


def quiet_now(spec: str, local_now: datetime) -> bool:
    """SUMMARY_QUIET_HOURS 'start-end' in the reader's clock, wrapping midnight. Blank or 'off' = never."""
    spec = (spec or "").strip().lower()
    if not spec or spec in ("off", "none", "never"):
        return False
    try:
        start_text, end_text = spec.split("-")
        start, end = int(start_text) % 24, int(end_text) % 24
    except ValueError:
        return False
    hour = local_now.hour
    if start == end:
        return False
    return start <= hour < end if start < end else hour >= start or hour < end


def _configured_time(name: str, fallback: time) -> time:
    try:
        hour, minute = os.getenv(name, "").strip().split(":")
        return time(int(hour) % 24, int(minute) % 60)
    except ValueError:
        return fallback


def subscriber_window_open(now: datetime, day: date) -> bool:
    zone = ZoneInfo(os.getenv("SUMMARY_TIMEZONE", "").strip() or DEFAULT_ZONE)
    start = _configured_time("BRIEFING_SEND_AT", time(20))
    return (now.astimezone(ZoneInfo(DEFAULT_ZONE)).date() == day and _open_window(now, zone, start)
            and not quiet_now(os.getenv("SUMMARY_QUIET_HOURS", "22-7"), now.astimezone(zone)))


ACCOUNT_UNREADABLE = "Telegram account settings or pairing could not be read"


def account_telegram_hold(
    client: Any, user_id: str | None, chat: str, requires_pairing: bool, now: datetime,
) -> str | None:
    """Why a scheduled copy may not go. A separate operations bot has no account pairing."""
    if not user_id:
        return "Telegram pairing is required" if requires_pairing else None
    try:
        rows = client.table("user_alert_preferences").select("*").eq("user_id", user_id).limit(1).execute().data or []
        prefs = rows[0] if rows else {}
        muted_until = prefs.get("muted_until")
        if prefs.get("digest_enabled") is False or prefs.get("telegram_enabled") is False:
            return "Telegram briefings are turned off"
        if (prefs.get("mute_all") or prefs.get("alert_mode") == "muted"
                or (muted_until and now < datetime.fromisoformat(muted_until))):
            return "Telegram briefings are muted"
        if rows and in_quiet_hours(prefs, now):
            return "Telegram quiet hours"
        if requires_pairing or prefs.get("frequency") == "briefings_only":
            proofs = (
                client.table("telegram_chat_proofs").select("chat_id").eq("user_id", user_id)
                .eq("chat_id", chat).limit(1).execute().data or []
            )
            paired = any(str(row.get("chat_id")) == chat for row in proofs)
            if requires_pairing and not paired:
                return "Telegram chat is no longer paired"
            if paired and prefs.get("frequency") == "briefings_only":
                return "This chat chose scheduled account editions only"
        return None
    except Exception:
        LOGGER.warning(ACCOUNT_UNREADABLE)
        return ACCOUNT_UNREADABLE


def send_counted(
    client: Any,
    settings: Settings,
    *,
    user_id: str | None,
    message_type: str,
    messages: Sequence[str],
    chat_id: str | None,
    silent: bool = False,
    parse_mode: str | None = "HTML",
    markup_for: Callable[[int, int], dict[str, object] | None] | None = None,
    count_as: str | None = None,
    now: datetime | None = None,
    requires_pairing: bool = False,
    clock: Callable[[], datetime] | None = None,
) -> TelegramResult:
    """Send one reserved scheduled copy, counting it as sent only when all parts have receipts."""
    read_clock = clock or (lambda: now or datetime.now(timezone.utc))
    moment = read_clock()
    kind = message_type.removesuffix("_note")
    slot, start_var, default_start = _OPERATOR_SCHEDULES[kind]
    zone = ZoneInfo(os.getenv("SUMMARY_TIMEZONE", "").strip() or DEFAULT_ZONE)
    start = _configured_time(start_var, default_start)
    sydney = ZoneInfo(DEFAULT_ZONE)
    day = moment.astimezone(sydney).date()
    target = (chat_id or settings.telegram_chat_id or "").strip()

    def window_open(at: datetime) -> bool:
        return (not silent and at.astimezone(sydney).date() == day and _open_window(at, zone, start)
                and not quiet_now(os.getenv("SUMMARY_QUIET_HOURS", "22-7"), at.astimezone(zone)))

    if not messages or not target or not settings.telegram_bot_token:
        return TelegramResult(NOT_DUE, "Telegram destination, bot or message is missing")
    if not window_open(moment):
        return TelegramResult(NOT_DUE, "Scheduled Telegram window is closed or quiet")

    # Cover older deliveries made before this key was enforced. Force never bypasses either check.
    if (sent_today(client, user_id, kind, now=moment) or sent_today(client, user_id, kind + "_note", now=moment)):
        return TelegramResult(CAPPED, "This type of read already went or may have reached Telegram")

    taken = False

    def already_reserved() -> None:
        nonlocal taken
        taken = True

    token = reserve_destination(client, target, moment, slot, already_reserved)
    if token is None:
        return TelegramResult(CAPPED if taken else "failed", "Telegram destination already reserved" if taken else "Telegram destination reservation unavailable")

    result = TelegramResult(sent_status="skipped", error_message="nothing to send")
    accepted = 0
    for index, text in enumerate(messages):
        markup = markup_for(index, len(messages)) if markup_for else None
        checked_at = read_clock()
        hold = account_telegram_hold(client, user_id, target, requires_pairing, checked_at)
        if not hold and not window_open(read_clock()):
            hold = "Scheduled Telegram window is closed or quiet"
        if hold:
            if not accepted:
                release_destination(client, token)
                return TelegramResult("failed" if hold == ACCOUNT_UNREADABLE else NOT_DUE, hold)
            result = TelegramResult("failed", tag_reason("refused_final", f"remaining parts held: {hold}"))
            break
        result = scheduled_result(send_telegram_message(
            text, settings, chat_id=target, parse_mode=parse_mode, reply_markup=markup,
        ))
        if result.sent_status != "sent":
            # A later firing can try after a confirmed temporary refusal, only when zero parts went.
            # Keep the reservation on timeouts, malformed replies, partial sends and permanent refusals.
            if not accepted and recovery_on() and result.message_id is None and tagged_kind(result.error_message) == "refused_retry" and window_open(read_clock()):
                release_destination(client, token)
            break
        accepted += 1
    # count_send and log_send each ignore a status that is not a send (skipped), so the result goes in as it is.
    if accepted and result.sent_status != "sent":
        # A partial copy is recorded separately and the durable reservation stays held.
        log_send(client, user_id, f"{message_type}_part", "telegram", "sent")
    count_send(count_as or message_type, "telegram", result.sent_status)
    log_send(client, user_id, message_type, "telegram", result.sent_status)
    # Keep a failed or uncertain attempt visible in the message log.
    log_not_delivered(client, user_id, message_type, "telegram", result.sent_status, result.error_message)
    return result
