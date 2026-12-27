"""The filing lists saved for the pages: off until the switch, from reads the two jobs make anyway, and never a list that was not read.

tests/fixtures/saved-filing-lists.json is SEC's list and the row this saves from it; the app's own test reads the same row
(src/lib/sec/__tests__/saved-filings.test.tsx), so the two cannot drift apart.
"""
import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from workers.filing_summaries import filing_summary as summaries
from workers.filing_summaries import saved_lists as job
from workers.insider_buys import main as insiders

NOW = datetime(2026, 12, 26, 11, 50, tzinfo=timezone.utc)
FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "saved-filing-lists.json").read_text(encoding="utf-8"))
SEC, ROW = FIXTURE["sec"], FIXTURE["row"]
NAME, CIK = ROW["symbol"], ROW["payload"]["cik"]
OTHERS = [symbol for symbol in summaries.scanned_symbols() if symbol != NAME]
LISTING = {"0": {"cik_str": CIK, "ticker": NAME}}


class Client:
    """Keeps what is written, by table and id. `refuse` names a table that answers every write with an error."""

    def __init__(self, refuse=None):
        self.saved, self.writes, self.refuse = {}, [], refuse

    def table(self, name):
        client = self

        class Table:
            def upsert(self, rows, on_conflict):
                self.rows, self.key = rows if isinstance(rows, list) else [rows], on_conflict
                return self

            def select(self, _columns):
                return self

            def in_(self, column, values):
                there = [row for (table, _), row in client.saved.items() if table == name and row[column] in values]
                return SimpleNamespace(execute=lambda: SimpleNamespace(data=[{"checksum": row["checksum"], "readAt": row["payload"]["readAt"]} for row in there]))

            def execute(self):
                if name == client.refuse:
                    raise RuntimeError("the database said no")
                client.writes.append(name)
                for row in self.rows:
                    client.saved[(name, row[self.key])] = row
                return SimpleNamespace(data=[])

        return Table()

    def lists(self):
        return [row for (table, _), row in self.saved.items() if table == job.TABLE]


def saver(client=None, listing=LISTING):
    lists = job.SavedLists(client or Client())
    lists.companies(listing)
    return lists


def with_filings(**changes):
    """SEC's list with one column's value changed at a position: with_filings(filingDate=(3, ""))."""
    copy = json.loads(json.dumps(SEC))
    for column, (at, value) in changes.items():
        copy["filings"]["recent"][column][at] = value
    return copy


def test_the_row_saved_is_the_one_the_app_reads():
    client = Client()
    lists = saver(client)
    lists.heard(NAME, SEC, NOW)
    lists.write()
    assert client.lists() == [ROW]


def test_the_two_jobs_write_over_one_row_for_a_company():
    client = Client()
    for answer in (SEC, with_filings(form=(3, "4"))):
        lists = saver(client)
        lists.heard(NAME, answer, NOW)
        lists.write()
    [row] = client.lists()
    assert len(row["payload"]["recent"]["form"]) == len(ROW["payload"]["recent"]["form"]) - 1


@pytest.mark.parametrize("answer", [None, [], {}, {"cik": CIK}, {"cik": CIK, "filings": {"recent": {}}}, {"cik": "none", "filings": {"recent": {"form": []}}}, {"cik": CIK, "tickers": [NAME], "filings": {"recent": {column: [] for column in SEC["filings"]["recent"]}}}])
def test_a_list_that_was_not_read_is_never_saved_as_an_empty_one(answer):
    client = Client()
    lists = saver(client)
    lists.heard(NAME, answer, NOW)
    said = lists.write()
    assert client.writes == [] and said.startswith("::warning::") and f"last good list kept: {NAME}" in said


