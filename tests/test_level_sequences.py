"""One hundred made-up runs of hourly closes against a level, each with the alerts a reader should get.

How to read a run. The level starts at 100.
  101      the next hour's close
  99v      a close that tells the reader "below"; 101^ tells "above"; no mark means nothing is sent
  |        the next trading day: what is before it ends one session and what follows starts the next
  -        an hour with no bar
  =        the same bar read again, as the second scan of an hour or a restarted worker does
  L98      the reader moves the level to 98 as the next hour begins

Each run goes through the scanner's own rule, its 12 hour wait and the router's one-event-per-key rule, once
as a US share and once as an ASX one. The marks are written by hand from the rule, never worked out by code.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from tests.test_readded_name_alerts import _Query
from tests.test_signal_engine import settings as base_settings
from workers.stock_scanner import supabase_repo
from workers.stock_scanner.alert_engine import reader_level_decisions
from workers.stock_scanner.main import _told_since

RUNS = {
    "straight through": [
        "101 99v", "99 101^", "101 99v 98", "99 101^ 102", "105 95v", "95 105^", "100.01 99.99v", "99.99 100.01^",
        "103 102 101 99v", "97 98 99 101^", "150 50v", "50 150^",
    ],
    "onto the level": [
        "101 100v", "99 100^", "101 100v 99", "99 100^ 101", "101 100v 101", "99 100^ 99", "101 100v 100 100",
        "99 100^ 100 100", "101 100v 100 99", "99 100^ 100 101", "101 100v 100 101", "99 100^ 100 99",
        "101 100v 101 100", "99 100^ 99 100", "100.0001 100v", "99.9999 100^", "101 100.0000076v", "99 99.9999924^",
    ],
    "never crossed": [
        "101 102 103", "99 98 97", "100.01 100.02 100.01", "99.99 99.98 99.99", "100 100 100", "100 101 102",
        "100 99 98", "101 101 101", "99 99 99", "101", "99", "100", "110 105 101 105 110", "90 95 99 95 90",
    ],
    "back and forth in one day": [
        "101 99v 101^", "99 101^ 99v", "101 99v 101^ 99", "99 101^ 99v 101", "101 99v 101^ 99 101",
        "99 101^ 99v 101 99", "101 99v 101^ 99 101 99", "99 101^ 99v 101 99 101", "101 100v 99 101^",
        "99 100^ 101 99v", "101 100v 99 100^", "99 100^ 101 100v", "101 99v 100^ 99", "99 101^ 100v 101",
        "101 99v 98 97 101^ 102", "99 101^ 102 103 99v 98",
    ],
    "over a night": [
        "101 | 99v", "99 | 101^", "101 | 100v", "99 | 100^", "101 99v 101^ | 99v", "99 101^ 99v | 101^",
        "101 99v | 98 97", "99 101^ | 102 103", "101 99v | 101^ 99v", "99 101^ | 99v 101^", "101 99v | 101^ 99v 101 99",
        "101 100v | 101 100v", "99 100^ | 99 100^", "101 100v | 99", "99 100^ | 101", "101 99v 101^ 99 | 101^ 99v",
    ],
    "an hour is missing": [
        "101 - 99", "99 - 101", "101 - 100", "99 - 100", "101 - 99 98", "101 - 99 101^", "99 - 101 99v", "101 - 100 99",
        "101 - | 99", "99 - | 101", "101 - 99 101^ - 99",
    ],
    "the same hour read twice": ["101 99v =", "99 101^ =", "101 100v = =", "101 99v = 101^ =", "101 99v = | 98 =", "99 = 101^ = 99v ="],
    "the level is moved": [
        "101 99v 98.5 L98 97v", "99 101^ 101.5 L102 103^", "101 99v L98 97", "101 L102 103^", "101 99v 99 L98 98v",
        "101 L105 104", "101 99v 98 L98 97",
    ],
}
CASES = [(kind, run) for kind, runs in RUNS.items() for run in runs]

# Three sessions in a row, 15 to 17 December 2026: (first bar's start in UTC, bars in a session).
MARKETS = {"NVDA": (datetime(2026, 12, 15, 14, 30, tzinfo=timezone.utc), 7), "BHP.AX": (datetime(2026, 12, 14, 23, 0, tzinfo=timezone.utc), 6)}


def _replay(symbol: str, run: str, monkeypatch) -> str:
    """The run again, with the marks the scanner itself would give it."""
    first, bars = MARKETS[symbol]
    log: list[dict] = []
    keys: set[str] = set()
    repo = supabase_repo.SupabaseRepository(base_settings())
    repo.client = SimpleNamespace(table=lambda _name: _Query(log))
    level, set_at = 100.0, datetime(2026, 12, 1, tzinfo=timezone.utc)
    last: tuple[float, datetime] | None = None
    pair: tuple = ()
    said: list[str] = []

    def scan(before, close: float, began: datetime, late: timedelta) -> str:
        moment = began + timedelta(hours=1) + late

        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):
                return moment

        monkeypatch.setattr(supabase_repo, "datetime", Clock)
        overlay = SimpleNamespace(symbol=symbol, current_price=close, candle_time=began, user_id="u1",
                                  explanation={"target_price": level, "target_price_set_at": set_at.isoformat()})
        marks = ""
        for told in reader_level_decisions([overlay], {symbol: before and before[0]}, {symbol: before and before[1]}):
            if repo.recently_alerted(symbol, told.alert_type, told.cooldown_hours, user_id="u1", **_told_since(told.alert_type, told.payload)):
                continue
            if told.payload["dedupe_key"] in keys:
                continue
            keys.add(told.payload["dedupe_key"])
            log.append({"id": "a", "user_id": "u1", "symbol": symbol, "alert_type": told.alert_type, "sent_status": "sent", "created_at": moment.isoformat()})
            marks += "v" if told.alert_type == "reader_level_below" else "^"
        return marks

    days = run.split(" | ")
    for day, part in enumerate(days):
        tokens = part.split()
        hours = sum(token[0] not in "=L" for token in tokens)
        assert hours <= bars, "the run is longer than a session"
        # A day that another follows ends at the close, so the night between them is one step.
        hour = bars - hours if day < len(days) - 1 else 0
        for token in tokens:
            began = first + timedelta(days=day, hours=hour)
            if token[0] == "L":
                level, set_at = float(token[1:]), began
                said.append(token)
            elif token == "=":
                assert not scan(*pair, timedelta(minutes=30)), "one hour was told twice"
                said.append(token)
            elif token == "-":
                hour += 1
                said.append(token)
            else:
                close = float(token.rstrip("v^"))
                pair = (last, close, began)
                said.append(token.rstrip("v^") + scan(*pair, timedelta(0)))
                last, hour = (close, began), hour + 1
        if day < len(days) - 1:
            said.append("|")
    return " ".join(said)


def test_there_are_a_hundred_different_runs():
    assert len(CASES) == len({run for _, run in CASES}) == 100


@pytest.mark.parametrize("symbol", MARKETS)
@pytest.mark.parametrize(("kind", "run"), CASES)
def test_a_run_of_closes_sends_exactly_the_alerts_it_should(symbol, kind, run, monkeypatch):
    assert _replay(symbol, run, monkeypatch) == run, kind


def test_a_close_on_the_level_says_it_reached_it():
    def said(before: float, now: float) -> str:
        overlay = SimpleNamespace(symbol="NVDA", current_price=now, candle_time=MARKETS["NVDA"][0], user_id="u1", explanation={"target_price": 100.0})
        [told] = reader_level_decisions([overlay], {"NVDA": before})
        return told.reason

    assert said(101, 100) == "NVDA closed the hour at US$100.00, down to the US$100.00 level you set."
    assert said(99, 100) == "NVDA closed the hour at US$100.00, up to the US$100.00 level you set."
    assert said(101, 99) == "NVDA closed the hour at US$99.00, below the US$100.00 level you set."
