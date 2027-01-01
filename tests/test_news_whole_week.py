"""One read of a company's news stands for every day it asked for. The source stops at about 250 stories a call, so a full
reply is followed by a call for the days before it; and only a company whose own days were all read is written as read."""

from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from workers import finnhub_http
from workers.finnhub_http import FinnhubError
from workers.intelligence_worker import main as worker
from workers.intelligence_worker.news_provider import FULL_REPLY, FinnhubNewsProvider, NewsCutShort, NewsItem
from workers.stock_scanner.models import Ticker

CAP = 250


class _Finnhub:
    """`a_day` stories each day up to now, newest first, never more than CAP a call. Call number `fails` is refused."""

    def __init__(self, a_day: int, fails: int | None = None) -> None:
        # The seconds of a day are read once, so a test that runs over midnight still asks about the same days.
        self.today = datetime.now(timezone.utc).date()
        self.a_day, self.fails, self.calls = a_day, fails, []

    def get(self, _path, params, _key):
        self.calls.append((params["from"], params["to"]))
        if len(self.calls) == self.fails:
            raise FinnhubError("company-news: HTTP 429")
        first, day, found = date.fromisoformat(params["from"]), date.fromisoformat(params["to"]), []
        while day >= first:
            midnight = int(datetime(day.year, day.month, day.day, tzinfo=timezone.utc).timestamp())
            found += [{"headline": f"NVDA {day} {n}", "source": "Wire", "url": "https://wire.test/a", "datetime": midnight + 60 * n} for n in range(self.a_day - 1, -1, -1)]
            day -= timedelta(days=1)
        return found[:CAP]


def _read(monkeypatch, source: _Finnhub) -> list[NewsItem]:
    monkeypatch.setattr(finnhub_http, "finnhub_get", source.get)
    return FinnhubNewsProvider("k").fetch_company_news("NVDA")


def _by_day(items: list[NewsItem]) -> dict[date, int]:
    days = [item.published_at.date() for item in items]
    return {day: days.count(day) for day in days}


def test_a_short_reply_is_one_call(monkeypatch) -> None:
    source = _Finnhub(a_day=5)
    assert len(_read(monkeypatch, source)) == 40
    assert len(source.calls) == 1


def test_a_full_reply_is_followed_back_until_every_day_is_whole_and_no_story_comes_twice(monkeypatch) -> None:
    source = _Finnhub(a_day=100)
    items = _read(monkeypatch, source)
    assert set(_by_day(items).values()) == {100} and len(_by_day(items)) == 8
    assert len({item.headline for item in items}) == len(items) == 800
    ends = [to for _, to in source.calls]
    assert ends == sorted(set(ends), reverse=True)


def test_a_day_with_more_than_one_reply_holds_does_not_hide_the_days_before_it(monkeypatch) -> None:
    source = _Finnhub(a_day=CAP + 50)
    assert _by_day(_read(monkeypatch, source)) == {source.today - timedelta(days=back): CAP for back in range(8)}
    assert len(source.calls) == 8


def test_what_came_before_a_later_call_was_refused_is_kept_and_said_to_be_part(monkeypatch) -> None:
    with pytest.raises(NewsCutShort) as part:
        _read(monkeypatch, _Finnhub(a_day=100, fails=2))
    assert len(part.value.items) == CAP >= FULL_REPLY
    with pytest.raises(FinnhubError):
        _read(monkeypatch, _Finnhub(a_day=100, fails=1))


def _story(headline: str) -> NewsItem:
    return NewsItem("NVDA", headline, "", "Reuters", "reuters.com", "News", datetime(2026, 12, 22, 15, tzinfo=timezone.utc))


@pytest.mark.parametrize("nvda", [FinnhubError("HTTP 429"), NewsCutShort([_story("NVDA raises its forecast")], FinnhubError("HTTP 429"))])
def test_only_a_company_whose_own_days_were_all_read_is_written_as_read(monkeypatch, nvda) -> None:
    monkeypatch.delenv("ENABLE_NEWS_TAG_SNAPSHOT", raising=False)
    saved: dict[str, list] = {}

    def fetch(symbol, days=7):
        if symbol == "NVDA":
            raise nvda
        return [_story("NVDA and AMD sign a supply deal")] if symbol == "AMD" else []

    def table(name):
        return SimpleNamespace(upsert=lambda rows, **_: SimpleNamespace(execute=lambda: saved.setdefault(name, []).extend(rows) or SimpleNamespace(data=rows)))

    monkeypatch.setattr(worker, "create_news_provider", lambda: SimpleNamespace(is_live=True, fetch_company_news=fetch))
    tickers = [Ticker(symbol=symbol) for symbol in ("NVDA", "AMD", "MSFT")]
    repo = SimpleNamespace(enabled=True, client=SimpleNamespace(table=table), load_active_tickers=lambda: tickers)
    assert worker.run_intelligence_worker(None, repo)["status"] == "success"

    # AMD's story names NVDA too, so NVDA gets its tag. Its own days were not read, so it is not stamped as read.
    assert "NVDA" in {row["ticker"] for row in saved["ticker_news_map"]}
    assert {row["ticker"]: row["recent_count"] for row in saved["hype_scores"]} == {"AMD": 1, "MSFT": 0}
    kept = {row["headline"] for row in saved["news_items"]}
    assert ("NVDA raises its forecast" in kept) == isinstance(nvda, NewsCutShort)


def test_two_addresses_with_the_same_time_publisher_and_headline_survive_provider_paging(monkeypatch) -> None:
    source = _Finnhub(1)
    row = source.get("", {"from": str(source.today), "to": str(source.today)}, "")[0]
    rows = [row, {**row, "url": row["url"] + "#entry-b"}, row]
    monkeypatch.setattr(finnhub_http, "finnhub_get", lambda *_: rows)
    assert [r.url for r in FinnhubNewsProvider("fixture").fetch_company_news("NVDA")] == [row["url"], rows[1]["url"]]