def test_a_company_is_never_guessed():
    shared, missing, moved, renamed = OTHERS[:4]
    listing = {str(n): {"cik_str": cik, "ticker": ticker} for n, (cik, ticker) in enumerate([(1, shared), (2, shared), (3, moved), (CIK, renamed)])}
    client = Client()
    lists = saver(client, listing)
    for symbol, answer in ((shared, SEC), (missing, None), (moved, SEC), (renamed, SEC)):
        lists.heard(symbol, answer, NOW)
    lists.write()
    assert {row["symbol"]: row["payload"]["state"] for row in client.lists()} == {shared: "unclear", missing: "not-listed", moved: "unclear", renamed: "unclear"}
    assert all(set(row["payload"]) == {"state", "readAt"} for row in client.lists())


def test_nothing_is_said_of_any_company_without_secs_list_of_numbers():
    lists = saver(listing={})
    lists.heard(NAME, SEC, NOW)
    assert lists.rows == {} and lists.unread == set()


def test_only_the_companies_the_filing_pages_cover_are_saved():
    lists = saver(listing={"0": {"cik_str": CIK, "ticker": "NOTSCANNED"}})
    lists.heard("NOTSCANNED", {**SEC, "tickers": ["NOTSCANNED"]}, NOW)
    assert lists.rows == {}


def test_a_report_with_no_readable_day_is_kept_as_a_hole():
    at = SEC["filings"]["recent"]["form"].index("10-K")
    reports = job.cut(with_filings(filingDate=(at, "")), NOW.date())["reports"]
    assert ("10-K", "") in list(zip(reports["form"], reports["filingDate"]))


def test_a_line_with_a_blank_column_is_kept_for_the_app_to_see():
    at = SEC["filings"]["recent"]["form"].index("10-K")
    for column in ("accessionNumber", "primaryDocument", "acceptanceDateTime", "reportDate"):
        for blank in ("", None):
            reports = job.cut(with_filings(**{column: (at, blank)}), NOW.date())["reports"]
            assert reports["form"].count("10-K") == 1 and reports[column][reports["form"].index("10-K")] == ""


def test_the_reports_go_back_further_than_the_app_looks():
    looks_back = int(re.search(r"INDEX_DAYS = ([\d_]+)", Path("src/lib/sec/filing-index.ts").read_text(encoding="utf-8"))[1].replace("_", ""))
    at = SEC["filings"]["recent"]["form"].index("10-K")
    day = lambda back: (NOW.date() - timedelta(days=back)).isoformat()  # noqa: E731
    kept = lambda back: job.cut(with_filings(filingDate=(at, day(back))), NOW.date())["reports"]["filingDate"]  # noqa: E731
    assert day(looks_back + 9) in kept(looks_back + 9) and day(job.REPORT_DAYS + 1) not in kept(job.REPORT_DAYS + 1)


def test_an_older_read_never_replaces_a_newer_one():
    client = Client()
    for now, answer in ((NOW, SEC), (NOW - timedelta(minutes=5), with_filings(form=(3, "4")))):
        lists = saver(client)
        lists.heard(NAME, answer, now)
        said = lists.write()
    assert client.lists() == [ROW] and client.writes == [job.TABLE]
    assert "1 of them left as they were" in said


def test_older_files_at_the_sec_are_told_apart_from_a_whole_list():
    more = {**SEC, "filings": {**SEC["filings"], "files": [{"name": "older.json"}]}}
    silent = {**SEC, "filings": {"recent": SEC["filings"]["recent"]}}
    assert [job.cut(answer, NOW.date())["whole"] for answer in (SEC, more, silent)] == [True, False, False]


def test_a_list_far_larger_than_the_pages_show_is_not_saved():
    recent = {name: values * 40 for name, values in SEC["filings"]["recent"].items()}
    lists = saver()
    lists.heard(NAME, {**SEC, "filings": {"recent": recent, "files": []}}, NOW)
    said = lists.write()
    assert lists.rows == {} and f"FAILED, over 15 KB, last good list kept: {NAME}" in said


def test_a_database_that_refuses_is_said_out_loud_and_never_raised():
    lists = saver(Client(refuse=job.TABLE))
    lists.heard(NAME, SEC, NOW)
    said = lists.write()
    assert said.startswith("::warning::") and "last good ones are kept" in said


