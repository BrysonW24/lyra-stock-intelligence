"""Saves the accounts of US companies people have added themselves, for the Company health card on Portfolio.

The Company values step (./main.py) reads the companies Lyra scans, and so saves only theirs. A company someone adds by
hand is on Lyra's list of tickers with no stored price, so the card would never have its accounts. After its own reads the
step reads these too: one SEC request a company, at most MOST a morning, those with nothing saved first and then the ones
read longest ago. So is a share class the step does not read (BRK-B): the card shows it as it shows any other.

Same switch as the rest, ENABLE_SAVED_ACCOUNTS. The list says which companies, never whose. These are companies people
hold and the log is public, so it gives counts and never a ticker.
"""
from __future__ import annotations

import re
from typing import Any

from workers.company_value.accounts import TABLE, SavedAccounts, key
from workers.stock_scanner.log_safety import describe_error

MOST = 40
#: The tickers the card looks up: secTicker in src/lib/sec/identity.ts.
US_TICKER = re.compile(r"[A-Z]{1,5}([.-][A-C])?")
#: As many as fit in one request's address.
ASKED_AT_ONCE = 100


class AddedAccounts(SavedAccounts):
    NAMED = False

    def __init__(self, client: Any, **how: Any) -> None:
        super().__init__(client, **how)
        self.companies = self.chosen = 0
        self.trouble = "the step ended before it came to them"

    def due(self, symbols: list[str]) -> list[str]:
        """The ones to read this morning. None when the saved rows cannot be read: which have waited longest is then not known."""
        ours = {key(symbol): symbol for symbol in symbols if US_TICKER.fullmatch(symbol)}
        self.companies = len(ours)
        read_at: dict[str, str] = {}
        try:
            for start in range(0, len(ours), ASKED_AT_ONCE):
                some = list(ours)[start : start + ASKED_AT_ONCE]
                rows = self.client.table(TABLE).select("checksum, readAt:payload->>readAt").in_("checksum", some).execute().data or []
                read_at |= {row["checksum"]: row["readAt"] or "" for row in rows}
        except Exception as error:  # noqa: BLE001 - said in the log by line(); the step's own work is done by now
            self.trouble = f"the saved ones could not be looked up: {describe_error(error)}"
            return []
        self.trouble = ""
        chosen = sorted(ours, key=lambda one: (read_at.get(one, ""), one))[:MOST]
        self.chosen = len(chosen)
        return [ours[one] for one in chosen]

    def line(self) -> str:
        """For the public log: counts and a size."""
        if self.trouble:
            return f"::warning::Accounts of added companies: none read, {self.trouble}. The last good ones are kept."
        saved, not_read = len(self.sizes), self.chosen - len(self.sizes) - len(self.unsaved)
        said = (
            f"Accounts of added companies: {saved} of {self.companies} saved ({self.count['read']} with accounts, {self.count['none']} SEC has none for, "
            f"{self.count['unclear']} not clearly one company), {not_read} not read, {len(self.unsaved)} could not be saved; {sum(self.sizes.values()) / 1000:.0f} KB in all"
        )
        if self.companies > MOST:
            said += f"; the limit of {MOST} a morning was reached, {self.companies - MOST} wait for the next"
        return ("::warning::" if self.chosen and saved <= self.chosen / 2 else "") + said

