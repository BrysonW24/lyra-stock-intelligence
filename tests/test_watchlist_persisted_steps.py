"""Offline loader regressions. The level and each sibling must survive invalid move steps."""
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

from workers.stock_scanner.alert_engine import reader_level_decisions, watchlist_alert_decisions
from workers.stock_scanner.models import DEFAULT_MOVE_STEPS
from workers.stock_scanner.supabase_repo import SupabaseRepository
from workers.stock_scanner.watchlist_engine import calculate_watchlist_overlays


def _load(saved, past=None):
    rows = [
        dict(id="w1", user_id="u1", symbol="AAA", target_price=105, reference_price=100,
             movement_alert_pcts=saved, move_steps_already_past=past),
        dict(id="w2", user_id="u1", symbol="BBB", target_price=106, reference_price=100,
             movement_alert_pcts=[8]),
    ]
    repo = SupabaseRepository(SimpleNamespace(supabase_enabled=False))
    repo.client = MagicMock()
    active = repo.client.table.return_value.select.return_value.eq.return_value
    active.eq.return_value.execute.return_value.data = rows
    items = repo.load_watchlist_items(user_id="u1")
    active.eq.assert_called_once_with("user_id", "u1")
    assert [(i.symbol, i.target_price) for i in items] == [("AAA", 105), ("BBB", 106)]
    assert items[1].movement_alert_pcts == (8,)
    assert rows[0]["reference_price"] == 100

    now = datetime(2026, 12, 15, 16, 30, tzinfo=timezone.utc)
    bar = SimpleNamespace(candle_time=now, close=109, rsi_14=45, volume_ratio=1)
    signal = SimpleNamespace(signal_status="neutral", signal_score=30)
    overlays = calculate_watchlist_overlays(items, dict.fromkeys(("AAA", "BBB"), bar),
                                          dict.fromkeys(("AAA", "BBB"), signal))
    overlays = [replace(o, user_id="u1") for o in overlays]
    levels = reader_level_decisions(overlays, {"AAA": 104, "BBB": 104},
                                    {o.symbol: now - timedelta(hours=1) for o in overlays})
    assert [(d.symbol, d.alert_type) for d in levels] == [("AAA", "reader_level_above"), ("BBB", "reader_level_above")]
    moves = watchlist_alert_decisions(overlays, SimpleNamespace(enable_watchlist_alerts=True))
    assert [d.payload["threshold_pct"] for d in moves if d.symbol == "BBB"] == [8]
    return items[0].movement_alert_pcts, [d.payload["threshold_pct"] for d in moves if d.symbol == "AAA"]


def test_malformed_step_does_not_drop_levels_or_other_steps():
    assert _load([None, 7, "bad", 5, -9], [5]) == ((7, -9), [7])


def test_no_usable_steps_does_not_revive_defaults():
    for saved, past in [([], None), ([7], [7]), ([None, "bad", 0], []), ("17", []), ([7], 7)]:
        assert _load(saved, past) == ((), [])


def test_absent_and_custom_lists_keep_their_own_steps():
    assert _load(None) == (DEFAULT_MOVE_STEPS, [5])
    assert _load([7, 12], [12]) == ((7,), [7])
