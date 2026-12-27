"""The filing lists read once more before the 8:45am message: when it runs, how gently it asks SEC, and that a bad morning leaves the last good lists."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from tests.test_saved_filing_lists import CIK, NAME, SEC, Client
from workers.filing_summaries import morning_lists as job
from workers.filing_summaries import saved_lists

#: Thursday 24 December 2026, 8:20am in Sydney, 20 minutes after Wall Street closed.
NOW = datetime(2026, 12, 23, 21, 20, tzinfo=timezone.utc)
SCANNED = sorted(saved_lists.scanned_symbols())
NUMBER = {symbol: CIK if symbol == NAME else 5_000_000 + at for at, symbol in enumerate(SCANNED)}
LISTING = {str(cik): {"cik_str": cik, "ticker": symbol} for symbol, cik in NUMBER.items()}


class Edgar:
    """SEC, answering each request after `seconds`. A company in `silent` gets no answer."""

    def __init__(self, silent=(), seconds=0.2, listing=LISTING):
        self.silent, self.seconds, self.listed = {NUMBER[symbol] for symbol in silent}, seconds, listing
        self.time, self.asked, self.starts = 0.0, [], []

    def listing(self, heard):
        self.starts.append(self.time)
        self.time += self.seconds
        if self.listed:
            heard(self.listed)

    def ask(self, cik):
        self.asked.append(cik)
        self.starts.append(self.time)
        self.time += self.seconds
        [symbol] = [name for name, number in NUMBER.items() if number == cik]
        return None if cik in self.silent else {**SEC, "cik": cik, "tickers": [symbol]}

    def sleep(self, seconds):
        self.time += seconds


def morning(client, sec, now=NOW):
    return job.read_lists(saved_lists.SavedLists(client), now, listing=sec.listing, ask=sec.ask, sleep=sec.sleep, clock=lambda: sec.time)


def saved(client):
    return {row["symbol"]: row["payload"] for row in client.lists()}


def test_every_list_is_read_once_two_a_second_at_most_and_saved() -> None:
    client, sec = Client(), Edgar(seconds=0)
    said = morning(client, sec)
    assert sorted(sec.asked) == sorted(NUMBER.values())
    assert all(after - before >= 0.5 for before, after in zip(sec.starts, sec.starts[1:]))
    assert {symbol: payload["readAt"] for symbol, payload in saved(client).items()} == dict.fromkeys(SCANNED, "2026-12-23T21:20:00+00:00")
    assert said.startswith(f"Filing lists for the pages: {len(SCANNED)} of {len(SCANNED)} saved")


def test_a_company_that_did_not_answer_keeps_its_last_good_list() -> None:
    client, [first, second] = Client(), SCANNED[:2]
    morning(client, Edgar(), NOW - timedelta(hours=10))
    before = saved(client)
    said = morning(client, Edgar(silent=[first]))
    after = saved(client)
    assert after[first] == before[first] and after[second]["readAt"] > before[second]["readAt"]
    assert f"not read, last good list kept: {first}" in said


def test_it_gives_up_after_three_in_a_row_and_keeps_every_last_good_list() -> None:
    client = Client()
    morning(client, Edgar(), NOW - timedelta(hours=10))
    before, sec = saved(client), Edgar(silent=SCANNED)
    said = morning(client, sec)
    assert len(sec.asked) == 3 and saved(client) == before
    assert said.startswith("::warning::")


def test_a_slow_morning_ends_before_the_message_and_saves_what_it_has() -> None:
    client, sec = Client(), Edgar(seconds=20)
    morning(client, sec)
    assert sec.time <= job.LONGEST_SECONDS + 21
    assert 0 < len(saved(client)) == len(sec.asked) < len(SCANNED)
    # A run that starts at the last moment it may still leaves the message its lists or the last good ones, never a part of a list.
    assert all(payload["state"] == "listed" for payload in saved(client).values())


def test_without_secs_list_of_tickers_nobody_is_asked_about() -> None:
    client, sec = Client(), Edgar(listing=None)
    said = morning(client, sec)
    assert sec.asked == [] and saved(client) == {} and said.startswith("::warning::")


def test_a_ticker_sec_gives_to_two_companies_is_not_asked_for() -> None:
    client, two = Client(), SCANNED[0]
    sec = Edgar(listing={**LISTING, "9": {"cik_str": 9, "ticker": two}})
    morning(client, sec)
    assert NUMBER[two] not in sec.asked and saved(client)[two]["state"] == "unclear"


@pytest.mark.parametrize(("at", "runs"), [
    ("2026-12-23T21:20", True),  # 8:20am, summer
    ("2026-12-23T21:44", True),
    ("2026-12-23T21:45", False),  # the message has gone
    ("2026-12-23T20:59", False),  # Wall Street is still open
    ("2027-06-23T21:20", False),  # 7:20am, winter: the nightly job is still to come
])
def test_it_reads_only_between_eight_and_the_message(monkeypatch, capsys, at, runs) -> None:
    asked = []
    monkeypatch.setenv("ENABLE_SAVED_FILING_LISTS", "true")
    monkeypatch.setattr(job, "load_settings", lambda: None)
    monkeypatch.setattr(job, "SupabaseRepository", lambda _settings: SimpleNamespace(enabled=True, client=Client()))
    monkeypatch.setattr(job, "read_lists", lambda _lists, now: asked.append(now) or "Filing lists for the pages: all saved")
    job.main(datetime.fromisoformat(f"{at}:00+00:00"))
    assert bool(asked) == runs and ("SEC was not asked" in capsys.readouterr().out) != runs


@pytest.mark.parametrize("value", ["", "false", "1"])
def test_it_is_off_without_the_switch(monkeypatch, value) -> None:
    monkeypatch.setenv("ENABLE_SAVED_FILING_LISTS", value)
    monkeypatch.setattr(job, "read_lists", lambda *_: pytest.fail("SEC was asked"))
    monkeypatch.setattr(job, "SupabaseRepository", lambda _settings: pytest.fail("the database was opened"))
    job.main(NOW)


@pytest.mark.parametrize(("said", "red"), [("Filing lists for the pages: 63 of 63 saved", False), ("::warning::Filing lists for the pages: 0 of 63 saved", True)])
def test_a_morning_most_were_not_saved_is_red(monkeypatch, said, red) -> None:
    monkeypatch.setenv("ENABLE_SAVED_FILING_LISTS", "true")
    monkeypatch.setattr(job, "load_settings", lambda: None)
    monkeypatch.setattr(job, "SupabaseRepository", lambda _settings: SimpleNamespace(enabled=True, client=Client()))
    monkeypatch.setattr(job, "read_lists", lambda _lists, _now: said)
    if red:
        with pytest.raises(SystemExit):
            job.main(NOW)
    else:
        job.main(NOW)
