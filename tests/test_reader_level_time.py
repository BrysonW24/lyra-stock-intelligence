"""Offline tests for alert eligibility at the later of two completed closes."""
from datetime import date, datetime, timedelta
from types import SimpleNamespace

import pytest

from workers.stock_scanner.alert_engine import reader_level_decisions
from workers.stock_scanner.market_hours import follows
from workers.stock_scanner.models import IndicatorSnapshot, WatchlistItem
from workers.stock_scanner.splits import adjust_watchlist_for_splits
from workers.stock_scanner.watchlist_engine import calculate_watchlist_overlays


def instant(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def decisions(symbol, old_time, new_time, old_price, new_price, *, level=100, set_at="2026-12-23T17:31:00Z", history=None, added_at=None):
    watched = WatchlistItem(id="fictional", symbol=symbol, target_price=level,
                            target_price_set_at=set_at, created_at=added_at if added_at is not None else set_at,
                            reference_price=None, rsi_max=100.0)
    if history is not None:
        [watched] = adjust_watchlist_for_splits([watched], history, date(2026, 12, 23))
    bar = IndicatorSnapshot(**{**{key: None for key in IndicatorSnapshot.__dataclass_fields__},
                               "symbol": symbol, "candle_time": instant(new_time),
                               "close": new_price, "rsi_14": 45.0, "volume_ratio": 1.0})
    overlay = calculate_watchlist_overlays([watched], {symbol: bar},
                                            {symbol: SimpleNamespace(signal_score=90, signal_status="watchlist_setup")})
    return reader_level_decisions(overlay, {symbol: old_price}, {symbol: instant(old_time)})


@pytest.mark.parametrize("symbol,old,new,set_at", [
    ("XYZ", "2026-12-23T15:30:00Z", "2026-12-23T16:30:00Z", "2026-12-23T17:31:00Z"),
    ("XYZ.AX", "2026-12-23T01:00:00Z", "2026-12-23T02:00:00Z", "2026-12-23T03:01:00Z"),
])
def test_preexisting_completed_crossing_is_not_new(symbol, old, new, set_at):
    assert follows(symbol, instant(old), instant(new))
    assert decisions(symbol, old, new, 99, 101, set_at=set_at) == []


@pytest.mark.parametrize("old_price,new_price,side", [(99, 101, "above"), (101, 99, "below")])
def test_fresh_subsequent_crossing_both_ways(old_price, new_price, side):
    found = decisions("XYZ", "2026-12-23T18:30:00Z", "2026-12-23T19:30:00Z",
                      old_price, new_price)
    assert len(found) == 1 and found[0].alert_type == f"reader_level_{side}"


def test_gap_and_offset_and_early_final_bar():
    assert decisions("XYZ", "2026-12-23T15:30:00Z", "2026-12-23T17:30:00Z", 99, 101) == []
    assert follows("XYZ", instant("2026-12-23T10:30:00-05:00"), instant("2026-12-23T11:30:00-05:00"))
    # An older target remains active through the short final hour.
    assert len(decisions("XYZ", "2026-12-24T16:30:00Z", "2026-12-24T17:30:00Z",
                         99, 101, set_at="2026-12-24T15:00:00Z")) == 1


def test_split_adjustment_precedes_overlay_and_crossing():
    class History:
        def splits(self, symbol):
            return [("2026-12-10", 10.0)]

        def close_on(self, symbol, day):
            return 100.0

    found = decisions("XYZ", "2026-12-23T18:30:00Z", "2026-12-23T19:30:00Z",
                      101, 99, level=1000, set_at="2026-12-01T00:00:00Z", history=History())
    assert len(found) == 1 and found[0].payload["target_price"] == 100.0


@pytest.mark.parametrize("symbol,start,close", [
    ("XYZ", "2026-12-23T16:30Z", "2026-12-23T17:30Z"),
    ("XYZ", "2026-12-23T20:30Z", "2026-12-23T21:00Z"),
    ("XYZ", "2026-12-24T17:30Z", "2026-12-24T18:00Z"),
    ("XYZ", "2026-06-23T19:30Z", "2026-06-23T20:00Z"),
    ("XYZ.AX", "2026-12-23T04:00Z", "2026-12-23T05:00Z"),
    ("XYZ.AX", "2026-12-24T03:00Z", "2026-12-24T03:10Z"),
    ("XYZ.AX", "2026-06-23T05:00Z", "2026-06-23T06:00Z"),
])
def test_qualification_uses_the_actual_close(symbol, start, close):
    older = (instant(start) - timedelta(hours=1)).isoformat()
    for seconds in (-1, 0, 1):
        saved = (instant(close) + timedelta(seconds=seconds)).isoformat()
        found = decisions(symbol, older, start, 99, 101, set_at=saved, added_at="2026-01-02T10:00Z")
        assert len(found) == (1 if seconds < 0 else 0), saved


def test_new_price_on_an_older_watch_does_not_replay_the_past():
    args = ("XYZ", "2026-12-23T15:30Z", "2026-12-23T16:30Z", 99, 101)
    original = "2026-12-21T10:00Z"
    for changed in ("2026-12-23T12:30-05:00", "2026-12-24T04:31+11:00", "bad", "2026-12-23T16:00", ""):
        assert decisions(*args, set_at=changed, added_at=original) == []
    # Saving an unchanged price keeps the original migration 086 timestamp.
    assert len(decisions(*args, set_at=original, added_at=original)) == 1
    assert decisions(*args, set_at=None, added_at="2026-12-23T17:31Z") == []
    for added in (None, original):
        [legacy] = decisions(*args, set_at=None, added_at=added)
        assert legacy.payload["target_price_set_at"] is None
        assert "level you set on" not in legacy.reason


def test_subsequent_genuine_drop_after_a_missed_crossing():
    stamp = "2026-12-23T17:31Z"
    assert decisions("XYZ", "2026-12-23T15:30Z", "2026-12-23T16:30Z", 99, 101, set_at=stamp) == []
    [later] = decisions("XYZ", "2026-12-23T16:30Z", "2026-12-23T17:30Z", 101, 99, set_at=stamp)
    assert later.alert_type == "reader_level_below"
