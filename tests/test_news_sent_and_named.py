"""Microchip Technology and PTC had no stored story in ten days while Finnhub sent some each night: their names are ordinary
words or another body's initials, so the matcher never took them alone. In a story sent for that company, it does now."""

from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from workers.intelligence_worker import main as worker
from workers.intelligence_worker.company_names import companies_from
from workers.intelligence_worker.news_provider import SUMMARY_LIMIT, FinnhubNewsProvider, NewsItem
from workers.intelligence_worker.relevance_engine import map_news_to_tickers

NOW = datetime(2026, 12, 30, 15, tzinfo=timezone.utc)
COMPANIES = companies_from(
    SimpleNamespace(symbol=symbol, company_name=name)
    for symbol, name in (("MCHP", "Microchip Technology"), ("PTC", "PTC"), ("ENTG", "Entegris"), ("TXN", "Texas Instruments"), ("XYZ", "Block"))
)


def tagged(headline, *sent_for, summary=""):
    return sorted(found[0] for found in map_news_to_tickers(headline, summary, "example.test", NOW, companies=COMPANIES, sent_for=sent_for))


@pytest.mark.parametrize("symbol, headline", [
    ("MCHP", "Microchip Technology wins a contract"),
    ("MCHP", "Microchip Technology's sales rise"),
    ("PTC", "PTC shareholders approve the deal"),
    ("PTC", "Schneider Electric agrees to buy PTC"),
])
def test_the_name_counts_in_a_story_sent_for_that_company_and_in_no_other(symbol, headline):
    assert tagged(headline, symbol) == [symbol]
    assert tagged(headline) == tagged(headline, "TXN") == []


@pytest.mark.parametrize("symbol, headline", [
    ("MCHP", "New Microchip Technology Could Halve Power Use"),
    ("MCHP", "How microchip technology changed farming"),
    ("MCHP", "Microchip export bill becomes law"),
    ("MCHP", "Three chip names to watch"),
    ("PTC", "PTC Therapeutics wins approval"),
    ("PTC", "PTC India lifts its dividend"),
    ("PTC", "Three software names to watch"),
    ("XYZ", "Block trades rise on a quiet day"),
])
def test_being_sent_is_not_enough_without_the_companys_own_name(symbol, headline):
    assert tagged(headline, symbol) == []


@pytest.mark.parametrize("headline, summary", [
    ("PTC Therapeutics wins approval", "PTC rose 10% after the FDA said yes."),
    ("PTC India lifts its dividend", "The PTC board met on Tuesday."),
    ("Shares of PTC climb on FDA approval", "PTC Therapeutics said the drug works."),
    ("PTC climbs on FDA approval", "Shares of PTCT rose 10%."),
])
def test_a_story_about_another_ptc_never_counts_by_the_letters_alone(headline, summary):
    assert tagged(headline, "PTC", summary=summary) == []
    # It does when it names this one as well, by its ticker or its legal name.
    assert tagged(headline, "PTC", summary=f"{summary} PTC Inc. was flat.") == ["PTC"]
    assert tagged(headline, "PTC", summary=f"{summary} Software maker PTC (NASDAQ: PTC) was flat.") == ["PTC"]


def test_a_new_plant_of_microchip_technology_inc_still_counts_in_any_story():
    for name in ("Microchip Technology Inc.", "Microchip Technology, Inc.", "Microchip Technology Corporation", "Microchip Technology (NASDAQ: MCHP)"):
        assert tagged(f"The new {name} plant opens") == ["MCHP"]


def story(symbol, headline, summary="", whole=""):
    return NewsItem(symbol, headline, summary, "Desk", "desk.example", "News", NOW, url=f"https://desk.example/{headline}", whole_summary=whole or summary)


def test_one_story_sent_for_two_companies_is_scored_for_both():
    headline = "Converter makers Texas Instruments, Microchip Technology and others"
    scored = worker._score_news_items([story("TXN", headline), story("MCHP", headline)], COMPANIES)
    assert {item["ticker"] for item in scored} == {"TXN", "MCHP"}


@pytest.mark.parametrize("order", [("TXN", "MCHP"), ("MCHP", "TXN")])
def test_the_count_takes_it_whichever_company_it_was_sent_for_first(monkeypatch, order):
    written = []
    table = SimpleNamespace(upsert=lambda rows, **_: SimpleNamespace(execute=lambda: written.extend(rows)))
    repo = SimpleNamespace(enabled=True, client=SimpleNamespace(table=lambda _name: table))
    headline = "Converter makers Texas Instruments and Microchip Technology report earnings"
    worker._compute_and_persist_hype(repo, [story(symbol, headline) for symbol in order], COMPANIES, ["TXN", "MCHP", "PTC"])
    assert {row["ticker"]: row["recent_count"] for row in written} == {"TXN": 1, "MCHP": 1, "PTC": 0}


def test_a_name_lost_to_the_cut_is_counted_and_its_words_are_not_logged(caplog):
    caplog.set_level("INFO")
    long = "Chip suppliers moved on Tuesday. " * 8 + "Entegris rose most."
    assert len(long) > SUMMARY_LIMIT
    sent = {"headline": "Chip suppliers move", "source": "Desk", "summary": long, "url": "https://desk.example/1", "datetime": 1_798_000_000}
    stories = [*FinnhubNewsProvider._items("ENTG", [sent, {**sent, "summary": "Nothing by name."}]), story("TXN", "Texas Instruments opens a plant")]
    assert worker.names_past_the_cut(stories, COMPANIES) == {"ENTG": (2, 0, 1)}
    assert "ENTG: 2 stories sent, 0 name it as stored, 1 only past the summary's cut" in caplog.text
    assert "Tuesday" not in caplog.text and "TXN" not in caplog.text
