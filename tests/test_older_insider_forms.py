"""The one-time read of older insider forms: it adds rows and changes none, carries on after a stop, and names no company."""
import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from tests.test_insider_buys import form, trade
from tests.test_saved_insider_trades import CIK, DOCUMENTS, FIXTURE, NAME, ROW, SEC
from workers.insider_buys import older_forms as job
from workers.insider_buys.saved_trades import SavedTrades

NOW = datetime(2026, 12, 26, 22, 20, tzinfo=timezone.utc)
NAMES = ("AAA", "BBB", "CCC", "DDD", "EEE")


class Client:
    """The saved rows by id. It takes new ones only, as the database does for a write that says to leave the ones there."""

    def __init__(self, *rows):
        self.rows, self.writes = {row["id"]: row for row in rows}, 0

    def table(self, _name):
        client, asked = self, SimpleNamespace(add=None, only=())

        class Query:
            def select(self, *_columns):
                return self

            def in_(self, _column, values):
                asked.only = values
                return self

            def upsert(self, row, *, on_conflict, ignore_duplicates):
                assert on_conflict == "id" and ignore_duplicates is True
                asked.add = row
                return self

            def execute(self):
                if asked.add:
                    client.writes += 1
                    client.rows.setdefault(asked.add["id"], asked.add)
                return SimpleNamespace(data=[{**row, **row["payload"]} for row in client.rows.values() if row["checksum"] in asked.only])

        return Query()

    def companies(self):
        return sorted(row["symbol"] for row in self.rows.values())


class Sec:
    """SEC, for made-up companies that each filed two forms. `silent`: the companies, or the forms, it does not send."""

    def __init__(self, names=NAMES, silent=()):
        self.numbers, self.silent, self.asked = {name: 100 + i for i, name in enumerate(names)}, set(silent), []

    def companies(self, heard):
        heard({str(i): {"cik_str": cik, "ticker": name} for i, (name, cik) in enumerate(self.numbers.items())})

    def ask(self, cik):
        name = next(name for name, number in self.numbers.items() if number == cik)
        self.asked.append(name)
        if name in self.silent:
            return None
        recent = {"form": ["4", "4"], "filingDate": ["2026-12-20", "2026-10-20"], "accessionNumber": [f"{cik}-2", f"{cik}-1"], "primaryDocument": ["new.xml", "old.xml"]}
        return {"cik": cik, "tickers": [name], "filings": {"recent": recent}}

    def fetch(self, url):
        self.asked.append(url)
        return None if any(part in url for part in self.silent) else form(trade())


def run(client, sec, *, save=True, names=NAMES, **how):
    return job.read_older(client, list(names), save=save, companies=sec.companies, ask=sec.ask, fetch=sec.fetch, now=lambda: NOW, sleep=how.pop("sleep", lambda _: None), **how)


def test_the_row_it_adds_is_the_one_the_morning_job_saves():
    client = Client()
    documents = {url.split("/")[-1]: text for url, text in DOCUMENTS.items()}
    # Every form is read here, so the morning job's row for a company with none missing is the one to compare with.
    said, left = job.read_older(
        client, [NAME], save=True, companies=lambda heard: heard({"0": {"cik_str": CIK, "ticker": NAME}}), ask=lambda _cik: SEC,
        fetch=lambda url: documents.get(url.split("/")[-1]) or "not a form", now=lambda: NOW, sleep=lambda _: None,
    )
    assert list(client.rows.values()) == [ROW]
    assert left == 0 and said.startswith("Older insider forms: 1 rows added")


def test_a_second_run_asks_sec_about_no_company_and_changes_no_row():
    client = Client()
    assert run(client, Sec())[1] == 0
    before, again = json.dumps(client.rows), Sec()
    said, left = run(client, again)
    assert again.asked == [] and json.dumps(client.rows) == before and left == 0
    assert "5 companies had a row and were left as they are" in said


