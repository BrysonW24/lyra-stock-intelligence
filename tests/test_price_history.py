"""Daily closes kept as they traded, for the test of the company ranking. Made-up companies and prices only."""
from __future__ import annotations

import json
from datetime import date, datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
import pytest

from workers.price_history import main as job
from workers.price_history.main import Answer
from workers.stock_scanner.ended_listings import CONTRACT
from workers.stock_scanner.same_company import AnotherCompany

NOW = datetime(2026, 12, 31, 23, 0, tzinfo=timezone.utc)  # Thu 31 Dec, 18:00 in New York: that session is over
US = job.finished_sessions("QQQ", NOW)
ASX = job.finished_sessions("STW.AX", NOW)


@pytest.fixture(autouse=True)
def nothing_ended(monkeypatch):
    monkeypatch.setattr(job, "ENDED", {})


class Database:
    """The three tables, honouring the filter, the order and the key the job asks for."""

    KEYS = {"price_closes": ("symbol", "day"), "share_events": ("symbol", "day", "kind"), "price_read_to": ("exchange",)}

    def __init__(self) -> None:
        self.rows: dict[str, dict[tuple, dict]] = {name: {} for name in self.KEYS}
        self.written: list[tuple[str, int]] = []

    def table(self, name):
        return Query(self, name)


class Query:
    def __init__(self, database, name):
        self.database, self.name, self.since, self.page, self.symbols = database, name, "", slice(None), None

    def select(self, *_a):
        return self

    order = limit = select

    def gte(self, _column, value):
        self.since = value
        return self

    def in_(self, _column, values):
        self.symbols = set(values)
        return self

    def range(self, start, end):
        self.page = slice(start, end + 1)
        return self

    def upsert(self, rows, on_conflict, returning):
        key = self.database.KEYS[self.name]
        assert on_conflict == ",".join(key)
        for row in rows:
            self.database.rows[self.name][tuple(row[part] for part in key)] = dict(row)
        self.database.written.append((self.name, len(rows)))
        return self

    def execute(self):
        found = [row for _key, row in sorted(self.database.rows[self.name].items()) if row.get("day", "") >= self.since and (self.symbols is None or row["symbol"] in self.symbols)]
        return SimpleNamespace(data=found[self.page])


def every_day(days=US, price=10.0, without=()):
    return Answer({day: price for day in days if day not in without})


def run(database, answers, scanned=("AAA", "BBB", "CCC"), now=NOW, **more):
    """The funds always answer, unless a test says otherwise."""
    given = {"QQQ": every_day(), "STW.AX": every_day(ASX), **answers}

    def read(symbol, since):
        answer = given.get(symbol)
        if isinstance(answer, Exception):
            raise answer
        return answer and Answer({day: close for day, close in answer.closes.items() if day >= since}, answer.splits, answer.dividends)

    return job.record(database, scanned, read=read, now=now, **more)


def state(database, symbol, day):
    row = database.rows["price_closes"].get((symbol, day))
    return row and (row["state"], row["close"])


def test_a_price_is_turned_back_to_what_it_was_before_a_split():
    # A 10-for-1 split on the 16th: Yahoo restates the days before it, and the dividend paid before it.
    frame = pd.DataFrame(
        {"Close": [10.0, 11.0, 12.0], "Volume": [5, 5, 5], "Dividends": [0.02, 0.0, 0.03], "Stock Splits": [0.0, 10.0, 0.0]},
        index=pd.to_datetime(["2026-12-15", "2026-12-16", "2026-12-17"]).tz_localize("America/New_York"),
    )
    answer = job.as_traded(frame)
    assert answer.closes == {"2026-12-15": 100.0, "2026-12-16": 11.0, "2026-12-17": 12.0}
    assert answer.splits == [("2026-12-16", 10.0)]
    assert answer.dividends == [("2026-12-15", 0.2), ("2026-12-17", 0.03)]


