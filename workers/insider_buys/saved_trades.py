"""Saves the insider trades of each company Lyra scans, for the pages that show them, so none of them asks SEC.

The insider purchases job (./main.py) reads every Form 4 of the last seven days each morning after a US session and keeps
the purchases. This keeps what the stock page shows from the same documents: the market purchases and sales in the
company's six newest Form 4s of the last 90 days. It asks SEC for nothing. The app reads it back in
src/lib/sec/saved-trades.ts.

Off unless ENABLE_SAVED_INSIDER_TRADES is 'true': nothing is kept and nothing is written.

One row a company in small_cap_source_events (migration 025), replaced in place by a fixed id. Each morning's forms join
the ones already saved, and a form leaves when six newer ones are saved or its 90 days are up. A form with no market trade
is kept with an empty list, so it counts as read. Until enough mornings have passed, some of the six will not have been
read: the row says how many forms SEC lists for the 90 days, so the page can say how many were not. ./older_forms.py reads
the older ones once, by hand, so that the first mornings need not say it.
"""
from __future__ import annotations

import os
import re
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta
from typing import Any

from workers.company_measure.main import sec_ticker
from workers.emerging_winner.form4_source import FORM4_DOC_URL, parse_form4_xml
from workers.filing_summaries.saved_lists import TABLE, SavedLists
from workers.stock_scanner.log_safety import describe_error

#: As the page has them: WINDOW_DAYS and MAX_DOCS in src/lib/sec/form4.ts.
WINDOW_DAYS = 90
MOST_FILINGS = 6
#: The tickers the app looks up: secTicker in src/lib/sec/identity.ts. An ASX or Tokyo name files no Form 4.
US_TICKER = re.compile(r"[A-Z]{1,5}([.-][A-C])?")


def switched_on() -> bool:
    return os.environ.get("ENABLE_SAVED_INSIDER_TRADES", "").strip().lower() == "true"


def trades_in(text: str | None) -> list[dict[str, Any]] | None:
    """The market purchases and sales in one Form 4, or None when this is not a Form 4 that can be read: it would
    otherwise be saved for 90 days as a form with no trades."""
    try:
        root = ET.fromstring(re.sub(r'xmlns="[^"]+"', "", text or "", count=1))
    except ET.ParseError:
        return None
    return parse_form4_xml(text or "")["transactions"] if root.tag == "ownershipDocument" else None


def in_window(submissions: dict[str, Any], today: date) -> list[dict[str, str]]:
    """The Form 4s SEC lists for the last 90 days, newest first. Raises when the answer holds no list."""
    recent = submissions["filings"]["recent"]
    start = (today - timedelta(days=WINDOW_DAYS)).isoformat()
    columns = zip(recent["form"], recent["filingDate"], recent["accessionNumber"], recent["primaryDocument"])
    found = [{"filed": filed, "accession": accession, "doc": doc} for form, filed, accession, doc in columns if form == "4" and filed and accession and doc and filed > start]
    return sorted(found, key=lambda filing: filing["filed"], reverse=True)


def form_url(cik: int, filing: dict[str, str]) -> str:
    return FORM4_DOC_URL.format(cik=cik, accession_nodash=filing["accession"].replace("-", ""), doc=filing["doc"].split("/")[-1])


class SavedTrades(SavedLists):
    KEY = "sec-insider-trades"
    EVENT_TYPE = "insider_trades"
    TITLE = "Market purchases and sales by insiders, as the stock page shows them"
    WHAT = "Insider trades for the pages"
    #: Six forms of thirty trades each, the most a form holds, come to about 17 KB. Most companies are near 3 KB.
    MOST_BYTES = 20_000

    def __init__(self, client: Any) -> None:
        super().__init__(client)
        self.wanted: set[str] = set()
        #: The forms already saved, by company. None until they are read: without them a new row would lose the older forms.
        self.last: dict[str, dict[str, Any]] | None = None
        self.unloaded = "the saved ones were not read first"
        self.opened: dict[str, str | None] = {}

    def begin(self, symbols: list[str], now: datetime) -> None:
        """`symbols`: every company the scan covers. One SEC does not list has no Form 4s, and its page can say so."""
        self.wanted = {symbol for symbol in symbols if US_TICKER.fullmatch(symbol)}
        try:
            keys = [self.key(symbol) for symbol in sorted(self.wanted)]
            rows = self.client.table(TABLE).select("symbol, cik:payload->cik, filings:payload->filings").in_("checksum", keys).execute().data or []
            self.last = {row["symbol"]: row for row in rows}
        except Exception as error:  # noqa: BLE001 - said in the log by write(); the job's own work goes on
            self.unloaded = f"the saved ones were not read first: {describe_error(error)}"
            return
        for symbol in self.wanted:
            if sec_ticker(symbol) not in self.claims:
                self.heard(symbol, None, now)

    def key(self, symbol: str) -> str:
        """The app looks a share class up as SEC spells it, "BRK-B"."""
        return super().key(sec_ticker(symbol))

    def document(self, url: str, text: str | None) -> None:
        """One Form 4 of the company being read now, as SEC sent it, or None when it did not."""
        self.opened[url] = text

    def heard(self, symbol: str, submissions: Any, now: datetime) -> None:
        if self.last is not None:
            super().heard(symbol, submissions, now)
        self.opened = {}

    def row(self, symbol: str, state: str, read_at: str, cik: int | None = None, held: dict[str, Any] | None = None) -> dict[str, Any]:
        """A morning when SEC does not point to one company says so, and still carries the forms already collected: they
        took weeks to gather, and the next clear answer picks them up again."""
        last = (self.last or {}).get(symbol) or {}
        if held is None and last.get("cik") and last.get("filings"):
            return super().row(symbol, state, read_at, last["cik"], {"filings": last["filings"]})
        return super().row(symbol, state, read_at, cik, held)

    def held(self, symbol: str, submissions: dict[str, Any], cik: int, now: datetime) -> dict[str, Any]:
        window = in_window(submissions, now.date())
        last = (self.last or {}).get(symbol) or {}
        before = {filing["accession"]: filing for filing in last.get("filings") or []} if last.get("cik") == cik else {}
        filings = []
        for filing in window[:MOST_FILINGS]:
            url = form_url(cik, filing)
            trades = trades_in(self.opened.get(url))
            if trades is not None:
                filings.append({"accession": filing["accession"], "filed": filing["filed"], "url": url, "read_at": now.isoformat(timespec="seconds"), "transactions": trades})
            elif filing["accession"] in before:
                filings.append(before[filing["accession"]])
        return {"window": len(window), "filings": filings}

    def write(self) -> str:
        if self.last is None:
            return f"::warning::{self.WHAT}: not saved ({self.unloaded}). The last good ones are kept."
        return super().write()
