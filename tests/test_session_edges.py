"""Fictional P05 session adjacency regression; run from repo root with pytest.

Sydney timestamps are explicit. The existing 15:00/16:00 regular ASX convention
and US 15:30 New York last-bar contract remain separate controls.
"""
from datetime import datetime
from types import SimpleNamespace

import pytest

from workers.stock_scanner.alert_engine import reader_level_decisions
from workers.stock_scanner.market_hours import follows


def dt(text):
    return datetime.fromisoformat(text)


def crossing(symbol, older, newer, saved=None):
    row = SimpleNamespace(symbol=symbol, current_price=101.0, candle_time=dt(newer),
                          explanation={"target_price": 100.0, "target_price_set_at": saved}, user_id="fictional")
    return reader_level_decisions([row], {symbol: 99.0}, {symbol: dt(older)})


@pytest.mark.parametrize("older,newer", [
    ("2026-12-28T15:00:00+11:00", "2026-12-29T10:00:00+11:00"),  # holiday bar
    ("2026-12-29T09:00:00+11:00", "2026-12-29T10:00:00+11:00"),  # pre-open
    ("2026-12-23T15:30:00+11:00", "2026-12-24T10:00:00+11:00"),  # off-grid prior
    ("2026-12-23T14:00:00+11:00", "2026-12-29T10:00:00+11:00"),  # skipped valid session
])
def test_asx_invalid_prior_cannot_trigger(older, newer):
    assert not follows("XYZ.AX", dt(older), dt(newer))
    assert crossing("XYZ.AX", older, newer) == []


@pytest.mark.parametrize("older,newer", [
    ("2026-12-23T15:00:00+11:00", "2026-12-24T10:00:00+11:00"),
    ("2026-12-24T14:00:00+11:00", "2026-12-29T10:00:00+11:00"),
    ("2026-12-29T15:00:00+11:00", "2026-12-30T10:00:00+11:00"),
    ("2026-12-29T16:00:00+11:00", "2026-12-30T10:00:00+11:00"),
])
def test_asx_valid_previous_bar_can_trigger(older, newer):
    assert follows("XYZ.AX", dt(older), dt(newer))
    assert len(crossing("XYZ.AX", older, newer)) == 1


def test_us_documented_last_bar_and_gap_controls():
    # The US contract labels 15:30 NY as a regular last bar, 12:30 on a short day.
    assert follows("XYZ", dt("2026-12-23T15:30:00-05:00"), dt("2026-12-24T09:30:00-05:00"))
    assert not follows("XYZ", dt("2026-12-23T14:30:00-05:00"), dt("2026-12-24T09:30:00-05:00"))
    assert not follows("XYZ", dt("2026-12-23T10:30:00-05:00"), dt("2026-12-23T12:30:00-05:00"))


@pytest.mark.parametrize('older,newer,expected', [
    ("2026-12-23T15:00:00+11:00", "2026-12-29T10:00:00+11:00", False),  # missed 24th
    ("2026-12-23T16:00:00+11:00", "2026-12-24T10:00:00+11:00", True),
    ("2026-12-24T15:00:00+11:00", "2026-12-29T10:00:00+11:00", False),
    ("2026-12-29T10:30:00+11:00", "2026-12-29T11:30:00+11:00", False),
    ("2026-12-29T16:00:00+11:00", "2026-12-29T17:00:00+11:00", False),
    ("2026-04-02T15:00:00+11:00", "2026-04-07T10:00:00+10:00", True),
    ("2026-12-31T14:00:00+11:00", "2027-01-04T10:00:00+11:00", True),
    ("2027-12-31T14:00:00+11:00", "2028-01-03T10:00:00+11:00", False),  # no calendar
])
def test_asx_calendar_boundary(older, newer, expected):
    assert follows("XYZ.AX", dt(older), dt(newer)) is expected
    assert bool(crossing("XYZ.AX", older, newer)) is expected

@pytest.mark.parametrize("saved", [None, "2026-12-01T10:00:00Z"])
def test_asx_regular_close_stamp_is_a_prior_observation_only(saved):
    last = "2026-12-29T15:00:00+11:00"
    close = "2026-12-29T16:00:00+11:00"
    opening = "2026-12-30T10:00:00+11:00"
    assert not follows("XYZ.AX", dt(last), dt(close))
    assert crossing("XYZ.AX", last, close, saved) == []
    assert len(crossing("XYZ.AX", close, opening, saved)) == 1
    assert len(crossing("XYZ.AX", last, opening, saved)) == 1
