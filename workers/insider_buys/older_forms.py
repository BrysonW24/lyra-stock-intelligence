"""Saves the older insider forms once, so the stock page holds its 90 days from the first day.

The morning job (./saved_trades.py) saves the forms of the last seven days and adds to them each morning, so on its own a
page would say for weeks that some of a company's forms were not read. This reads each company's six newest Form 4s of the
last 90 days and saves the row the morning job would have come to.

Started by hand, once, before ENABLE_SAVED_INSIDER_TRADES is set (.github/workflows/older-insider-forms.yml). Unless
SAVE_OLDER_FORMS is 'true' it reads everything, says what it would add, and writes nothing.

It only adds rows. A company that has one is left as it is and not asked about, so it is safe to run twice, and a run that
stopped halfway carries on from there. A company with a form SEC did not send is not saved: it is left for the next run.

Its log is public: counts and a size, never a company.
"""
from __future__ import annotations

import json
import os
import time
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Callable

from workers.company_measure.main import sec_ticker
from workers.emerging_winner.submissions_source import fetch_submissions
from workers.emerging_winner.universe_source import cik_by_symbol
from workers.filing_summaries.saved_lists import TABLE
from workers.insider_buys.main import fetch_text
from workers.insider_buys.saved_trades import MOST_FILINGS, SavedTrades, form_url, in_window
from workers.stock_scanner.config import load_settings
from workers.stock_scanner.log_safety import describe_error
from workers.stock_scanner.supabase_repo import SupabaseRepository

#: SEC allows ten requests a second. The quickest of Lyra's other jobs asks for fewer than seven, and may be running too.
SPACING_SECONDS = 1.0
TIME_LIMIT_SECONDS = 20 * 60
STOP_AFTER_FAILED = 3


class NotRead(RuntimeError):
    """SEC did not send the company's list, or one of its forms."""


def saving() -> bool:
    return os.environ.get("SAVE_OLDER_FORMS", "").strip().lower() == "true"


def read_older(
    client: Any,
    symbols: list[str],
    *,
    save: bool,
    companies: Callable[..., Any] = cik_by_symbol,
    ask: Callable[[int], dict[str, Any] | None] = fetch_submissions,
    fetch: Callable[[str], str | None] = fetch_text,
    now: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
) -> tuple[str, int]:
    """(the line for the log, how many companies are left for another run)."""
    trades = SavedTrades(client)
    companies(heard=trades.companies)
    if not trades.claims:
        raise RuntimeError("SEC gave no company numbers")
    trades.begin(symbols, now())
    if trades.last is None:
        raise RuntimeError(trades.unloaded)
    there = trades.wanted.intersection(trades.last)
    due = [symbol for symbol in sorted(trades.wanted - there) if len(trades.claims.get(sec_ticker(symbol), ())) == 1]
    stop_at = clock() + TIME_LIMIT_SECONDS
    count: Counter[str] = Counter()
    failed_in_a_row = size = 0

    def asked(read: Callable[[Any], Any], what: Any) -> Any:
        sleep(SPACING_SECONDS)
        answer = read(what)
        if answer is None:
            raise NotRead
        return answer

    def row_of(symbol: str) -> dict[str, Any]:
        cik = next(iter(trades.claims[sec_ticker(symbol)]))
        submissions = asked(ask, cik)
        trades.opened = {}
        for filing in in_window(submissions, now().date())[:MOST_FILINGS]:
            url = form_url(cik, filing)
            trades.document(url, asked(fetch, url))
        return trades.row_for(symbol, submissions, now())

    for symbol in due:
        if failed_in_a_row == STOP_AFTER_FAILED or clock() >= stop_at:
            break
        try:
            row = row_of(symbol)
        except NotRead:
            failed_in_a_row += 1
            continue
        except Exception:  # noqa: BLE001 - an answer that does not hold what it should is one company's, and SEC did answer
            failed_in_a_row = 0
            continue
        failed_in_a_row = 0
        count[row["payload"]["state"]] += 1
        if row["payload"]["state"] != "listed":
            continue
        if save:
            # Written company by company, so a run that stops keeps what it read. A row the morning job saved meanwhile stays.
            client.table(TABLE).upsert(row, on_conflict="id", ignore_duplicates=True).execute()
        size += len(json.dumps(row, separators=(",", ":")))
        count["forms"] += len(row["payload"]["filings"])

    left = len(due) - count["listed"] - count["unclear"]
    said = (
        f"Older insider forms: {count['listed']} rows {'added' if save else 'would be added, nothing was written'}, {count['forms']} forms, {size / 1_000_000:.2f} MB; "
        f"{len(there)} companies had a row and were left as they are; {len(trades.wanted) - len(there) - len(due) + count['unclear']} are not clearly one company at SEC; "
        f"{left} left for another run"
    )
    return said, left


def main() -> None:
    repo = SupabaseRepository(load_settings())
    if not repo.enabled:
        print("::error::Older insider forms: no database is configured, so nothing was read.")
        raise SystemExit(1)
    try:
        said, left = read_older(repo.client, [ticker.symbol for ticker in repo.load_active_tickers()], save=saving())
    except Exception as error:  # noqa: BLE001 - said in plain words; what was already added stays, and the next run carries on
        print(f"::error::Older insider forms stopped: {describe_error(error)}. What was added stays; run it again to carry on.")
        raise SystemExit(1) from None
    print(f"::warning::{said}. Run it again to carry on." if left else said)
    if left:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
