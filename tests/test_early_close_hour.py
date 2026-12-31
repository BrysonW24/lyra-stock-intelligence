"""Once a day that closed early is over, the price source stops sending its last hour (seen for 27 November and 24
December 2026, on all 98 names). The scan puts back the bar it saved while that hour was live."""

from __future__ import annotations

from dataclasses import replace
from datetime import date, datetime, time, timedelta, timezone
from unittest.mock import MagicMock

import pytest

from tests.test_scanner_safety import _repo, base_settings
from workers.stock_scanner import main as scanner
from workers.stock_scanner import price_batch
from workers.stock_scanner.indicators import calculate_indicators
from workers.stock_scanner.models import Candle, Ticker
from workers.stock_scanner.nyse_calendar import NEW_YORK
from workers.stock_scanner.price_batch import early_close_reader, missing_hours, with_early_close_hour
from workers.stock_scanner.supabase_repo import SupabaseRepository

NOW = datetime(2026, 12, 29, 21, 0, tzinfo=timezone.utc)
EVE = date(2026, 12, 24)
LAST = datetime(2026, 12, 24, 17, 30, tzinfo=timezone.utc)  # 12:30pm in New York
BEFORE = LAST - timedelta(hours=1)


def session(day: date, hours: int = 7, symbol: str = "AAA") -> list[Candle]:
    first = datetime.combine(day, time(9, 30), tzinfo=NEW_YORK).astimezone(timezone.utc)
    prices = [100 + (day.toordinal() * 7 + hour) % 11 for hour in range(hours)]
    return [Candle(symbol, "1h", first + timedelta(hours=hour), price, price + 1.0, price - 1.0, float(price), None, 10.0, "source") for hour, price in enumerate(prices)]


WHOLE = [*session(date(2026, 12, 23)), *session(EVE, 4), *session(date(2026, 12, 28))]
SENT = [bar for bar in WHOLE if bar.candle_time != LAST]
SAVED = {("AAA", bar.candle_time): replace(bar, source="saved") for bar in WHOLE if bar.candle_time in (BEFORE, LAST)}


def times_and_closes(bars: list[Candle]) -> list[tuple[datetime, float | None]]:
    return [(bar.candle_time, bar.close) for bar in bars]


def never():
    raise AssertionError("not asked")


def test_the_hour_the_source_left_out_is_put_back_in_its_place() -> None:
    assert missing_hours("AAA", "1h", SENT) == 1
    filled = with_early_close_hour("AAA", "1h", SENT, lambda: SAVED)
    assert times_and_closes(filled) == times_and_closes(WHOLE)
    assert missing_hours("AAA", "1h", filled) == 0


def test_an_hour_sent_with_no_close_is_replaced_and_not_doubled() -> None:
    sent = [replace(bar, close=None) if bar.candle_time == LAST else bar for bar in WHOLE]
    assert times_and_closes(with_early_close_hour("AAA", "1h", sent, lambda: SAVED)) == times_and_closes(WHOLE)


@pytest.mark.parametrize(
    ("symbol", "timeframe", "bars"),
    [("AAA", "1h", WHOLE), ("AAA", "1d", SENT), ("BHP.AX", "1h", SENT), ("AAA", "1h", session(date(2026, 12, 28))), ("AAA", "1h", [])],
)
def test_our_store_is_not_read_when_nothing_is_missing(symbol, timeframe, bars) -> None:
    assert with_early_close_hour(symbol, timeframe, bars, never) == bars


def test_after_a_split_our_old_price_is_not_put_beside_the_new_ones() -> None:
    halved = [replace(bar, open=bar.open / 2, high=bar.high / 2, low=bar.low / 2, close=bar.close / 2) for bar in SENT]
    assert with_early_close_hour("AAA", "1h", halved, lambda: SAVED) == halved


@pytest.mark.parametrize("gone", [BEFORE, LAST])
def test_a_name_we_do_not_hold_both_hours_of_is_left_as_sent(gone) -> None:
    held = {key: bar for key, bar in SAVED.items() if key[1] != gone}
    assert with_early_close_hour("AAA", "1h", SENT, lambda: held) == SENT


