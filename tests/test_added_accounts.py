"""The accounts of companies people have added: read after the step's own, 40 a morning at most, the longest waiting first, and never named in the public log."""
import json
import logging
from datetime import timedelta
from types import SimpleNamespace

import pytest

from tests.test_company_value import NOW, THREE, Sec, company
from tests.test_saved_accounts import FIGURES, Accounts, Both, states
from workers.company_value import accounts, main
from workers.company_value.added import MOST, AddedAccounts

LISTED = ("AAA", "BBB", "CCC", "BRK-B", "OWN", "HELD", "FUND")


class Rows(Accounts):
    """The accounts table, asked which of some companies are saved and since when. `down`: it does not answer that."""

    asked = ()

    def select(self, columns):
        assert columns == "checksum, readAt:payload->>readAt"
        return self

    def in_(self, column, values):
        assert column == "checksum" and len(values) <= 100
        self.asked = values
        return self

    def execute(self):
        if self.row:
            return super().execute()
        if self.database.down:
            raise ConnectionError("lost")
        return SimpleNamespace(data=[{"checksum": row["checksum"], "readAt": row["payload"]["readAt"]} for row in self.database.saved.values() if row["checksum"] in self.asked])


class Database(Both):
    def __init__(self, prices, down=False, broken=False) -> None:
        super().__init__(prices, broken)
        self.down = down

    def table(self, name):
        return Rows(self) if name == "small_cap_source_events" else super().table(name)


class Edgar(Sec):
    """SEC, with a company number for every name in `names`."""

    def __init__(self, answer=None, seconds=0.0, names=LISTED) -> None:
        super().__init__(answer, seconds)
        self.names = names

    def read(self, url):
        found = super().read(url)
        return {str(cik): {"cik_str": cik, "ticker": ticker} for cik, ticker in enumerate(self.names, start=1)} if url.endswith("company_tickers.json") else found


@pytest.fixture(autouse=True)
def _splits(monkeypatch):
    monkeypatch.setattr(main.YahooSplits, "splits", lambda _self, _symbol: [])


def morning(database, sec, now=NOW, added=True):
    def sums(_facts, _read_at):
        return FIGURES

    extra = {"added": AddedAccounts(database, work_out=sums)} if added else {}
    return main.refresh(database, read=sec.read, now=lambda: now, clock=lambda: sec.time, sleep=sec.sleep, accounts=accounts.SavedAccounts(database, sums), **extra)


#: Three companies with prices, two people added, and an Australian one.
PEOPLE = {**THREE, "OWN": 0, "HELD": 0, "BHP.AX": 0}


def test_an_added_company_is_saved_after_the_steps_own_and_costs_one_request_each() -> None:
    without, sec = Edgar(), Edgar()
    plain, database = Database(PEOPLE), Database(PEOPLE)
    morning(plain, without, added=False)
    line = morning(database, sec)[-1]
    assert sec.asked[: len(without.asked)] == without.asked and sec.ciks()[-2:] == [6, 5]
    assert len(sec.asked) == len(without.asked) + 2
    assert states(database) == {name: "read" for name in ("AAA", "BBB", "CCC", "OWN", "HELD")}
    assert database.rows == plain.rows
    assert line.startswith("Accounts of added companies: 2 of 2 saved (2 with accounts, 0 SEC has none for, 0 not clearly one company), 0 not read, 0 could not be saved; ")
    # The next morning replaces the rows and adds none.
    morning(database, Edgar(), now=NOW + timedelta(days=1))
    assert len(database.saved) == 5


def test_every_request_is_a_second_after_the_one_before() -> None:
    sec = Edgar(seconds=0.1)
    morning(Database(PEOPLE), sec)
    assert all(after - before >= 1 for before, after in zip(sec.times, sec.times[1:]))


def test_at_most_forty_a_morning_and_the_ones_left_go_first_the_next() -> None:
    people = [f"{a}{b}X" for a in "ABCDEF" for b in "ABCDEFGH"]
    database, names = Database({**THREE, **dict.fromkeys(people, 0)}), (*LISTED, *people)
    first = Edgar(names=names)
    line = morning(database, first)[-1]
    assert len(first.ciks()) == len(THREE) + MOST
    assert f"{MOST} of {len(people)} saved" in line and f"the limit of {MOST} a morning was reached, {len(people) - MOST} wait for the next" in line
    waiting = set(people) - set(states(database))
    second = Edgar(names=names)
    morning(database, second, now=NOW + timedelta(days=1))
    assert {names[cik - 1] for cik in second.ciks()[len(THREE) :][: len(waiting)]} == waiting
    assert set(people) <= set(states(database))


