"""Reads the filing list of each company Lyra scans once more, at about 8:20am Sydney, so the 8:45am message has it.

The other two jobs that save these lists (./saved_lists.py) run at about 10:50pm and 9:20am. In Sydney's summer Wall Street
closes at 8am, so without this read a company that reported results overnight would be missing from the 8:45am message.

One SEC request a company and one for SEC's list of tickers, about 64, half a second apart: two a second at most, where SEC
allows ten, and no other job of ours asks SEC at this hour. It gives up after three companies in a row go unanswered.

Whatever goes wrong, the last good lists stay and the message is built from those. Nothing here, and nothing in the message,
asks SEC a second time.

Same switch as the rest, ENABLE_SAVED_FILING_LISTS.
"""
from __future__ import annotations

import time
from collections.abc import Callable
from datetime import datetime, time as clock_time, timezone
from typing import Any
from zoneinfo import ZoneInfo

from workers.company_measure.main import sec_ticker
from workers.emerging_winner.submissions_source import fetch_submissions
from workers.emerging_winner.universe_source import cik_by_symbol
from workers.filing_summaries.saved_lists import SavedLists, switched_on
from workers.stock_scanner.config import load_settings
from workers.stock_scanner.supabase_repo import SupabaseRepository

SYDNEY = ZoneInfo("Australia/Sydney")
#: GitHub's clock does not move for daylight saving. In winter this start falls at 7:20am, and the nightly job saves the
#: lists before 8:45am by itself. A start later than the message is no use to it, and the nightly job is about to run.
FROM, UNTIL = clock_time(8, 0), clock_time(8, 45)
SPACING_SECONDS = 0.5
#: The lists are written in one go at the end, so a slow morning still has to end before the message.
LONGEST_SECONDS = 300
SILENT_IN_A_ROW = 3


def in_time(now: datetime) -> bool:
    return FROM <= now.astimezone(SYDNEY).time() < UNTIL


def read_lists(
    lists: SavedLists,
    now: datetime,
    *,
    listing: Callable[..., Any] = cik_by_symbol,
    ask: Callable[[int], Any] = fetch_submissions,
    sleep: Callable[[float], None] = time.sleep,
    clock: Callable[[], float] = time.monotonic,
) -> str:
    """Asks SEC for each company's list, saves what came, and returns the line for the public log."""
    started, silent = clock(), 0
    listing(heard=lists.companies)
    for symbol in sorted(lists.wanted):
        numbers = lists.claims.get(sec_ticker(symbol), set())
        answer = None
        # A ticker SEC gives to no company, or to two, is saved as that and costs no request.
        if len(numbers) == 1 and silent < SILENT_IN_A_ROW and clock() - started < LONGEST_SECONDS:
            sleep(SPACING_SECONDS)
            answer = ask(next(iter(numbers)))
            silent = 0 if answer else silent + 1
        lists.heard(symbol, answer, now)
    return lists.write()


def main(now: datetime | None = None) -> None:
    now = now or datetime.now(timezone.utc)
    if not switched_on():
        print("Off: ENABLE_SAVED_FILING_LISTS is not true. SEC was not asked.")
        return
    if not in_time(now):
        print(f"It is {now.astimezone(SYDNEY):%H:%M} in Sydney, outside {FROM:%H:%M} to {UNTIL:%H:%M}. SEC was not asked: the nightly job saves these lists.")
        return
    repo = SupabaseRepository(load_settings())
    if not repo.enabled or repo.client is None:
        print("::warning::The database is not set up, so nothing was read.")
        return
    said = read_lists(SavedLists(repo.client), now)
    print(said)
    # The message goes out either way, from the last good lists. The owner is told, since nobody else would notice.
    if said.startswith("::warning::"):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
