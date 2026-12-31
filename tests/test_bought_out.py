"""A Strong setup whose company was bought first counts at what its shares became. Every price and name here is made up."""
from dataclasses import replace
from datetime import datetime, timedelta, timezone

import pytest

from tests.test_outcome_baseline import outcome
from tests.trading_bars import bar_times
from workers.stock_scanner.bought_out import BOUGHT_OUT, BOUGHT_OUT_COUNT_FROM
from workers.stock_scanner.ended_listings import ENDED
from workers.stock_scanner.outcome_baseline import MIN_NAMES, CloseSeries, Yardsticks
from workers.stock_scanner.outcome_days import HORIZON_DAYS, marked, result_time
from workers.stock_scanner.outcome_job import outcome_records

START = datetime(2026, 12, 21, 14, 30, tzinfo=timezone.utc)
EARLIER = datetime(2026, 12, 14, 14, 30, tzinfo=timezone.utc)
LATER = datetime(2027, 1, 25, 23, 0, tzinfo=timezone.utc)
MONTH = 26 * 7
# Four trading days at 100, the last of them closing at 110, then another company's prices under the same letters.
OWN = [100.0] * 27 + [110.0] + [500.0] * 14


def series(start, closes):
    return CloseSeries.build(zip(bar_times(start, len(closes)), closes))


@pytest.fixture(autouse=True)
def gone(monkeypatch):
    def listing(**changes):
        monkeypatch.setitem(ENDED, "GONE", {"symbol": "GONE", "ended": "2026-12-28", "short": "Bought", "now": None, **changes})
    listing(final={"worth": 120.0})
    return listing


def yardsticks(start=START, index=True):
    """Thirty names that end 10% up and an index that ends 5% up, over the whole month."""
    names = {f"N{i}": series(start, [100.0] + [110.0] * MONTH) for i in range(MIN_NAMES)}
    return Yardsticks(names, series(start, [100.0] + [105.0] * MONTH) if index else None, HORIZON_DAYS)


def record(start=START, now=LATER, closes=OWN, index=True, **changes):
    one = replace(outcome("GONE", start), return_1d=None, **changes)
    off_scan = {"GONE": series(start, closes)} if closes else {}
    return outcome_records([one], yardsticks(start, index), None, off_scan, now)[0]


def bought_out(**given):
    return record(**given)["sample_horizon_bars"].get(BOUGHT_OUT)


def test_it_counts_at_what_one_share_became_beside_both_yardsticks_over_the_full_days():
    assert bought_out() == {"20d": {"return": pytest.approx(20.0), "scan": 10.0, "index": 5.0, "priced": "final"}}


def test_the_ordinary_result_stays_empty_so_no_message_and_no_other_average_moves():
    assert record()["return_20d"] is None


def test_with_no_final_value_it_counts_at_the_last_close_and_never_at_another_companys(gone):
    gone()
    assert bought_out()["20d"] == {"return": pytest.approx(10.0), "scan": 10.0, "index": 5.0, "priced": "last_close"}


def test_shares_that_became_worth_nothing_count_as_a_total_loss(gone):
    gone(final={"worth": 0})
    assert bought_out()["20d"]["return"] == -100.0


def test_a_result_due_before_the_day_stays_left_out():
    assert result_time("GONE", EARLIER, 20) < BOUGHT_OUT_COUNT_FROM <= result_time("GONE", START, 20)
    assert bought_out(start=EARLIER, closes=[100.0] * 63) is None


def test_nothing_is_counted_until_the_result_is_due():
    assert bought_out(now=result_time("GONE", START, 20) - timedelta(minutes=1)) is None


def test_only_a_strong_setup_of_a_company_that_was_bought_counts(gone):
    assert bought_out(signal_status="watchlist_setup") is None
    gone(now="NEWT")
    assert bought_out() is None
    gone(ended="2026-12-21", final={"worth": 120.0})
    assert bought_out() is None


def test_a_result_with_a_price_of_its_own_is_left_alone():
    assert bought_out(return_20d=3.0) is None


def test_a_split_in_its_days_or_a_last_close_that_is_too_old_leaves_it_out(gone):
    assert bought_out(closes=[100.0] * 14 + [50.0] * 14) is None
    gone(ended="2027-01-06")
    assert bought_out(closes=[100.0] * 14) is None


def test_a_night_that_could_not_read_a_price_never_blanks_what_is_saved():
    saved = {"20d": {"return": 20.0, "scan": 9.0, "index": 4.0, "priced": "final"}}
    marker = marked({"1d": 7, BOUGHT_OUT: saved}, {"1d"}, {})
    assert marker[BOUGHT_OUT] == saved
    assert bought_out(sample_horizon_bars=marker, closes=None) == saved
    assert bought_out(sample_horizon_bars=marker, index=False)["20d"] == {**saved["20d"], "return": pytest.approx(20.0), "scan": 10.0}
