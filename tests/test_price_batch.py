"""The bars themselves: an impossible set is refused whole, and a name the market has traded without is not scored."""

from __future__ import annotations

from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest

from tests.test_scanner_safety import _finished, _Provider, _repo, _run
from workers.stock_scanner import supabase_repo
from workers.stock_scanner.models import Candle
from workers.stock_scanner.price_batch import REFUSED_BARS_KEPT, behind_reason, checked_bars, market_session_reader, missing_hours, refused_bars

AFTER_28_DEC = datetime(2026, 12, 29, 3, 0, tzinfo=timezone.utc)  # Monday's session is over in New York


def batch_fault(candles, now):
    return checked_bars(candles, now)[1]


def bar(when: str, **more) -> Candle:
    fields = {"open": 100.0, "high": 102.0, "low": 98.0, "close": 101.0, "adjusted_close": 101.0, "volume": 10.0}
    return Candle(symbol="AAA", timeframe="1h", candle_time=datetime.fromisoformat(when), source="test", **{**fields, **more})


def session(day: str, hours: int = 7) -> list[Candle]:
    first = datetime.fromisoformat(f"{day}T14:30:00+00:00")
    return [bar((first + timedelta(hours=n)).isoformat()) for n in range(hours)]


@pytest.mark.parametrize(
    ("bad", "said"),
    [
        ({"high": 97.0}, "high below the low"),
        ({"close": 150.0}, "outside its own hour"),
        ({"open": 50.0}, "outside its own hour"),
        ({"volume": -1.0}, "negative volume"),
    ],
)
def test_one_impossible_bar_refuses_the_whole_set(bad, said) -> None:
    good = session("2026-12-28")
    assert batch_fault(good, AFTER_28_DEC) is None
    assert said in (batch_fault([*good[:-1], replace(good[-1], **bad)], AFTER_28_DEC) or "")


def test_two_bars_for_one_hour_and_a_bar_from_the_future_are_refused() -> None:
    good = session("2026-12-28")
    assert "two bars" in (batch_fault([*good, good[2]], AFTER_28_DEC) or "")
    assert "future" in (batch_fault([*good, bar("2026-12-29T14:30:00+00:00")], AFTER_28_DEC) or "")


@pytest.mark.parametrize("bad", [{"high": 97.0}, {"close": 150.0}, {"volume": -1.0}])
def test_an_old_impossible_bar_is_left_out_by_itself(bad) -> None:
    old, new = session("2026-11-03"), session("2026-12-28")
    assert checked_bars([replace(old[0], **bad), *old[1:], *new], AFTER_28_DEC) == ([*old[1:], *new], None)


def test_an_old_hour_sent_twice_is_left_out_both_times() -> None:
    old, new = session("2026-11-03"), session("2026-12-28")
    assert checked_bars([*old, replace(old[2], close=100.0), *new], AFTER_28_DEC) == ([*old[:2], *old[3:], *new], None)


def test_the_newest_week_refuses_and_the_day_before_it_does_not() -> None:
    new = session("2026-12-28")
    inside, outside = bar("2026-12-22T14:30:00+00:00", high=97.0), bar("2026-12-21T14:30:00+00:00", high=97.0)
    assert "high below the low" in (batch_fault([inside, *new], AFTER_28_DEC) or "")
    assert checked_bars([outside, *new], AFTER_28_DEC) == (new, None)


def test_rounding_and_a_bar_with_no_close_are_not_faults() -> None:
    assert batch_fault([bar("2026-12-28T14:30:00+00:00", close=102.5), bar("2026-12-28T15:30:00+00:00", close=None)], AFTER_28_DEC) is None


def test_a_name_that_missed_a_session_the_market_traded_is_held_back() -> None:
    christmas_eve = session("2026-12-24", 4)
    monday = lambda: date(2026, 12, 28)  # noqa: E731
    assert behind_reason("AAA", "1h", christmas_eve, AFTER_28_DEC, monday) == "no new bar for 1 trading day, and the market has traded since"
    assert behind_reason("AAA", "1h", session("2026-12-28"), AFTER_28_DEC, monday) is None
    # Before Monday's session has ended nothing is late, and the holiday and the weekend never count.
    assert behind_reason("AAA", "1h", christmas_eve, datetime(2026, 12, 28, 16, 0, tzinfo=timezone.utc), monday) is None


