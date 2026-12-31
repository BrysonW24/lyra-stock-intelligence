"""The daily digest and the weekly report never give a score's change across a trading day that was not scanned."""
from __future__ import annotations

from datetime import datetime

import pytest

from tests.test_digest_job import FRIDAY, THURSDAY, FakeRepo, _capture, _snapshot, dispatch_settings
from workers.stock_scanner import digest_job

LATEST = "2026-07-29T19:30:00+00:00"  # a Wednesday, in New York
AN_HOUR_BEFORE = "2026-07-29T18:30:00+00:00"
THE_DAY_BEFORE = "2026-07-28T19:30:00+00:00"
TWO_DAYS_BEFORE = "2026-07-27T19:30:00+00:00"


class Repo(FakeRepo):
    """One strong setup, up 24 since the scan before. `in_window` is that scan's time when the digest's own
    read holds it; `stored` is what looking for it finds, or the error it meets."""

    def __init__(self, in_window: str | None = None, stored: str | Exception | None = None, latest: str | None = LATEST) -> None:
        super().__init__()
        self.row = {"symbol": "NVDA", "signal_status": "strong_setup", "signal_score": 82, "signal_score_delta": 24, "candle_time": latest}
        if in_window:
            self.row["previous_time"] = in_window
        self.stored = stored
        self.looked: list[tuple] = []

    def load_latest_signals_snapshot(self, timeframe, since):
        return [self.row]

    def get_previous_signal(self, symbol, timeframe, before):
        self.looked.append((symbol, timeframe, before))
        if isinstance(self.stored, Exception):
            raise self.stored
        return {"candle_time": self.stored} if self.stored else None


def body(monkeypatch, repo: Repo, now: datetime = THURSDAY) -> str:
    calls = _capture(monkeypatch)
    digest_job.send_digests(repo, dispatch_settings(), now=now)
    assert len(calls) == 1
    return calls[0]["body"]


@pytest.mark.parametrize("now", [THURSDAY, FRIDAY])  # the daily digest, and the weekly report
@pytest.mark.parametrize("found", ["in_window", "stored"])
@pytest.mark.parametrize("before, told", [(AN_HOUR_BEFORE, True), (THE_DAY_BEFORE, True), (TWO_DAYS_BEFORE, False)])
def test_a_change_is_given_only_when_no_trading_day_was_missed(monkeypatch, now, found, before, told) -> None:
    said = body(monkeypatch, Repo(**{found: before}), now)
    assert ("Top setups: NVDA 82/100 (+24)." in said) is told
    assert ("Top setups: NVDA 82/100." in said) is not told


@pytest.mark.parametrize("repo", [Repo(), Repo(stored=RuntimeError("down")), Repo(stored="not a time"), Repo(latest=None)])
def test_the_score_is_still_given_when_the_scan_before_cannot_be_found(monkeypatch, repo) -> None:
    assert "Top setups: NVDA 82/100." in body(monkeypatch, repo)


def test_the_store_is_not_asked_when_the_digest_already_holds_the_scan_before(monkeypatch) -> None:
    repo = Repo(in_window=AN_HOUR_BEFORE)
    body(monkeypatch, repo)
    assert repo.looked == []


def test_the_stored_row_is_left_as_it_was() -> None:
    repo = Repo(in_window=TWO_DAYS_BEFORE)
    [told] = digest_job.with_told_changes(repo, "1h", [repo.row])
    assert told["signal_score_delta"] is None and repo.row["signal_score_delta"] == 24


def test_the_snapshot_says_when_the_reading_before_the_last_one_was() -> None:
    def row(symbol: str, stamp: str) -> dict:
        return {"symbol": symbol, "candle_time": stamp, "signal_status": "strong_setup", "signal_score": 82, "signal_score_delta": 9}

    nvda, amd = _snapshot([row("NVDA", LATEST), row("NVDA", LATEST), row("AMD", LATEST), row("NVDA", AN_HOUR_BEFORE), row("NVDA", TWO_DAYS_BEFORE)])
    assert nvda["candle_time"] == LATEST and nvda["previous_time"] == AN_HOUR_BEFORE
    assert "previous_time" not in amd
