"""Suite-wide test isolation.

The one rule here: a test run must never write to a real ledger.

`workers/emerging_winner/backtest.py` appends every modelling attempt (retrain, compare, promote)
to `lyra-evals/model-attempt-log.jsonl`. That file exists to keep the trial count honest - "without
a trial count, nobody can tell one clean confirmation from the best of forty tries". The tests
exercise those same code paths, and until this fixture existed each `pytest` run appended its fake
retrains and forced promotions to the real file: by 2026-10-05, 27 of its 56 committed lines came
from pytest temp directories. An audit trail that is half test noise cannot answer the question it
was built for.
"""
from __future__ import annotations

import pytest


@pytest.fixture(autouse=True)
def _never_write_the_real_attempt_ledger(tmp_path, monkeypatch):
    from workers.emerging_winner import backtest

    monkeypatch.setattr(backtest, "ATTEMPT_LOG", str(tmp_path / "model-attempt-log.jsonl"))


@pytest.fixture(autouse=True)
def _never_ask_yahoo_for_splits(monkeypatch):
    """No split history unless a test brings its own: the jobs build one themselves."""
    from workers.stock_scanner.splits import YahooSplits

    monkeypatch.setattr(YahooSplits, "splits", lambda self, symbol: [])


@pytest.fixture(autouse=True)
def _never_ask_finnhub_where_a_link_goes(monkeypatch):
    """No answer from Finnhub's links unless a test brings its own: the news job asks about every new story."""
    from workers.intelligence_worker import opening_outlet

    monkeypatch.setattr(opening_outlet, "opening_host", lambda url: None)
