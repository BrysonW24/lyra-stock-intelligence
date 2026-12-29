"""Two reads of the news an hour apart can find the same stories. That is nothing new, and a pass. A database that refuses
the stories, or takes them and does not have them, is still a failure."""

from dataclasses import replace
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from workers.intelligence_worker import main as intelligence_main
from workers.intelligence_worker.news_provider import NewsItem
from workers.stock_scanner import config
from workers.stock_scanner.models import Ticker


class _Query:
    """One question to the database below, answered when it is executed."""

    def __init__(self, database, name):
        self.database, self.name, self.rows, self.asked = database, name, None, {}

    def upsert(self, rows, *, on_conflict, ignore_duplicates=False):
        self.rows, self.key, self.ignore = rows, on_conflict.split(","), ignore_duplicates
        return self

    def select(self, _columns):
        return self

    def in_(self, column, values):
        self.asked[column] = values
        return self

    def limit(self, _count):
        return self

    def execute(self):
        doing = "read" if self.rows is None else "write"
        if (doing, self.name) in self.database.refuses:
            raise RuntimeError("57014 statement timeout")
        stored = self.database.tables.setdefault(self.name, [])
        if self.rows is None:
            self.database.looked_up.append(self.asked)
            return SimpleNamespace(data=[row for row in stored if all(row[key] in values for key, values in self.asked.items())])
        if self.name in self.database.drops:
            return SimpleNamespace(data=[])
        # As Postgres answers "on conflict do nothing": only the rows it added.
        have = {tuple(row[key] for key in self.key) for row in stored}
        added = [row for row in self.rows if not self.ignore or tuple(row[key] for key in self.key) not in have]
        stored.extend(added)
        return SimpleNamespace(data=added)


class _Database:
    def __init__(self):
        self.tables, self.refuses, self.drops, self.looked_up = {}, set(), set(), []

    def table(self, name):
        return _Query(self, name)


class _Repo:
    enabled = True

    def __init__(self, client):
        self.client = client

    def load_active_tickers(self):
        return [Ticker(symbol="NVDA")]


