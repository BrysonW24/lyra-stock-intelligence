"""What a Strong setup came to when its company was bought before the setup's days were up.

THE RULE, set by the owner on 31 December 2026, before any result it applies to. Such a setup has no price of its own on
the day its result is due, so the market test left it out. For a result due on or after BOUGHT_OUT_COUNT_FROM it counts at
what one share was worth when the listing ended (`final` in contracts/ended-listings.json), or, when nobody has read that,
at the company's last close before that day. The money then stands still until the result is due, and both yardsticks run
over the setup's full days, as they do for every other setup. A result due before that day stays left out, and the page
says how many are.

It is kept apart from the ordinary results, inside the row's `sample_horizon_bars`, so only what asks for it can count it:
the market test (src/lib/score-test.ts) and the ideas card beside it (src/lib/picks-proof.ts). No message reads it.

Left out still: a ticker that only changed its letters, a setup flagged once the listing had ended, one with a split in
its days, and one whose last close is more than a long weekend older than the end.
"""

from __future__ import annotations

from datetime import datetime, time
from typing import Any, Mapping

from workers.stock_scanner.ended_listings import ENDED, ended_on
from workers.stock_scanner.outcome_baseline import LEAVERS_COUNT_FROM, CloseSeries, Yardsticks
from workers.stock_scanner.outcome_days import HORIZON_DAYS, exchange_day, exchange_zone, result_time

# The same day the average scanned stock starts to count the names that left.
BOUGHT_OUT_COUNT_FROM = LEAVERS_COUNT_FROM
# The key in a stored row's `sample_horizon_bars`: {"20d": {"return", "scan", "index", "priced"}}.
BOUGHT_OUT = "bought_out"
STRONG = "strong_setup"


def _value_of_one_share(symbol: str, start: datetime, closes: CloseSeries | None) -> tuple[float, str] | None:
    """What one share was worth when the listing ended, and where that was read. None when it cannot be told."""
    ended = ended_on(symbol)
    if ended is None or closes is None:
        return None
    end = datetime.combine(ended, time(0), tzinfo=exchange_zone(symbol))
    # From the day it ended the letters can stand for another company, so none of those prices is this one's.
    own = CloseSeries.build((at, close) for at, close in zip(closes.times, closes.closes) if exchange_day(symbol, at) < ended)
    if own.split_between(start, end):
        return None
    final = ENDED[symbol.upper()].get("final")
    if final is not None:
        return float(final["worth"]), "final"
    last = own.close_at(end)
    return None if last is None else (last, "last_close")


def bought_out_results(
    record: Mapping[str, Any],
    start: datetime,
    closes: CloseSeries | None,
    yardsticks: Yardsticks | None,
    now: datetime,
) -> dict[str, dict[str, Any]]:
    """Each result of one row that counts by the rule above, with its yardsticks. Empty for every other row.

    `record` is the row about to be stored. What it already holds is never blanked by a night that could not read a price.
    """
    symbol = str(record["symbol"])
    listing = ENDED.get(symbol.upper())
    marker = record.get("sample_horizon_bars")
    saved = marker.get(BOUGHT_OUT) if isinstance(marker, dict) else None
    results: dict[str, dict[str, Any]] = {h: dict(one) for h, one in saved.items()} if isinstance(saved, dict) else {}
    if record["signal_status"] != STRONG or listing is None or listing["now"] is not None or yardsticks is None:
        return results
    ended = ended_on(symbol)
    entry = record.get("entry_price")
    if ended is None or not entry or entry <= 0 or exchange_day(symbol, start) >= ended:
        return results
    worth = _value_of_one_share(symbol, start, closes)
    if worth is None:
        return results
    value, priced = worth
    for horizon, days in HORIZON_DAYS.items():
        due = result_time(symbol, start, days)
        if due is None or due < BOUGHT_OUT_COUNT_FROM or due > now or exchange_day(symbol, due) < ended:
            continue
        if record.get(f"return_{horizon}") is not None:
            continue
        old = results.get(horizon, {})
        scan, index = yardsticks.between(start, due)
        results[horizon] = {
            "return": (value - entry) / entry * 100,
            "scan": old.get("scan") if scan is None else scan,
            "index": old.get("index") if index is None else index,
            "priced": priced,
        }
    return results
