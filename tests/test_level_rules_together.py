"""The two rules for a reader's level, tried together: when a level counts (#2840), and when it is told again (#2854).

Each rule has its own tests. These are the places where one rule's answer is the other's input. Every company is made up.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from tests.test_readded_name_alerts import _Query
from tests.test_signal_engine import settings as base_settings
from workers.stock_scanner import supabase_repo
from workers.stock_scanner.alert_engine import reader_level_decisions
from workers.stock_scanner.main import _told_since

# Two hours in a row on a plain trading day, Wednesday 23 December 2026, for each market.
HOURS = {
    "XYZ": ("2026-12-23T15:30:00+00:00", "2026-12-23T16:30:00+00:00"),
    "XYZ.AX": ("2026-12-23T01:00:00+00:00", "2026-12-23T02:00:00+00:00"),
}


def _at(text: str) -> datetime:
    return datetime.fromisoformat(text)


def _decide(symbol: str, older: str, newer: str, before: float, now: float, set_at: str, level: float = 100.0):
    overlay = SimpleNamespace(symbol=symbol, current_price=now, candle_time=_at(newer), user_id="fictional",
                              explanation={"target_price": level, "target_price_set_at": set_at, "added_at": "2026-12-01T00:00:00+00:00"})
    return reader_level_decisions([overlay], {symbol: before}, {symbol: _at(older)})


def _sent(decisions, told_at: str | None, read_at: str, monkeypatch) -> list[str]:
    """What is left once the 12 hour wait has been asked, with one earlier alert the same way at `told_at`."""
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return _at(read_at)

    monkeypatch.setattr(supabase_repo, "datetime", Clock)
    repo = supabase_repo.SupabaseRepository(base_settings())
    left = []
    for told in decisions:
        rows = [{"id": "a", "user_id": "fictional", "symbol": told.symbol, "alert_type": told.alert_type, "sent_status": "sent", "created_at": told_at}] if told_at else []
        repo.client = SimpleNamespace(table=lambda _name, rows=rows: _Query(rows))
        if not repo.recently_alerted(told.symbol, told.alert_type, told.cooldown_hours, user_id="fictional", **_told_since(told.alert_type, told.payload)):
            left.append(told.alert_type)
    return left


def _later(text: str, minutes: int) -> str:
    return (_at(text) + timedelta(minutes=minutes)).isoformat()


@pytest.mark.parametrize("symbol", HOURS)
@pytest.mark.parametrize(("before", "words"), [(101.0, "down to the"), (99.0, "up to the")])
def test_a_close_on_the_level_counts_only_when_the_level_was_there_first(symbol, before, words):
    older, newer = HOURS[symbol]
    [told] = _decide(symbol, older, newer, before, 100.0, set_at=_later(newer, 59))
    assert words in told.reason
    for minutes in (60, 61):  # saved as the hour closed, or after it
        assert _decide(symbol, older, newer, before, 100.0, set_at=_later(newer, minutes)) == []


@pytest.mark.parametrize("symbol", HOURS)
def test_a_level_moved_before_the_hour_is_told_whatever_the_old_one_said(symbol, monkeypatch):
    older, newer = HOURS[symbol]
    found = _decide(symbol, older, newer, 101.0, 99.0, set_at=_later(newer, -10))
    assert _sent(found, told_at=_later(newer, -40), read_at=_later(newer, 60), monkeypatch=monkeypatch) == ["reader_level_below"]


@pytest.mark.parametrize("symbol", HOURS)
def test_a_level_moved_during_the_hour_counts_but_keeps_the_old_wait(symbol, monkeypatch):
    """The one place the two rules pull apart. The level was there by the close, so the crossing counts. The hour had
    begun without it, so the price may have crossed first, and an alert told in the last 12 hours still holds it back.
    With no earlier alert it is told."""
    older, newer = HOURS[symbol]
    found = _decide(symbol, older, newer, 101.0, 99.0, set_at=_later(newer, 20))
    assert [each.alert_type for each in found] == ["reader_level_below"]
    read_at = _later(newer, 60)
    assert _sent(found, told_at=None, read_at=read_at, monkeypatch=monkeypatch) == ["reader_level_below"]
    assert _sent(found, told_at=_later(newer, -40), read_at=read_at, monkeypatch=monkeypatch) == []


@pytest.mark.parametrize("symbol", HOURS)
def test_a_crossing_from_before_the_level_does_not_use_up_the_next_one(symbol, monkeypatch):
    older, newer = HOURS[symbol]
    set_at, following = _later(newer, 60), _later(newer, 60)
    assert _decide(symbol, older, newer, 101.0, 99.0, set_at=set_at) == []
    back = _decide(symbol, newer, following, 99.0, 100.0, set_at=set_at)
    assert _sent(back, told_at=_later(newer, -40), read_at=_later(following, 60), monkeypatch=monkeypatch) == ["reader_level_above"]


def test_each_asx_open_has_its_own_key_even_across_the_christmas_break():
    sessions = [
        ("2026-12-23T16:00:00+11:00", "2026-12-24T10:00:00+11:00"),
        ("2026-12-24T14:00:00+11:00", "2026-12-29T10:00:00+11:00"),
        ("2026-12-29T15:00:00+11:00", "2026-12-30T10:00:00+11:00"),
    ]
    keys = []
    for older, newer in sessions:
        utc = _at(newer).astimezone(timezone.utc).isoformat()
        [told] = _decide("XYZ.AX", older, utc, 101.0, 100.0, set_at="2026-12-10T00:00:00+00:00")
        keys.append(told.payload["dedupe_key"])
    assert [key.rsplit(":", 1)[1] for key in keys] == ["2026-12-24", "2026-12-29", "2026-12-30"]


def test_a_closing_label_is_never_told_and_leaves_the_next_open_to_be_told():
    last, label, opening = "2026-12-29T15:00:00+11:00", "2026-12-29T16:00:00+11:00", "2026-12-30T10:00:00+11:00"
    long_ago = "2026-12-10T00:00:00+00:00"
    assert _decide("XYZ.AX", last, label, 101.0, 100.0, set_at=long_ago) == []
    assert len(_decide("XYZ.AX", label, opening, 101.0, 100.0, set_at=long_ago)) == 1
