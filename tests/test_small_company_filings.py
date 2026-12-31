"""The nightly list of what small companies filed: off until its switch, one row a company, and a failed read never saved as an empty list.

tests/fixtures/small-company-filings.json is the row this job writes and the row the page reads
(src/lib/sec/__tests__/company-filings.test.tsx), so the two cannot drift apart.
"""
import json
import urllib.error
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path

import pytest

from workers.company_facts.main import Reader
from workers.filing_summaries import small_companies as job

NOW = datetime(2026, 12, 26, 11, 50, tzinfo=timezone.utc)
SAVED = json.loads((Path(__file__).parent / "fixtures" / "small-company-filings.json").read_text(encoding="utf-8"))
LISTED = {"0": {"cik_str": 80420, "ticker": "POWL"}, "1": {"cik_str": 1, "ticker": "TWO"}, "2": {"cik_str": 2, "ticker": "TWO"}}
# In the order the SEC gives them, with a form Lyra does not list, one on the 30th day back and one a day older.
FILED = [
    ("424B5", "2026-12-22", "0000080420-26-000005", "sale.htm", ""),
    ("8-K", "2026-12-21", "0000080420-26-000004", "news.htm", "3.02,9.01"),
    ("S-3", "2026-11-27", "0000080420-26-000003", "s3.htm", ""),
    ("10-Q", "2026-11-26", "0000080420-26-000002", "quarter.htm", ""),
]


def answer(filed=FILED, cik="0000080420", tickers=("POWL",)):
    columns = zip(*filed) if filed else [[]] * 5
    names = ("form", "filingDate", "accessionNumber", "primaryDocument", "items")
    return {"cik": cik, "tickers": list(tickers), "filings": {"recent": {name: list(column) for name, column in zip(names, columns)}}}


class Sec:
    """Stands in for the SEC. Each company's reply is a body, or an HTTP status to fail with."""

    def __init__(self, replies, listing=LISTED):
        self.replies, self.listing, self.asked = replies, listing, []

    def __call__(self, request, timeout):
        self.asked.append(request.full_url)
        reply = self.listing if request.full_url.endswith("company_tickers.json") else self.replies[request.full_url[-15:-5]]
        if isinstance(reply, int):
            raise urllib.error.HTTPError(request.full_url, reply, "", None, None)
        return BytesIO(reply if isinstance(reply, bytes) else json.dumps(reply).encode())


def read(companies, sec):
    return job.read_all(companies, Reader(opener=sec, sleep=lambda _seconds: None), NOW)


def test_the_row_saved_is_the_one_the_page_reads():
    rows, counts, stopped = read({"POWL": "Powell Industries"}, Sec({"0000080420": answer()}))
    assert rows == [SAVED]
    assert (counts["listed"], counts["filings"], stopped) == (1, 2, None)


def test_a_company_keeps_one_row_however_often_it_is_read():
    first, second = (read({"POWL": "Powell Industries"}, Sec({"0000080420": answer(filed)}))[0][0] for filed in (FILED, []))
    assert first["id"] == second["id"] and first["checksum"] == second["checksum"]
    assert second["payload"]["state"] == "listed" and second["payload"]["filings"] == []


@pytest.mark.parametrize("reply", [500, b"not json", {"cik": "80420", "tickers": ["POWL"]}, {"cik": "80420", "filings": {"recent": {}}}, []])
def test_a_failed_read_saves_nothing(reply):
    rows, counts, stopped = read({"POWL": "Powell Industries"}, Sec({"0000080420": reply}))
    assert rows == [] and counts["failed"] == 1 and stopped is None


@pytest.mark.parametrize("reply", [answer(cik="7"), answer(tickers=["OTHER"])])
def test_a_company_is_never_guessed(reply):
    rows, _counts, _stopped = read({"TWO": "Two", "NONE": "None", "POWL": "Powell Industries"}, Sec({"0000080420": reply}))
    assert {row["symbol"]: row["payload"]["state"] for row in rows} == {"TWO": "unclear", "NONE": "not-listed", "POWL": "unclear"}
    assert all(row["payload"]["filings"] == [] for row in rows)


@pytest.mark.parametrize("status", [403, 429])
def test_a_refusal_ends_the_run_and_keeps_what_was_read(status):
    listing = {str(n): {"cik_str": n, "ticker": ticker} for n, ticker in ((80420, "POWL"), (5, "FIVE"), (6, "SIX"))}
    sec = Sec({"0000080420": answer(), "0000000005": status, "0000000006": answer()}, listing)
    rows, _counts, stopped = read({"POWL": "Powell Industries", "FIVE": "Five", "SIX": "Six"}, sec)
    assert rows == [SAVED] and stopped == f"SEC: HTTP {status}"
    assert len(sec.asked) == 3


@pytest.mark.parametrize("listing", [500, {}])
def test_no_company_numbers_saves_nothing_and_says_so(listing):
    rows, _counts, stopped = read({"POWL": "Powell Industries"}, Sec({}, listing))
    assert rows == [] and stopped == "SEC gave no company numbers"


def test_the_list_is_every_company_with_a_page():
    companies = job.small_companies()
    assert {"POWL", "LUNR", "QUBT"} <= companies.keys() and "MSFT" not in companies


class Repo:
    enabled = True

    def __init__(self):
        self.client, self.saved, self.finished = self, [], []

    def create_run(self, name, timeframe):
        return "run"

    def finish_run(self, run_id, **what):
        self.finished.append(what)

    def table(self, name):
        assert name == "small_cap_source_events"
        return self

    def upsert(self, rows, on_conflict):
        assert on_conflict == "id"
        self.saved += rows
        return self

    def execute(self):
        return self


def started(monkeypatch, sec):
    repo = Repo()
    monkeypatch.setattr(job, "load_settings", lambda: None)
    monkeypatch.setattr(job, "SupabaseRepository", lambda _settings: repo)
    monkeypatch.setattr(job, "Reader", lambda: Reader(opener=sec, sleep=lambda _seconds: None))
    monkeypatch.setattr(job, "small_companies", lambda: {"POWL": "Powell Industries"})
    return repo


@pytest.mark.parametrize("value", [None, "", "false", "1", "on"])
def test_off_until_the_switch_says_true(monkeypatch, value):
    monkeypatch.delenv("ENABLE_SMALL_FILINGS", raising=False)
    if value is not None:
        monkeypatch.setenv("ENABLE_SMALL_FILINGS", value)
    sec = Sec({"0000080420": answer()})
    repo = started(monkeypatch, sec)
    job.main()
    assert (sec.asked, repo.saved, repo.finished) == ([], [], [])


def test_on_it_saves_and_records_the_run(monkeypatch):
    monkeypatch.setenv("ENABLE_SMALL_FILINGS", "true")
    repo = started(monkeypatch, Sec({"0000080420": answer()}))
    job.main()
    assert len(repo.saved) == 1 and [run["status"] for run in repo.finished] == ["success"]


def test_a_night_the_sec_did_not_answer_is_recorded_as_failed(monkeypatch):
    monkeypatch.setenv("ENABLE_SMALL_FILINGS", "true")
    repo = started(monkeypatch, Sec({"0000080420": 500}))
    with pytest.raises(SystemExit):
        job.main()
    assert repo.saved == [] and [run["status"] for run in repo.finished] == ["failed"]