def test_a_day_nobody_traded_is_not_a_day_the_source_lost():
    frame = pd.DataFrame(
        {"Close": [10.0, 10.0, float("nan")], "Volume": [5, 0, 5], "Dividends": [0.0] * 3, "Stock Splits": [0.0] * 3},
        index=pd.to_datetime(["2026-12-15", "2026-12-16", "2026-12-17"]).tz_localize("America/New_York"),
    )
    assert job.as_traded(frame).closes == {"2026-12-15": 10.0, "2026-12-16": None}

    database = Database()
    halted, lost = US[3], US[4]
    run(database, {"AAA": Answer({day: None if day == halted else 10.0 for day in US if day != lost}), "BBB": every_day(), "CCC": every_day()})
    assert state(database, "AAA", halted) == ("not-traded", None)
    assert state(database, "AAA", lost) == ("missing", None)
    assert state(database, "AAA", US[5]) == ("closed", 10.0)


def test_every_close_and_both_funds_are_kept_and_the_day_reached_is_the_last_session():
    database = Database()
    counts = run(database, {name: every_day() for name in ("AAA", "BBB", "CCC")})
    assert len(database.rows["price_closes"]) == 4 * len(US) + len(ASX)
    assert "2026-12-25" not in US and US[0] == job.START and US[-1] == "2026-12-31"
    assert counts["read_to"] == {"US": US[-1], "ASX": ASX[-1]}
    assert database.written[-1][0] == "price_read_to"


def test_a_second_run_writes_nothing_and_a_filled_gap_is_written():
    database = Database()
    full = {name: every_day() for name in ("AAA", "BBB", "CCC")}
    run(database, {**full, "AAA": every_day(without=(US[4],))})
    database.written.clear()
    assert run(database, {**full, "AAA": every_day(without=(US[4],))})["events"] == 0
    assert database.written == []
    late = US[-7]
    database.rows["price_closes"][("BBB", late)] = {"symbol": "BBB", "day": late, "close": None, "state": "missing"}
    run(database, full)
    assert state(database, "BBB", late) == ("closed", 10.0)


def test_a_recent_close_is_corrected_and_an_older_one_stands():
    kept = {"close": 10.0, "state": "closed"}
    today = date(2026, 12, 31)
    row = lambda day, close: {"day": day, "close": close, "state": "closed" if close else "missing"}  # noqa: E731
    assert job.verdict(kept, row("2026-12-22", 11.0), today) == "write"
    assert job.verdict(kept, row("2026-12-21", 11.0), today) == "disagrees"
    assert job.verdict(kept, row("2026-12-20", 10.001), today) == "same"
    assert job.verdict(kept, row("2026-12-30", None), today) == "same"  # a gap never replaces a close


def test_a_night_the_source_is_down_marks_nothing_missing_and_the_day_reached_waits():
    database = Database()
    counts = run(database, {"QQQ": None, "STW.AX": None})
    assert database.rows["price_closes"] == {} and counts["read_to"] == {}

    # One name unread: its older days are missing, because the others traded. The last five are still in doubt.
    counts = run(database, {"AAA": ConnectionError("down"), "BBB": every_day(), "CCC": every_day()})
    assert state(database, "AAA", US[-6]) == ("missing", None)
    assert state(database, "AAA", US[-5]) is None
    assert counts["read_to"]["US"] == US[-6]


def test_a_company_the_run_never_got_to_is_not_called_missing_and_the_day_reached_waits():
    database = Database()
    answers = {name: every_day() for name in ("AAA", "BBB", "CCC", "ZZZ")}
    # The start, five names in good time, and the limit reached before the last.
    clock = iter([0, 0, 0, 0, 0, 0, job.TIME_LIMIT_SECONDS]).__next__
    counts = run(database, answers, tuple(answers), clock=clock)
    assert counts["not_asked"] == 1
    assert not [day for symbol, day in database.rows["price_closes"] if symbol == "ZZZ"]
    assert counts["read_to"] == {"ASX": ASX[-1]}
    counts = run(database, answers, tuple(answers))
    assert {state(database, "ZZZ", day) for day in US} == {("closed", 10.0)}
    assert counts["read_to"]["US"] == US[-1]


