"""An evening when the operator takes scheduled briefings only and nobody else is due a copy is not a failed send."""

from __future__ import annotations

from datetime import timedelta

import pytest

import workers.stock_scanner.ai_briefing as ab
from tests.test_ai_briefing import EVENING, harness  # noqa: F401 - the fixture
from workers.stock_scanner.notification_dispatch import DispatchResult
from workers.stock_scanner.telegram import TelegramResult

HELD = DispatchResult(attempted=True, ok=True, delivered=False)


@pytest.fixture
def opted_out(harness):  # noqa: F811
    harness.db["user_alert_preferences"] = [{"user_id": "user-1", "frequency": "briefings_only"}]
    harness.db["telegram_chat_proofs"] = [{"user_id": "user-1", "chat_id": "chat-1"}]
    harness.db["profiles"] = [{"id": "user-1"}]
    harness.dispatch_result = HELD
    return harness


def _row(state, index=0):
    return state.db["stock_scanner_runs"][index]


def test_the_day_closes_and_the_edition_is_kept_with_no_second_try(opted_out):
    assert ab.run(now=EVENING) == 0
    row = _row(opted_out)
    assert row["status"] == "success" and row["payload"]["date"] == "2026-10-07" and row["payload"]["items"]
    assert opted_out.sent == []
    assert ab.run(now=EVENING + timedelta(hours=1)) == 0
    assert len(opted_out.db["stock_scanner_runs"]) == 1 and len(opted_out.research_calls) == 1


def test_another_reader_who_got_nothing_keeps_it_red(opted_out):
    opted_out.db["profiles"] = [{"id": "user-1"}, {"id": "user-2"}]
    assert ab.run(now=EVENING) == 1
    assert _row(opted_out)["status"] == "failed" and _row(opted_out)["payload"]["date"] is None


def _second_reader(state, monkeypatch, reason):
    state.db["profiles"] = [{"id": "user-1"}, {"id": "user-2"}]
    held = DispatchResult(attempted=True, ok=True, delivered=False, response={"routeReason": reason})
    monkeypatch.setattr(ab, "dispatch_notification", lambda settings, **kwargs: held if kwargs["user_id"] == "user-2" else HELD)


def test_an_account_with_nothing_connected_was_not_due_a_copy(opted_out, monkeypatch):
    _second_reader(opted_out, monkeypatch, "no channels")
    assert ab.run(now=EVENING) == 0
    row = _row(opted_out)
    assert row["status"] == "success" and row["payload"]["date"] == "2026-10-07"


def test_a_reader_held_back_by_their_own_mute_keeps_it_red(opted_out, monkeypatch):
    _second_reader(opted_out, monkeypatch, "muted all")
    assert ab.run(now=EVENING) == 1
    assert _row(opted_out)["payload"]["date"] is None


def test_a_failed_dispatch_to_the_operator_keeps_it_red(opted_out):
    opted_out.dispatch_result = DispatchResult(attempted=True, ok=False, error_message="router down")
    assert ab.run(now=EVENING) == 1
    assert _row(opted_out)["payload"]["date"] is None


def test_a_reader_list_that_could_not_be_read_is_not_an_empty_one(opted_out, monkeypatch):
    def away(client, unread=None):
        unread.append("subscribers")
        return []

    monkeypatch.setattr(ab, "load_subscribers", away)
    assert ab.run(now=EVENING) == 1
    assert _row(opted_out)["payload"]["date"] is None


def test_a_resend_keeps_the_time_the_research_finished(harness):  # noqa: F811
    harness.telegram_result = TelegramResult(sent_status="failed", error_message="telegram down")
    harness.dispatch_result = DispatchResult(attempted=True, ok=False, error_message="router down")
    assert ab.run(now=EVENING) == 1
    first = _row(harness)["payload"]["researched_at"]
    assert first
    harness.telegram_result = harness.dispatch_result = None
    assert ab.run(now=EVENING + timedelta(hours=1)) == 0
    assert _row(harness, 1)["payload"]["reason"] == "resend" and _row(harness, 1)["payload"]["researched_at"] == first
