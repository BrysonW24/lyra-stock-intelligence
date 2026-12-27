"""Saves the insider trades of each company Lyra scans, for the pages that show them, so none of them asks SEC.

The insider purchases job (./main.py) reads every Form 4 of the last seven days each morning after a US session and keeps
the purchases. This keeps what the stock page shows from the same documents: the market purchases and sales in the
company's six newest Form 4s of the last 90 days. It asks SEC for nothing. The app reads it back in
src/lib/sec/saved-trades.ts.

Off unless ENABLE_SAVED_INSIDER_TRADES is 'true': nothing is kept and nothing is written.

One row a company in small_cap_source_events (migration 025), replaced in place by a fixed id. Each morning's forms join
the ones already saved, and a form leaves when six newer ones are saved or its 90 days are up. A form with no market trade
is kept with an empty list, so it counts as read. Each form also keeps the person's role and whether the trades were planned
ahead, never who they are: no page shows either yet, and a form is not read twice. After a stop, the older forms the job
reads to catch up are saved as well. Until enough mornings have passed, some of the six will not have been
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
from workers.filing_summaries.saved_lists import TABLE, SavedLists, size_of
from workers.stock_scanner.log_safety import describe_error

#: As the page has them: WINDOW_DAYS and MAX_DOCS in src/lib/sec/form4.ts.
WINDOW_DAYS = 90
MOST_FILINGS = 6
#: The tickers the app looks up: secTicker in src/lib/sec/identity.ts. An ASX or Tokyo name files no Form 4.
US_TICKER = re.compile(r"[A-Z]{1,5}([.-][A-C])?")


def switched_on() -> bool:
    return os.environ.get("ENABLE_SAVED_INSIDER_TRADES", "").strip().lower() == "true"


def is_true(text: str | None) -> bool:
    return (text or "").strip().lower() in ("1", "true")


def role_in(root: ET.Element) -> str:
    """What the person filing is to the company. A joint filing names a person and their funds: the first one stands for it."""
    relation = root.find("reportingOwner/reportingOwnerRelationship")
    for field, role in (("isOfficer", "officer"), ("isDirector", "director"), ("isTenPercentOwner", "large owner")):
        if relation is not None and is_true(relation.findtext(field)):
            return role
    return "other"


def planned_in(root: ET.Element) -> bool:
    """Whether the form says its trades were made under a plan set in advance."""
    return is_true(root.findtext("aff10b5One"))


def read_form(text: str | None) -> dict[str, Any] | None:
    """What is kept of one Form 4: the role, whether it was planned, and the market purchases and sales. None when this is
    not a Form 4 that can be read: it would otherwise be saved for 90 days as a form with no trades."""
    try:
        root = ET.fromstring(re.sub(r'xmlns="[^"]+"', "", text or "", count=1))
    except ET.ParseError:
        return None
    if root.tag != "ownershipDocument":
        return None
    return {"role": role_in(root), "planned": planned_in(root), "transactions": parse_form4_xml(text or "")["transactions"]}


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
    #: Six forms of thirty trades each come to about 17 KB. Most companies are near 3 KB. A row over this leaves out its oldest forms.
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
            payload = self.rows[symbol]["payload"] if symbol in self.rows else {}
            if "filings" in payload:
                # The catch-up after a stop can come to the company again: what it finds joins these.
                self.last[symbol] = {"cik": payload["cik"], "filings": payload["filings"]}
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
            form = read_form(self.opened.get(url))
            if form is not None:
                filings.append({"accession": filing["accession"], "filed": filing["filed"], "url": url, "read_at": now.isoformat(timespec="seconds"), **form})
            elif filing["accession"] in before:
                filings.append(before[filing["accession"]])
        held = {"window": len(window), "filings": filings}
        # A busy seller's row can be too big. Its oldest form goes, and counts as not read, so the newest are still shown.
        while len(filings) > 1 and size_of(self.row(symbol, "listed", now.isoformat(timespec="seconds"), cik, held)) > self.MOST_BYTES:
            filings.pop()
        return held

    def write(self) -> str:
        if self.last is None:
            return f"::warning::{self.WHAT}: not saved ({self.unloaded}). The last good ones are kept."
        return super().write()