def test_a_company_sec_holds_nothing_for_is_saved_as_that() -> None:
    database = Database({"AAA": 20, "FUND": 0, "NEWCO": 0})
    morning(database, Edgar(lambda cik: None if cik == 7 else company(cik=cik)))
    assert states(database) == {"AAA": "read", "FUND": "none", "NEWCO": "none"}


def test_a_share_class_the_step_does_not_read_is_read_here() -> None:
    database = Database({"AAA": 20, "BRK.B": 500})
    morning(database, Edgar())
    assert states(database) == {"AAA": "read", "BRK-B": "read"}


def test_one_that_fails_keeps_its_last_good_row_and_day() -> None:
    def broken(cik):
        if cik == 5:
            raise TimeoutError
        return company(cik=cik)

    database = Database(PEOPLE)
    morning(database, Edgar())
    good = {row["symbol"]: json.dumps(row) for row in database.saved.values()}
    line = morning(database, Edgar(broken), now=NOW + timedelta(days=1))[-1]
    now = {row["symbol"]: json.dumps(row) for row in database.saved.values()}
    assert now["OWN"] == good["OWN"] and now["HELD"] != good["HELD"]
    assert "1 of 2 saved" in line and "1 not read" in line


def test_says_so_when_the_step_ended_before_it_came_to_them() -> None:
    sec = Edgar(seconds=main.TIME_LIMIT_SECONDS / 2)
    line = morning(Database(PEOPLE), sec)[-1]
    assert not {5, 6} & set(sec.ciks())
    assert line == "::warning::Accounts of added companies: none read, the step ended before it came to them. The last good ones are kept."


@pytest.mark.parametrize("trouble", ["refused", "slow", "down", "broken"])
def test_trouble_never_touches_the_steps_own_figures(trouble) -> None:
    def refused(cik):
        if cik > 3:
            raise main.Refused
        return company(cik=cik)

    plain, database = Database(PEOPLE), Database(PEOPLE, down=trouble == "down", broken=trouble == "broken")
    morning(plain, Edgar(), added=False)
    sec = Edgar(refused if trouble == "refused" else None, seconds=main.TIME_LIMIT_SECONDS / 4 if trouble == "slow" else 0)
    lines = morning(database, sec)
    assert database.rows == plain.rows and lines[0].startswith("SEC company values: 3 read, 0 failed, 0 left")
    assert not {"OWN", "HELD"} & set(states(database))
    assert lines[-1].startswith("::warning::Accounts of added companies: ")
    if trouble == "refused":
        # The first refusal ends it: the second company is not asked for.
        assert sec.ciks() == [1, 2, 3, 6]


def test_the_public_log_never_names_one(caplog, capsys) -> None:
    def failing(cik):
        if cik == 5:
            raise TimeoutError
        return company(cik=cik)

    with caplog.at_level(logging.DEBUG):
        said = [*morning(Database(PEOPLE), Edgar(failing)), *morning(Database(PEOPLE, broken=True), Edgar()), *morning(Database(PEOPLE, down=True), Edgar())]
    printed = " ".join([*said, caplog.text, *capsys.readouterr()])
    assert "3 with no stored price, so not read" in said[0]
    assert not any(name in printed for name in ("OWN", "HELD", "BHP"))


@pytest.mark.parametrize("on", [False, True])
def test_it_has_the_same_switch_as_the_other_accounts(monkeypatch, on) -> None:
    monkeypatch.setenv("ENABLE_SAVED_ACCOUNTS", "true" if on else "")
    given = {}
    monkeypatch.setattr(main, "load_settings", lambda: None)
    monkeypatch.setattr(main, "SupabaseRepository", lambda _settings: SimpleNamespace(enabled=True, client=None))
    monkeypatch.setattr(main, "refresh", lambda _client, **savers: given.update(savers) or [])
    main.main()
    assert isinstance(given.get("added"), AddedAccounts) == on and bool(given.get("accounts")) == on
