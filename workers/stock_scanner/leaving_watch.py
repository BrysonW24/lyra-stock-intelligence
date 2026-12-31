"""Has a scanned company left the market, or is one half switched off?

A takeover used to be found by its silence: the price stopped, and five trading days later price_watch.py named it. The
exchange says so itself on the day, in a Form 25 at SEC, and the insider job already reads every scanned company's list
of filings each night. It keeps any such notice on its run record (`leaving`), and this names it.

A notice is a reason to look, never a decision: a company also files one for a bond, or to move to another exchange. So
nothing is switched off here. What to do about one: read the company's own notice, then add it to
contracts/ended-listings.json. That stops its scan, scores and alerts, and tells the people who hold it why.

Named on the night it is first seen, then on Fridays while it is still scanned: a run that is red every night hides the
next thing to break. Three loose ends are said on Fridays too: a name on the list still switched on in the database, a
new ticker nobody scans, and names switched off with no reason on the list. The last is a count only: such a name may
have been added by one reader, and this log is public.

Run: python -m workers.stock_scanner.leaving_watch   (.github/workflows/nightly-maintenance.yml)
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from workers.stock_scanner.config import load_settings
from workers.stock_scanner.daily_read import _parse_time
from workers.stock_scanner.ended_listings import ENDED, has_ended
from workers.stock_scanner.logger import get_logger
from workers.stock_scanner.supabase_repo import SupabaseRepository, every_row

LOGGER = get_logger("stock_scanner.leaving_watch")

# 25 and 25-NSE end a listing (the company's own, and the exchange's). 15-12B and 15-12G end the reporting after it.
LEAVING_FORMS = frozenset({"25", "25-NSE", "15-12B", "15-12G"})
NOTICE_DAYS = 30
# Tonight's insider run, and not an older one when tonight's failed.
TONIGHT = timedelta(hours=20)
FRIDAY = 4


def leaving_notice(submissions: dict[str, Any] | None, today: datetime) -> dict[str, str] | None:
    """The newest notice in a company's list of filings that a listing is ending, or None."""
    recent = ((submissions or {}).get("filings") or {}).get("recent") or {}
    since = (today.date() - timedelta(days=NOTICE_DAYS)).isoformat()
    found = [
        {"form": str(form), "filed": str(filed)}
        for form, filed in zip(recent.get("form") or [], recent.get("filingDate") or [])
        if str(form) in LEAVING_FORMS and str(filed) >= since
    ]
    return max(found, key=lambda notice: notice["filed"]) if found else None


def words(runs: list[dict[str, Any]], tickers: list[dict[str, Any]], now: datetime) -> list[str]:
    """What tonight's failure message should name. `runs` are the insider job's last two good ones, newest first."""
    friday = now.weekday() == FRIDAY
    scanned = {row["symbol"] for row in tickers if row.get("is_active") and row.get("scan_enabled")}
    tonight, before = ([(run.get("payload") or {}).get("leaving") or {} for run in runs] + [{}, {}])[:2]
    started = _parse_time(runs[0].get("started_at")) if runs else None
    if started is None or now - started > TONIGHT:
        tonight = {}
    said = [
        f"notice-of-leaving-the-market-{notice['form']}:{symbol}"
        for symbol, notice in sorted(tonight.items())
        if symbol in scanned and not has_ended(symbol, now.date()) and (friday or symbol not in before)
    ]
    if friday:
        ended = [row for symbol, row in sorted(ENDED.items()) if has_ended(symbol, now.date())]
        said += [f"ended-but-still-switched-on:{row['symbol']}" for row in ended if row["symbol"] in scanned]
        said += [f"new-ticker-not-scanned:{row['now']}" for row in ended if row.get("now") and row["now"] not in scanned]
        silent = sum(row.get("is_active") is False and row["symbol"] not in ENDED for row in tickers)
        said += [f"switched-off-with-no-reason-on-the-list:{silent}"] if silent else []
    return said


def run(now: datetime | None = None) -> list[str]:
    client = SupabaseRepository(load_settings()).client
    if client is None:
        LOGGER.info("Supabase is not configured - nothing to watch.")
        return []
    query = client.table("stock_scanner_runs").select("started_at,payload").eq("job_name", "insider_buys").eq("status", "success")
    runs = query.order("started_at", desc=True).limit(2).execute().data or []
    tickers = every_row(lambda: client.table("stock_tickers").select("symbol,is_active,scan_enabled").order("symbol"))
    said = words(runs, tickers, now or datetime.now(timezone.utc))
    LOGGER.info("leaving watch: names=%d said=%d", len(tickers), len(said))
    return said


if __name__ == "__main__":
    for line in run():
        print(line)
