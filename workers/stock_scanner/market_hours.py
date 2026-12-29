"""Which hourly bar comes just before another, so a level crossing is only ever called between two
bars that follow one another.

The scanner used to take "the bar before" by position in the list. When the price source leaves an
hour out, the bar before is two hours back, and a two-hour move was read as one hour's crossing.

Two bars follow one another in two cases only:
  1. They began exactly one hour apart. Nothing can be missing between them.
  2. The newer is the first hour of a session and the older is the last hour of the session before.
     For US names that comes from the repository's own contracts: contracts/us-market-days.json
     (closed days and short sessions) and the hourly grid contracts/us-hour-fixtures.json was written
     against - bars start on the half hour from 9:30am New York, the last at 3:30pm, or 12:30pm on a
     short session.

ASX comparisons use the Sydney trading calendar. The next opening hour follows
the previous trading session, even across holidays. The regular-session tests
admit a 15:00 start or 16:00 closing stamp as the prior observation.
"""
from __future__ import annotations

import json
from datetime import date, datetime, time, timedelta, timezone
from functools import lru_cache
from pathlib import Path

from workers.stock_scanner.candle_persistence import exchange_zone

_CONTRACT = Path(__file__).resolve().parents[2] / "contracts" / "us-market-days.json"
_ASX_CALENDAR = _CONTRACT.with_name("asx-market-days.json")
_ASX_SHORT = tuple(time(h) for h in range(10, 15))
_ASX_REGULAR = (*_ASX_SHORT, time(15), time(16))
_HOUR = timedelta(hours=1)
_OPEN = time(9, 30)
_LAST, _LAST_SHORT = time(15, 30), time(12, 30)


@lru_cache(maxsize=2)
def _days(contract: Path = _CONTRACT) -> tuple[date, date, frozenset[date], frozenset[date]]:
    raw = json.loads(contract.read_text(encoding="utf-8"))
    as_days = lambda values: frozenset(date.fromisoformat(value) for value in values)  # noqa: E731
    return date.fromisoformat(raw["start"]), date.fromisoformat(raw["end"]), as_days(raw["closed"]), as_days(raw["shortSessions"])


def _us_last_bar(day: date) -> time | None:
    """The start of the day's last hourly bar in New York, or None when there is no session. Outside
    the years the contract covers, a weekday is taken as a full session: holidays are not known there."""
    start, end, closed, short = _days()
    if day.weekday() >= 5 or (start <= day <= end and day in closed):
        return None
    return _LAST_SHORT if day in short else _LAST


def _us_last_hour_before_open(newer: datetime) -> datetime | None:
    """For a session's first hour (9:30am New York), the last hour of the session before; else None."""
    zone = exchange_zone("")
    local = newer.astimezone(zone)
    if _us_last_bar(local.date()) is None or local.time() != _OPEN:
        return None
    day = local.date()
    for _ in range(10):  # the longest closure in the contract is four days
        day -= timedelta(days=1)
        last = _us_last_bar(day)
        if last is not None:
            return datetime.combine(day, last, zone).astimezone(timezone.utc)
    return None


def _asx_session(day: date) -> tuple[time, ...]:
    """Supported ASX timestamps, including the prior close label on regular days."""
    start, end, closed, short = _days(_ASX_CALENDAR)
    if not start <= day <= end or day.weekday() >= 5 or day in closed:
        return ()
    return _ASX_SHORT if day in short else _ASX_REGULAR


def _asx_follows(older: datetime, newer: datetime) -> bool:
    zone = exchange_zone("X.AX")
    before, after = older.astimezone(zone), newer.astimezone(zone)
    if before.time() not in _asx_session(before.date()) or after.time() not in _asx_session(after.date()):
        return False
    # A regular 16:00 stamp can identify the prior close at the next open.
    # It cannot start a fresh bar after cash trading has ended.
    if after.time() == time(16):
        return False
    if before.date() == after.date():
        return newer - older == _HOUR
    if after.time() != time(10):
        return False
    day = after.date()
    for _ in range(10):
        day -= timedelta(days=1)
        session = _asx_session(day)
        if session:
            # A regular close can be stamped at 15:00 or 16:00. A short session
            # ends after its 14:00 bar; an earlier day is never adjacent.
            final_stamps = session[-1:] if session == _ASX_SHORT else session[-2:]
            return before.date() == day and before.time() in final_stamps
    return False


def follows(symbol: str, older: datetime | None, newer: datetime | None) -> bool:
    """Whether `older` is the completed hourly bar just before `newer` for this listing."""
    if older is None or newer is None or older.tzinfo is None or newer.tzinfo is None or older >= newer:
        return False
    if symbol.upper().endswith(".AX"):
        return _asx_follows(older, newer)
    if newer - older == _HOUR:
        return True
    return _us_last_hour_before_open(newer) == older.astimezone(timezone.utc)


def bar_end(symbol: str, start: datetime) -> datetime | None:
    """An hourly bar starts at the provider timestamp and cannot outlast the cash session."""
    if start.tzinfo is None:
        return None
    local = start.astimezone(exchange_zone(symbol))
    day = local.date()
    if symbol.upper().endswith(".AX"):
        _, _, closed, short = _days(_ASX_CALENDAR)
        if day.weekday() >= 5 or day in closed or local.time() < time(10):
            return None
        end = time(14, 10) if day in short else time(16)
    else:
        last = _us_last_bar(day)
        if last is None or local.time() < _OPEN:
            return None
        end = time(13) if last == _LAST_SHORT else time(16)
    if local.time() >= end:
        return None
    cutoff = datetime.combine(day, end, local.tzinfo).astimezone(timezone.utc)
    return min(start.astimezone(timezone.utc) + _HOUR, cutoff)
