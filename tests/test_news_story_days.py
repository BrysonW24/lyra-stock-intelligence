"""Stories counted by day (company_story_days): which days a read may count, for which companies, and what is said when
the count cannot be made. The counting itself is SQL, checked against a real database by scripts/count-story-days.sql."""

import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from workers.intelligence_worker import main as intelligence_main
from workers.intelligence_worker import news_provider, story_days
from workers.intelligence_worker.news_provider import NewsItem
from workers.stock_scanner.models import Ticker

ROOT = Path(__file__).parents[1]


def at(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


@pytest.mark.parametrize(
    "started, finished, first, last",
    [
        # 5:05pm in New York: today is not over, so the last day is yesterday.
        ("2026-12-23T22:05:00", "2026-12-23T22:07:00", "2026-12-16", "2026-12-22"),
        # 12:40am UTC is still the evening before in New York.
        ("2026-12-24T00:40:00", "2026-12-24T00:42:00", "2026-12-17", "2026-12-22"),
        # A read that runs past midnight UTC asked its last companies from a day later.
        ("2026-12-23T23:58:00", "2026-12-24T00:03:00", "2026-12-17", "2026-12-22"),
        # Summer time: 4:30am UTC is past midnight in New York.
        ("2026-07-02T04:30:00", "2026-07-02T04:32:00", "2026-06-25", "2026-07-01"),
        ("2026-07-02T03:30:00", "2026-07-02T03:32:00", "2026-06-25", "2026-06-30"),
    ],
)
def test_only_days_the_read_covers_whole_are_counted(started, finished, first, last) -> None:
    assert story_days.days_covered(at(started), at(finished)) == (date.fromisoformat(first), date.fromisoformat(last))


def test_a_company_is_counted_once_and_only_where_the_source_covers_it() -> None:
    assert story_days.counted_names(["nvda", "GOOG", "GOOGL", "CBA.AX", "NVDA"]) == ["GOOGL", "NVDA"]


class _Database:
    """Takes every write, and keeps what it was asked to count."""

    def __init__(self, answer=16, refuses=None):
        self.answer, self.refuses, self.asked = answer, refuses, []

    def table(self, _name):
        return SimpleNamespace(upsert=lambda rows, **_: SimpleNamespace(execute=lambda: SimpleNamespace(data=rows)))

    def rpc(self, name, args):
        def execute():
            self.asked.append((name, args))
            if self.refuses:
                raise self.refuses
            return SimpleNamespace(data=self.answer)

        return SimpleNamespace(execute=execute)


class _Refused(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


@pytest.fixture
def read(monkeypatch):
    """Reads the news once for NVDA, which answers, and AMD, which `amd_answers` or not."""
    monkeypatch.delenv("ENABLE_NEWS_TAG_SNAPSHOT", raising=False)
    monkeypatch.setenv("ENABLE_COMPANY_STORY_DAYS", "true")

    def run(database, *, amd_answers=True, live=True):
        def fetch(symbol, days):
            assert days == story_days.DAYS_BACK
            if symbol == "AMD" and not amd_answers:
                raise RuntimeError("HTTP 429")
            return [NewsItem("NVDA", "NVDA raised to conviction buy on datacentre demand", "NVDA orders.", "Reuters", "reuters.com", "News", at("2026-12-22T15:00:00"))]

        monkeypatch.setattr(intelligence_main, "create_news_provider", lambda: SimpleNamespace(is_live=live, fetch_company_news=fetch))
        repo = SimpleNamespace(enabled=True, client=database, load_active_tickers=lambda: [Ticker(symbol="NVDA"), Ticker(symbol="AMD")])
        return intelligence_main.run_intelligence_worker(None, repo)

    return run


def test_each_read_counts_the_companies_that_answered(read) -> None:
    database = _Database()
    summary = read(database)
    assert (summary["status"], summary["story_days_counted"]) == ("success", 16)
    [(name, args)] = database.asked
    assert name == "count_company_story_days_once"
    assert args["names"] == ["AMD", "NVDA"] and args["counting_rule"] == story_days.COUNTING_RULE
    assert 6 <= (date.fromisoformat(args["last_day"]) - date.fromisoformat(args["first_day"])).days + 1 <= 8


def test_a_company_the_source_refused_is_not_counted_as_quiet(read) -> None:
    database = _Database()
    assert read(database, amd_answers=False)["status"] == "success"
    assert database.asked[0][1]["names"] == ["NVDA"]


@pytest.mark.parametrize("value", [None, "", "false", "1"])
def test_nothing_is_counted_until_the_switch_is_on(read, monkeypatch, value) -> None:
    if value is None:
        monkeypatch.delenv("ENABLE_COMPANY_STORY_DAYS")
    else:
        monkeypatch.setenv("ENABLE_COMPANY_STORY_DAYS", value)
    database = _Database()
    summary = read(database)
    assert summary["status"] == "success" and summary["news_items_persisted"] == 1
    assert database.asked == [] and "story_days_counted" not in summary


def _stories(symbol: str, count: int, oldest: str) -> list[NewsItem]:
    """`count` stories, the last of them published at `oldest` and the rest a day later."""
    later = at(oldest) + timedelta(days=1)
    return [NewsItem(symbol, f"{symbol} story {place}", "", "Reuters", "reuters.com", "News", at(oldest) if place == count - 1 else later) for place in range(count)]


def test_a_full_reply_is_counted_only_from_the_day_after_its_oldest_story() -> None:
    database = _Database(answer=3)
    stories = _stories("NVDA", 250, "2026-12-19T15:00:00") + _stories("AMD", 12, "2026-12-19T15:00:00")
    written = story_days.count_story_days(database, ["NVDA", "AMD", "MSFT"], at("2026-12-23T22:05:00"), at("2026-12-23T22:07:00"), stories)
    # A few stories, or none, is a whole answer: only the reply the source cut short starts later.
    assert [(args["names"], args["first_day"], args["last_day"]) for _, args in database.asked] == [
        (["AMD", "MSFT"], "2026-12-16", "2026-12-22"),
        (["NVDA"], "2026-12-20", "2026-12-22"),
    ]
    assert written == 6


def test_a_full_reply_with_no_whole_day_is_not_counted_and_a_story_with_no_time_does_not_stretch_it(caplog) -> None:
    database = _Database()
    undated = NewsItem("NVDA", "NVDA story", "", "Reuters", "reuters.com", "News", datetime.fromtimestamp(0, tz=timezone.utc))
    # 2am UTC on 23 Dec is still 22 Dec in New York, so the first whole day would be today.
    stories = [undated, *_stories("NVDA", 249, "2026-12-23T02:00:00")]
    assert story_days.count_story_days(database, ["NVDA"], at("2026-12-23T22:05:00"), at("2026-12-23T22:07:00"), stories) == 0
    assert database.asked == [] and "NVDA" in caplog.text


def test_before_the_migration_is_applied_the_news_is_still_a_success(read, caplog) -> None:
    summary = read(_Database(refuses=_Refused("PGRST202")))
    assert (summary["status"], summary["story_days_counted"]) == ("success", "waiting for migration 162")
    assert "migration 162" in caplog.text


@pytest.mark.parametrize("database", [_Database(refuses=_Refused("57014")), _Database(answer=None)])
def test_a_count_that_fails_is_said_and_the_stories_are_kept(read, database) -> None:
    summary = read(database)
    assert summary["status"] == "failed" and summary["news_items_persisted"] == 1
    assert "stories by day were not counted" in summary["error"]


def test_nothing_is_counted_from_sample_news_or_when_the_stories_were_not_all_saved(read, monkeypatch) -> None:
    sample = _Database()
    read(sample, live=False)
    assert sample.asked == []

    part = _Database()
    monkeypatch.setattr(part, "table", lambda name: SimpleNamespace(upsert=lambda rows, **_: SimpleNamespace(
        execute=lambda: (_ for _ in ()).throw(RuntimeError("57014")) if name == "ticker_news_map" else SimpleNamespace(data=rows))))
    assert read(part)["status"] == "failed"
    assert part.asked == []


def test_the_page_and_the_worker_go_back_the_same_days_and_the_call_names_what_the_migration_takes() -> None:
    page = ROOT / "src/lib/news/story-days.ts"
    if page.exists():  # the page is built in its own pull request
        assert int(re.search(r"DAYS_BACK = (\d+)", page.read_text())[1]) == story_days.DAYS_BACK
    assert getattr(news_provider, "FULL_REPLY", story_days.FULL_REPLY) == story_days.FULL_REPLY
    sql = (ROOT / "supabase/migrations/171_story_days_count_once.sql").read_text()
    takes = re.search(r"function public\.count_company_story_days_once\(([^)]*)\)", sql)[1]
    database = _Database()
    story_days.count_story_days(database, ["NVDA"], at("2026-12-23T22:05:00"), at("2026-12-23T22:07:00"))
    assert [part.split()[0] for part in takes.split(", ")] == list(database.asked[0][1])
