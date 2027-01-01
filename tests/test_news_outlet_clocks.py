"""CNBC and Benzinga stories reach the feed hours early. New ones are put right; one stored before keeps its time, so no
story is refused as a clash with its own stored copy. The times are those of real pages; the headlines are made up."""

from contextlib import ExitStack
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from workers.intelligence_worker import main as worker
from workers.intelligence_worker import outlet_clocks
from workers.intelligence_worker.news_provider import NewsItem
from workers.intelligence_worker.outlet_clocks import put_right
from workers.stock_scanner.models import Ticker

NOW = datetime(2026, 12, 29, 19, 46, tzinfo=timezone.utc)
KEYS = {"news_items": ("headline", "source"), "ticker_news_map": ("ticker", "headline", "source")}


def utc(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


def story(source: str, sent: str, headline: str = "NVDA opens a new plant") -> NewsItem:
    return NewsItem("NVDA", headline, "One line.", source, "finnhub.io", "News", utc(sent), url="https://finnhub.io/api/news?id=1")


class _Query:
    def __init__(self, store, name):
        self.store, self.name, self.rows, self.tests, self.span = store, name, None, [], None

    def upsert(self, rows, **_):
        self.rows = rows
        return self

    def select(self, _columns):
        return self

    def order(self, _column):
        return self

    def limit(self, _count):
        return self

    def in_(self, column, values):
        self.tests.append(lambda row: row[column] in values)
        return self

    def gte(self, column, value):
        self.tests.append(lambda row: row[column] >= value)
        return self

    def range(self, first, last):
        self.span = slice(first, last + 1)
        return self

    def execute(self):
        table = self.store.tables[self.name]
        if self.rows is None:
            if self.span and self.store.refuses:
                raise RuntimeError("57014 statement timeout")
            found = [row for row in table.values() if all(test(row) for test in self.tests)]
            return SimpleNamespace(data=found[self.span] if self.span else found)
        fresh = {tuple(row[field] for field in KEYS[self.name]): row for row in self.rows}
        added = {key: row for key, row in fresh.items() if key not in table}
        table.update(added)
        return SimpleNamespace(data=list(added.values()))


class _Store:
    enabled = True

    def __init__(self, *stored: NewsItem, refuses: bool = False):
        self.client, self.refuses = self, refuses
        self.tables = {"news_items": {(one.headline, one.source): {
            "headline": one.headline, "source": one.source, "summary": one.summary, "url": one.url, "published_at": one.published_at.isoformat(),
        } for one in stored}, "ticker_news_map": {}}

    def table(self, name):
        return _Query(self, name)

    def load_active_tickers(self):
        return [Ticker(symbol="NVDA")]

    def times(self, table):
        return {row["source"]: row["published_at"] for row in self.tables[table].values()}


@pytest.mark.parametrize(("source", "sent", "true"), [
    # What the three pages print: 2:49 AM, 1:00 AM and 1:40 PM EST.
    ("CNBC", "2026-12-22T02:49:33", "2026-12-22T07:49:33"),
    ("CNBC", "2026-12-29T01:00:01", "2026-12-29T06:00:01"),
    ("CNBC", "2026-12-22T13:40:11", "2026-12-22T18:40:11"),
    # New York is four hours behind UTC in summer.
    ("CNBC", "2026-07-22T13:40:11", "2026-07-22T17:40:11"),
    # The last premarket story of 28 December: 9:16 AM in New York, before the 9:30 open.
    ("Benzinga", "2026-12-28T10:16:56", "2026-12-28T14:16:56"),
    ("Yahoo", "2026-12-22T22:40:02", "2026-12-22T22:40:02"),
    ("SeekingAlpha", "2026-12-23T14:52:25", "2026-12-23T14:52:25"),
])
def test_an_outlets_time_is_put_right_and_no_others(source, sent, true) -> None:
    assert put_right([story(source, sent)], _Store(), NOW)[0].published_at == utc(true)


def test_an_outlet_whose_clock_was_mended_is_left_alone_and_said(caplog) -> None:
    # Published at 2 PM in New York and sent as such: five hours more would be after this read.
    sent = [story("CNBC", "2026-12-29T19:00:00"), story("CNBC", "2026-12-28T12:00:00", "NVDA two"), story("Benzinga", "2026-12-28T12:00:00")]
    times = [one.published_at for one in put_right(sent, _Store(), NOW)]
    assert times == [sent[0].published_at, sent[1].published_at, utc("2026-12-28T16:00:00")]
    assert "CNBC: times left as sent" in caplog.text


def test_no_time_is_changed_when_the_stored_ones_cannot_be_read(caplog) -> None:
    sent = [story("CNBC", "2026-12-28T12:00:00")]
    assert put_right(sent, _Store(refuses=True), NOW) == sent
    assert "left as sent" in caplog.text


def test_every_page_of_stored_times_is_read(monkeypatch) -> None:
    monkeypatch.setattr(outlet_clocks, "PAGE", 2)
    stored = [story("CNBC", "2026-12-28T12:00:00", f"NVDA {n}") for n in range(5)]
    assert put_right(stored, _Store(*stored), NOW) == stored


def _read(store: _Store, *stories: NewsItem) -> dict:
    provider = SimpleNamespace(is_live=True, fetch_company_news=lambda _symbol, days=7: list(stories))
    with ExitStack() as on:
        on.enter_context(patch.object(worker, "create_news_provider", lambda: provider))
        on.enter_context(patch.object(worker, "_compute_and_persist_hype", lambda *_: 1))
        return worker.run_intelligence_worker(SimpleNamespace(), store)


def test_a_new_story_is_stored_with_the_right_time_and_read_again_without_a_clash() -> None:
    store = _Store()
    sent = [story("CNBC", "2026-12-22T13:40:11"), story("Yahoo", "2026-12-22T18:41:00", "NVDA two")]
    for _ in range(2):
        summary = _read(store, *sent)
        assert summary["error"] is None
        for table in KEYS:
            assert store.times(table) == {"CNBC": "2026-12-22T18:40:11+00:00", "Yahoo": "2026-12-22T18:41:00+00:00"}


def test_a_story_stored_before_the_rule_keeps_its_time_and_fails_nothing() -> None:
    old = story("Benzinga", "2026-12-28T10:16:56")
    store = _Store(old)
    summary = _read(store, old, story("Benzinga", "2026-12-28T11:00:00", "NVDA two"))
    assert summary["error"] is None and summary["hype_scores_computed"] == 1
    kept = {row["headline"]: row["published_at"] for row in store.tables["news_items"].values()}
    tagged = {row["headline"]: row["published_at"] for row in store.tables["ticker_news_map"].values()}
    assert kept == tagged == {old.headline: "2026-12-28T10:16:56+00:00", "NVDA two": "2026-12-28T15:00:00+00:00"}