@pytest.mark.parametrize("market", [date(2026, 12, 24), None])
def test_nothing_is_held_when_the_market_has_no_newer_bar_either(market) -> None:
    assert behind_reason("AAA", "1h", session("2026-12-24", 4), AFTER_28_DEC, lambda: market) is None


def test_the_new_york_rule_is_not_used_for_sydney_or_for_daily_bars() -> None:
    def never():
        raise AssertionError("not asked")

    old = session("2026-12-22")
    assert behind_reason("BHP.AX", "1h", old, AFTER_28_DEC, never) is None
    assert behind_reason("AAA", "1d", old, AFTER_28_DEC, never) is None
    assert behind_reason("AAA", "1h", session("2026-12-28"), AFTER_28_DEC, never) is None


def test_the_market_is_read_once_a_run_and_an_unreadable_one_holds_nothing() -> None:
    provider = MagicMock()
    provider.fetch_ohlcv.return_value = session("2026-12-28")
    read = market_session_reader(provider, lambda: AFTER_28_DEC)
    assert [read(), read()] == [date(2026, 12, 28)] * 2
    assert provider.fetch_ohlcv.call_count == 1
    provider.fetch_ohlcv.side_effect = ConnectionError("rate limited")
    assert market_session_reader(provider, lambda: AFTER_28_DEC)() is None


def test_missing_hours_are_counted_by_the_exchange_calendar() -> None:
    whole = [*session("2026-12-21"), *session("2026-12-22"), *session("2026-12-23"), *session("2026-12-24", 4), *session("2026-12-28"), *session("2026-12-29", 1)]
    assert missing_hours("AAA", "1h", whole) == 0
    assert missing_hours("AAA", "1h", [c for c in whole if c.candle_time.day != 23]) == 7
    assert missing_hours("AAA", "1h", [c for c in whole if (c.candle_time.day, c.candle_time.hour) != (28, 17)]) == 1
    assert missing_hours("BHP.AX", "1h", whole[:3]) == 0


# The whole scan.


class _Changed(_Provider):
    """One name's bars changed on the way in; every other name, the market's own included, is as it should be."""

    def __init__(self, change):
        super().__init__()
        self.change = change

    def fetch_ohlcv(self, symbol, timeframe, lookback_days):
        bars = super().fetch_ohlcv(symbol, timeframe, lookback_days)
        return self.change(bars) if symbol == "BBB" else bars


def test_a_refused_set_stores_nothing_and_counts_as_not_scored(monkeypatch) -> None:
    repo = _repo()
    _run(monkeypatch, repo, provider=_Changed(lambda bars: [*bars[:-1], replace(bars[-1], high=1.0)]))

    payload = _finished(repo)["payload"]
    assert payload["symbols_not_scored"] == ["BBB"]
    assert payload["scan_coverage"]["scored_count"] == 2 and payload["scan_coverage"]["listed_count"] == 3
    assert "high below the low" in payload["not_scored_reasons"]["BBB"]
    assert all(c.symbol != "BBB" for call in repo.save_candles.call_args_list for c in call.args[0])


def test_a_name_with_one_old_bad_bar_is_still_scored_and_that_bar_is_not_stored(monkeypatch) -> None:
    repo = _repo()
    _run(monkeypatch, repo, provider=_Changed(lambda bars: [replace(bars[0], candle_time=bars[0].candle_time - timedelta(days=60), high=1.0), *bars[1:]]))

    assert "BBB" in _finished(repo)["payload"]["symbols_scanned"]
    stored = [c for call in repo.save_candles.call_args_list for c in call.args[0] if c.symbol == "BBB"]
    assert len(stored) == 89 and all(c.high != 1.0 for c in stored)


