"""No message gives a score's change across a trading day that was not scanned, or between two sets of scoring rules."""
from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from tests.test_digest_job import _snapshot
from tests.test_signal_engine import settings, snapshot
from workers.stock_scanner.alert_engine import signal_alert_decision
from workers.stock_scanner.day_move import missed_a_session
from workers.stock_scanner.digest_job import compose_digest
from workers.stock_scanner.main import _as_told, _message_for_signal, _signal_dispatch_body
from workers.stock_scanner.models import Ticker
from workers.stock_scanner.signal_engine import PART_NAMES, SCORE_RULES_VERSION, calculate_signal, score_moved
from workers.stock_scanner.supabase_repo import SupabaseRepository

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


def test_a_jump_is_not_told_when_the_scoring_rules_changed_between_the_two_scans() -> None:
    # An hour apart, so no day was missed: only the rules differ.
    an_hour_ago = {**earlier("2026-06-02T18:30:00+00:00", status="strong_setup"), "signal_type": "older_rules"}
    signal = scanned(an_hour_ago)
    assert signal.signal_score_delta >= settings().signal_change_threshold
    told = _as_told(signal, an_hour_ago)
    assert signal_alert_decision(told, an_hour_ago, settings()).should_send is False
    assert _signal_dispatch_body(told).startswith(f"Score {signal.signal_score:.0f}/100, ")
    assert "Previous score" not in _message_for_signal(told, AMD, told.previous_signal_score, "strong_setup")
    # The same rules, or rules that were not kept, leave the change as it was.
    for rules in (SCORE_RULES_VERSION, None):
        before = {**an_hour_ago, "signal_type": rules}
        assert signal_alert_decision(_as_told(signal, before), before, settings()).alert_type == "score_jump"


@pytest.mark.parametrize("status, score", [("watchlist_setup", 62), ("no_signal", 20)])
def test_the_first_scan_under_new_rules_sends_no_new_setup_alert(status: str, score: float) -> None:
    an_hour_ago = {**earlier("2026-06-02T18:30:00+00:00", status=status, score=score), "signal_type": "older_rules"}
    signal = scanned(an_hour_ago)
    assert (signal.signal_status, signal.lifecycle_state) == ("strong_setup", "unchanged")
    assert signal_alert_decision(_as_told(signal, an_hour_ago), an_hour_ago, settings()).should_send is False
    # The scan after it follows one by the same rules, and one whose rules were not kept is not known to differ.
    for rules in (SCORE_RULES_VERSION, None):
        before = {**an_hour_ago, "signal_type": rules}
        signal = scanned(before)
        assert signal.lifecycle_state == "upgraded"
        assert signal_alert_decision(_as_told(signal, before), before, settings()).alert_type == "strong_setup"


def test_nor_does_a_name_that_enters_the_watchlist_band() -> None:
    now = replace(scanned(earlier("2026-06-02T18:30:00+00:00")), signal_status="watchlist_setup", signal_score_delta=None)
    ready = replace(settings(), enable_watchlist_alerts=True)
    before = earlier("2026-06-02T18:30:00+00:00", status="no_signal")
    assert signal_alert_decision(now, {**before, "signal_type": SCORE_RULES_VERSION}, ready).alert_type == "watchlist_upgrade"
    assert signal_alert_decision(now, {**before, "signal_type": "older_rules"}, ready).should_send is False


@pytest.mark.parametrize("score, same_rules", [(90, "invalidated"), (70, "weakening")])
def test_a_low_score_under_new_rules_is_not_called_a_fall(score: float, same_rules: str) -> None:
    low = snapshot(75.0, -0.9, 100.0, 0.1, rsi_delta_1=-4.0, rsi_delta_2=-7.0, hist_delta_1=-0.35, hist_delta_2=-0.65)
    then = snapshot(rsi=74.0, histogram=-0.8, volume=1100.0, volume_ratio=1.1)
    said = {}
    for rules in (SCORE_RULES_VERSION, "older_rules"):
        before = {**earlier("2026-06-02T18:30:00+00:00", status="strong_setup", score=score), "signal_type": rules}
        signal = calculate_signal(AMD, low, then, then, settings(), previous_signal=before)[1]
        said[rules] = (signal.signal_status, signal.action_state, signal_alert_decision(_as_told(signal, before), before, settings()).should_send)
    assert said[SCORE_RULES_VERSION][0] == same_rules
    assert said["older_rules"] == ("no_signal", "hold", False)


