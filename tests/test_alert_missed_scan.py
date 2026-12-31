"""No message gives a score's change across a trading day that was not scanned."""
from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import pytest

from tests.test_digest_job import _snapshot
from tests.test_signal_engine import settings, snapshot
from workers.stock_scanner.alert_engine import signal_alert_decision
from workers.stock_scanner.day_move import missed_a_session
from workers.stock_scanner.digest_job import compose_digest
from workers.stock_scanner.main import _as_told, _message_for_signal, _signal_dispatch_body
from workers.stock_scanner.models import Ticker
from workers.stock_scanner.signal_engine import calculate_signal

NEW_YORK = ZoneInfo("America/New_York")
AMD = Ticker("AMD", "AMD", "Advanced Micro Devices")


def earlier(stamp: str, status: str = "watchlist_setup", score: float = 40) -> dict:
    return {"signal_status": status, "signal_score": score, "candle_time": stamp}


def scanned(before: dict):
    """A scan on Tue 2 Jun 2026, a strong setup, with `before` as the stored scan it follows."""
    now = snapshot(rsi=46.0, histogram=-0.45, volume=1300.0, volume_ratio=1.3)
    then = snapshot(rsi=42.0, histogram=-0.8, volume=1100.0, volume_ratio=1.1)
    return calculate_signal(AMD, now, then, then, settings(), previous_signal=before)[1]


@pytest.mark.parametrize("before, latest, missed", [
    ("2026-06-02T14:30", "2026-06-02T19:30", False),  # one day
    ("2026-06-01T19:30", "2026-06-02T14:30", False),  # the day before
    ("2026-05-29T19:30", "2026-06-01T14:30", False),  # over a weekend
    ("2026-07-02T19:30", "2026-07-06T14:30", False),  # over a holiday and a weekend
    ("2026-06-01T19:30", "2026-06-03T14:30", True),   # Tuesday was not scanned
    ("2026-06-03T14:30", "2026-06-01T19:30", False),  # an older bar read again
])
def test_a_missed_day_is_judged_by_the_exchange_calendar(before: str, latest: str, missed: bool) -> None:
    stamps = [datetime.fromisoformat(stamp).replace(tzinfo=timezone.utc) for stamp in (before, latest)]
    assert missed_a_session(stamps[0], stamps[1], NEW_YORK) is missed


def test_a_jump_is_told_after_the_scan_before_and_not_across_a_missed_day() -> None:
    told_yesterday = earlier("2026-06-01T19:30:00+00:00", status="strong_setup")
    signal = scanned(told_yesterday)
    assert signal.signal_score_delta >= settings().signal_change_threshold
    assert signal_alert_decision(_as_told(signal, told_yesterday), told_yesterday, settings()).alert_type == "score_jump"

    last_week = earlier("2026-05-28T19:30:00+00:00", status="strong_setup")
    signal = scanned(last_week)
    assert signal_alert_decision(_as_told(signal, last_week), last_week, settings()).should_send is False


def test_a_new_strong_setup_is_still_told_without_a_change() -> None:
    last_week = earlier("2026-05-28T19:30:00+00:00")
    signal = scanned(last_week)
    told = _as_told(signal, last_week)
    assert signal_alert_decision(told, last_week, settings()).alert_type == "strong_setup"
    assert _signal_dispatch_body(told).startswith(f"Score {signal.signal_score:.0f}/100, ")
    assert "Previous score" not in _message_for_signal(told, AMD, told.previous_signal_score, "strong_setup")
    assert signal_alert_decision(told, last_week, settings()).payload["score_delta"] is None
    # What is stored is the scan's own.
    assert signal.raw_payload["score_delta"] == signal.signal_score_delta
    assert signal.previous_signal_score == 40


def test_the_scan_before_keeps_its_change_and_an_unreadable_time_changes_nothing() -> None:
    yesterday = earlier("2026-06-01T19:30:00+00:00")
    signal = scanned(yesterday)
    told = _as_told(signal, yesterday)
    assert f"({signal.signal_score_delta:+.0f})" in _signal_dispatch_body(told)
    assert "Previous score: 40/100" in _message_for_signal(told, AMD, told.previous_signal_score, "strong_setup")
    for before in (None, {}, {"candle_time": "not a time"}):
        assert _as_told(signal, before) is signal


@pytest.mark.parametrize("before, said", [
    (["2026-06-02T18:30:00+00:00", "2026-05-28T19:30:00+00:00"], "AMD 82/100 (+24)."),  # an hour earlier
    (["2026-06-01T19:30:00+00:00"], "AMD 82/100 (+24)."),  # the trading day before
    (["2026-05-29T19:30:00+00:00"], "AMD 82/100."),  # Monday was not scanned
    ([], "AMD 82/100."),  # no earlier scan in the window, so its age is not known
])
def test_the_digest_gives_a_change_only_from_the_scan_before(before: list[str], said: str) -> None:
    stamps = ["2026-06-02T19:30:00+00:00", *before]
    rows = [{"symbol": "AMD", "candle_time": stamp, "signal_status": "strong_setup", "signal_score": 82, "signal_score_delta": 24} for stamp in stamps]
    _, body, _ = compose_digest(_snapshot(rows), [], "today")
    assert f"Top setups: {said}" in body
