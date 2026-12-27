"""The accounts the Company values step saves for the pages: off until its switch, one row a company, nothing asked of SEC that the step did not ask already, and a failed read never saved.

tests/fixtures/saved-accounts.json holds a made-up company's SEC file and the row this job writes from it. The app's test
(src/lib/sec/__tests__/saved-accounts.test.tsx) holds the sums and the pages to the same row, so the two cannot drift apart.
"""
import json
import shutil
import subprocess
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest

from tests.test_company_value import NOW, THREE, Database, Query, Sec, company, run
from workers.company_value import accounts, main

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "saved-accounts.json").read_text(encoding="utf-8"))
FIGURES = {key: value for key, value in FIXTURE["row"]["payload"].items() if key not in ("state", "readAt", "cik")}


class Both(Database):
    """The step's own table, and the table the accounts go in. `broken`: the second one takes nothing."""

    def __init__(self, prices, broken=False) -> None:
        super().__init__(prices)
        self.saved, self.broken = {}, broken

    def table(self, name):
        return Accounts(self) if name == "small_cap_source_events" else Query(self, name)


class Accounts:
    def __init__(self, database) -> None:
        self.database, self.row = database, None

    def upsert(self, row, on_conflict):
        assert on_conflict == "id"
        self.row = row
        return self

    def execute(self):
        if self.database.broken:
            raise ConnectionError("lost")
        self.database.saved[self.row["id"]] = json.loads(json.dumps(self.row))
        return SimpleNamespace(data=[])


def save(database, sec, now=NOW, work_out=lambda _facts, _read_at: FIGURES):
    """One night's step with the switch on. Returns the log's line about accounts."""
    return main.refresh(database, read=sec.read, now=lambda: now, clock=lambda: sec.time, sleep=sec.sleep, accounts=accounts.SavedAccounts(database, work_out))[-1]


def states(database):
    return {row["symbol"]: row["payload"]["state"] for row in database.saved.values()}


@pytest.fixture(autouse=True)
def _splits(monkeypatch):
    monkeypatch.setattr(main.YahooSplits, "splits", lambda _self, _symbol: [])


def test_the_row_saved_is_the_one_the_pages_read() -> None:
    assert accounts.row("NVDA", "read", FIXTURE["row"]["payload"]["readAt"], 11, FIGURES) == FIXTURE["row"]


def _node_reads_typescript() -> bool:
    node = shutil.which("node")
    said = subprocess.run([node, "--version"], capture_output=True, text=True, check=False).stdout if node else ""
    major, minor = (said.strip().lstrip("v").split(".") + ["0", "0"])[:2]
    return (int(major or 0), int(minor)) >= (22, 18)


@pytest.mark.skipif(not _node_reads_typescript(), reason="needs Node 22.18; the app's own test runs the same script on every pull request")
def test_the_step_really_runs_the_apps_sums() -> None:
    assert accounts.work_out(FIXTURE["facts"], FIXTURE["row"]["payload"]["readAt"]) == FIGURES
    # A file that is not SEC's is an error for the caller to catch, never an empty company.
    with pytest.raises(subprocess.CalledProcessError):
        accounts.work_out(None, FIXTURE["row"]["payload"]["readAt"])


def test_saves_every_company_from_the_reads_the_step_already_makes() -> None:
    without, with_it = Sec(), Sec()
    plain, database = Database(THREE), Both(THREE)
    run(plain, without)
    line = save(database, with_it)
    assert with_it.asked == without.asked and database.rows == plain.rows
    assert states(database) == {"AAA": "read", "BBB": "read", "CCC": "read"}
    assert {row["payload"]["cik"] for row in database.saved.values()} == {1, 2, 3}
    assert line.startswith("Accounts for the pages: 3 saved (3 with accounts, 0 SEC has none for, 0 not clearly one company), 0 not read; ")
    # The next night replaces the three rows.
    save(database, Sec(), now=NOW + timedelta(days=1))
    assert len(database.saved) == 3
    assert {row["payload"]["readAt"] for row in database.saved.values()} == {"2026-12-25T22:30:00+00:00"}


