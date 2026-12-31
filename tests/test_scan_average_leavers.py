"""A company that leaves the scan stays in the average of the days it was scanned on. Every price here is made up."""
from datetime import datetime, timedelta, timezone

import pytest

from tests.test_outcome_baseline import Provider, Repo, outcome
from tests.test_signal_engine import settings
from workers.stock_scanner.outcome_baseline import INDEX_SYMBOL, LEAVERS_COUNT_FROM, MIN_NAMES
from workers.stock_scanner.outcome_job import load_yardsticks, outcome_records
from workers.stock_scanner.supabase_repo import SupabaseRepository
from tests.trading_bars import bar_times

AFTER = datetime(2027, 1, 20, 14, 30, tzinfo=timezone.utc)
BEFORE = datetime(2027, 1, 12, 14, 30, tzinfo=timezone.utc)
FLAT, RISEN = [100.0] * 8, [100.0] * 7 + [131.0]
WITH_IT = pytest.approx(31.0 / (MIN_NAMES + 1), abs=0.001)


class Left(Repo):
    """Thirty names that did not move, and names that have left the scan."""

    def __init__(self, start, left, broken_left=False):
        super().__init__({f"N{i}": FLAT for i in range(MIN_NAMES)})
        self.start, self.left, self.broken_left = start, left, broken_left

    def load_left_symbols(self):
        if self.broken_left:
            raise RuntimeError("database away")
        return list(self.left)

    def load_closes_from(self, symbol, timeframe, start):
        closes = self.left.get(symbol) or self.names.get(symbol, [])
        return list(zip(bar_times(self.start, len(closes)), closes))


def average(repo, saved=None):
    one = outcome(at=repo.start)
    yardsticks = load_yardsticks(repo, settings(), Provider(None), repo.start, now=repo.start + timedelta(days=5))
    standing = {("N0", repo.start, "t", "strong_setup"): saved} if saved else None
    return outcome_records([one], yardsticks, standing)[0]["scan_return_1d"]


def test_a_name_that_left_is_counted_while_it_had_prices():
    assert average(Left(AFTER, {"GONE": RISEN})) == WITH_IT


def test_a_name_that_left_before_a_result_is_not_counted_for_it():
    # Its last price is a day on: it is in the one-day average, and not in the five-day one.
    repo = Left(AFTER, {"GONE": RISEN})
    repo.names = {name: [100.0] * 36 for name in repo.names}
    yardsticks = load_yardsticks(repo, settings(), Provider(None), AFTER, now=AFTER + timedelta(days=9))
    record = outcome_records([outcome(at=AFTER)], yardsticks)[0]
    assert (record["scan_return_1d"], record["scan_return_5d"]) == (WITH_IT, 0.0)


def test_a_result_from_before_the_day_is_measured_as_it_was():
    assert BEFORE < LEAVERS_COUNT_FROM < AFTER
    saved = {"symbol": "N0", "return_1d": 1.0, "scan_return_1d": 0.0, "sample_horizon_bars": {"by_day": ["1d"]}}
    assert average(Left(BEFORE, {"GONE": RISEN})) == 0.0
    assert average(Left(BEFORE, {"GONE": RISEN}), saved) == 0.0


def test_an_average_that_cannot_count_them_is_not_measured_without_them():
    assert average(Left(AFTER, {}, broken_left=True)) is None
    assert average(Left(BEFORE, {}, broken_left=True)) == 0.0


@pytest.mark.parametrize("symbol", ["ANSS", INDEX_SYMBOL, "CBA.AX"])
def test_letters_that_passed_to_a_fund_the_index_and_another_market_are_not_counted(symbol):
    assert average(Left(AFTER, {symbol: RISEN})) == 0.0


def test_the_names_asked_for_are_the_ones_not_scanned_now():
    asked = []

    class Table:
        def __getattr__(self, name):
            def step(*args, **_kwargs):
                asked.append((name, args))
                return self
            return step

        def execute(self):
            return type("Reply", (), {"data": [{"symbol": "GONE"}]})()

    repo = SupabaseRepository.__new__(SupabaseRepository)
    repo.client = Table()
    assert repo.load_left_symbols() == ["GONE"]
    assert ("or_", ("is_active.eq.false,scan_enabled.eq.false",)) in asked
