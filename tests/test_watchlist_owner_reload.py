"""Replay updates to the same symbol on separate accounts through the watchlist loader."""
from dataclasses import replace
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

from workers.stock_scanner.alert_engine import reader_level_decisions, watchlist_alert_decisions
from workers.stock_scanner.supabase_repo import SupabaseRepository
from workers.stock_scanner.watchlist_engine import calculate_watchlist_overlays


def _reader(rows):
    repo = SupabaseRepository(SimpleNamespace(supabase_enabled=False))
    repo.client = MagicMock()
    query = repo.client.table.return_value.select.return_value

    def select_owner(key, owner):
        assert key == "user_id"
        return SimpleNamespace(execute=lambda: SimpleNamespace(data=[r for r in rows if r["user_id"] == owner]))

    query.eq.return_value.eq.side_effect = select_owner

    def read(owner, close=109):
        item, = repo.load_watchlist_items(user_id=owner)
        assert item.user_id == owner
        query.eq.assert_called_with("is_active", True)
        bar = SimpleNamespace(candle_time=datetime(2026, 12, 15, 16, 30, tzinfo=timezone.utc),
                              close=close, rsi_14=40, volume_ratio=1)
        signal = SimpleNamespace(signal_status="neutral", signal_score=20)
        overlay, = calculate_watchlist_overlays([item], {"ZZZ": bar}, {"ZZZ": signal})
        owned = [replace(overlay, user_id=owner)]
        level, = reader_level_decisions(owned, {"ZZZ": 100})
        moves = watchlist_alert_decisions(owned, SimpleNamespace(enable_watchlist_alerts=True))
        assert all(d.user_id == owner for d in [level, *moves])
        return level.payload["target_price"], item.movement_alert_pcts, [d.payload["threshold_pct"] for d in moves]

    return read


def _row(owner, target, steps, past=None):
    return dict(user_id=owner, id=owner + "-1", symbol="ZZZ", target_price=target, target_signal_score=60,
                reference_price=100,
                movement_alert_pcts=steps, move_steps_already_past=past)


def test_valid_opposite_moves_remain_separate_across_reloads():
    read = _reader([_row("a", 105, [7]), _row("b", 95, [-8])])
    assert read("a") == (105, (7,), [7])
    assert read("b", 91) == (95, (-8,), [-8])
    assert read("a") == (105, (7,), [7])


def test_bad_steps_cannot_create_moves_or_leak_across_reloads():
    first = _row("a", 105, [True, False, 6.9, -4.25, 7, 7, 9, 9], [9])
    second = _row("b", 106, [1, 1, 8], [True, 8])
    read = _reader([first, second])
    before = [read("a"), read("b"), read("a")]
    first["movement_alert_pcts"] = [False, True, 6.9, -4.25]
    changed = [read("a"), read("b")]
    first.update(movement_alert_pcts=[6, 6], target_price=107)
    restored = [read("b"), read("a")]
    a, b = (105, (7,), [7]), (106, (1,), [1])
    assert before == [a, b, a]
    assert changed == [(105, (), []), b]
    assert restored == [b, (107, (6,), [6])]


def test_corrupt_prior_state_keeps_custom_steps_and_independent_owner_levels():
    first = _row("a", 105, [7, 15, 20], "corrupt")
    second = _row("b", 106, [7, 8], [7])
    read = _reader([first, second])
    assert read("a", 123) == (105, (7,), [7])
    assert read("b") == (106, (8,), [8])
    first.update(movement_alert_pcts=[7], move_steps_already_past="corrupt")
    assert read("a") == (105, (7,), [7])
    first["move_steps_already_past"] = [7]
    assert read("a") == (105, (), [])
    first["move_steps_already_past"] = []
    assert read("a") == (105, (7,), [7])
    assert read("b") == (106, (8,), [8])


def test_ambiguous_prior_crossings_never_enable_disabled_or_default_steps():
    row = _row("a", 105, [7, 8], ["7", None])
    read = _reader([row])
    assert read("a") == (105, (8,), [8])
    for past in (7, "7", [7.0], ["7.0"], [[7]], "[7, 8]"):
        row.update(movement_alert_pcts=[7], move_steps_already_past=past)
        assert read("a") == (105, (), [])
    for saved in ([], None, [False, 7.5], "7"):
        row.update(movement_alert_pcts=saved, move_steps_already_past="corrupt")
        assert read("a") == (105, (), [])
    row.update(movement_alert_pcts=[-7, -15, -20], move_steps_already_past=[-15, "-20"], target_price=95)
    assert read("a", 77) == (95, (-7,), [-7])
    row["move_steps_already_past"] = [-15]
    assert read("a", 77) == (95, (-7, -20), [-20, -7])