class StockList:
    """The stock list, answering with the rows its filters leave. A filter on the prices beside a row takes no row away."""

    def __init__(self, rows) -> None:
        self.rows = rows

    def eq(self, column, value):
        return self if "." in column else StockList([row for row in self.rows if row[column] == value])

    def __getattr__(self, _step):
        return lambda *_args, **_kwargs: self

    def execute(self):
        return SimpleNamespace(data=self.rows)


def test_reads_and_saves_only_the_companies_the_scan_covers() -> None:
    class Listed(Both):
        def table(self, name):
            on = {"AAA": (True, True), "BBB": (True, False), "CCC": (False, False)}
            rows = [{"symbol": symbol, "is_active": active, "scan_enabled": scanned, "stock_candles": [{"close": 20}]} for symbol, (active, scanned) in on.items()]
            return StockList(rows) if name == "stock_tickers" else super().table(name)

    database, sec = Listed({}), Sec()
    save(database, sec)
    assert (sec.ciks(), list(database.rows), list(states(database))) == ([1], ["AAA"], ["AAA"])


def test_the_sums_are_given_that_companys_file_and_the_time_it_was_read() -> None:
    given = []
    save(Both({"AAA": 20}), Sec(), work_out=lambda facts, read_at: given.append((facts["cik"], read_at)) or FIGURES)
    assert given == [(1, "2026-12-24T22:30:00+00:00")]


def test_a_company_that_was_not_read_keeps_its_last_good_row_and_day() -> None:
    def broken(_cik):
        raise TimeoutError

    def refused(_cik):
        raise main.Refused

    def no_sums(_facts, _read_at):
        raise ValueError

    too_big = {**FIGURES, "years": ["x" * accounts.MOST_BYTES]}
    for sec, sums in ((Sec(broken), None), (Sec(refused), None), (Sec(), no_sums), (Sec(), lambda _facts, _read_at: too_big)):
        database = Both({"AAA": 20})
        save(database, Sec())
        good = dict(database.saved)
        line = save(database, sec, now=NOW + timedelta(days=1), **({"work_out": sums} if sums else {}))
        assert database.saved == good
        # Nothing was saved, and this step never turns the run red, so the log has to say it out loud.
        assert line.startswith("::warning::Accounts for the pages: 0 saved")


def test_trouble_saving_accounts_never_touches_the_steps_own_figures() -> None:
    plain, database = Database(THREE), Both(THREE, broken=True)
    run(plain, Sec())
    assert "not saved, last good row kept: AAA, BBB, CCC" in save(database, Sec())
    assert database.rows == plain.rows and database.saved == {}


def test_says_when_sec_has_none_and_never_saves_another_companys_file() -> None:
    database = Both({"AAA": 20, "BBB": 20, "BHP.AX": 40})
    save(database, Sec(lambda cik: None if cik == 1 else company(cik=99)))
    assert states(database) == {"AAA": "none", "BBB": "unclear", "BHP-AX": "none"}
    assert all(set(row["payload"]) == {"state", "readAt"} for row in database.saved.values())


def test_a_share_class_is_not_saved_because_its_file_is_not_read() -> None:
    database = Both({"AAA": 20, "BRK.B": 500})
    assert "1 not read" in save(database, Sec())
    assert states(database) == {"AAA": "read"}


@pytest.mark.parametrize(("value", "on"), [(None, False), ("", False), ("false", False), ("1", False), ("true", True), (" True ", True)])
def test_is_off_unless_its_switch_says_true(monkeypatch, value, on) -> None:
    monkeypatch.delenv("ENABLE_SAVED_ACCOUNTS", raising=False)
    if value is not None:
        monkeypatch.setenv("ENABLE_SAVED_ACCOUNTS", value)
    given = {}
    monkeypatch.setattr(main, "load_settings", lambda: None)
    monkeypatch.setattr(main, "SupabaseRepository", lambda _settings: SimpleNamespace(enabled=True, client=object()))
    monkeypatch.setattr(main, "refresh", lambda _client, **options: given.update(options) or [])
    main.main()
    assert (given["accounts"] is not None) is on
