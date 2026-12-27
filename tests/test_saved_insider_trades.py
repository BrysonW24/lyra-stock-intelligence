"""The insider trades saved for the stock page: off until the switch, from documents the job reads anyway, and never "no trades" for a form that was not read.

tests/fixtures/saved-insider-trades.json is a made-up company's forms and the row this saves from them; the app's own test
reads the same row (src/lib/sec/__tests__/saved-trades.test.tsx), so the two cannot drift apart.
"""
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from tests.test_insider_buys import form, trade
from workers.filing_summaries.saved_lists import TABLE
from workers.insider_buys import main as insiders
from workers.insider_buys import saved_trades as job

NOW = datetime(2026, 12, 26, 22, 20, tzinfo=timezone.utc)
FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "saved-insider-trades.json").read_text(encoding="utf-8"))
SEC, DOCUMENTS, ROW = FIXTURE["sec"], FIXTURE["documents"], FIXTURE["row"]
NAME, CIK = ROW["symbol"], ROW["payload"]["cik"]
LISTING = {"0": {"cik_str": CIK, "ticker": NAME}}
SWITCH = "ENABLE_SAVED_INSIDER_TRADES"


class Client:
    """Keeps what is written, by table and key. `refuse` is "read" or "write": the saved rows then answer that with an error."""

    def __init__(self, refuse=None):
        self.saved, self.refuse = {}, refuse

    def table(self, name):
        client, asked = self, SimpleNamespace(rows=None, only=None)

        class Query:
            def select(self, *_columns, **_how):
                return self

            eq = order = limit = select

            def in_(self, _column, values):
                asked.only = values
                return self

            def upsert(self, rows, on_conflict, ignore_duplicates=False):
                asked.rows = {(name, row[on_conflict]): row for row in rows}
                return self

            def execute(self):
                if name == TABLE and client.refuse == ("write" if asked.rows is not None else "read"):
                    raise RuntimeError("the database said no")
                if asked.rows is not None:
                    client.saved.update(asked.rows)
                there = [row for (table, _), row in client.saved.items() if table == name and asked.only and row.get("checksum") in asked.only]
                return SimpleNamespace(data=[{**row, **row["payload"]} for row in there])

        return Query()

    def trades(self):
        return {row["symbol"]: row["payload"] for (table, _), row in self.saved.items() if table == TABLE and row["event_type"] == "insider_trades"}


def filed(*forms):
    """SEC's list: (day filed, filing number, document), newest first."""
    days, numbers, documents = zip(*forms)
    return {"cik": CIK, "tickers": [NAME], "filings": {"recent": {"form": ["4"] * len(forms), "filingDate": list(days), "accessionNumber": list(numbers), "primaryDocument": list(documents)}}}


def morning(client, submissions, documents, now=NOW, listing=LISTING, symbols=(NAME,)):
    """One run of the job as far as this part of it goes: every document it could read, and SEC's list."""
    saver = job.SavedTrades(client)
    saver.companies(listing)
    saver.begin(list(symbols), now)
    recent = submissions["filings"]["recent"] if submissions else {"accessionNumber": [], "primaryDocument": []}
    for number, document in zip(recent["accessionNumber"], recent["primaryDocument"]):
        name = document.split("/")[-1]
        saver.document(f"https://www.sec.gov/Archives/edgar/data/{CIK}/{number.replace('-', '')}/{name}", documents.get(name))
    saver.heard(NAME, submissions, now)
    return saver.write()


def numbers(client):
    return [filing["accession"] for filing in client.trades()[NAME]["filings"]]


def test_the_row_saved_is_the_one_the_app_reads():
    client = Client()
    said = morning(client, SEC, DOCUMENTS)
    assert list(client.saved.values()) == [ROW]
    assert said.startswith("Insider trades for the pages: 1 of 1 saved (1 with a list")


