"""One story the store cannot take as sent holds back its own company and no other: the rest still get their count and their
days. The run still fails and says so. A fault that could be any company's holds every company back."""

from contextlib import ExitStack
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from workers.intelligence_worker import main as worker
from workers.intelligence_worker.news_provider import FinnhubNewsProvider, NewsItem
from workers.stock_scanner.models import Ticker

KEYS = {"news_items": ("headline", "source"), "ticker_news_map": ("ticker", "headline", "source")}


class _Query:
    def __init__(self, store, name):
        self.store, self.name, self.rows, self.asked = store, name, None, {}

    def upsert(self, rows, **_):
        self.rows = rows
        return self

    def select(self, _columns):
        return self

    def in_(self, column, values):
        self.asked[column] = values
        return self

    def limit(self, _count):
        return self

    def execute(self):
        table = self.store.tables[self.name]
        if self.rows is None:
            return SimpleNamespace(data=[row for row in table.values() if all(row[key] in values for key, values in self.asked.items())])
        if self.store.refusals.get(self.name, 0) > 0:
            self.store.refusals[self.name] -= 1
            raise RuntimeError("57014 statement timeout")
        added = []
        for row in self.rows:
            key = tuple(row[field] for field in KEYS[self.name])
            if key not in table:
                table[key] = row
                added.append(row)
        return SimpleNamespace(data=added)


class _Store:
    """Takes a story once per headline and publisher. `refusals` is how many writes to a table fail before one is taken."""

    enabled = True

    def __init__(self):
        self.client, self.tables, self.refusals = self, {name: {} for name in KEYS}, {}

    def table(self, name):
        return _Query(self, name)

    def load_active_tickers(self):
        return [Ticker(symbol="NVDA"), Ticker(symbol="AMD")]


def story(symbol, words="opens a new plant", *, url=None, summary="One line."):
    return NewsItem(symbol, f"{symbol} {words}", summary, "Desk", "desk.example", "News",
                    datetime(2026, 12, 24, tzinfo=timezone.utc), url=url or f"https://desk.example/{symbol}")


def read(store, *stories):
    """Reads the news once. Returns the summary, the companies counted and the companies whose days were counted."""
    provider = SimpleNamespace(is_live=True, fetch_company_news=lambda symbol, days=7: [item for item in stories if item.symbol == symbol])
    with ExitStack() as on:
        on.enter_context(patch.object(worker, "os", SimpleNamespace(getenv=lambda *_: None)))
        on.enter_context(patch.object(worker, "RETRY_PAUSE_SECONDS", 0))
        on.enter_context(patch.object(worker, "create_news_provider", return_value=provider))
        on.enter_context(patch.object(worker, "map_news_to_tickers", side_effect=lambda **asked: [(asked["headline"].split()[0], "high", 1)]))
        on.enter_context(patch.object(worker.story_days, "switched_on", return_value=True))
        hype = on.enter_context(patch.object(worker, "_compute_and_persist_hype", return_value=1))
        days = on.enter_context(patch.object(worker.story_days, "count_story_days", return_value=1))
        summary = worker.run_intelligence_worker(None, store)
    return summary, [name for call in hype.call_args_list for name in call.args[3]], [name for call in days.call_args_list for name in call.args[1]]


def test_two_links_for_one_headline_hold_back_that_company_and_no_other() -> None:
    summary, counted, by_day = read(_Store(), story("NVDA"), story("NVDA", url="https://desk.example/other"), story("AMD"))
    assert summary["status"] == "failed" and "1 ambiguous headline/source keys" in summary["error"]
    assert (counted, by_day) == (["AMD"], ["AMD"])


def test_a_story_stored_with_other_words_and_another_link_holds_back_that_company_and_no_other() -> None:
    # With the same link it is an edit of the stored story, and its company is counted: test_news_edited_story.py.
    store = _Store()
    assert read(store, story("NVDA"), story("AMD"))[1:] == (["NVDA", "AMD"], ["NVDA", "AMD"])
    summary, counted, by_day = read(store, story("NVDA", url="https://desk.example/other", summary="Other words."), story("AMD"))
    assert summary["status"] == "failed" and "summaries=1" in summary["error"]
    assert (counted, by_day) == (["AMD"], ["AMD"])


@pytest.mark.parametrize("table", ["news_items", "ticker_news_map"])
def test_a_write_that_fails_twice_holds_back_every_company(table) -> None:
    store = _Store()
    store.refusals[table] = 2
    # The clash is there too: it must not make the wider failure look like one company's.
    summary, counted, by_day = read(store, story("NVDA"), story("NVDA", url="https://desk.example/other"), story("AMD"))
    assert summary["status"] == "failed" and table in summary["error"]
    assert (counted, by_day) == ([], [])


@pytest.mark.parametrize("table", ["news_items", "ticker_news_map"])
def test_a_write_that_fails_once_is_tried_again_and_the_run_passes(table) -> None:
    store = _Store()
    store.refusals[table] = 1
    summary, counted, by_day = read(store, story("NVDA"), story("AMD"))
    assert (summary["status"], summary["error"]) == ("success", None)
    assert (counted, by_day) == (["NVDA", "AMD"], ["NVDA", "AMD"])
    assert len(store.tables["news_items"]) == len(store.tables["ticker_news_map"]) == 2


def test_a_story_with_no_time_is_left_out_and_never_dated_today(caplog) -> None:
    sent = {"headline": "NVDA opens a new plant", "source": "Desk", "summary": "One line.", "url": "https://desk.example/1", "category": "company"}
    kept = FinnhubNewsProvider._items("NVDA", [{**sent, "datetime": 1_798_000_000}, sent, {**sent, "datetime": 0}, {**sent, "datetime": "today"}])
    assert [item.published_at for item in kept] == [datetime.fromtimestamp(1_798_000_000, tz=timezone.utc)]
    assert "3 of NVDA's stories came with no time and were left out" in caplog.text
