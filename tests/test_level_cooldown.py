"""A level the reader has just moved is a new level: what was told about the old one starts no wait for it."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from tests.test_readded_name_alerts import _Query
from tests.test_signal_engine import settings as base_settings
from workers.stock_scanner.main import _told_since
from workers.stock_scanner.supabase_repo import SupabaseRepository

NOW = datetime.now(timezone.utc)
KIND = "reader_level_below"


def _ago(hours: float) -> str:
    return (NOW - timedelta(hours=hours)).isoformat()


def _waits(told: float, set_at: str | None, began: str, kind: str = KIND) -> bool:
    """Whether an alert told that many hours ago still silences this crossing."""
    repo = SupabaseRepository(base_settings())
    rows = [{"id": "a", "user_id": "u1", "symbol": "NVDA", "alert_type": kind, "sent_status": "sent", "created_at": _ago(told)}]
    repo.client = SimpleNamespace(table=lambda _name: _Query(rows))
    payload = {"target_price_set_at": set_at, "candle_time": began}
    return repo.recently_alerted("NVDA", kind, 12, user_id="u1", **_told_since(kind, payload))


def test_a_moved_level_is_not_silenced_by_the_old_one():
    assert _waits(told=5, set_at=_ago(4), began=_ago(1)) is False


def test_the_same_level_still_waits_twelve_hours():
    assert _waits(told=5, set_at=_ago(200), began=_ago(1)) is True
    assert _waits(told=13, set_at=_ago(200), began=_ago(1)) is False


def test_a_moved_level_told_once_then_waits_like_any_other():
    assert _waits(told=2, set_at=_ago(4), began=_ago(1)) is True


def test_an_hour_that_began_before_the_level_was_set_keeps_the_wait():
    # That hour can hold a crossing from before the level existed, so it is not a reason to tell again.
    assert _waits(told=5, set_at=_ago(1), began=_ago(2)) is True


@pytest.mark.parametrize("set_at", [None, "", "not a date", "2026-12-23T16:00:00"])
def test_a_level_with_no_usable_date_keeps_the_plain_wait(set_at):
    assert _told_since(KIND, {"target_price_set_at": set_at, "candle_time": _ago(1)}) == {}


def test_other_alerts_are_unchanged():
    assert _told_since("rule_met", {"target_price_set_at": _ago(4), "candle_time": _ago(1), "added_at": _ago(3)}) == {}
    assert _told_since("watchlist_price_move_up_10", {"added_at": "2026-12-01T00:00:00Z"}) == {"not_before": "2026-12-01T00:00:00Z"}
