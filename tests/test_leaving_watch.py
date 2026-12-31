"""A company that is leaving the market is named from its exchange's own notice, and one on the list of endings is not
scanned. Kestrel Launch (KSTL), Old Harbour (OLDH) and Long Reach (LONG, now LRCH) are made up."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from workers.company_value import main as company_value
from workers.indicators import main as indicators
from workers.market_events import main as market_events
from workers.stock_scanner import ai_briefing, daily_read, ended_listings, leaving_watch as lw, price_watch as pw
from workers.stock_scanner.supabase_repo import SupabaseRepository

WEDNESDAY = datetime(2026, 12, 23, 23, 0, tzinfo=timezone.utc)
FRIDAY = WEDNESDAY + timedelta(days=2)
ENDED = {
    "OLDH": {"symbol": "OLDH", "ended": "2026-10-05", "short": "Bought by Kestrel Launch, 5 Oct 2026"},
    "LONG": {"symbol": "LONG", "ended": "2026-11-02", "short": "Trades as LRCH since 2 Nov 2026", "now": "LRCH"},
}


@pytest.fixture(autouse=True)
def ended(monkeypatch):
    monkeypatch.setattr(ended_listings, "ENDED", ENDED)
    monkeypatch.setattr(lw, "ENDED", ENDED)


def filings(*pairs):
    return {"filings": {"recent": {"form": [form for form, _ in pairs], "filingDate": [filed for _, filed in pairs]}}}


def on(symbol, **more):
    return {"symbol": symbol, "is_active": True, "scan_enabled": True, **more}


def insider_run(at, leaving=None):
    return {"started_at": at.isoformat(), "payload": {"names": 2, **({"leaving": leaving} if leaving else {})}}


NOTICE = {"KSTL": {"form": "25-NSE", "filed": "2026-12-22"}}


def test_the_newest_notice_of_an_ending_is_found_among_ordinary_filings():
    found = lw.leaving_notice(filings(("4", "2026-12-23"), ("15-12G", "2026-12-22"), ("25-NSE", "2026-12-21"), ("8-K", "2026-12-20")), WEDNESDAY)
    assert found == {"form": "15-12G", "filed": "2026-12-22"}


@pytest.mark.parametrize("submissions", [None, {}, filings(("4", "2026-12-22"), ("10-K", "2026-12-21")), filings(("25-NSE", "2025-06-02"))])
def test_no_list_an_ordinary_one_and_an_old_notice_say_nothing(submissions):
    assert lw.leaving_notice(submissions, WEDNESDAY) is None


def test_a_company_is_named_once():
    first = [insider_run(WEDNESDAY, NOTICE), insider_run(WEDNESDAY - timedelta(days=1))]
    assert lw.words(first, [on("KSTL"), on("LRCH")], WEDNESDAY) == ["notice-of-leaving-the-market-25-NSE:KSTL"]
    second = [insider_run(WEDNESDAY, NOTICE), insider_run(WEDNESDAY - timedelta(days=1), NOTICE)]
    assert lw.words(second, [on("KSTL"), on("LRCH")], WEDNESDAY) == []
    friday = [insider_run(FRIDAY, NOTICE), insider_run(WEDNESDAY, NOTICE)]
    assert lw.words(friday, [on("KSTL"), on("LRCH")], FRIDAY) == []


def test_a_new_ticker_and_a_new_exchange_are_named_once_too():
    tonight = {"started_at": WEDNESDAY.isoformat(), "payload": {"not_in_sec_list": ["KSTL", "SAME"], "moved": {"LRCH": "NYSE AMERICAN"}}}
    before = {"started_at": (WEDNESDAY - timedelta(days=1)).isoformat(), "payload": {"not_in_sec_list": ["SAME"]}}
    rows = [on("KSTL"), on("SAME"), on("LRCH")]
    assert lw.words([tonight, before], rows, WEDNESDAY) == ["not-in-sec-ticker-list:KSTL", "now-on-NYSE-AMERICAN:LRCH"]


def test_an_exchange_has_moved_only_when_both_are_known():
    sec = {"tickers": ["KSTL", "KSTLW"], "exchanges": ["NYSE", None]}
    assert lw.moved_exchange(sec, "KSTL", "NASDAQ") == "NYSE"
    assert lw.moved_exchange(sec, "KSTL", "nyse") is None
    assert lw.moved_exchange(sec, "KSTL", "") is None
    assert lw.moved_exchange(sec, "KSTLW", "NASDAQ") is None
    assert lw.moved_exchange(None, "KSTL", "NASDAQ") is None


def test_an_old_run_is_not_tonights_and_a_name_dealt_with_is_not_named():
    assert lw.words([insider_run(WEDNESDAY - timedelta(days=1), NOTICE)], [on("KSTL")], WEDNESDAY) == []
    assert lw.words([], [on("KSTL")], WEDNESDAY) == []
    assert lw.words([insider_run(WEDNESDAY, NOTICE)], [on("KSTL", is_active=False)], WEDNESDAY) == []
    assert lw.words([insider_run(WEDNESDAY, {"OLDH": NOTICE["KSTL"]})], [on("OLDH")], WEDNESDAY) == []


def test_fridays_name_what_is_half_switched_off_and_only_count_the_rest():
    rows = [on("KSTL"), on("OLDH"), on("LONG", is_active=False), on("MINE", is_active=False)]
    assert lw.words([], rows, WEDNESDAY) == []
    said = lw.words([], rows, FRIDAY)
    assert said == ["new-ticker-not-scanned:LRCH", "switched-off-with-no-reason-on-the-list:1"]
    # A run that starts after midnight UTC is still Friday night's, and Saturday night's says none of it.
    assert lw.words([], rows, FRIDAY + timedelta(hours=4)) == said
    assert lw.words([], rows, FRIDAY + timedelta(days=1)) == []
    # The name may be one reader's own, and the log is public.
    assert "MINE" not in " ".join(said)


def test_an_ending_counts_from_its_day():
    assert not ended_listings.has_ended("OLDH", date(2026, 10, 4))
    assert ended_listings.has_ended("oldh", date(2026, 10, 5))
    assert not ended_listings.has_ended("KSTL", date(2026, 12, 23))


class Query:
    """One table's rows, a page at a time, whatever else is asked."""

    def __init__(self, rows):
        self.rows = rows

    def range(self, start, end):
        return Query(self.rows[start : end + 1])

    @property
    def not_(self):
        return self

    def __getattr__(self, _name):
        return lambda *_a, **_k: self

    def execute(self):
        return SimpleNamespace(data=self.rows)