def test_a_company_whose_first_night_failed_gets_every_day_since_the_start_when_it_answers():
    database = Database()
    others = {"BBB": every_day(), "CCC": every_day()}
    run(database, {"AAA": ConnectionError("down"), **others})
    assert state(database, "AAA", US[0]) == ("missing", None)
    counts = run(database, {"AAA": every_day(), **others})
    assert [day for day in US if state(database, "AAA", day) != ("closed", 10.0)] == []
    assert counts["read_to"]["US"] == US[-1]


def test_a_company_added_later_whose_first_night_failed_gets_every_day_too():
    database = Database()
    others = {name: every_day() for name in ("AAA", "BBB", "CCC")}
    run(database, others)
    scanned = ("AAA", "BBB", "CCC", "NEWB")
    run(database, {"NEWB": None, **others}, scanned)
    run(database, {"NEWB": every_day(), **others}, scanned)
    assert [day for day in US if state(database, "NEWB", day) != ("closed", 10.0)] == []


def test_a_company_silent_for_weeks_fills_its_gap_and_its_old_closes_stand():
    later = datetime(2027, 2, 10, 23, 0, tzinfo=timezone.utc)
    days, asx = job.finished_sessions("QQQ", later), job.finished_sessions("STW.AX", later)
    funds = {"QQQ": every_day(days), "STW.AX": every_day(asx)}
    database = Database()
    run(database, {name: every_day() for name in ("AAA", "BBB", "CCC")})
    others = {**funds, "BBB": every_day(days), "CCC": every_day(days)}
    counts = run(database, {**others, "AAA": None}, now=later)
    # It does not hold the others back.
    assert counts["read_to"]["US"] == days[-6]
    run(database, {**others, "AAA": every_day(days, price=11.0)}, now=later)
    assert {state(database, "AAA", day) for day in US} == {("closed", 10.0)}
    assert {state(database, "AAA", day) for day in days if day > US[-1]} == {("closed", 11.0)}


def test_another_companys_prices_are_never_kept_under_the_old_letters():
    database = Database()
    counts = run(database, {"AAA": AnotherCompany("AAA"), "BBB": every_day(), "CCC": every_day()})
    assert counts["another_company"] == 1
    assert not [row for row in database.rows["price_closes"].values() if row["symbol"] == "AAA" and row["state"] == "closed"]


def test_a_bought_company_is_followed_to_the_day_before_and_does_not_hold_the_rest_back(monkeypatch):
    ended = US[-3]
    monkeypatch.setattr(job, "ENDED", {"OLDH": {"symbol": "OLDH", "ended": ended, "now": None}, "LONG": {"symbol": "LONG", "ended": "2026-02-01", "now": None}})
    database = Database()
    # Already switched off, so not in the scanned names. The letters still answer, for somebody else.
    counts = run(database, {"OLDH": Answer({day: 10.0 for day in US}, dividends=[(US[-1], 1.0)]), "AAA": every_day(), "BBB": every_day(), "CCC": every_day()})
    kept = [day for symbol, day in database.rows["price_closes"] if symbol == "OLDH"]
    assert max(kept) == US[-4] and counts["read_to"]["US"] == US[-1]
    assert not database.rows["share_events"]
    assert job.followed([], ["OLDH"], counts["read_to"]) == ["QQQ", "STW.AX"]


def test_a_bought_company_the_source_dropped_is_missing_and_not_newly_listed(monkeypatch):
    """1 January 2027: the source answered for a company bought on 28 December with nothing before that day. No row was kept, and the log said 0 missing."""
    ended = "2026-12-28"
    monkeypatch.setattr(job, "ENDED", {"OLDH": {"symbol": "OLDH", "ended": ended, "now": None}})
    owed = [day for day in US if day < ended]
    others = {name: every_day() for name in ("AAA", "BBB", "CCC")}
    database = Database()
    counts = run(database, {"OLDH": every_day([day for day in US if day >= ended]), **others})
    settled = owed[:-1]  # its last day is inside the five sessions a source may still fill
    assert owed[-1] == US[-job.SETTLES_AFTER_SESSIONS]
    assert counts["missing"] == len(settled)
    assert {state(database, "OLDH", day) for day in settled} == {("missing", None)}
    assert state(database, "OLDH", owed[-1]) is None and state(database, "OLDH", ended) is None