def test_a_row_the_morning_job_saved_is_never_replaced():
    theirs = SavedTrades(Client()).row("AAA", "listed", "2026-12-26T22:10:00+00:00", 100, {"window": 2, "filings": []})
    client = Client(theirs)
    run(client, Sec())
    assert client.rows[theirs["id"]] == theirs and client.companies() == list(NAMES)
    # And the same when it is saved while this is running.
    client, sec = Client(), Sec()
    ask = sec.ask
    sec.ask = lambda cik: (client.rows.setdefault(theirs["id"], theirs), ask(cik))[1]
    run(client, sec)
    assert client.rows[theirs["id"]] == theirs


def test_a_run_that_stopped_carries_on_where_it_stopped():
    client, ticks = Client(), iter([0, 0, 1, job.TIME_LIMIT_SECONDS])
    said, left = run(client, Sec(), clock=lambda: next(ticks))
    assert client.companies() == ["AAA", "BBB"] and left == 3 and "3 left for another run" in said
    rest = Sec()
    assert run(client, rest)[1] == 0
    assert client.companies() == list(NAMES) and not {"AAA", "BBB"} & set(rest.asked)


@pytest.mark.parametrize("silent", ["CCC", "/102/"])
def test_a_company_sec_did_not_send_all_of_is_left_for_the_next_run_and_not_half_saved(silent):
    client = Client()
    said, left = run(client, Sec(silent=[silent]))
    assert client.companies() == ["AAA", "BBB", "DDD", "EEE"] and left == 1
    assert run(client, Sec())[1] == 0 and "CCC" in client.companies()


def test_three_silent_companies_in_a_row_end_the_run():
    sec = Sec(silent=NAMES)
    assert run(Client(), sec)[1] == 5
    assert sec.asked == ["AAA", "BBB", "CCC"]


def test_a_count_writes_nothing_and_says_what_a_save_would_add():
    client = Client()
    said, left = run(client, Sec(), save=False)
    assert client.writes == 0 and client.rows == {} and left == 0
    assert "5 rows would be added, nothing was written, 10 forms, 0.00 MB" in said


def test_every_request_waits_its_turn():
    waited, sec = [], Sec()
    run(Client(), sec, sleep=waited.append)
    assert len(waited) == len(sec.asked) == 15 and min(waited) >= 1


def test_only_companies_sec_is_clear_about_are_read_and_the_log_names_none():
    sec = Sec()
    sec.companies = lambda heard: heard({"0": {"cik_str": 100, "ticker": "AAA"}, "1": {"cik_str": 101, "ticker": "BBB"}, "2": {"cik_str": 900, "ticker": "BBB"}})
    client = Client()
    said, left = run(client, sec, names=("AAA", "BBB", "FUND", "BHP.AX"))
    assert client.companies() == ["AAA"] and left == 0 and "2 are not clearly one company at SEC" in said
    assert not any(name in said for name in ("AAA", "BBB", "FUND", "BHP"))


def test_nothing_is_asked_when_the_saved_rows_could_not_be_read():
    class Down(Client):
        def table(self, _name):
            raise RuntimeError("the database did not answer")

    sec = Sec()
    with pytest.raises(RuntimeError, match="were not read first"):
        run(Down(), sec)
    assert sec.asked == []


@pytest.mark.parametrize("left, code", [(0, None), (2, 1)])
def test_a_run_with_companies_left_is_red(monkeypatch, capsys, left, code):
    repo = SimpleNamespace(enabled=True, client=None, load_active_tickers=lambda: [SimpleNamespace(symbol="AAA")])
    monkeypatch.setattr(job, "SupabaseRepository", lambda _settings: repo)
    monkeypatch.setattr(job, "load_settings", lambda: None)
    monkeypatch.setattr(job, "read_older", lambda _client, _symbols, save: (f"read, save={save}", left))
    monkeypatch.setenv("SAVE_OLDER_FORMS", "false")
    if code:
        with pytest.raises(SystemExit) as stopped:
            job.main()
        assert stopped.value.code == code
    else:
        job.main()
    said = capsys.readouterr().out
    assert "save=False" in said and ("Run it again" in said) == bool(left)
