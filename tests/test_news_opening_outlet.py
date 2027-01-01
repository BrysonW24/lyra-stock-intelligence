"""Which outlet a new story opens at, read from the one redirect Finnhub's link answers with. No test reaches the network."""

from types import SimpleNamespace

import pytest

from workers.intelligence_worker import opening_outlet
from workers.intelligence_worker.news_provider import NewsItem
from workers.intelligence_worker.opening_outlet import host_of, name_openings
from tests.test_news_outlet_clocks import _read, _Store, utc


def link(number: int) -> str:
    return f"https://finnhub.io/api/news?id={number}"


def row(number: int, ticker: str = "NVDA") -> dict:
    return {"url": link(number), "ticker": ticker, "source": "Yahoo", "source_domain": "finnhub.io", "published_at": "2026-12-28T12:00:00+00:00"}


def item(number: int) -> NewsItem:
    return NewsItem("NVDA", f"NVDA opens plant {number}", "One line.", "Yahoo", "finnhub.io", "News", utc("2026-12-28T12:00:00"), url=link(number))


def domains(rows: list[dict]) -> list[str]:
    return [one["source_domain"] for one in rows]


@pytest.mark.parametrize(("address", "host"), [
    ("https://www.tikr.com/blog/a-story", "tikr.com"),
    ("https://finance.yahoo.com/news/a-story-1.html", "finance.yahoo.com"),
    ("https://WWW.Fool.com/a", "fool.com"),
    ("https://finnhub.io/login", None),
    ("/api/login", None),
    ("javascript:alert(1)", None),
    ("https://127.0.0.1/a", None),
    ("https://[bad/a", None),
    ("", None),
    (None, None),
])
def test_only_a_real_outlets_host_is_taken(address, host) -> None:
    assert host_of(address) == host


def test_each_new_link_is_asked_once_and_every_row_of_it_says_where_it_opens() -> None:
    asked = []
    rows = [row(1), row(1, "AMD"), row(2)]
    named = name_openings(rows, _Store(), lambda url: asked.append(url) or {link(1): "tikr.com"}.get(url))
    assert domains(named) == ["tikr.com", "tikr.com", "finnhub.io"]
    assert sorted(asked) == [link(1), link(2)]
    assert [one["source"] for one in named] == ["Yahoo"] * 3
    assert domains(rows) == ["finnhub.io"] * 3


def test_a_stored_story_and_a_link_that_is_not_finnhubs_are_not_asked_about() -> None:
    asked = []
    other = {**row(2), "url": "https://north.example/a"}
    name_openings([row(1), other, {**row(3), "url": None}], _Store(item(1)), lambda url: asked.append(url))
    assert asked == []


def test_every_page_of_stored_links_is_read(monkeypatch) -> None:
    monkeypatch.setattr(opening_outlet, "PAGE", 2)
    asked = []
    name_openings([row(n) for n in range(5)], _Store(*[item(n) for n in range(5)]), lambda url: asked.append(url))
    assert asked == []


def test_it_stops_asking_when_finnhub_stops_answering(caplog) -> None:
    asked = []
    rows = [row(n) for n in range(200)]
    assert name_openings(rows, _Store(), lambda url: asked.append(url)) == rows
    assert len(asked) == opening_outlet.BATCH
    assert "were not asked" in caplog.text
    assert "0 of 200 new stories say which outlet they open at, 200 do not" in caplog.text


def test_it_stops_at_its_time_limit(monkeypatch, caplog) -> None:
    clock = iter([0, 1, opening_outlet.ALL_SECONDS + 1])
    monkeypatch.setattr(opening_outlet, "time", SimpleNamespace(monotonic=lambda: next(clock)))
    named = name_openings([row(n) for n in range(100)], _Store(), lambda _url: "tikr.com")
    assert domains(named).count("tikr.com") == opening_outlet.BATCH
    assert "60 links were not asked" in caplog.text


@pytest.mark.parametrize("store", [_Store(refuses=True), SimpleNamespace()])
def test_the_stories_are_unchanged_when_the_stored_links_cannot_be_read(store, caplog) -> None:
    assert name_openings([row(1)], store, lambda _url: "tikr.com") == [row(1)]
    assert "were not read" in caplog.text


def test_the_run_saves_where_a_new_story_opens_and_keeps_finnhubs_name(monkeypatch) -> None:
    monkeypatch.setattr(opening_outlet, "opening_host", lambda url: "tikr.com" if url == link(1) else None)
    store = _Store()
    for _ in range(2):
        assert _read(store, item(1), item(2))["error"] is None
    assert [(one["source"], one["source_domain"]) for one in store.tables["news_items"].values()] == [("Yahoo", "tikr.com"), ("Yahoo", "finnhub.io")]