def test_a_night_that_saves_most_of_them_is_not_a_warning():
    names = summaries.scanned_symbols()
    lists = saver(listing={str(n): {"cik_str": n + 1, "ticker": name} for n, name in enumerate(names)})
    for n, name in enumerate(names):
        lists.heard(name, {**SEC, "cik": n + 1, "tickers": [name]}, NOW)
    said = lists.write()
    assert said.startswith(f"Filing lists for the pages: {len(names)} of {len(names)} saved ({len(names)} with a list")


class Summaries(Client):
    """The filing summaries' own table: nothing is stored yet."""

    def table(self, name):
        if name != summaries.TABLE:
            return super().table(name)
        empty = SimpleNamespace(execute=lambda: SimpleNamespace(data=[]))
        empty.select = empty.gte = empty.limit = lambda *_: empty
        return empty


def night(lists_on):
    client, asked = Summaries(), []

    def get(url):
        asked.append(url)
        if url == summaries.SEC_TICKERS:
            return json.dumps(LISTING).encode()
        return json.dumps(SEC).encode() if "/submissions/" in url else b""

    lists = job.SavedLists(client) if lists_on else None
    counts = summaries.run(client, [], get=get, ask=lambda *_a, **_k: None, now=NOW, symbols=[NAME, OTHERS[0]], lists=lists)
    return client, asked, counts


def test_the_evening_job_saves_the_lists_and_asks_sec_for_nothing_more(capsys):
    off, asked_off, counts_off = night(False)
    assert off.lists() == [] and "Filing lists" not in capsys.readouterr().out
    on, asked_on, counts_on = night(True)
    assert asked_on == asked_off and counts_on == counts_off
    assert {row["symbol"]: row["payload"]["state"] for row in on.lists()} == {NAME: "listed", OTHERS[0]: "not-listed"}
    assert on.saved[(job.TABLE, ROW["id"])] == ROW
    assert "Filing lists for the pages: 2 of" in capsys.readouterr().out


@pytest.mark.parametrize("on", [False, True])
def test_the_morning_job_saves_the_lists_from_the_reads_it_makes_anyway(monkeypatch, capsys, on):
    client = Client()
    query = SimpleNamespace(execute=lambda: SimpleNamespace(data=[]))
    query.select = query.limit = query.eq = query.order = query.in_ = lambda *_a, **_k: query
    write = client.table
    client.table = lambda name: SimpleNamespace(upsert=write(name).upsert, select=query.select)
    finished, asked = [], []
    repo = SimpleNamespace(
        enabled=True, client=client, create_run=lambda *_: "run", finish_run=lambda _run, **what: finished.append(what["status"]),
        load_active_tickers=lambda: [SimpleNamespace(symbol=NAME), SimpleNamespace(symbol="BHP.AX")],
    )

    def numbers(heard=None):
        if heard:
            heard(LISTING)
        return {NAME: CIK}

    def submissions(cik):
        asked.append(cik)
        return SEC

    monkeypatch.setenv(job_switch, "true" if on else "")
    monkeypatch.delenv("INSIDER_BUYS_LOOKBACK_DAYS", raising=False)
    for name, value in (("load_settings", lambda: None), ("SupabaseRepository", lambda _settings: repo), ("cik_by_symbol", numbers), ("fetch_submissions", submissions), ("fetch_text", lambda _url: ""), ("SPACING_SECONDS", 0)):
        monkeypatch.setattr(insiders, name, value)
    insiders.main()
    assert finished == ["success"] and asked == [CIK]
    assert [row["symbol"] for row in client.lists()] == ([NAME] if on else [])
    assert ("Filing lists for the pages" in capsys.readouterr().out) is on


job_switch = "ENABLE_SAVED_FILING_LISTS"


@pytest.mark.parametrize("value, on", [(None, False), ("", False), ("false", False), ("1", False), ("true", True), (" TRUE ", True)])
def test_the_switch(monkeypatch, value, on):
    monkeypatch.delenv(job_switch, raising=False)
    if value is not None:
        monkeypatch.setenv(job_switch, value)
    assert job.switched_on() is on
