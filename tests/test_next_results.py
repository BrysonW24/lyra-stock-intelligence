"""Next results: the day at the share's own exchange, an estimate kept as one, and one row a company written over."""
from datetime import date, datetime, timezone
from types import SimpleNamespace

import pytest

from workers.dividends import next_results
from workers.dividends.main import both
from workers.dividends.next_results import next_day, record

NOW = datetime(2026, 12, 27, 7, 0, tzinfo=timezone.utc)
NEW_YORK = "America/New_York"


def stamp(year, month, day, hour):
    """A time in UTC, as Yahoo's seconds."""
    return int(datetime(year, month, day, hour, tzinfo=timezone.utc).timestamp())


def info(**over):
    # 4pm on 24 February in New York, which is 8am on the 25th in Sydney.
    at = stamp(2027, 2, 24, 21)
    return {"longName": "Made Up Chips Inc.", "exchangeTimezoneName": NEW_YORK, "earningsTimestampStart": at, "earningsTimestampEnd": at, "isEarningsDateEstimate": False, **over}


class _Client:
    def __init__(self): self.writes = []
    def table(self, name):
        assert name == "next_results"
        return self
    def upsert(self, rows, on_conflict=None):
        self.writes.append((rows, on_conflict)); return self
    def execute(self): return self


def test_the_day_is_the_one_in_new_york_wherever_the_job_runs():
    assert next_day(info(), NOW) == (date(2027, 2, 24), False)


@pytest.mark.parametrize("over", [
    {"isEarningsDateEstimate": True},
    {"isEarningsDateEstimate": None},
    {"earningsTimestampEnd": stamp(2027, 3, 1, 21)},
])
def test_a_day_not_plainly_settled_is_an_estimate(over):
    assert next_day(info(**over), NOW) == (date(2027, 2, 24), True)


def test_no_day_is_named_for_results_already_out_or_a_fund():
    assert next_day(info(earningsTimestampStart=stamp(2026, 11, 17, 21)), NOW) is None
    assert next_day({"longName": "A Fund", "exchangeTimezoneName": NEW_YORK}, NOW) is None
    # On the day itself it is still ahead: 9pm in New York is the next day in UTC.
    assert next_day(info(), datetime(2027, 2, 25, 2, 0, tzinfo=timezone.utc)) == (date(2027, 2, 24), False)


def test_one_row_a_company_with_its_source_and_none_for_a_failed_or_another_company():
    answers = {"AAA": info(longName="Aaa Corp"), "NONE": info(longName="None Corp", earningsTimestampStart=None), "GONE": info(longName="Entirely Different Holdings")}

    def fetch(symbol):
        if symbol == "BAD":
            raise RuntimeError("provider said no")
        return answers[symbol]

    client = _Client()
    result = record(client, {"AAA": "Aaa Corp", "BAD": "Bad Corp", "NONE": "None Corp", "GONE": "Gone Mining"}, fetch=fetch, now=NOW)
    assert result == (2, 1, ["BAD"], 1)
    [(rows, on_conflict)] = client.writes
    assert on_conflict == "symbol"
    assert rows[0] == {"symbol": "AAA", "results_date": "2027-02-24", "is_estimate": False, "source_name": "Yahoo Finance", "source_url": "https://finance.yahoo.com/quote/AAA/", "read_at": NOW.isoformat()}
    # A day that is no longer named is written over, not left up.
    assert (rows[1]["symbol"], rows[1]["results_date"], rows[1]["is_estimate"]) == ("NONE", None, True)


def test_nothing_is_written_when_every_read_fails():
    def fetch(symbol):
        raise RuntimeError("down")

    client = _Client()
    assert record(client, {"AAA": "Aaa Corp"}, fetch=fetch, now=NOW) == (0, 0, ["AAA"], 0)
    assert client.writes == []


