"""The worker uses the same destination, Sydney date and slot as the web edition."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from tests.test_daily_read import _FakeClient
from workers.stock_scanner import scheduled_send as ss
from workers.stock_scanner.telegram import TelegramResult

NOW = datetime(2026, 12, 10, 9, 20, tzinfo=timezone.utc)  # 20:20 Sydney
CHAT = "777"


@pytest.fixture
def sender(monkeypatch):
    monkeypatch.setenv("CIRCLE_DESTINATION_SLOT_KEY", "shared-key-for-scheduled-telegram")
    monkeypatch.setenv("DELIVERY_RECOVERY", "on")
    monkeypatch.setenv("SUMMARY_TIMEZONE", "Australia/Sydney")
    monkeypatch.delenv("SUMMARY_SEND_AT", raising=False)
    monkeypatch.delenv("BRIEFING_SEND_AT", raising=False)
    monkeypatch.delenv("SUMMARY_QUIET_HOURS", raising=False)
    calls = []
    results = []
    db = {"writes": []}
    client = _FakeClient(db)
    settings = SimpleNamespace(telegram_bot_token="bot", telegram_chat_id=CHAT)

    def send(text, *_args, **_kwargs):
        calls.append(text)
        return results.pop(0) if results else TelegramResult("sent", message_id=7)

    monkeypatch.setattr(ss, "send_telegram_message", send)
    monkeypatch.setattr(ss, "count_send", lambda *_a: None)
    monkeypatch.setattr(ss, "log_send", lambda *_a: None)
    monkeypatch.setattr(ss, "log_not_delivered", lambda *_a: None)

    def go(message_type="daily_read", messages=("first",), **options):
        return ss.send_counted(client, settings, user_id="u1", message_type=message_type,
                               messages=messages, chat_id=CHAT, now=NOW, **options)

    return SimpleNamespace(db=db, client=client, go=go, calls=calls, results=results)


def test_operator_evening_senders_contend_with_the_web_and_each_other(sender):
    web_token = ss.reserve_destination(sender.client, CHAT, NOW, "evening")
    assert web_token
    assert sender.go().sent_status == ss.CAPPED
    ss.release_destination(sender.client, web_token)
    assert sender.go("ai_briefing_note").sent_status == "sent"
    assert sender.go("daily_read").sent_status == ss.CAPPED
    assert sender.go("ai_briefing").sent_status == ss.CAPPED
    assert sender.calls == ["first"]


def test_the_slot_is_held_before_the_first_provider_call(sender, monkeypatch):
    def send(text, *_a, **_kw):
        sender.calls.append(text)
        assert sender.go("ai_briefing").sent_status == ss.CAPPED
        return TelegramResult("sent", message_id=7)
    monkeypatch.setattr(ss, "send_telegram_message", send)
    assert sender.go().sent_status == "sent"
    assert sender.calls == ["first"]


@pytest.mark.parametrize("result", [
    TelegramResult("failed", "lost response"),
    TelegramResult("sent"),
    TelegramResult("failed", "[refused_final] Telegram API HTTP 403"),
])
def test_only_a_confirmed_temporary_refusal_can_release(sender, result):
    sender.results.append(result)
    assert sender.go().sent_status == "failed"
    assert sender.go().sent_status == ss.CAPPED
    assert sender.calls == ["first"]


def test_temporary_refusal_allows_a_later_firing_in_the_window(sender):
    sender.results.append(TelegramResult("failed", "[refused_retry] Telegram API HTTP 429"))
    assert sender.go().sent_status == "failed"
    assert sender.go(clock=lambda: NOW + timedelta(minutes=40)).sent_status == "sent"
    assert sender.go().sent_status == ss.CAPPED
    assert sender.calls == ["first", "first"]


def test_even_a_confirmed_temporary_refusal_does_not_allow_a_late_retry(sender):
    sender.results.append(TelegramResult("failed", "[refused_retry] Telegram API HTTP 429"))
    assert sender.go().sent_status == "failed"
    assert sender.go(clock=lambda: NOW + timedelta(hours=3)).sent_status == ss.NOT_DUE
    assert sender.calls == ["first"]


def test_a_confirmed_failure_after_the_first_part_never_replays_that_part(sender):
    sender.results.extend([TelegramResult("sent", message_id=7), TelegramResult("failed", "[refused_retry] Telegram API HTTP 429")])
    assert sender.go(messages=("one", "two")).sent_status == "failed"
    assert sender.go(messages=("one", "two")).sent_status == ss.CAPPED
    assert sender.calls == ["one", "two"]


def test_missing_reservation_is_a_visible_failure_and_never_sends(sender, monkeypatch):
    monkeypatch.delenv("CIRCLE_DESTINATION_SLOT_KEY")
    outcome = sender.go()
    assert outcome.sent_status == "failed" and "reservation unavailable" in outcome.error_message
    assert sender.calls == []


def test_a_lost_reservation_reply_sends_nothing_and_returns_its_own_token(sender, monkeypatch):
    rpc = sender.client.rpc

    def interrupted(name, params):
        command = rpc(name, params)
        if name != "reserve_circle_destination_slot":
            return command

        def execute():
            command.execute()  # The database kept it but its reply did not arrive.
            raise TimeoutError("database response lost")

        return SimpleNamespace(execute=execute)

    with monkeypatch.context() as temporary:
        temporary.setattr(sender.client, "rpc", interrupted)
        assert sender.go().sent_status == "failed"
    assert sender.calls == []
    assert not sender.db["destination_slots"]
    assert sender.go().sent_status == "sent"
    assert sender.calls == ["first"]


@pytest.mark.parametrize("prefs,proof", [
    ({"mute_all": True}, True),
    ({"telegram_enabled": False}, True),
    ({"quiet_start": "20:15", "quiet_end": "07:00"}, True),
    ({}, False),
])
def test_operator_checks_mute_quiet_hours_and_pairing_after_reservation(sender, prefs, proof):
    sender.db["user_alert_preferences"] = [{"user_id": "u1", **prefs}]
    if proof:
        sender.db["telegram_chat_proofs"] = [{"user_id": "u1", "chat_id": CHAT}]
    assert sender.go(requires_pairing=True).sent_status == ss.NOT_DUE
    assert sender.calls == [] and not sender.db["destination_slots"]


def test_a_morning_reserves_its_sydney_date_even_on_the_previous_utc_day(sender):
    morning = datetime(2026, 12, 9, 21, 40, tzinfo=timezone.utc)
    assert sender.go("morning_guide", clock=lambda: morning).sent_status == "sent"
    assert {key[1:] for key in sender.db["destination_slots"]} == {("2026-12-10", "morning")}