def repo(**tables):
    made = SupabaseRepository.__new__(SupabaseRepository)
    made.client = SimpleNamespace(table=lambda name: Query(tables.get(name, [])))
    made.settings = SimpleNamespace(ticker_symbols=[], default_timeframe="1h")
    made.seed_ticker_universe_if_empty = lambda: None
    return made


def test_a_listed_name_is_not_scanned_though_the_database_has_it_on():
    assert [ticker.symbol for ticker in repo(stock_tickers=[on("KSTL"), on("OLDH")]).load_active_tickers()] == ["KSTL"]


@pytest.mark.parametrize("read", [
    indicators.scan_list,
    market_events.universe_symbols,
    ai_briefing.load_universe_symbols,
    lambda client: [row["symbol"] for row in daily_read.load_universe(client, "1h")],
    lambda client: company_value.names_with_prices(client)[1],
])
def test_nor_read_by_a_job_that_asks_for_the_list_itself(read):
    assert list(read(repo(stock_tickers=[on("KSTL"), on("OLDH")]).client)) == ["KSTL"]


def test_nor_scored_for_the_reader_who_holds_it():
    asked = repo(portfolio_positions=[{"symbol": "OLDH"}], stock_tickers=[on("OLDH")])
    assert asked.load_added_tickers(set(), unowned_only=False) == []


def test_nor_named_as_a_name_with_no_price(monkeypatch):
    rows = [{**on(symbol), "stock_candles": [{"candle_time": "2026-12-15T19:30:00+00:00"}]} for symbol in ("KSTL", "OLDH")]
    monkeypatch.setattr(pw, "load_settings", lambda: SimpleNamespace(default_timeframe="1h"))
    monkeypatch.setattr(pw, "SupabaseRepository", lambda _settings: repo(stock_tickers=rows))
    now = datetime(2026, 12, 22, 23, 0, tzinfo=timezone.utc)
    assert pw.run(now) == ["no-price-for-5-trading-days:KSTL"]


def test_the_run_reads_both_tables(monkeypatch):
    monkeypatch.setattr(lw, "load_settings", lambda: None)
    made = repo(stock_scanner_runs=[insider_run(WEDNESDAY, NOTICE)], stock_tickers=[on("KSTL"), on("LRCH")])
    monkeypatch.setattr(lw, "SupabaseRepository", lambda _settings: made)
    assert lw.run(WEDNESDAY) == ["notice-of-leaving-the-market-25-NSE:KSTL"]
