"""A level moved part way through an hour is heard at that hour's close, whatever was told about the old one."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from tests.test_readded_name_alerts import _Query
from tests.test_signal_engine import settings as base_settings
from workers.stock_scanner import supabase_repo
from workers.stock_scanner.alert_engine import reader_level_decisions
from workers.stock_scanner.main import _told_since

# The start of an hour in the middle of a session, 15 December 2026. The hour before it closed at 99, and the reader
# was told "below 100" a minute later.
HOURS = {"NVDA": datetime(2026, 12, 15, 16, 30, tzinfo=timezone.utc), "BHP.AX": datetime(2026, 12, 15, 1, 0, tzinfo=timezone.utc)}


def _sent(symbol: str, monkeypatch, *, moved: float, level: float = 98.0, close: float = 97.0, told: tuple[float, ...] = (1,)) -> bool:
    """Whether the hour's close is told. Minutes count from the start of the hour; the scan comes a minute after its end."""
    began = HOURS[symbol]
    at = lambda minutes: (began + timedelta(minutes=minutes)).isoformat()  # noqa: E731

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return began + timedelta(minutes=61)

    monkeypatch.setattr(supabase_repo, "datetime", Clock)
    repo = supabase_repo.SupabaseRepository(base_settings())
    log = [{"id": "a", "user_id": "u1", "symbol": symbol, "alert_type": "reader_level_below", "sent_status": "sent", "created_at": at(m)} for m in told]
    repo.client = SimpleNamespace(table=lambda _name: _Query(log))
    overlay = SimpleNamespace(symbol=symbol, current_price=close, candle_time=began, user_id="u1", explanation={"target_price": level, "target_price_set_at": at(moved)})
    found = reader_level_decisions([overlay], {symbol: 99.0}, {symbol: began - timedelta(hours=1)})
    return any(not repo.recently_alerted(symbol, one.alert_type, one.cooldown_hours, user_id="u1", **_told_since(one.alert_type, one.payload, symbol)) for one in found)


@pytest.mark.parametrize("symbol", HOURS)
@pytest.mark.parametrize("moved", [5, 30, 59])
def test_a_level_moved_during_the_hour_is_told_at_its_close(symbol, moved, monkeypatch):
    assert _sent(symbol, monkeypatch, moved=moved) is True


@pytest.mark.parametrize("symbol", HOURS)
def test_it_is_told_once_however_often_the_hour_is_read(symbol, monkeypatch):
    assert _sent(symbol, monkeypatch, moved=5, told=(1, 61)) is False


@pytest.mark.parametrize("symbol", HOURS)
def test_a_level_moved_at_or_after_the_close_says_nothing_of_that_hour(symbol, monkeypatch):
    assert _sent(symbol, monkeypatch, moved=60) is False


@pytest.mark.parametrize("symbol", HOURS)
def test_a_level_that_did_not_move_still_waits(symbol, monkeypatch):
    assert _sent(symbol, monkeypatch, moved=-600) is False


@pytest.mark.parametrize("symbol", HOURS)
def test_a_moved_level_the_close_did_not_reach_says_nothing(symbol, monkeypatch):
    assert _sent(symbol, monkeypatch, moved=5, level=95.0) is False