def test_each_mornings_forms_join_the_ones_already_saved():
    client = Client()
    first = filed(("2026-12-24", "n-1", "a.xml"))
    morning(client, first, {"a.xml": form(trade())})
    # The next week the job no longer reads the first form, and SEC still lists it.
    later = NOW + timedelta(days=8)
    morning(client, filed(("2027-01-02", "n-2", "b.xml"), ("2026-12-24", "n-1", "a.xml")), {"b.xml": form(trade(code="S", side="D"))}, later)
    saved = client.trades()[NAME]
    assert numbers(client) == ["n-2", "n-1"] and saved["window"] == 2
    assert [filing["read_at"][:10] for filing in saved["filings"]] == ["2027-01-03", "2026-12-26"]
    assert len(client.saved) == 1


def test_a_form_leaves_after_90_days_or_six_newer_ones():
    client = Client()
    morning(client, filed(("2026-12-24", "n-1", "a.xml")), {"a.xml": form(trade())})
    six = [(f"2026-12-{25 + n // 3}", f"new-{n}", f"{n}.xml") for n in reversed(range(6))]
    morning(client, filed(*six, ("2026-12-24", "n-1", "a.xml")), {f"{n}.xml": form() for n in range(6)})
    assert "n-1" not in numbers(client) and len(numbers(client)) == 6 and client.trades()[NAME]["window"] == 7
    client = Client()
    morning(client, filed(("2026-12-24", "n-1", "a.xml")), {"a.xml": form(trade())})
    morning(client, filed(("2026-12-24", "n-1", "a.xml")), {}, NOW + timedelta(days=88))
    assert client.trades()[NAME] | {"readAt": ""} == {"state": "listed", "readAt": "", "cik": CIK, "window": 0, "filings": []}


@pytest.mark.parametrize("document", [None, "", "not xml", "<html><body>Your request was refused</body></html>"])
def test_a_form_that_was_not_read_is_never_saved_as_one_with_no_trades(document):
    client = Client()
    morning(client, filed(("2026-12-24", "n-1", "a.xml")), {"a.xml": document})
    assert client.trades()[NAME]["window"] == 1 and numbers(client) == []


def test_a_form_with_no_market_trade_counts_as_read():
    client = Client()
    morning(client, filed(("2026-12-24", "n-1", "a.xml")), {"a.xml": form(trade(code="M"), trade(code="A", price="0"))})
    assert client.trades()[NAME]["filings"][0]["transactions"] == []


def test_a_form_keeps_the_role_and_the_plan_and_never_who_it_was():
    client = Client()
    officer = form(trade(code="S", side="D"), relation="<isDirector>1</isDirector><isOfficer>true</isOfficer>", plan="<aff10b5One>1</aff10b5One>")
    morning(client, filed(("2026-12-24", "n-1", "a.xml"), ("2026-12-23", "n-2", "b.xml")), {"a.xml": officer, "b.xml": form(relation="")})
    assert [(filing["role"], filing["planned"]) for filing in client.trades()[NAME]["filings"]] == [("officer", True), ("other", False)]
    assert "1234567" not in json.dumps(list(client.saved.values()))


def busy(trades):
    return form(*(trade(code="S", side="D", shares=str(1000 + number), price=f"{100 + number / 7:.4f}") for number in range(trades)))


def test_a_row_too_big_leaves_out_its_oldest_forms_and_counts_them_as_not_read():
    client = Client()
    days = [(f"2026-12-{24 - number}", f"n-{number}", f"{number}.xml") for number in range(6)]
    said = morning(client, filed(*days), {f"{number}.xml": busy(60) for number in range(6)})
    row = client.trades()[NAME]
    assert row["window"] == 6 and 1 < len(row["filings"]) < 6
    assert numbers(client) == [number for _, number, _ in days][: len(row["filings"])]
    assert len(json.dumps(row, separators=(",", ":"))) <= job.SavedTrades.MOST_BYTES
    assert "1 of 1 saved" in said and "FAILED" not in said


def test_a_newest_form_too_big_on_its_own_is_refused_and_the_last_row_stays():
    client = Client()
    morning(client, SEC, DOCUMENTS)
    said = morning(client, filed(("2026-12-26", "n-1", "a.xml")), {"a.xml": busy(400)})
    assert f"FAILED, over 20 KB, last good list kept: {NAME}" in said and list(client.saved.values()) == [ROW]