@pytest.mark.parametrize("empty", [{}, {"longName": "Bbb Corp"}, {"longName": "Bbb Corp", "exchangeTimezoneName": ""}])
def test_an_answer_with_no_quote_is_a_failed_read_so_the_kept_day_stays(empty):
    client = _Client()
    answers = {"AAA": info(longName="Aaa Corp"), "BBB": empty}
    assert record(client, {"AAA": "Aaa Corp", "BBB": "Bbb Corp"}, fetch=answers.__getitem__, now=NOW) == (1, 1, ["BBB"], 0)
    [(rows, _)] = client.writes
    # No row for BBB at all: a row with no day would write over the day it has.
    assert [row["symbol"] for row in rows] == ["AAA"]


def test_no_day_for_any_company_writes_nothing():
    client = _Client()
    answers = {"AAA": info(longName="Aaa Corp", earningsTimestampStart=None), "BBB": info(longName="Bbb Corp", earningsTimestampStart=None)}
    assert record(client, {"AAA": "Aaa Corp", "BBB": "Bbb Corp"}, fetch=answers.__getitem__, now=NOW) == (0, 0, [], 0)
    assert client.writes == []


class _Repo:
    enabled = True

    def __init__(self, symbols): self.symbols, self.client, self.finished = symbols, _Client(), []
    def load_active_tickers(self): return [SimpleNamespace(symbol=symbol, company_name="") for symbol in self.symbols]
    def create_run(self, name, timeframe): return name
    def finish_run(self, run_id, **said): self.finished.append((run_id, said))


def run(monkeypatch, symbols, *, missing=False, fetch=lambda symbol: info()):
    repo, asked = _Repo(symbols), []

    def read(symbol):
        asked.append(symbol)
        return fetch(symbol)

    monkeypatch.setattr(next_results, "load_settings", lambda: None)
    monkeypatch.setattr(next_results, "SupabaseRepository", lambda settings: repo)
    monkeypatch.setattr(next_results, "table_missing", lambda client: missing)
    monkeypatch.setattr(next_results, "record", lambda client, companies: record(client, companies, fetch=read, now=NOW))
    return repo, asked


def test_only_us_companies_are_asked_for(monkeypatch):
    repo, asked = run(monkeypatch, ["NVDA", "BHP.AX"])
    next_results.main()
    assert asked == ["NVDA"]
    assert repo.finished[0][1]["status"] == "success"


def test_nothing_is_asked_before_the_table_is_there(monkeypatch):
    repo, asked = run(monkeypatch, ["NVDA"], missing=True)
    next_results.main()
    assert (asked, repo.finished) == ([], [])


def test_the_provider_being_down_fails_the_run(monkeypatch):
    def down(symbol):
        raise RuntimeError("down")

    repo, _ = run(monkeypatch, ["NVDA", "AMD"], fetch=down)
    with pytest.raises(SystemExit):
        next_results.main()
    assert repo.finished[0][1]["status"] == "failed"


def test_no_day_for_any_company_fails_the_run(monkeypatch):
    # A field Yahoo has renamed reads as "no day" for every name. Each answer is a good one, so no read failed.
    repo, _ = run(monkeypatch, ["NVDA", "AMD"], fetch=lambda symbol: info(earningsTimestampStart=None))
    with pytest.raises(SystemExit):
        next_results.main()
    assert repo.client.writes == []
    assert (repo.finished[0][1]["status"], repo.finished[0][1]["payload"]["failed"]) == ("failed", [])


def test_an_empty_answer_for_every_company_fails_the_run_and_writes_nothing(monkeypatch):
    repo, _ = run(monkeypatch, ["NVDA", "AMD"], fetch=lambda symbol: {})
    with pytest.raises(SystemExit):
        next_results.main()
    assert repo.client.writes == []
    assert (repo.finished[0][1]["status"], repo.finished[0][1]["payload"]["failed"]) == ("failed", ["NVDA", "AMD"])


@pytest.mark.parametrize("fault", [SystemExit(1), RuntimeError("no table")])
def test_a_failed_job_does_not_stop_the_next_and_still_fails_the_step(fault):
    ran = []

    def first():
        ran.append("first")
        raise fault

    with pytest.raises(SystemExit) as stopped:
        both((first, lambda: ran.append("second")))
    assert (stopped.value.code, ran) == (1, ["first", "second"])
    both((lambda: None, lambda: None))
