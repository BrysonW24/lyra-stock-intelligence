"""A second try the same evening. The app refuses every copy it was asked for before, whether or not that copy arrived."""

from __future__ import annotations

from datetime import timedelta

import pytest

import workers.stock_scanner.ai_briefing as ab
from tests.test_ai_briefing import EVENING, harness  # noqa: F401 - the fixture
from workers.stock_scanner.notification_dispatch import DispatchResult
from workers.stock_scanner.telegram import TelegramResult

REACHED = DispatchResult(attempted=True, ok=True, delivered=True)
MUTED = DispatchResult(attempted=True, ok=True, delivered=False, response={"routeReason": "muted all"})
NOTHING_CONNECTED = DispatchResult(attempted=True, ok=True, delivered=False, response={"routeReason": "no channels"})
REPEAT = DispatchResult(attempted=True, ok=True, deduped=True)
LATER = EVENING + timedelta(hours=1)


@pytest.fixture
def router(harness, monkeypatch):  # noqa: F811
    """The app's router: it takes each account's briefing once a day, then refuses it as a repeat. No operator chat."""
    monkeypatch.delenv("SUMMARY_TELEGRAM_CHAT_ID")
    taken: set[str] = set()
    harness.first = {}
    harness.crash_after = None

    def dispatch(settings, **kwargs):
        if harness.crash_after is not None and len(taken) >= harness.crash_after:
            raise RuntimeError("the runner stopped")
        key = kwargs["payload"]["dedupe_key"]
        if key in taken:
            return REPEAT
        taken.add(key)
        return harness.first.get(kwargs["user_id"], REACHED)

    monkeypatch.setattr(ab, "dispatch_notification", dispatch)
    return harness


def _rows(state):
    return state.db["stock_scanner_runs"]


def test_an_evening_when_nobody_got_a_copy_ends_red_and_keeps_the_edition(router):
    router.first = {"user-1": MUTED, "user-2": MUTED}
    assert ab.run(now=EVENING) == 1
    assert _rows(router)[0]["payload"]["date"] is None

    assert ab.run(now=LATER) == 1
    second = _rows(router)[1]
    assert second["error_message"] == ab.NOBODY_GOT_A_COPY and second["alerts_sent"] == 0
    assert (second["payload"]["users_deduped"], second["payload"]["users_reached"]) == (2, 0)
    assert second["status"] == "success" and second["payload"]["date"] == "2026-10-07" and second["payload"]["items"], "/briefing shows the edition"

    assert ab.run(now=LATER + timedelta(minutes=10)) == 0
    assert len(_rows(router)) == 2 and len(router.research_calls) == 1, "the day is closed: a third try would be refused too"


def test_a_first_try_that_stopped_part_way_still_counts_as_sent(router):
    router.crash_after = 2
    router.db["profiles"].append({"id": "user-3"})
    with pytest.raises(RuntimeError):
        ab.run(now=EVENING)
    assert _rows(router)[0]["status"] == "running"

    router.crash_after = None
    router.db["profiles"].pop()
    assert ab.run(now=LATER) == 0
    second = _rows(router)[1]
    assert second["status"] == "success" and second["error_message"] is None and second["payload"]["users_deduped"] == 2


def test_a_forced_second_run_after_a_briefing_that_arrived_is_still_already_sent(router, monkeypatch):
    router.first = {"user-2": MUTED}
    assert ab.run(now=EVENING) == 0
    monkeypatch.setenv("BRIEFING_FORCE", "true")
    assert ab.run(now=LATER) == 0
    assert _rows(router)[1]["error_message"] is None


def test_a_muted_reader_is_not_called_not_due_on_the_second_try(router, monkeypatch):
    monkeypatch.setenv("SUMMARY_TELEGRAM_CHAT_ID", "chat-1")
    router.db["user_alert_preferences"] = [{"user_id": "user-1", "frequency": "briefings_only"}]
    router.db["telegram_chat_proofs"] = [{"user_id": "user-1", "chat_id": "chat-1"}]
    router.first = {"user-1": MUTED, "user-2": MUTED}
    assert ab.run(now=EVENING) == 1
    assert _rows(router)[0]["payload"]["users_not_due"] == 1
    assert ab.run(now=LATER) == 1
    assert _rows(router)[1]["error_message"] == ab.NOBODY_GOT_A_COPY


def test_accounts_that_were_not_due_a_copy_do_not_turn_the_second_try_red(router, monkeypatch):
    monkeypatch.setenv("SUMMARY_TELEGRAM_CHAT_ID", "chat-1")
    router.db["user_alert_preferences"] = [{"user_id": "user-1", "frequency": "briefings_only"}]
    router.db["telegram_chat_proofs"] = [{"user_id": "user-1", "chat_id": "chat-1"}]
    router.first = {"user-1": MUTED, "user-2": NOTHING_CONNECTED}
    read = ab.load_subscribers

    def away(client, unread=None):
        unread.append("subscribers")
        return []

    monkeypatch.setattr(ab, "load_subscribers", away)
    assert ab.run(now=EVENING) == 1, "a list that could not be read keeps the first try red"
    monkeypatch.setattr(ab, "load_subscribers", read)
    assert ab.run(now=LATER) == 0
    assert _rows(router)[1]["error_message"] is None


def test_a_second_try_that_reaches_the_operator_is_a_delivered_briefing(router, monkeypatch):
    monkeypatch.setenv("SUMMARY_TELEGRAM_CHAT_ID", "chat-1")
    router.first = {"user-1": MUTED, "user-2": MUTED}
    router.telegram_result = TelegramResult(sent_status="failed", error_message="telegram down")
    assert ab.run(now=EVENING) == 1
    router.telegram_result = None
    assert ab.run(now=LATER) == 0
    assert _rows(router)[1]["payload"]["operator_delivered"] is True and _rows(router)[1]["error_message"] is None


def _try(status="failed", **payload):
    return {"status": status, "payload": {"date": None, "date_attempted": "2026-10-07", "items": [{}], "users_attempted": 2, **payload}}


@pytest.mark.parametrize(
    ("runs", "expected"),
    [
        ([], 0),
        ([_try()], 2),
        ([_try(users_not_due=2)], 0),
        ([_try(users_deduped=2), _try()], 2),
        ([_try(), _try("running")], 0),
        ([_try(), _try("success", users_reached=1)], 0),
        ([_try(subscribers_reached=1)], 0),
        ([_try(date_attempted="2026-10-06")], 0),
        ([_try("success", rehearsal=True)], 0),
    ],
)
def test_unreached_before(runs, expected):
    assert ab.unreached_before(runs, EVENING.astimezone(ab.ZoneInfo("Australia/Sydney")).date()) == expected
