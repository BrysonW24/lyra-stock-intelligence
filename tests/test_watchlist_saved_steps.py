"""An empty list of moves leaves the reader's price level intact."""
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest import TestCase

from workers.stock_scanner.alert_engine import (
    crossed_thresholds_from_current,
    reader_level_decisions,
    watchlist_alert_decisions,
)
from workers.stock_scanner.models import WatchlistItem
from workers.stock_scanner.watchlist_engine import calculate_watchlist_overlays


class SavedStepsTest(TestCase):
    def test_empty_steps_keep_only_the_independent_level(self):
        self.check_steps((), [])

    def test_custom_steps_replace_defaults(self):
        self.check_steps((7,), ["watchlist_price_move_up_7"])

    def test_missing_steps_still_use_defaults(self):
        self.assertEqual(crossed_thresholds_from_current(8, None), [5])
        self.assertEqual(crossed_thresholds_from_current(-8), [-5])

    def check_steps(self, steps, expected):
        item = WatchlistItem(id="w1", symbol="ZZRULE", target_price=105, reference_price=100,
                             movement_alert_pcts=steps, target_signal_score=60)
        bar = SimpleNamespace(candle_time=datetime(2026, 12, 15, 16, 30, tzinfo=timezone.utc),
                              close=108, rsi_14=45, volume_ratio=1)
        signal = SimpleNamespace(signal_score=30, signal_status="neutral")
        overlays = calculate_watchlist_overlays([item], {item.symbol: bar}, {item.symbol: signal})
        levels = reader_level_decisions(overlays, {item.symbol: 104})
        self.assertEqual([d.alert_type for d in levels], ["reader_level_above"])
        moves = watchlist_alert_decisions(overlays, SimpleNamespace(enable_watchlist_alerts=True))
        self.assertEqual([d.alert_type for d in moves], expected)
