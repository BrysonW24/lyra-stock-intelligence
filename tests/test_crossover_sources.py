"""Row 526: a stored source is one the story can show, with a link that opens and the time it was read, and it is never
Lyra's own scan."""
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from workers.crossover import main as job
from workers.crossover.main import insider_reading

TODAY = date(2026, 12, 11)


def purchase(owner, **over):
    return {"owner_cik": owner, "filed_on": "2026-12-09", "planned": False, "source_url": f"https://www.sec.gov/{owner}", "read_at": "2026-12-10T00:00:00Z", **over}


@pytest.mark.parametrize("gap", [{"read_at": None}, {"read_at": ""}, {"source_url": None}, {"source_url": "http://www.sec.gov/2"}])
def test_an_item_with_no_link_or_no_read_time_is_counted_but_never_listed(gap):
    reading = insider_reading("NVDA", [purchase("1"), purchase("2", **gap)], TODAY)
    assert reading.text.startswith("2 insiders")
    assert [source.url for source in reading.sources] == ["https://www.sec.gov/1"]


def test_a_family_with_nothing_to_open_is_not_a_source():
    reading = insider_reading("NVDA", [purchase("1", read_at=None), purchase("2", read_at=None)], TODAY)
    assert not reading.unusual


class Database:
    """Each table's own rows, whatever is asked of it, and what the job stored at the end."""

    def __init__(self, tables):
        self.tables, self.stored = tables, []

    def table(self, name):
        database = self

        class Query:
            def __getattr__(self, _name):
                return lambda *_args, **_kwargs: self

            def upsert(self, rows, **_kwargs):
                database.stored = rows
                return self

            def execute(self):
                return SimpleNamespace(data=database.tables.get(name, []))

        return Query()


def busy_days():
    """A quiet history, then something on each of the last nine days."""
    today = datetime.now(timezone.utc).date()
    return [(today - timedelta(days=back)).isoformat() for back in [*range(20, 90, 9), *range(9)]]


def news(symbol):
    return [{"id": f"{symbol}{n}", "symbols": [symbol], "published_at": day, "url": "https://example.org/a", "title": "A story", "created_at": day} for n, day in enumerate(busy_days())]


def scan(symbol):
    return [{"id": f"{symbol}{n}", "symbol": symbol, "candle_time": day, "signal_status": "strong_setup"} for n, day in enumerate(busy_days())]


def awards(symbol):
    return [{"id": f"{symbol}{n}", "kind": "contract", "tickers": [symbol], "award_date": day, "source_url": "https://example.org/b", "read_at": day} for n, day in enumerate(busy_days())]


def stored_by_the_job(monkeypatch, tables, themes=None):
    database = Database(tables)
    repo = SimpleNamespace(enabled=True, client=database, create_run=lambda *_args: "run", finish_run=lambda *_args, **_kwargs: None)
    monkeypatch.setattr(job, "load_settings", lambda: None)
    monkeypatch.setattr(job, "SupabaseRepository", lambda _settings: repo)
    monkeypatch.setattr("workers.crossover.themes.theme_by_symbol", lambda: themes or {})
    job.main()
    return database.stored


def test_the_scan_is_not_the_second_source(monkeypatch):
    assert stored_by_the_job(monkeypatch, {"scout_items": news("NVDA"), "stock_signals": scan("NVDA")}) == []


def test_a_name_with_two_outside_sources_is_stored_without_the_scan(monkeypatch):
    [row] = stored_by_the_job(monkeypatch, {"scout_items": news("NVDA"), "gov_awards": awards("NVDA"), "stock_signals": scan("NVDA")})
    assert row["k"] == 2
    assert sorted(family["family"] for family in row["families"]) == ["awards", "news"]
    assert row["description"].startswith("2 independent sources")


def test_the_scan_does_not_bring_a_theme_its_third_name(monkeypatch):
    themes = {"AAA": "ai", "BBB": "ai", "CCC": "ai"}
    assert stored_by_the_job(monkeypatch, {"scout_items": news("AAA") + news("BBB"), "stock_signals": scan("CCC")}, themes) == []
