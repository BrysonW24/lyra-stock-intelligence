"""One outlet's two stories under one headline. With migration 176 both are stored, each with its own company; without it
both are held back, as before. scripts/two-stories-one-headline.sql holds the database to the same rule."""

import re
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from workers.intelligence_worker import main as worker
from workers.intelligence_worker.news_provider import NewsItem
from workers.stock_scanner import config
from workers.stock_scanner.models import Ticker

MIGRATION = Path("supabase/migrations/176_two_stories_one_headline.sql").read_text()
SQL_CHECK = Path("scripts/two-stories-one-headline.sql").read_text()


class _Query:
    def __init__(self, database, name):
        self.database, self.name, self.rows, self.asked = database, name, None, {}

    def upsert(self, rows, *, on_conflict, ignore_duplicates):
        assert ignore_duplicates
        self.rows, self.rule = rows, on_conflict
        return self

    def select(self, _columns):
        return self

    def in_(self, column, values):
        self.asked[column] = values
        return self

    def limit(self, _count):
        return self

    def execute(self):
        by_address = self.database.by_address
        if self.name == "news_rule":
            if not by_address:
                raise RuntimeError("PGRST205 no such view")
            return SimpleNamespace(data=[{"by_address": True}])
        stored = self.database.tables[self.name]
        if self.rows is None:
            return SimpleNamespace(data=[row for row in stored if all(row[key] in values for key, values in self.asked.items())])
        rule = ("ticker," if self.name == "ticker_news_map" else "") + "headline,source" + (",address_key" if by_address else "")
        if self.rule != rule:
            raise RuntimeError("42P10 no unique constraint matching the ON CONFLICT specification")
        if self.name == "ticker_news_map" and not by_address:
            assert not any("url" in row for row in self.rows)  # The column comes with 176.
        added = []
        for row in self.rows:
            if self._key(row) not in {self._key(other) for other in stored}:
                stored.append(row)
                added.append(row)
        return SimpleNamespace(data=added)

    def _key(self, row):
        return row.get("ticker"), row["headline"], row["source"], (worker._address(row.get("url")) or "") if self.database.by_address else ""


class _Repo:
    enabled = True

    def __init__(self, by_address):
        self.client, self.by_address, self.tables = self, by_address, {"news_items": [], "ticker_news_map": []}

    def table(self, name):
        return _Query(self, name)

    def load_active_tickers(self):
        return [Ticker(symbol="NVDA"), Ticker(symbol="AMD")]

    def kept(self):
        return sorted(row["url"] for row in self.tables["news_items"]), sorted((row["ticker"], row.get("url")) for row in self.tables["ticker_news_map"])


def story(symbol, url, hour=9, headline="Chip shares rise in early trade"):
    return NewsItem(symbol, headline, f"{symbol} did a thing.", "Desk", "desk.example", "News", datetime(2026, 12, 24, hour, tzinfo=timezone.utc), url=url)


ONE, TWO = story("NVDA", "https://desk.example/1"), story("AMD", "https://desk.example/2", 15)


@pytest.fixture
def run(monkeypatch):
    """Runs the scheduled job itself. Returns what it said went wrong, or None."""
    monkeypatch.delenv("ENABLE_NEWS_TAG_SNAPSHOT", raising=False)
    monkeypatch.setattr(worker, "RETRY_PAUSE_SECONDS", 0)
    monkeypatch.setattr(worker, "_compute_and_persist_hype", lambda *_: 1)
    monkeypatch.setattr(worker.story_days, "switched_on", lambda: False)
    monkeypatch.setattr(worker, "map_news_to_tickers", lambda **asked: [(asked["summary"].split()[0], "high", 1)])
    monkeypatch.setattr(config, "load_settings", lambda: None)
    monkeypatch.setattr(worker, "skip_without_key", lambda *_: False)

    def go(repo, *stories):
        source = SimpleNamespace(is_live=True, fetch_company_news=lambda symbol, days=7: [one for one in stories if one.symbol == symbol])
        monkeypatch.setattr(worker, "create_news_provider", lambda: source)
        monkeypatch.setattr(worker, "SupabaseRepository", lambda _settings: repo)
        try:
            worker.main()
        except SystemExit as stopped:
            return str(stopped)
        return None

    return go


def test_both_are_kept_with_their_own_company_and_a_second_read_adds_nothing(run) -> None:
    repo = _Repo(by_address=True)
    assert run(repo, ONE, TWO) is None
    both = [ONE.url, TWO.url], [("AMD", TWO.url), ("NVDA", ONE.url)]
    assert repo.kept() == both
    assert run(repo, story("NVDA", ONE.url + "?utm_source=mail"), TWO) is None
    assert repo.kept() == both


def test_the_second_is_kept_when_it_comes_in_a_later_read(run) -> None:
    repo = _Repo(by_address=True)
    assert (run(repo, ONE), run(repo, TWO)) == (None, None)
    assert repo.kept() == ([ONE.url, TWO.url], [("AMD", TWO.url), ("NVDA", ONE.url)])


def test_before_the_migration_both_are_held_back_and_the_rest_are_stored(run) -> None:
    repo = _Repo(by_address=False)
    assert "1 ambiguous headline/source keys, 2 reports withheld" in run(repo, ONE, TWO, story("AMD", "https://desk.example/3", headline="AMD opens a plant"))
    assert repo.kept() == (["https://desk.example/3"], [("AMD", None)])


def test_two_stories_by_the_feeds_own_links_are_both_kept(run) -> None:
    first, second = "https://finnhub.io/api/news?id=1", "https://finnhub.io/api/news?id=2"
    repo = _Repo(by_address=True)
    assert run(repo, story("NVDA", first), story("AMD", second, 15)) is None
    assert repo.kept() == ([first, second], [("AMD", second), ("NVDA", first)])


def test_one_with_no_address_could_be_either_so_the_headline_is_held_back(run) -> None:
    repo = _Repo(by_address=True)
    assert "ambiguous" in run(repo, ONE, story("AMD", None, 15))
    assert repo.kept() == ([], [])


def test_two_versions_at_one_address_are_still_held_back(run) -> None:
    changed = story("AMD", ONE.url)
    repo = _Repo(by_address=True)
    assert "summaries=1" in run(repo, ONE, changed, TWO)
    assert repo.kept() == ([TWO.url], [("AMD", TWO.url)])


def test_a_wrong_answer_about_the_rule_is_refused_and_stores_nothing(run, monkeypatch) -> None:
    repo = _Repo(by_address=True)
    monkeypatch.setattr(worker, "_kept_by_address", lambda _repo: False)
    assert "persisted 0" in run(repo, ONE)
    assert repo.kept() == ([], [])


def test_the_worker_and_the_database_agree_what_an_address_is() -> None:
    pairs = re.findall(r"^    \['([^']*)', '([^']*)'\],?$", SQL_CHECK, re.M)
    assert len(pairs) == 8
    assert [worker._address(raw) or "" for raw, _ in pairs] == [address for _, address in pairs]


def test_the_writes_name_the_migrations_own_rule() -> None:
    assert re.search(r"on public\.news_items \(headline, source, address_key\)", MIGRATION)
    assert re.search(r"on public\.ticker_news_map \(ticker, headline, source, address_key\)", MIGRATION)