@pytest.mark.parametrize("rules, said", [
    ((SCORE_RULES_VERSION, "older_rules"), "AMD 82/100."),
    ((SCORE_RULES_VERSION, SCORE_RULES_VERSION), "AMD 82/100 (+24)."),
    ((SCORE_RULES_VERSION, None), "AMD 82/100 (+24)."),  # not kept, so not known to differ
])
def test_the_digest_gives_no_change_between_two_sets_of_rules(rules: tuple[str | None, ...], said: str) -> None:
    stamps = ("2026-06-02T19:30:00+00:00", "2026-06-02T18:30:00+00:00")
    rows = [
        {"symbol": "AMD", "candle_time": stamp, "signal_type": rule, "signal_status": "strong_setup", "signal_score": 82, "signal_score_delta": 24}
        for stamp, rule in zip(stamps, rules)
    ]
    _, body, _ = compose_digest(_snapshot(rows), [], "today")
    assert f"Top setups: {said}" in body


class _Asked:
    """Keeps the columns a read was filtered on, and answers with one row."""

    def __init__(self, row: dict) -> None:
        self.row, self.filters = row, []

    def __getattr__(self, name: str):
        def step(*args, **_):
            if name in ("eq", "lt"):
                self.filters.append(args[0])
            return self
        return step

    def execute(self):
        return type("Result", (), {"data": [self.row]})()


def test_the_scan_before_is_read_whatever_rules_scored_it() -> None:
    """Read for one set only, a new set would be compared with the last scan of the old one for good."""
    asked = _Asked({"signal_type": "older_rules"})
    repo = SupabaseRepository.__new__(SupabaseRepository)
    repo.client = asked
    found = repo.get_previous_signal("AMD", "1h", datetime(2026, 6, 2, 19, 30, tzinfo=timezone.utc))
    assert found == {"signal_type": "older_rules"}
    assert asked.filters == ["symbol", "timeframe", "candle_time"]


PARTS_BEFORE = {"rsi_score": 0, "macd_score": 25, "price_location_score": 5, "trend_score": 15, "volume_score": 0}


def _with_parts(**changes) -> dict:
    return {**earlier("2026-06-01T19:30:00+00:00", score=sum(PARTS_BEFORE.values())), "signal_type": SCORE_RULES_VERSION, **PARTS_BEFORE, **changes}


def test_an_alert_says_which_parts_moved_the_score_and_they_add_up() -> None:
    before = _with_parts()
    signal = scanned(before)
    moved = _as_told(signal, before).raw_payload["score_moved"]
    points = [int(part.rsplit(" ", 1)[1]) for part in moved.split(", ")]
    assert sum(points) == signal.signal_score_delta
    assert [abs(point) for point in points] == sorted((abs(point) for point in points), reverse=True)
    told = _as_told(signal, before)
    assert _signal_dispatch_body(told).endswith(f"\nPoints gained or lost: {moved}")
    assert f"/100\nPoints gained or lost: {moved}\n" in _message_for_signal(told, AMD, told.previous_signal_score, "score_jump")
    assert "score_moved" not in signal.raw_payload  # what is stored is the scan's own


@pytest.mark.parametrize("changes", [
    {"signal_type": "older_rules"},
    {"signal_type": None},  # not known to be the same rules
    {"candle_time": "2026-05-28T19:30:00+00:00"},  # trading days were missed
    {"candle_time": "not a time"},
    {"volume_score": None},  # a part was not kept
    {"signal_score": 44},  # the parts do not add up to the change
])
def test_an_alert_gives_no_reason_it_cannot_stand_behind(changes: dict) -> None:
    before = _with_parts(**changes)
    told = _as_told(scanned(before), before)
    assert "Points gained or lost" not in _signal_dispatch_body(told)
    assert "Points gained or lost" not in _message_for_signal(told, AMD, told.previous_signal_score, "score_jump")


def test_no_reason_for_a_score_its_own_parts_do_not_make() -> None:
    signal = scanned(_with_parts())
    assert score_moved(signal)
    assert score_moved(replace(signal, signal_score=signal.signal_score - 1)) is None
    assert score_moved(replace(signal, signal_score_delta=0)) is None


def test_the_parts_are_named_as_the_app_names_them_but_for_rsi() -> None:
    app = (Path(__file__).parents[1] / "src/lib/score-change.ts").read_text()
    names = app.split("FACTOR_NAMES", 1)[1].split("};", 1)[0]
    named = [line.split("'")[1] for line in names.splitlines() if "'" in line]
    assert named[0] == "Selling pressure" and ["RSI", *named[1:]] == list(PART_NAMES)