def test_a_bought_company_is_asked_for_until_every_day_it_owes_has_a_row(monkeypatch):
    """The day reached had already passed its ending, so it was never asked for again."""
    monkeypatch.setattr(job, "ENDED", {"OLDH": {"symbol": "OLDH", "ended": "2026-12-28", "now": None}})
    others = {name: every_day() for name in ("AAA", "BBB", "CCC")}
    database = Database()
    run(database, {"OLDH": every_day(), **others})
    for row in [key for key in database.rows["price_closes"] if key[0] == "OLDH"]:
        del database.rows["price_closes"][row]
    assert database.rows["price_read_to"][("US",)]["day"] == US[-1]

    later = datetime(2027, 1, 29, 23, 0, tzinfo=timezone.utc)  # the days read back no longer reach its ending
    now_open = {name: every_day(job.finished_sessions("QQQ", later)) for name in ("AAA", "BBB", "CCC", "QQQ")} | {"STW.AX": every_day(job.finished_sessions("STW.AX", later))}
    again = run(database, {"OLDH": every_day(), **now_open}, now=later)
    assert [day for symbol, day in database.rows["price_closes"] if symbol == "OLDH"] == [day for day in US if day < "2026-12-28"]
    assert again["followed"] == 6 and again["read_to"]["US"] == "2027-01-29"
    assert run(database, now_open, now=later)["followed"] == 5


def test_a_company_that_left_the_scan_is_still_followed():
    database = Database()
    run(database, {name: every_day() for name in ("AAA", "BBB", "CCC")})
    assert run(database, {name: every_day() for name in ("AAA", "BBB", "CCC")}, scanned=("AAA",))["followed"] == 5


def test_a_company_listed_later_owes_no_days_before_its_first():
    database = Database()
    counts = run(database, {"AAA": every_day(US[8:]), "BBB": every_day(), "CCC": every_day()})
    assert min(day for symbol, day in database.rows["price_closes"] if symbol == "AAA") == US[8]
    assert counts["read_to"]["US"] == US[-1]


def test_a_split_is_written_before_the_closes_and_only_once():
    database = Database()
    answers = {"AAA": Answer({day: 10.0 for day in US}, splits=[(US[-4], 10.0)], dividends=[(US[-2], 0.5)]), "BBB": every_day(), "CCC": every_day()}
    assert run(database, answers)["events"] == 2
    assert [name for name, _count in database.written][0] == "share_events"
    assert run(database, answers)["events"] == 0


def test_a_session_counts_only_once_it_is_over_and_a_calendar_that_ran_out_stops_the_job():
    assert job.finished_sessions("QQQ", datetime(2026, 12, 31, 20, 0, tzinfo=timezone.utc))[-1] == "2026-12-30"  # 15:00 in New York
    with pytest.raises(RuntimeError, match="calendar"):
        job.finished_sessions("STW.AX", datetime(2028, 3, 1, tzinfo=timezone.utc))


def test_the_funds_are_the_ones_the_database_and_the_calendars_know():
    assert {job.exchange(fund): fund for fund in job.INDEX_FUNDS.values()} == job.INDEX_FUNDS


def test_a_final_value_says_what_it_was_and_where_that_was_read():
    listings = json.loads(Path(CONTRACT).read_text(encoding="utf-8"))["listings"]
    finals = {row["symbol"]: row["final"] for row in listings if "final" in row}
    assert finals["VRNS"]["worth"] == 49.75
    for final in finals.values():
        assert final["worth"] >= 0 and final["currency"] and final["how"]
        assert final["source"]["name"] and final["source"]["url"].startswith("https://")
