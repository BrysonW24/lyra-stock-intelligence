"""When an outlet rewords or retimes a story Lyra has stored, the stored row says when Lyra first saw it. Nothing else on the
row moves, a later night does not move the note, and a note that cannot be saved does not fail the night."""

from dataclasses import replace
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from tests.test_news_one_clash import _Query, _Store, read, story

LATER = datetime(2026, 12, 24, 3, tzinfo=timezone.utc)
FIRST = story("NVDA")


class _Update:
    def __init__(self, rows, values):
        self.rows, self.values = rows, values

    def eq(self, column, value):
        return _Update([row for row in self.rows if row.get(column) == value], self.values)

    def is_(self, column, value):
        assert value == "null"
        return _Update([row for row in self.rows if row.get(column) is None], self.values)

    def execute(self):
        for row in self.rows:
            row.update(self.values)
        return SimpleNamespace(data=self.rows)


@pytest.fixture
def store(monkeypatch):
    monkeypatch.setattr(_Query, "update", lambda query, values: _Update(list(query.store.tables[query.name].values()), values), raising=False)
    store = _Store()
    assert read(store, FIRST, story("AMD"))[0]["status"] == "success"
    return store


def stored(store, symbol):
    return next(row for row in store.tables["news_items"].values() if row["headline"].startswith(symbol))


@pytest.mark.parametrize("edit", [{"summary": "Other words."}, {"published_at": LATER}])
def test_the_first_edit_is_noted_once_and_the_story_stays_as_it_was(store, edit) -> None:
    before, began = dict(stored(store, "NVDA")), datetime.now(timezone.utc)
    edited = replace(FIRST, url=FIRST.url + "?utm_source=feed", **edit)
    assert read(store, edited, story("AMD"))[0]["status"] == "success"
    row = dict(stored(store, "NVDA"))
    note = row.pop("payload")
    assert row == before and list(note) == ["edited"]
    assert began <= datetime.fromisoformat(note["edited"]["seen_at"]) <= datetime.now(timezone.utc)
    assert note["edited"]["published_at"] == edited.published_at.isoformat()
    assert "payload" not in stored(store, "AMD")
    # The next night the source still sends its new wording. The note keeps the day it was first seen.
    read(store, edited, story("AMD"))
    assert stored(store, "NVDA")["payload"] == note


def test_a_story_sent_as_stored_and_another_link_get_no_note(store) -> None:
    read(store, FIRST, story("AMD", url="https://desk.example/other", summary="Other words."))
    assert not any("payload" in row for row in store.tables["news_items"].values())


def test_a_note_that_cannot_be_saved_does_not_fail_the_night(store, monkeypatch, caplog) -> None:
    def refuse(*_):
        raise RuntimeError("57014 statement timeout")

    monkeypatch.setattr(_Update, "execute", refuse)
    summary, counted, _ = read(store, replace(FIRST, summary="Other words."), story("AMD"))
    assert summary["status"] == "success" and counted == ["NVDA", "AMD"]
    assert "an edit was not noted (RuntimeError)" in caplog.text and "Other words" not in caplog.text
