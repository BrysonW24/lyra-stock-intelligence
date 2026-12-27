"""Saves the filing list of each company Lyra scans, for the pages and messages that show it, so none of them asks SEC.

Two jobs already read every one of these lists: the filing summaries late each evening in Sydney (./filing_summary.py)
and the insider purchases about 9:20am after each US session (workers/insider_buys). Each hands over SEC's answer as it
gets it, and this keeps the part the app uses. It asks SEC for nothing. The app reads it back in src/lib/sec/saved-filings.ts.

Off unless ENABLE_SAVED_FILING_LISTS is 'true': nothing is kept and nothing is written.

What is saved is SEC's own list in SEC's own columns, cut to the filings the app looks at: the forms /filings shows from
the last 30 days, and three years of reports and results. The app then works on it as it always has (filings-live.ts and
filing-index.ts), so there is one set of rules for what a filing says.

One row a company in small_cap_source_events (migration 025), replaced in place by a fixed id, so the table does not grow.
A small company that is also scanned has two rows: this one, and the one its own page reads (./small_companies.py).
A list that was not read, or could not be saved, leaves the last good one there with its own day, and an older read never
replaces a newer one.
"""
from __future__ import annotations

import json
import os
from collections import Counter
from datetime import date, datetime, timedelta
from typing import Any
from uuid import NAMESPACE_URL, uuid5

from workers.company_measure.main import own_ticker_state, sec_ticker, ticker_claims
from workers.emerging_winner.submissions_source import SUBMISSIONS_URL
from workers.emerging_winner.universe_source import SEC_TICKERS_URL
from workers.filing_summaries.filing_summary import FORMS, scanned_symbols
from workers.stock_scanner.log_safety import describe_error

TABLE = "small_cap_source_events"
COLUMNS = ("accessionNumber", "filingDate", "reportDate", "acceptanceDateTime", "form", "primaryDocument", "items")
#: A little more than the app's own windows (30 days in filings-live.ts, 1,150 in filing-index.ts), which it applies itself.
#: Cut any shorter than those, the app would say a report was never filed when it had been.
RECENT_DAYS = 31
REPORT_DAYS = 1_160
REPORTS = ("10-K", "10-Q", "20-F")
RESULTS = "2.02"


class TooLarge(ValueError):
    """The part the pages use is far larger than it should ever be, so something in the answer is wrong."""


def switched_on() -> bool:
    return os.environ.get("ENABLE_SAVED_FILING_LISTS", "").strip().lower() == "true"


def _day(text: str) -> date | None:
    try:
        return date.fromisoformat(text) if len(text) == 10 else None
    except ValueError:
        return None


def _is_report(filing: dict[str, str]) -> bool:
    kind = filing["form"].removesuffix("/A")
    return kind in REPORTS or (kind == "8-K" and RESULTS in [item.strip() for item in filing["items"].split(",")])


def _columns(filings: list[dict[str, str]]) -> dict[str, list[str]]:
    return {name: [filing[name] for filing in filings] for name in COLUMNS}


def cut(submissions: dict[str, Any], today: date) -> dict[str, Any]:
    """The part of SEC's list the app uses. Raises when the answer holds no list."""
    recent = submissions["filings"]["recent"]
    held = {name: recent.get(name) or [] for name in COLUMNS}
    filings = [
        {name: str(values[i] or "") if i < len(values) else "" for name, values in held.items()}
        for i in range(len(recent["form"]))
    ]
    since, back_to = today - timedelta(days=RECENT_DAYS), today - timedelta(days=REPORT_DAYS)
    days = [_day(filing["filingDate"]) for filing in filings]
    # The oldest line of SEC's list, whatever its form: it says how far back the list goes, so the app can tell a report
    # that was never filed from one it cannot see.
    oldest = min((day for day in days if day), default=None)
    kept_oldest = days.index(oldest) if oldest else None
    older = submissions["filings"].get("files")
    return {
        "recent": _columns([filing for filing, day in zip(filings, days) if filing["form"] in FORMS and day and day >= since]),
        # A report with no readable day is kept: the app takes it for a hole in the list, never for a report not filed.
        "reports": _columns([filing for i, (filing, day) in enumerate(zip(filings, days)) if i == kept_oldest or (_is_report(filing) and (day is None or day >= back_to))]),
        # True when SEC says it holds nothing older than this list.
        "whole": isinstance(older, list) and not older,
    }


def size_of(saved: dict[str, Any]) -> int:
    """Bytes of a row's payload. A figure that is not a number raises: the database would refuse every company's row for it."""
    return len(json.dumps(saved["payload"], separators=(",", ":"), allow_nan=False))


