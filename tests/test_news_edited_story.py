"""A story its source reworded or retimed after Lyra stored it is still the same story: same headline, outlet and link. The
stored copy stays as it is, and its company is counted. Anything less certain still fails the run and holds its companies back."""

from dataclasses import replace
from datetime import datetime, timezone

import pytest
from tests.test_news_one_clash import _Query, _Store, read, story
from tests.test_news_two_stories import ONE, TWO, _Repo
from workers.intelligence_worker import main as worker

LATER = datetime(2026, 12, 24, 3, tzinfo=timezone.utc)
FIRST = story("NVDA")


def stored(*stories) -> _Store:
    store = _Store()
    assert read(store, *stories)[0]["status"] == "success"
    return store


@pytest.mark.parametrize("edit", [{"summary": "Other words."}, {"published_at": LATER}, {"summary": "Other words.", "published_at": LATER}])
def test_an_edited_story_counts_for_its_company_and_what_is_stored_does_not_move(edit) -> None:
    store = stored(FIRST, story("AMD"))
    before = {name: {key: dict(row) for key, row in rows.items()} for name, rows in store.tables.items()}
    summary, counted, by_day = read(store, replace(FIRST, **edit), story("AMD"))
    assert (summary["status"], summary["error"]) == ("success", None)
    assert (counted, by_day) == (["NVDA", "AMD"], ["NVDA", "AMD"])
    assert store.tables == before


@pytest.mark.parametrize("url", ["https://desk.example/other", "https://desk.example/NVDA?id=2", ""])
def test_the_same_headline_with_another_link_or_none_is_not_known_to_be_an_edit(url) -> None:
    store = stored(FIRST, story("AMD"))
    summary, counted, _ = read(store, replace(FIRST, url=url, summary="Other words."), story("AMD"))
    assert summary["status"] == "failed" and "summaries=1" in summary["error"]
    assert counted == ["AMD"]


def test_two_stories_with_no_link_are_not_taken_for_one() -> None:
    store = stored(replace(FIRST, url=""), story("AMD"))
    summary, counted, _ = read(store, replace(FIRST, url="", summary="Other words."), story("AMD"))
    assert summary["status"] == "failed" and counted == ["AMD"]


def test_a_tracking_word_on_the_link_does_not_make_an_edit_another_story() -> None:
    store = stored(FIRST)
    summary, counted, _ = read(store, replace(FIRST, url=FIRST.url + "?utm_source=feed", summary="Other words."))
    assert summary["status"] == "success" and "NVDA" in counted


def test_an_edit_that_names_a_company_the_stored_copy_is_not_tagged_with_is_held_back() -> None:
    store = stored(FIRST, story("AMD"))
    store.tables["ticker_news_map"] = {key: row for key, row in store.tables["ticker_news_map"].items() if row["ticker"] != "NVDA"}
    summary, counted, _ = read(store, replace(FIRST, summary="Other words."), story("AMD"))
    assert summary["status"] == "failed" and "summaries=1" in summary["error"]
    assert counted == ["AMD"]
    # And no tag is added: the words a reader would open are the stored ones.
    assert [row["ticker"] for row in store.tables["ticker_news_map"].values()] == ["AMD"]


def test_an_edit_whose_tags_cannot_be_read_is_held_back(monkeypatch) -> None:
    store = stored(FIRST, story("AMD"))
    answer = _Query.execute

    def execute(self):
        if self.rows is None and self.name == "ticker_news_map":
            raise RuntimeError("57014 statement timeout")
        return answer(self)

    monkeypatch.setattr(_Query, "execute", execute)
    summary, counted, _ = read(store, replace(FIRST, summary="Other words."), story("AMD"))
    assert summary["status"] == "failed" and counted == ["AMD"]


def test_an_edit_does_not_hide_another_companys_clash() -> None:
    store = stored(FIRST, story("AMD"))
    summary, counted, _ = read(store, replace(FIRST, summary="Other words."), story("AMD", url="https://desk.example/other"))
    assert summary["status"] == "failed" and "1 unmatched, links=1" in summary["error"]
    assert counted == ["NVDA"]


@pytest.mark.parametrize("edited", [ONE, TWO])
def test_after_176_an_edit_to_one_of_two_stories_under_one_headline_is_matched_by_its_own_link(monkeypatch, edited) -> None:
    monkeypatch.setattr(worker, "map_news_to_tickers", lambda **asked: [(asked["summary"].split()[0], "high", 1)])
    repo, held, failures = _Repo(by_address=True), worker.HeldBack(), []

    def save(*items):
        worker._persist_news_to_supabase(repo, worker._score_news_items(list(items)), failures, held=held, by_address=True)

    save(ONE, TWO)
    kept = repo.kept()
    save(*(replace(item, summary=f"{item.summary} More.") if item is edited else item for item in (ONE, TWO)))
    assert (failures, held.companies, repo.kept()) == ([], set(), kept)
    assert [key[2] for key in held.edited] == [edited.url]
    # Its words now name the other story's company, which this story is not tagged with.
    other = TWO if edited is ONE else ONE
    save(replace(edited, summary=other.summary))
    assert held.companies == {other.symbol} and "summaries=1" in failures[0]