def test_the_store_is_read_once_a_run_for_the_days_in_the_lookback() -> None:
    asked = MagicMock(return_value=list(SAVED.values()))
    read = early_close_reader(asked, lambda: NOW, 180)
    assert read() == read() == SAVED
    asked.assert_called_once()
    timeframe, times = asked.call_args.args
    assert timeframe == "1h"
    assert times == [datetime(2026, 11, 27, 16, 30, tzinfo=timezone.utc), datetime(2026, 11, 27, 17, 30, tzinfo=timezone.utc), BEFORE, LAST]


def test_a_failed_read_leaves_every_name_as_sent_and_is_not_tried_again() -> None:
    asked = MagicMock(side_effect=ConnectionError("down"))
    read = early_close_reader(asked, lambda: NOW, 180)
    assert with_early_close_hour("AAA", "1h", SENT, read) == SENT
    assert with_early_close_hour("AAA", "1h", SENT, read) == SENT
    asked.assert_called_once()


class _Rows:
    """Answers like the database: the filters asked for, and never more than 1,000 rows at once."""

    def __init__(self, rows):
        self.rows, self.asked, self.span = rows, {}, (0, 999)

    def table(self, name):
        self.asked["table"] = name
        return self

    def select(self, _columns):
        return self

    def eq(self, column, value):
        self.asked[column] = value
        return self

    def in_(self, column, values):
        self.asked[column] = values
        return self

    gt = eq

    def order(self, *_, **__):
        return self

    def range(self, first, last):
        self.span = (first, min(last, first + 999))
        return self

    def limit(self, count):
        return self.range(0, count - 1)

    def execute(self):
        return MagicMock(data=self.rows[self.span[0]:self.span[1] + 1])


def _repository(client) -> SupabaseRepository:
    repository = SupabaseRepository.__new__(SupabaseRepository)
    repository.client = client
    return repository


def test_the_store_is_asked_for_those_moments_and_its_rows_become_bars() -> None:
    client = _Rows([{"symbol": "AAA", "candle_time": "2026-12-24T17:30:00+00:00", "open": "1.5", "high": 2, "low": 1, "close": "1.75", "volume": None}])
    assert _repository(client).candles_at("1h", [LAST.astimezone(NEW_YORK)]) == [Candle("AAA", "1h", LAST, 1.5, 2.0, 1.0, 1.75, None, None, "saved")]
    assert client.asked == {"table": "stock_candles", "timeframe": "1h", "candle_time": ["2026-12-24T17:30:00+00:00"], "close": 0}
    assert _repository(None).candles_at("1h", [LAST]) == []


def test_more_names_than_one_answer_holds_are_all_read() -> None:
    row = {"candle_time": "2026-12-24T17:30:00+00:00", "open": 1, "high": 2, "low": 1, "close": 1.5, "volume": 1}
    client = _Rows([{**row, "symbol": f"N{n:04}"} for n in range(2500)])
    assert len({bar.symbol for bar in _repository(client).candles_at("1h", [LAST])}) == 2500


def test_the_scan_scores_the_whole_day_and_writes_back_only_what_it_was_sent(monkeypatch) -> None:
    today = datetime.now(NEW_YORK).date()
    early = today - timedelta(days=5)
    monkeypatch.setattr(price_batch, "NYSE_EARLY_CLOSES", {early})
    whole = [bar for back in range(12, 0, -1) for bar in session(today - timedelta(days=back), 4 if back == 5 else 7, "BBB")]
    last = session(early, 4, "BBB")[-1]
    provider, repository = MagicMock(), _repo()
    provider.fetch_ohlcv.return_value = [bar for bar in whole if bar.candle_time != last.candle_time]
    saved = {("BBB", bar.candle_time): replace(bar, source="saved") for bar in session(early, 4, "BBB")[-2:]}

    scan = scanner._scan_ticker(repository, provider, base_settings(), Ticker(symbol="BBB", provider_symbol="BBB"), early_hours=lambda: saved)

    assert scan.not_scored is None
    scored = repository.save_indicator.call_args.args[0]
    assert scored == calculate_indicators(whole)[-1]
    assert scored != calculate_indicators(provider.fetch_ohlcv.return_value)[-1]
    stored = repository.save_candles.call_args.args[0]
    assert stored and all(bar.source == "source" for bar in stored)