class SavedLists:
    """Takes each company's list as its job reads it, then writes them in one request. Never raises: the job's own work comes first.

    workers/insider_buys/saved_trades.py saves the insider trades the same way, with its own `held` and names."""

    KEY = "sec-scanned-filings"
    EVENT_TYPE = "scanned_filing_list"
    TITLE = "Filed with the SEC, as the filing pages and messages show it"
    WHAT = "Filing lists for the pages"
    #: A list comes to about 5 KB. Three times that is not what the pages show, and the database has little room.
    MOST_BYTES = 15_000

    def __init__(self, client: Any) -> None:
        self.client = client
        #: Every company number SEC gives each ticker, so one it gives to two companies is never guessed. Nothing is kept without it.
        self.claims: dict[str, set[int]] = {}
        self.wanted = set(scanned_symbols())
        self.rows: dict[str, dict[str, Any]] = {}
        self.unread: set[str] = set()
        self.too_large: set[str] = set()

    def companies(self, listing: Any) -> None:
        """SEC's list of every ticker and its company number, as the job read it."""
        self.claims = ticker_claims(listing)

    def heard(self, symbol: str, submissions: Any, now: datetime) -> None:
        """`submissions` is SEC's answer about the company, or None when there was none."""
        if symbol not in self.wanted or not self.claims:
            return
        try:
            self.rows[symbol] = self.row_for(symbol, submissions, now)
            self.unread.discard(symbol)
        except TooLarge:
            self.too_large.add(symbol)
        except Exception:  # noqa: BLE001 - an answer with no list in it is a list not read: the last good one stays
            if symbol not in self.rows:
                self.unread.add(symbol)

    def key(self, symbol: str) -> str:
        return f"{self.KEY}:{symbol}"

    def row(self, symbol: str, state: str, read_at: str, cik: int | None = None, held: dict[str, Any] | None = None) -> dict[str, Any]:
        key = self.key(symbol)
        return {
            # The same id every time, so a company's row is replaced and never added to.
            "id": str(uuid5(NAMESPACE_URL, key)),
            "checksum": key,
            "source_type": "regulator",
            "source_name": "SEC EDGAR",
            "source_url": SEC_TICKERS_URL if cik is None else SUBMISSIONS_URL.format(cik=cik),
            "symbol": symbol,
            "event_type": self.EVENT_TYPE,
            "title": self.TITLE,
            "payload": {"state": state, "readAt": read_at, **({} if cik is None else {"cik": cik}), **(held or {})},
        }

    def held(self, symbol: str, submissions: dict[str, Any], cik: int, now: datetime) -> dict[str, Any]:
        """What the app needs of SEC's answer about the one company it is about. Raises when the answer does not hold it."""
        return {"tickers": [str(ticker) for ticker in submissions.get("tickers") or []], **cut(submissions, now.date())}

    def row_for(self, symbol: str, submissions: Any, now: datetime) -> dict[str, Any]:
        read_at = now.isoformat(timespec="seconds")
        ciks = self.claims.get(sec_ticker(symbol), set())
        if len(ciks) != 1:
            return self.row(symbol, "unclear" if ciks else "not-listed", read_at)
        cik = next(iter(ciks))
        # An answer about another company, or one that does not list this ticker, is never saved as this company's.
        if int(submissions["cik"]) != cik or own_ticker_state(symbol, submissions) == "other tickers only":
            return self.row(symbol, "unclear", read_at)
        # Every company SEC lists has filed something. An empty list is an answer gone wrong, and would clear what is saved.
        if not submissions["filings"]["recent"]["form"]:
            raise ValueError("SEC's list is empty")
        saved = self.row(symbol, "listed", read_at, cik, self.held(symbol, submissions, cik, now))
        if size_of(saved) > self.MOST_BYTES:
            raise TooLarge(symbol)
        return saved

    def older(self, rows: list[dict[str, Any]]) -> set[str]:
        """The ids of the rows here that were read before the one already saved: the two jobs can overlap."""
        keys = [saved["checksum"] for saved in rows]
        there = self.client.table(TABLE).select("checksum, readAt:payload->>readAt").in_("checksum", keys).execute().data or []
        read_at = {entry["checksum"]: datetime.fromisoformat(entry["readAt"]) for entry in there}
        return {saved["id"] for saved in rows if saved["checksum"] in read_at and datetime.fromisoformat(saved["payload"]["readAt"]) < read_at[saved["checksum"]]}

    def write(self) -> str:
        """Saves what was heard and returns the line for the public log: counts, a size and tickers."""
        rows = list(self.rows.values())
        try:
            older = self.older(rows) if rows else set()
            newest = [saved for saved in rows if saved["id"] not in older]
            if newest:
                self.client.table(TABLE).upsert(newest, on_conflict="id").execute()
        except Exception as error:  # noqa: BLE001 - the last good lists stay, under their own day
            return f"::warning::{self.WHAT}: not saved ({describe_error(error)}). The last good ones are kept."
        states = Counter(saved["payload"]["state"] for saved in rows)
        size = sum(size_of(saved) for saved in rows)
        said = (
            f"{self.WHAT}: {len(rows)} of {len(self.wanted)} saved ({states['listed']} with a list, {states['not-listed']} SEC does not list, "
            f"{states['unclear']} not clearly one company), {size / 1000:.0f} KB in all"
        )
        if older:
            said += f"; {len(older)} of them left as they were, read more lately by the other job"
        if self.too_large:
            said += f"; FAILED, over {self.MOST_BYTES // 1000} KB, last good list kept: {', '.join(sorted(self.too_large))}"
        if self.unread:
            said += f"; not read, last good list kept: {', '.join(sorted(self.unread))}"
        # This never turns the run red, so a night when most were not saved has to be said out loud.
        return ("::warning::" if len(rows) <= len(self.wanted) / 2 else "") + said
