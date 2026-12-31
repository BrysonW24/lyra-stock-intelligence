"""Prices a row's outcome cannot be judged from, and the dollars traded at each end of its window. Made-up prices."""
import sys
from types import SimpleNamespace

import pandas as pd
import pytest

from workers.emerging_winner.dataset import label_from_outcome
from workers.emerging_winner.history_source import (
    DIVIDEND_MISMATCH,
    PRICE_BELOW_ZERO,
    DailyBar,
    dividends_checkable,
    fetch_yfinance_history,
    label_forward,
    load_price_history,
    price_fault,
)
from workers.emerging_winner.outcome_job import mature_prediction

HORIZON = 30
DAYS = [str(day.date()) for day in pd.bdate_range("2024-01-01", periods=60)]


def history(price, *, volume=lambda i: 1000.0, paid=None, counted=None):
    """Bars whose adjusted price counts `counted` ({day: share of the price}) while the source says `paid` (cash)."""
    paid = paid or {}
    if counted is None:
        counted = {i: cash / price(i - 1) for i, cash in paid.items()}
    out = []
    for i, day in enumerate(DAYS):
        factor = 1.0
        for ex_day, share in counted.items():
            if i < ex_day:
                factor *= 1 - share
        close = price(i) * factor
        out.append(DailyBar(day, close, close, close, close, volume(i), price(i), price(i), paid.get(i, 0.0)))
    return out


def label(bars, idx=20):
    return label_forward(bars, idx, horizon=HORIZON, data_end=DAYS[-1])


def flat(_):
    return 10.0


def test_a_dividend_that_matches_the_cash_paid_is_believed_however_large():
    bars = history(flat, paid={30: 0.2, 40: 6.0})
    assert price_fault(bars, 20, HORIZON) is None
    assert label(bars)["barrier_hit"] == "up_100"  # 60% of the price came back in cash: a true return


@pytest.mark.parametrize("share", [0.55, -0.3], ids=["counted far too high", "counted as a loss"])
def test_a_dividend_that_does_not_match_the_cash_paid_leaves_the_row_out(share):
    bars = history(flat, paid={30: 0.2}, counted={30: share})
    assert price_fault(bars, 20, HORIZON) == DIVIDEND_MISMATCH
    assert label(bars) is None
    assert mature_prediction(DAYS[20], bars, data_end=DAYS[-1]) is None  # the nightly job waits, and saves nothing


def test_a_step_with_no_dividend_at_all_leaves_the_row_out():
    assert price_fault(history(flat, counted={30: 0.5}), 20, HORIZON) == DIVIDEND_MISMATCH


def test_only_the_rows_own_window_is_looked_at():
    bars = history(flat, paid={10: 0.2, 55: 0.2}, counted={10: 0.5, 55: 0.5})
    assert price_fault(bars, 20, HORIZON) is None and label(bars) is not None


@pytest.mark.parametrize("day", [20, 35], ids=["on the start day", "inside the window"])
@pytest.mark.parametrize("close", [-1.0, 0.0])
def test_a_price_at_or_below_zero_leaves_the_row_out_even_with_no_dividends_on_file(day, close):
    bars = [DailyBar(d, 10.0, 10.0, 10.0, close if i == day else 10.0, 1000.0, 10.0) for i, d in enumerate(DAYS)]
    assert price_fault(bars, 20, HORIZON) == PRICE_BELOW_ZERO and label(bars) is None


def test_an_older_file_with_no_dividends_is_still_labelled_and_says_it_was_not_checked():
    bars = [DailyBar(b.day, b.open, b.high, b.low, b.close, b.volume, b.raw_close) for b in history(flat, counted={30: 0.5})]
    assert price_fault(bars, 20, HORIZON) is None and label(bars) is not None
    assert not dividends_checkable(bars, 20, HORIZON)
    assert dividends_checkable(history(flat), 20, HORIZON)


def test_a_dividend_is_not_more_trading():
    doubled = history(lambda i: 10.0 if i <= 20 else 21.0, volume=lambda i: 1000.0 if i <= 20 else 450.0, paid={30: 4.0})
    out = label(doubled)
    assert out["barrier_hit"] == "up_100"
    assert out["liquidity_grew"] is False and label_from_outcome(out) == 0


def yahoo(monkeypatch, rows):
    frame = pd.DataFrame(rows, index=pd.to_datetime(DAYS[: len(rows)]))
    ticker = SimpleNamespace(history=lambda **_: frame)
    monkeypatch.setitem(sys.modules, "yfinance", SimpleNamespace(Ticker=lambda _symbol: ticker))


def day(close, adjusted, dividend=0.0, split=0.0, volume=1000.0):
    return {"Open": close, "High": close, "Low": close, "Close": close, "Adj Close": adjusted, "Volume": volume, "Dividends": dividend, "Stock Splits": split}


def test_a_split_is_neither_a_fault_nor_a_change_in_trading(monkeypatch):
    # Yahoo sends the close and the volume of the days before a 4-for-1 split already on the new footing.
    yahoo(monkeypatch, [day(10.0, 10.0, split=4.0 if i == 30 else 0.0) for i in range(60)])
    bars = fetch_yfinance_history("MADEUP")
    assert (bars[0].raw_close, bars[0].split_close, bars[-1].raw_close) == (40.0, 10.0, 10.0)
    assert price_fault(bars, 20, HORIZON) is None
    assert label(bars)["liquidity_grew"] is True  # on the printed price, trading would seem to have fallen by three quarters


def test_a_payment_on_a_day_with_no_price_goes_to_the_next_bar_and_survives_the_file(monkeypatch, tmp_path):
    none = float("nan")
    yahoo(monkeypatch, [day(10.0, 9.0), day(none, none, dividend=1.0), day(10.0, 10.0), day(10.0, 10.0)])
    bars, source = load_price_history("MADEUP", str(tmp_path), prefer="yfinance", min_bars=1)
    assert source == "yfinance" and [b.dividend for b in bars] == [0.0, 1.0, 0.0]
    assert price_fault(bars, 0, 2) is None
    assert load_price_history("MADEUP", str(tmp_path)) == (bars, "cache-yfinance")