def story(number):
    return NewsItem(
        symbol="NVDA", headline=f"NVDA raised to conviction buy on datacentre demand, part {number}", summary="NVDA orders at capacity.",
        source="Reuters", source_domain="reuters.com", category="Analyst upgrade",
        published_at=datetime(2026, 12, 24, number // 60, number % 60, tzinfo=timezone.utc), url="https://reuters.com/x",
    )


@pytest.fixture
def read(monkeypatch):
    """Reads the news once. `stories` is how many the live source has."""
    monkeypatch.delenv("ENABLE_NEWS_TAG_SNAPSHOT", raising=False)

    def run(database, stories=3):
        source = SimpleNamespace(is_live=True, fetch_company_news=lambda _symbol, days=7: [story(number) for number in range(stories)])
        monkeypatch.setattr(intelligence_main, "create_news_provider", lambda: source)
        return intelligence_main.run_intelligence_worker(None, _Repo(database))

    return run


def test_the_same_stories_again_is_nothing_new_and_a_pass(read, caplog) -> None:
    database = _Database()
    assert read(database)["news_items_persisted"] == 3
    assert database.looked_up == []  # nothing to check when stories were added

    caplog.set_level("INFO")
    again = read(database)

    assert (again["status"], again["news_items_persisted"], again["error"]) == ("success", 0, None)
    assert "Nothing new: the database already has every story in this read. The newest was published at 2026-12-24T00:02:00+00:00" in caplog.text
    assert "rejected" not in caplog.text


def test_nothing_new_leaves_the_scheduled_job_green_and_a_refusal_does_not(read, monkeypatch) -> None:
    database = _Database()
    read(database)
    monkeypatch.setattr(config, "load_settings", lambda: None)
    monkeypatch.setattr(intelligence_main, "SupabaseRepository", lambda _settings: _Repo(database))
    monkeypatch.setattr(intelligence_main, "skip_without_key", lambda *_: False)

    intelligence_main.main()  # must not raise

    database.refuses.add(("write", "news_items"))
    with pytest.raises(SystemExit, match="persisted 0"):
        intelligence_main.main()


def test_one_new_story_among_old_ones_is_counted(read) -> None:
    database = _Database()
    read(database, stories=3)
    assert read(database, stories=4)["news_items_persisted"] == 1


@pytest.mark.parametrize("table", ["news_items", "ticker_news_map"])
def test_a_refused_write_fails_even_when_every_story_is_already_there(read, table) -> None:
    database = _Database()
    read(database)
    database.refuses.add(("write", table))

    summary = read(database)

    assert summary["status"] == "failed"
    assert "persisted 0" in summary["error"] and table in summary["error"] and "57014" in summary["error"]


def test_stories_taken_and_not_kept_fail(read) -> None:
    """The write is accepted, nothing is added and the story is not there: a rule on the table could do this."""
    database = _Database()
    database.drops.add("news_items")

    summary = read(database)

    assert summary["status"] == "failed"
    assert "accepted the stories but does not have them" in summary["error"]


def test_not_being_able_to_check_fails(read) -> None:
    database = _Database()
    read(database)
    database.refuses.add(("read", "news_items"))

    summary = read(database)

    assert summary["status"] == "failed" and "could not check" in summary["error"]


def test_no_database_connection_fails(read) -> None:
    summary = read(None)
    assert summary["status"] == "failed" and "no database connection" in summary["error"]


def test_all_ignored_stories_in_each_write_are_checked_by_time_in_bounded_reads(read) -> None:
    database = _Database()
    read(database, stories=450)

    assert read(database, stories=450)["status"] == "success"
    # Verify all 450 ignored records across three writes, not just the three newest.
    assert [len(asked["published_at"]) for asked in database.looked_up] == [60] * 7 + [30]
    assert [stamp for asked in database.looked_up for stamp in asked["published_at"]] == [
        story(index).published_at.isoformat() for index in range(450)
    ]


def test_separate_bulletins_cannot_borrow_each_others_company_tags_or_disappear_as_a_success(monkeypatch) -> None:
    common = replace(story(1), headline="Market release", summary="NVDA wins a licence", url="https://desk.test/bulletin?id=17")
    different = replace(common, summary="AMD wins a licence", url="https://desk.test/bulletin?id=18")
    other = story(2)

    for snapshot in (False, True):
        monkeypatch.setenv("ENABLE_NEWS_TAG_SNAPSHOT", str(snapshot).lower())
        for pair in ([common, different], [different, common]):
            database = _Database()
            incoming = [*pair, other]
            provider = SimpleNamespace(is_live=True, fetch_company_news=lambda _symbol, days: incoming)
            monkeypatch.setattr(intelligence_main, "create_news_provider", lambda: provider)
            summary = intelligence_main.run_intelligence_worker(None, _Repo(database))
            assert summary["status"] == "failed"
            assert "1 ambiguous" in summary["error"] and "2" in summary["error"]
            assert "desk.test" not in summary["error"]
            assert "hype_scores" not in database.tables
            for table in ("news_items", "ticker_news_map"):
                assert [r["headline"] for r in database.tables.get(table, [])] == ([] if snapshot else [other.headline])


def test_news_conflicts_report_one_cause_per_group_without_exposing_articles(caplog) -> None:
    def report(name, link=None, summary="first", stamp=1):
        return dict(headline=name, source="private desk", url=link, summary=summary, published_at=stamp)

    reports = [
        report("A1", "https://desk.test/a"), report("A1", "https://desk.test/b", "changed"),
        report("A2", "https://desk.test/c"), report("A2", "https://desk.test/c", "changed"),
        report("A3"), report("A3", stamp=2),
    ]
    for batch in (reports, list(reversed(reports))):
        failures = []
        assert intelligence_main._one_revision([*batch, batch[0]], failures) == []
        assert len(failures) == 1
        assert "3 ambiguous" in failures[0] and "6 reports" in failures[0]
        assert "linkless_revisions=1, links=1, summaries=1" in failures[0]
    assert all(word not in caplog.text for word in ("desk.test", "private desk", "changed", "A1"))


def test_stored_news_diagnostics_only_classify_unverified_keys_returned_in_the_time_window() -> None:
    db = _Database()
    records = intelligence_main._score_news_items([story(n) for n in range(5)])
    db.tables["news_items"] = [
        dict(records[0], summary="changed"),
        dict(records[1], url="https://desk.test/elsewhere"),
        # Row 2 matches a different requested time. Row 3 is absent from this bounded read.
        dict(records[2], published_at=records[0]["published_at"]),
        records[4],
    ]
    failures = []
    assert intelligence_main._verified_articles(db, records, set(), failures) == {
        (records[4]["headline"], records[4]["source"])
    }
    assert len(db.looked_up) == 1
    assert len(failures) == 1 and "4 unmatched" in failures[0]
    assert "links=1, not_returned=1, summaries=1, times=1" in failures[0]
    assert "desk.test" not in failures[0] and "changed" not in failures[0]


def test_latest_copy_keeps_its_own_time_link_relevance_and_tags_in_both_paths() -> None:
    newest = replace(story(3), summary="AAPL", headline="Company statement", url="https://desk.test/notice")
    old = replace(newest, published_at=story(1).published_at, summary="MSFT", url=newest.url + "?utm_source=mail")
    for pair in ([newest, old], [old, newest]):
        items = intelligence_main._score_news_items(pair)
        assert {r["ticker"] for r in items} == {"MSFT", "AAPL"}
        database = _Database()
        sent = []
        database.rpc = lambda _name, args: SimpleNamespace(execute=lambda: sent.extend(args["batch"]) or SimpleNamespace(data=1))
        for snapshot in (True, False):
            failures = []
            assert intelligence_main._persist_news_to_supabase(_Repo(database), items, failures, snapshot=snapshot) == 1
            assert not failures
        assert [row["tickers"] for row in sent] == [["AAPL"]]
        assert [(row["ticker"], row["published_at"]) for row in database.tables["ticker_news_map"]] == [("AAPL", newest.published_at.isoformat())]
        for row in [sent[0], database.tables["news_items"][0]]:
            assert (row["url"], row["published_at"], row["summary"]) == (newest.url, newest.published_at.isoformat(), newest.summary)


@pytest.mark.parametrize("change", [
    {"url": "https://reuters.com/y"},
    {"published_at": story(5).published_at},
    {"summary": "AMD news"},
])
def test_mixed_retry_checks_every_ignored_article_before_attaching_new_tags(change) -> None:
    database = _Database()
    before = replace(story(1), headline="Press statement", summary="NVDA news")
    after = replace(before, **change)
    repo = _Repo(database)
    failures = []
    assert intelligence_main._persist_news_to_supabase(repo, intelligence_main._score_news_items([before]), failures) == 1
    assert not failures
    assert intelligence_main._persist_news_to_supabase(repo, intelligence_main._score_news_items([after, story(3)]), failures) == 1
    assert failures and "1" in failures[0]
    assert len(database.tables["news_items"]) == 2
    assert [r["ticker"] for r in database.tables["ticker_news_map"]] == ["NVDA", "NVDA"]
    assert database.tables["news_items"][0]["url"] == before.url


def test_repeat_run_recovers_after_partial_write_without_tagging_a_failed_article() -> None:
    database = _Database()
    repo = _Repo(database)
    failures = []
    scored = intelligence_main._score_news_items([story(0)])
    database.refuses.add(("write", "news_items"))
    assert intelligence_main._persist_news_to_supabase(repo, scored, failures) == 0
    assert failures and "ticker_news_map" not in database.tables
    database.refuses.clear()
    database.refuses.add(("write", "ticker_news_map"))
    assert intelligence_main._persist_news_to_supabase(repo, scored, []) == 1
    database.refuses.clear()
    assert intelligence_main._persist_news_to_supabase(repo, scored, []) == 0
    assert len(database.tables["ticker_news_map"]) == 1