def test_nothing_is_written_when_the_saved_forms_could_not_be_read_first():
    client = Client()
    morning(client, SEC, DOCUMENTS)
    client.refuse = "read"
    said = morning(client, filed(("2026-12-26", "n-1", "a.xml")), {"a.xml": form()})
    assert list(client.saved.values()) == [ROW]
    assert said.startswith("::warning::") and "were not read first" in said and "last good ones are kept" in said


def test_a_database_that_refuses_the_write_is_said_and_never_raised():
    assert morning(Client(refuse="write"), SEC, DOCUMENTS).startswith("::warning::Insider trades for the pages: not saved")


@pytest.mark.parametrize("submissions, listing, state", [({**SEC, "tickers": ["OTHER"]}, LISTING, "unclear"), (SEC, {**LISTING, "1": {"cik_str": 12, "ticker": NAME}}, "unclear"), (None, {"0": {"cik_str": 5, "ticker": "ELSE"}}, "not-listed")])
def test_a_morning_when_sec_points_to_no_one_company_says_so_and_keeps_the_forms(submissions, listing, state):
    client = Client()
    morning(client, SEC, DOCUMENTS)
    morning(client, submissions, DOCUMENTS, NOW + timedelta(days=1), listing)
    assert client.trades()[NAME]["state"] == state
    # The next clear answer has them again, though the job has read none of them since.
    morning(client, SEC, {}, NOW + timedelta(hours=26))
    assert client.trades()[NAME]["state"] == "listed" and numbers(client) == [filing["accession"] for filing in ROW["payload"]["filings"]][:5]


def test_another_companys_forms_are_never_carried_over():
    client = Client()
    morning(client, SEC, DOCUMENTS)
    morning(client, {**SEC, "cik": 12}, {}, NOW + timedelta(hours=1), {"0": {"cik_str": 12, "ticker": NAME}})
    assert client.trades()[NAME]["cik"] == 12 and numbers(client) == []


EMPTY = {"cik": CIK, "tickers": [NAME], "filings": {"recent": {column: [] for column in SEC["filings"]["recent"]}}}


@pytest.mark.parametrize("answer", [None, {}, {"cik": CIK}, {"cik": CIK, "filings": {"recent": {}}}, EMPTY])
def test_a_list_that_was_not_read_leaves_the_row_as_it_was(answer):
    client = Client()
    morning(client, SEC, DOCUMENTS)
    saver = job.SavedTrades(client)
    saver.companies(LISTING)
    saver.begin([NAME], NOW)
    saver.heard(NAME, answer, NOW)
    assert f"last good list kept: {NAME}" in saver.write()
    assert list(client.saved.values()) == [ROW]


def test_a_figure_that_is_not_a_number_fails_that_company_alone():
    client = Client()
    said = morning(client, filed(("2026-12-24", "n-1", "a.xml")), {"a.xml": form(trade(price="NaN"))})
    assert client.saved == {} and f"last good list kept: {NAME}" in said


def test_only_us_companies_are_saved_and_one_sec_does_not_list_is_an_answer():
    client = Client()
    morning(client, SEC, DOCUMENTS, symbols=(NAME, "BHP.AX", "7203.T", "FUND", "BRK.B"), listing={**LISTING, "1": {"cik_str": 12, "ticker": "BRK-B"}})
    assert {symbol: payload["state"] for symbol, payload in client.trades().items()} == {NAME: "listed", "FUND": "not-listed"}


def test_a_share_class_is_saved_under_the_name_the_app_looks_up():
    assert job.SavedTrades(Client()).key("BRK.B") == "sec-insider-trades:BRK-B"


