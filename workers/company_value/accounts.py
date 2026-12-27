"""Saves each company's accounts for the pages that show them: its yearly figures, its last eight quarters, five years of
sales, three years of profit and its profit a share, each with the filing it came from and the day that was filed.

A page never asks SEC. The Company values step (./main.py) already reads every company's accounts file each morning it
runs, so this keeps what the pages need from that same read and asks SEC for nothing more. The app reads it back in
src/lib/sec/saved-accounts.ts.

Off unless ENABLE_SAVED_ACCOUNTS is 'true': nothing is worked out and nothing is written.

One row a company in small_cap_source_events (migration 025), replaced in place by a fixed id, so the table does not grow.
The table was made for small companies. Since this job it holds large ones too: `event_type` tells the two kinds of row
apart, `company_accounts` here and `filing_list` for a small company's filings (workers/filing_summaries).

A company SEC did not answer for, or whose figures could not be worked out, keeps its last good row and that row's day.
Two kinds of name are not saved here, because the step does not read their file: one with no stored price, and one share
class of several (BRK-B). ./added.py reads those.
"""
from __future__ import annotations

import json
import os
import subprocess
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Any, Callable
from uuid import NAMESPACE_URL, uuid5

from workers.company_measure.main import sec_ticker
from workers.emerging_winner.edgar_source import COMPANY_FACTS_URL
from workers.emerging_winner.universe_source import SEC_TICKERS_URL
from workers.stock_scanner.logger import get_logger

LOGGER = get_logger("company_value")

TABLE = "small_cap_source_events"
EVENT_TYPE = "company_accounts"
ROOT = Path(__file__).resolve().parents[2]
WORK_OUT_SECONDS = 10
#: What the pages show comes to about 6 KB. A row twice that is not what they show, and the database has little room.
MOST_BYTES = 12_000
#: SEC was not heard about this company tonight.
NOT_READ = object()


def switched_on() -> bool:
    return os.environ.get("ENABLE_SAVED_ACCOUNTS", "").strip().lower() == "true"


def work_out(facts: dict[str, Any], read_at: str) -> dict[str, Any]:
    """The figures the pages show, by the app's own sums (src/lib/sec/account-figures.ts), so there is one set of them."""
    done = subprocess.run(  # noqa: S603, S607 - a fixed script of this repository
        ["node", "--no-warnings", "scripts/account-figures.mjs", read_at],
        cwd=ROOT, input=json.dumps(facts), capture_output=True, text=True, timeout=WORK_OUT_SECONDS, check=True,
    )  # fmt: skip
    return json.loads(done.stdout)


def key(symbol: str) -> str:
    return f"sec-accounts:{sec_ticker(symbol)}"


def row(symbol: str, state: str, read_at: str, cik: int | None = None, figures: dict[str, Any] | None = None) -> dict[str, Any]:
    ticker = sec_ticker(symbol)
    return {
        # The same id every time, so a company's row is replaced and never added to.
        "id": str(uuid5(NAMESPACE_URL, key(symbol))),
        "checksum": key(symbol),
        "source_type": "regulator",
        "source_name": "SEC EDGAR",
        "source_url": SEC_TICKERS_URL if cik is None else COMPANY_FACTS_URL.format(cik=cik),
        "symbol": ticker,
        "event_type": EVENT_TYPE,
        "title": "Accounts filed with the SEC, as the pages show them",
        "payload": {"state": state, "readAt": read_at, **({} if cik is None else {"cik": cik}), **(figures or {})},
    }


class SavedAccounts:
    """Saves one company at a time, straight after the job has read it, and says at the end how it went."""

    #: The public log may name the companies Lyra scans.
    NAMED = True

    def __init__(self, client: Any, work_out: Callable[[dict[str, Any], str], dict[str, Any]] = work_out) -> None:
        self.client, self.work_out = client, work_out
        self.count: Counter[str] = Counter()
        self.sizes: dict[str, int] = {}
        self.unsaved: list[str] = []

    def save(self, symbol: str, ciks: set[int], reply: Any, now: datetime) -> None:
        """`reply` is SEC's accounts file, None when SEC holds none, or NOT_READ. Never raises: the job's own rows come first."""
        try:
            row_now = self.row_for(symbol, ciks, reply, now.isoformat(timespec="seconds"))
            if row_now is None:
                self.count["not read"] += 1
                return
            size = len(json.dumps(row_now["payload"], separators=(",", ":")))
            if size > MOST_BYTES:
                raise ValueError(f"{size} bytes is more than the pages show")
            self.client.table(TABLE).upsert(row_now, on_conflict="id").execute()
            self.count[row_now["payload"]["state"]] += 1
            self.sizes[symbol] = size
        except Exception as error:  # noqa: BLE001 - one company must not stop the rest; its last good row stays
            LOGGER.info("saved accounts %s: %s", symbol if self.NAMED else "of an added company", type(error).__name__)
            self.unsaved.append(symbol)

    def row_for(self, symbol: str, ciks: set[int], reply: Any, read_at: str) -> dict[str, Any] | None:
        if len(ciks) != 1:
            return row(symbol, "unclear" if ciks else "none", read_at)
        if reply is NOT_READ:
            return None
        cik = next(iter(ciks))
        if reply is None:
            return row(symbol, "none", read_at)
        # Another company's file is never saved as this one's.
        if str(reply.get("cik", "")).lstrip("0") != str(cik):
            return row(symbol, "unclear", read_at)
        return row(symbol, "read", read_at, cik, self.work_out(reply, read_at))

    def line(self) -> str:
        """For the public log: counts, sizes and tickers, never a figure."""
        saved = sum(self.sizes.values())
        said = f"Accounts for the pages: {len(self.sizes)} saved ({self.count['read']} with accounts, {self.count['none']} SEC has none for, {self.count['unclear']} not clearly one company), {self.count['not read']} not read"
        if self.sizes:
            largest = max(self.sizes, key=lambda symbol: self.sizes[symbol])
            said += f"; {saved / 1000:.0f} KB in all, largest {largest} at {self.sizes[largest] / 1000:.1f} KB"
        if self.unsaved:
            said += f"; not saved, last good row kept: {', '.join(sorted(self.unsaved))}"
        # This step never turns the run red, so a morning when most were not saved has to be said out loud.
        trouble = not self.sizes or len(self.unsaved) + self.count["not read"] > len(self.sizes)
        return ("::warning::" if trouble else "") + said
