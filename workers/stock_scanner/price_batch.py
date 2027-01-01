"""Is one name's freshly read set of price bars fit to store and score?

ticker_health asks whether the symbol is still the company. This asks about the bars themselves, before any is written:

- checked_bars: a set with an impossible bar in its newest week (two for one hour, one from the future, a high under its
  low, a price outside its own hour) is refused whole. Nothing is stored, so what was saved before stays, under its own
  date. An older impossible bar is left out by itself: one bad hour in June must not hold a company back until December.
- behind_reason: a US name whose newest bar is from an earlier session than the market's newest one is not scored. On
  28 December 2026 a company left Nasdaq, and for days its last price was scored again every half hour and counted
  as up to date.
- missing_hours: how many hourly bars the last few sessions are short of. It is counted in the run's log and holds nothing back: a
  halted stock really has no bar for the hours it did not trade.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable
from datetime import date, datetime, timedelta
from math import isfinite

from workers.stock_scanner.market_data import known_timezone
from workers.stock_scanner.models import Candle
from workers.stock_scanner.nyse_calendar import NEW_YORK, NYSE_EARLY_CLOSES, NYSE_HOLIDAYS, sessions_since

# The provider's clock and ours are not the same clock.
CLOCK_SKEW = timedelta(minutes=5)
# How far a price may sit outside its own hour's high and low before the bar is wrong and not only rounded.
RANGE_TOLERANCE = 0.01
# A fund that trades in every US session. When it has no newer bar either, the market did not trade (a closure the
# calendar does not know) or the source is behind for everybody, and neither says anything about one company.
MARKET_REFERENCE = "SPY"
HOURS_CHECKED_SESSIONS = 5
# The bars a scan still writes or measures a move from. A fault here refuses the set.
NEWEST = timedelta(days=7)
REFUSED_BARS_KEPT = 24
_HOURLY = "1h"


def _is_us_hourly(symbol: str, timeframe: str) -> bool:
    return timeframe == _HOURLY and known_timezone(symbol) == "America/New_York"


def _session(candle: Candle) -> date:
    return candle.candle_time.astimezone(NEW_YORK).date()


def newest_session(candles: list[Candle]) -> date | None:
    """The New York day of the newest bar, or None when there is none."""
    return _session(max(candles, key=lambda c: c.candle_time)) if candles else None


def _bar_fault(candle: Candle, now: datetime) -> str | None:
    """What is impossible about one bar, or None. A bar with no close is not a fault: it is left out later."""
    when = f"{candle.candle_time:%Y-%m-%d %H:%M} UTC"
    if candle.candle_time > now + CLOCK_SKEW:
        return f"the price source sent a bar from the future ({when})"
    if candle.volume is not None and candle.volume < 0:
        return f"the price source sent a negative volume for {when}"
    if candle.high is None or candle.low is None:
        return None
    if candle.high < candle.low:
        return f"the price source sent a high below the low for {when}"
    for price in (candle.open, candle.close):
        if price is not None and not candle.low * (1 - RANGE_TOLERANCE) <= price <= candle.high * (1 + RANGE_TOLERANCE):
            return f"the price source sent a price outside its own hour for {when}"
    return None


def checked_bars(candles: list[Candle], now: datetime) -> tuple[list[Candle], str | None]:
    """(the bars without the older impossible ones, why the whole set must be refused or None)."""
    times = Counter(candle.candle_time for candle in candles)
    newest = max(times, default=now) - NEWEST
    fit: list[Candle] = []
    for candle in candles:
        # Two bars for one hour: nothing says which of them is right.
        twice = f"the price source sent two bars for {candle.candle_time:%Y-%m-%d %H:%M} UTC" if times[candle.candle_time] > 1 else None
        fault = twice or _bar_fault(candle, now)
        if fault and candle.candle_time >= newest:
            return candles, fault
        if not fault:
            fit.append(candle)
    return fit, None


def refused_bars(candles: list[Candle], reason: str) -> list[list]:
    """The bars of a refused set worth a look: every bar for an hour the reason names, then the newest, up to
    REFUSED_BARS_KEPT, in the order they happened. Each is its time, open, high, low, close and volume."""
    def named(candle: Candle) -> bool:
        return f"{candle.candle_time:%Y-%m-%d %H:%M} UTC" in reason

    kept = sorted(candles, key=lambda c: (named(c), c.candle_time), reverse=True)[:REFUSED_BARS_KEPT]
    # Only a finite number can be saved: the source can send one that is not.
    return [
        [c.candle_time.isoformat(), *(value if value is not None and isfinite(value) else None for value in (c.open, c.high, c.low, c.close, c.volume))]
        for c in sorted(kept, key=lambda c: c.candle_time)
    ]


def behind_reason(
    symbol: str, timeframe: str, candles: list[Candle], now: datetime, market_session: Callable[[], date | None],
) -> str | None:
    """Why a US name is a session or more behind the market, or None. `market_session` gives the newest session the
    market reference has, and is asked only when this name looks behind."""
    newest = newest_session(candles)
    if newest is None or not _is_us_hourly(symbol, timeframe):
        return None
    missed = sessions_since(newest, now)
    if missed < 1:
        return None
    market = market_session()
    if market is None or market <= newest:
        return None
    return f"no new bar for {missed} trading day{'' if missed == 1 else 's'}, and the market has traded since"


def market_session_reader(provider, now: Callable[[], datetime]) -> Callable[[], date | None]:
    """Reads the market reference at most once a run. An unreadable or impossible answer is None: nothing is held on it."""
    kept: list[date | None] = []

    def read() -> date | None:
        if not kept:
            try:
                bars = provider.fetch_ohlcv(MARKET_REFERENCE, _HOURLY, 7)
                fit, fault = checked_bars(bars, now())
                kept.append(None if fault else newest_session([c for c in fit if c.close]))
            except Exception:  # noqa: BLE001 - the five-day rule in ticker_health still stands
                kept.append(None)
        return kept[0]

    return read


def missing_hours(symbol: str, timeframe: str, candles: list[Candle]) -> int:
    """Hourly bars the last few full US sessions are short of. The newest day is left out: it may still be trading."""
    if not candles or not _is_us_hourly(symbol, timeframe):
        return 0
    held: dict[date, set[datetime]] = {}
    for candle in candles:
        held.setdefault(_session(candle), set()).add(candle.candle_time)
    first, day, checked, short = min(held), max(held), 0, 0
    while checked < HOURS_CHECKED_SESSIONS:
        day -= timedelta(days=1)
        if day <= first:
            break
        if day.weekday() > 4 or day in NYSE_HOLIDAYS:
            continue
        checked += 1
        short += max(0, (4 if day in NYSE_EARLY_CLOSES else 7) - len(held.get(day, ())))
    return short