def job_run(monkeypatch, client, *, trades_on=True, lists_on=False, last=None):
    """The whole job once: (how it finished, what it asked SEC for). `last` is its last good run."""
    finished, asked = [], []
    repo = SimpleNamespace(
        enabled=True, client=client, create_run=lambda *_: "run", finish_run=lambda _run, **what: finished.append(what),
        load_active_tickers=lambda: [SimpleNamespace(symbol=NAME), SimpleNamespace(symbol="BHP.AX")],
    )

    def numbers_of(heard=None):
        if heard:
            heard(LISTING)
        return {NAME: CIK}

    def submissions(cik):
        asked.append(cik)
        return SEC

    def fetch(url):
        asked.append(url.rsplit("/", 1)[1])
        return DOCUMENTS.get(asked[-1])

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return NOW

    monkeypatch.setenv(SWITCH, "true" if trades_on else "")
    monkeypatch.setenv("ENABLE_SAVED_FILING_LISTS", "true" if lists_on else "")
    monkeypatch.delenv("INSIDER_BUYS_LOOKBACK_DAYS", raising=False)
    for name, value in (("load_settings", lambda: None), ("SupabaseRepository", lambda _settings: repo), ("cik_by_symbol", numbers_of), ("fetch_submissions", submissions), ("fetch_text", fetch), ("SPACING_SECONDS", 0), ("datetime", Clock), ("last_good_run", lambda _client: last)):
        monkeypatch.setattr(insiders, name, value)
    insiders.main()
    return finished, asked


def purchases(client):
    return sorted(key for table, key in client.saved if table == "insider_buys")


@pytest.mark.parametrize("trades_on", [False, True])
@pytest.mark.parametrize("lists_on", [False, True])
def test_the_job_asks_sec_for_the_same_things_and_keeps_the_same_purchases(monkeypatch, capsys, trades_on, lists_on):
    client = Client()
    finished, asked = job_run(monkeypatch, client, trades_on=trades_on, lists_on=lists_on)
    assert asked == [CIK, "nine.xml", "eight.xml", "six.xml"]
    assert [what["status"] for what in finished] == ["success"] and finished[0]["payload"]["purchases"] == 1
    # The two forms of the last seven days. Of the other four newest, none was read, and the row's count says so.
    assert {symbol: (payload["window"], len(payload["filings"])) for symbol, payload in client.trades().items()} == ({NAME: (7, 2)} if trades_on else {})
    said = capsys.readouterr().out
    assert ("Insider trades for the pages" in said) is trades_on and ("Filing lists for the pages" in said) is lists_on


@pytest.mark.parametrize("trades_on", [False, True])
def test_the_older_forms_read_after_a_stop_are_saved_with_the_weeks(monkeypatch, trades_on):
    client = Client()
    stopped = {"started_at": (NOW - timedelta(days=30)).isoformat(), "payload": {}}
    finished, asked = job_run(monkeypatch, client, trades_on=trades_on, last=stopped)
    # The week, then the days the stop missed. Saving asks SEC for nothing more.
    assert asked == [CIK, "nine.xml", "eight.xml", "six.xml", CIK, "five.xml", "four.xml", "three.xml"]
    # four.xml never answers, so the company is still owed; the forms that did answer are kept.
    assert finished[0]["status"] == "success" and finished[0]["payload"]["missed"]["left"] == [NAME]
    if trades_on:
        assert [filing["url"].rsplit("/", 1)[1] for filing in client.trades()[NAME]["filings"]] == ["nine.xml", "six.xml", "five.xml", "three.xml"]
        assert client.trades()[NAME]["window"] == 7
    else:
        assert client.trades() == {}


def test_rows_that_could_not_be_saved_cost_no_purchase_and_do_not_count_as_failed_reads(monkeypatch, capsys):
    client = Client(refuse="write")
    finished, _ = job_run(monkeypatch, client)
    assert "::warning::Insider trades for the pages: not saved" in capsys.readouterr().out
    assert len(purchases(client)) == 1 and finished == [{"status": "success", "payload": {"names": 1, "purchases": 1, "reads_failed": 0}}]


@pytest.mark.parametrize("value, on", [(None, False), ("", False), ("false", False), ("1", False), ("true", True), (" TRUE ", True)])
def test_the_switch(monkeypatch, value, on):
    monkeypatch.delenv(SWITCH, raising=False)
    if value is not None:
        monkeypatch.setenv(SWITCH, value)
    assert job.switched_on() is on
