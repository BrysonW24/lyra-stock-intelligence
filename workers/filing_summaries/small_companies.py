"""Save what each small company filed with the SEC in the last 30 days, for its page at /small-caps/<symbol>.

Run: python -m workers.filing_summaries.small_companies   (.github/workflows/filing-summaries.yml, nightly)

A page never asks the SEC. This job asks once a night, and the page shows what was saved and when it was read
(src/lib/sec/company-filings.ts).

Off unless ENABLE_SMALL_FILINGS is 'true': nothing is asked for and nothing is written.

What is saved is the SEC's own index, for the forms /filings lists: the form, the day, the item numbers and the link.
One row a company in small_cap_source_events (migration 025), replaced in place, so the table does not grow.

A read that fails saves nothing, so the last good list stays, with its own day. The SEC saying "too many requests" or
"forbidden" ends the run, and so do five failed reads in a row: it is asked again the next night.
"""
from __future__ import annotations

import json
import os
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from uuid import NAMESPACE_URL, uuid5

from workers.company_facts.main import Reader, Refused, company_numbers
from workers.company_measure.main import own_ticker_state
from workers.emerging_winner.submissions_source import SUBMISSIONS_URL
from workers.emerging_winner.universe_source import SEC_TICKERS_URL
from workers.filing_summaries.filing_summary import recent_filings
from workers.stock_scanner.config import load_settings
from workers.stock_scanner.log_safety import describe_error
from workers.stock_scanner.logger import get_logger
from workers.stock_scanner.supabase_repo import SupabaseRepository

LOGGER = get_logger("small_filings")

TABLE = "small_cap_source_events"
WINDOW_DAYS = 30
# The app's own list: a company here in one of these sizes has a page (src/lib/small-cap-research.ts).
COMPANIES = Path(__file__).resolve().parents[2] / "src" / "lib" / "generated" / "theme-companies.json"
SIZES = ("small", "micro")


def switched_on() -> bool:
    return os.environ.get("ENABLE_SMALL_FILINGS", "").strip().lower() == "true"


def small_companies() -> dict[str, str]:
    """{ticker: name} for every company with a page at /small-caps/<symbol>."""
    return {c["symbol"]: c["name"] for c in json.loads(COMPANIES.read_text(encoding="utf-8")) if c["sizeBucket"] in SIZES}


def filing_list(symbol: str, cik: int, reply: str | None, now: datetime) -> tuple[str, list[dict[str, str]]] | None:
    """(state, filings newest first) from the SEC's answer about one company, or None when there is no list in it."""
    try:
        submissions = json.loads(reply or "")
        recent = submissions["filings"]["recent"]
        items = dict(zip(recent["accessionNumber"], recent.get("items") or []))
        # An answer about another company, or one that does not list this ticker, is never shown as this company's.
        if int(submissions["cik"]) != cik or own_ticker_state(symbol, submissions) == "other tickers only":
            return "unclear", []
    except (ValueError, KeyError, TypeError, AttributeError):
        return None
    found = recent_filings(symbol, cik, submissions, now.date() - timedelta(days=WINDOW_DAYS - 1))
    newest_first = sorted(found, key=lambda filing: filing.filed, reverse=True)
    return "listed", [{"form": f.form, "filed": f.filed, "items": items.get(f.accession) or "", "url": f.url} for f in newest_first]


def row(symbol: str, name: str, state: str, filings: list[dict[str, str]], source_url: str, now: datetime) -> dict[str, Any]:
    key = f"sec-filings:{symbol}"
    return {
        # The same id every night, so a company's row is replaced and never added to.
        "id": str(uuid5(NAMESPACE_URL, key)),
        "checksum": key,
        "source_type": "regulator",
        "source_name": "SEC EDGAR",
        "source_url": source_url,
        "symbol": symbol,
        "company_name": name,
        "event_type": "filing_list",
        "title": "Filed with the SEC in the 30 days before it was read",
        "payload": {"state": state, "readAt": now.isoformat(timespec="seconds"), "filings": filings},
    }


def read_all(companies: dict[str, str], reader: Reader, now: datetime) -> tuple[list[dict[str, Any]], Counter[str], str | None]:
    """(a row for each company that was read, counts, why it stopped early or None)."""
    rows: list[dict[str, Any]] = []
    counts: Counter[str] = Counter(companies=len(companies))
    try:
        numbers, shared = company_numbers(json.loads(reader.sec(SEC_TICKERS_URL) or "{}"), list(companies))
        if not numbers:
            return rows, counts, "SEC gave no company numbers"
        for symbol, name in companies.items():
            cik = numbers.get(symbol)
            source_url = SEC_TICKERS_URL if cik is None else SUBMISSIONS_URL.format(cik=cik)
            read = ("unclear" if symbol in shared else "not-listed", []) if cik is None else filing_list(symbol, cik, reader.sec(source_url), now)
            if read is None:
                counts["failed"] += 1
                continue
            state, filings = read
            counts[state] += 1
            counts["filings"] += len(filings)
            rows.append(row(symbol, name, state, filings, source_url, now))
    except Refused as refused:
        return rows, counts, f"SEC: {refused}"
    return rows, counts, None


def main() -> None:
    if not switched_on():
        print("::notice::small companies' filings are off (ENABLE_SMALL_FILINGS is not 'true'), so nothing was asked for or written.")
        return
    repo = SupabaseRepository(load_settings())
    if not repo.enabled:
        print("::notice::small companies' filings skipped: the database is not set, so there is nowhere to save them.")
        return
    run_id = repo.create_run("small_filings", "1d")
    try:
        rows, counts, stopped = read_all(small_companies(), Reader(), datetime.now(timezone.utc))
        if rows:
            repo.client.table(TABLE).upsert(rows, on_conflict="id").execute()
        # A night when the SEC answered for few of them must not look like a good one.
        failed = stopped is not None or counts["failed"] > counts["companies"] / 2
        LOGGER.info("small_filings: %s saved=%s stopped=%s", dict(counts), len(rows), stopped)
        repo.finish_run(run_id, status="failed" if failed else "success", payload={**counts, "saved": len(rows), "stopped_early": stopped})
    except Exception as exc:
        repo.finish_run(run_id, status="failed", error_message=describe_error(exc))
        LOGGER.error("Small companies' filings failed: %s", describe_error(exc))
        raise SystemExit(1) from None
    if failed:
        raise SystemExit(f"small companies' filings: saved {len(rows)} of {counts['companies']} ({stopped or 'most reads failed'}); asked again tomorrow")


if __name__ == "__main__":
    main()