def test_a_name_that_stopped_trading_is_not_counted_as_scored(monkeypatch) -> None:
    repo = _repo()
    # The real calendar would make this depend on the day the test runs. Four days back counts as one session here.
    monkeypatch.setattr("workers.stock_scanner.price_batch.sessions_since", lambda last, now: (now.date() - last).days // 3)
    _run(monkeypatch, repo, provider=_Changed(lambda bars: [replace(c, candle_time=c.candle_time - timedelta(days=4)) for c in bars]))

    payload = _finished(repo)["payload"]
    assert payload["symbols_not_scored"] == ["BBB"]
    assert payload["symbols_scanned"] == ["AAA", "CCC"]
    assert payload["not_scored_reasons"]["BBB"].startswith("no new bar for 1 trading day")
    assert _finished(repo)["status"] == "success"


def test_a_bar_with_no_close_is_left_out_of_what_is_stored(monkeypatch) -> None:
    repo = _repo()
    _run(monkeypatch, repo, provider=_Changed(lambda bars: [replace(bars[0], close=None), *bars[1:]]))

    stored = [c for call in repo.save_candles.call_args_list for c in call.args[0]]
    assert len([c for c in stored if c.symbol == "BBB"]) == 89
    assert all(c.close is not None for c in stored)


def test_a_refused_set_is_kept_for_a_look_with_the_bar_that_was_wrong(monkeypatch) -> None:
    repo = _repo()
    _run(monkeypatch, repo, provider=_Changed(lambda bars: [*bars[:-1], replace(bars[-1], high=1.0)]))

    [kept] = [call.args for call in repo.keep_refusal.call_args_list]
    symbol, timeframe, kind, reason, bars, _day = kept
    assert (symbol, timeframe, kind) == ("BBB", "1h", "impossible") and "high below the low" in reason
    assert len(bars) == REFUSED_BARS_KEPT and bars[-1][2] == 1.0
    assert [each[0] for each in bars] == sorted(each[0] for each in bars)


def test_a_price_that_does_not_follow_on_is_kept_as_a_jump_and_a_late_name_is_not_kept(monkeypatch) -> None:
    repo = _repo()
    repo.latest_stored_candle.side_effect = lambda symbol, _timeframe: (datetime.now(timezone.utc) - timedelta(days=1), 0.01) if symbol == "BBB" else None
    _run(monkeypatch, repo)
    assert [(call.args[0], call.args[2]) for call in repo.keep_refusal.call_args_list] == [("BBB", "jump")]

    late = _repo()
    monkeypatch.setattr("workers.stock_scanner.price_batch.sessions_since", lambda last, now: (now.date() - last).days // 3)
    _run(monkeypatch, late, provider=_Changed(lambda bars: [replace(c, candle_time=c.candle_time - timedelta(days=4)) for c in bars]))
    assert _finished(late)["payload"]["symbols_not_scored"] == ["BBB"]
    late.keep_refusal.assert_not_called()


def test_the_hour_at_fault_is_kept_however_far_back_it_is_and_a_number_that_is_not_one_is_left_empty() -> None:
    bars = [bar(f"2026-12-{day:02d}T{hour}:30") for day in (21, 22, 23) for hour in range(10, 20)]
    bars[0] = replace(bars[0], high=float("nan"))
    kept = refused_bars(bars, "the price source sent two bars for 2026-12-21 10:30 UTC")
    assert len(kept) == REFUSED_BARS_KEPT and kept[0][0].startswith("2026-12-21T10:30") and kept[0][2] is None
    assert kept[1][0].startswith("2026-12-21T17:30")


@pytest.mark.parametrize("broken", [False, True])
def test_a_refusal_is_added_once_a_day_and_one_that_cannot_be_saved_stops_nothing(broken) -> None:
    repo = supabase_repo.SupabaseRepository.__new__(supabase_repo.SupabaseRepository)
    repo.client = MagicMock()
    save = repo.client.table.return_value.upsert
    if broken:
        save.return_value.execute.side_effect = RuntimeError("no such table")
    assert repo.keep_refusal("BBB", "1h", "jump", "x" * 900, [["t", 1, 1, 1, 1, 1]], date(2026, 12, 23)) is not broken
    repo.client.table.assert_called_once_with("price_refusals")
    assert save.call_args.args[0]["day"] == "2026-12-23" and len(save.call_args.args[0]["reason"]) == 500
    assert save.call_args.kwargs["ignore_duplicates"] is True and save.call_args.kwargs["on_conflict"] == "symbol,timeframe,day,kind"
    assert repo.keep_refusal("BBB", "1h", "jump", "x", [], date(2026, 12, 23)) is False
