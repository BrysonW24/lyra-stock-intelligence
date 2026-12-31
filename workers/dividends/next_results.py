"""The day each US company on Lyra's list next reports, from Yahoo Finance, which its prices and dividends come from.

One row a company in `next_results` (migration 160), written over each night. Yahoo says whether a day is its own estimate, and that
is kept, so no screen can show an estimate as settled. A day is the one at the share's own exchange: results after the
close in New York are already the next day in Sydney. A company Yahoo names no day ahead for gets a row with no day,
so an old one never stays up. ASX names are left out, as no screen draws the row for them.

An answer with no quote in it is a failed read, never "no day ahead": the day already kept stays. And a night with
no day for any company is Yahoo changing its answer, not the market, so nothing is written and the run fails.

Run by workers.dividends.main, after the dividends.
"""

from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any, Callable
from zoneinfo import ZoneInfo

from workers.stock_scanner.config import load_settings
from workers.stock_scanner.log_safety import describe_error
from workers.stock_scanner.logger import get_logger
from workers.stock_scanner.same_company import AnotherCompany
from workers.stock_scanner.supabase_repo import SupabaseRepository
from workers.stock_scanner.ticker_health import renamed_to

LOGGER = get_logger("next_results")
SOURCE_NAME = "Yahoo Finance"


class NoQuote(Exception):
    """Yahoo answered, with nothing about the company in the answer."""


def source_url(symbol: str) -> str:
    return f"https://finance.yahoo.com/quote/{symbol}/"


def fetch_info(symbol: str) -> dict[str, Any]:
    import yfinance as yf

    return yf.Ticker(symbol).info or {}


def next_day(info: dict[str, Any], now: datetime) -> tuple[date, bool] | None:
    """(the day, whether it is only an estimate), or None when no day ahead is named. A day not plainly said to be
    settled is an estimate, and so is a span of days."""
    first, zone = info.get("earningsTimestampStart"), info.get("exchangeTimezoneName")
    if not first or not zone:
        return None
    place = ZoneInfo(str(zone))

    def day_of(stamp: Any) -> date:
        return datetime.fromtimestamp(float(stamp), timezone.utc).astimezone(place).date()

    day = day_of(first)
    if day < now.astimezone(place).date():
        return None  # results that are already out
    settled = info.get("isEarningsDateEstimate") is False and day_of(info.get("earningsTimestampEnd") or first) == day
    return day, not settled


def record(
    client: Any,
    companies: dict[str, str],
    *,
    fetch: Callable[[str], dict[str, Any]] = fetch_info,
    now: datetime | None = None,
) -> tuple[int, int, list[str], int]:
    """(rows written, rows with a day, names whose read failed, names refused as another company's). A failed or a
    refused name keeps the row it had, with the time that one was read. With no day for any company nothing is
    written at all: (0, 0, ...)."""
    read_at = now or datetime.now(timezone.utc)
    rows: list[dict[str, Any]] = []
    failed: list[str] = []
    another = 0
    for symbol, company in companies.items():
        try:
            info = fetch(symbol)
            # Every real answer names the share's exchange clock, a fund's too. Without it there is no quote to read.
            if not info.get("exchangeTimezoneName"):
                raise NoQuote(symbol)
            if renamed_to(symbol, company, str(info.get("longName") or info.get("shortName") or "")):
                raise AnotherCompany(symbol)
            found = next_day(info, read_at)
        except AnotherCompany:
            another += 1  # counted, not named: this log is public
            continue
        except Exception as exc:  # noqa: BLE001 - one bad name must not stop the rest
            LOGGER.warning("next results %s: %s", symbol, describe_error(exc))
            failed.append(symbol)
            continue
        rows.append(
            {
                "symbol": symbol,
                "results_date": found[0].isoformat() if found else None,
                "is_estimate": found[1] if found else True,
                "source_name": SOURCE_NAME,
                "source_url": source_url(symbol),
                "read_at": read_at.isoformat(),
            }
        )
    dated = sum(row["results_date"] is not None for row in rows)
    if not dated:
        return 0, 0, failed, another  # every kept day stays as it was
    client.table("next_results").upsert(rows, on_conflict="symbol").execute()
    return len(rows), dated, failed, another


def table_missing(client: Any) -> bool:
    try:
        client.table("next_results").select("symbol").limit(1).execute()
        return False
    except Exception as exc:  # noqa: BLE001 - only "no such table" means "not applied yet"
        if getattr(exc, "code", "") == "PGRST205":
            return True
        raise


def main() -> None:
    repo = SupabaseRepository(load_settings())
    if not repo.enabled:
        LOGGER.info("Supabase not configured - nothing to store")
        return
    if table_missing(repo.client):
        print("::notice::next_results does not exist yet (migration 160 not applied), so nothing was recorded.")
        return
    companies = {ticker.symbol: ticker.company_name or "" for ticker in repo.load_active_tickers() if "." not in ticker.symbol}
    if not companies:
        LOGGER.info("No active US tickers")
        return
    run_id = repo.create_run("next_results", "1d")
    try:
        written, dated, failed, another = record(repo.client, companies)
        # Most reads failing is the provider being down; a few is a delisted or odd symbol. Not one day ahead on the
        # whole list is a field Yahoo has renamed: record() wrote nothing, and the run says so.
        broken = len(failed) * 2 > len(companies) or dated == 0
        LOGGER.info("next results: written=%s with_a_day=%s names=%s failed=%s another_company=%s", written, dated, len(companies), len(failed), another)
        repo.finish_run(run_id, status="failed" if broken else "success", tickers_scanned=written, payload={"rows": written, "with_a_day": dated, "failed": failed[:50], "another_company": another})
    except Exception as exc:
        repo.finish_run(run_id, status="failed", error_message=describe_error(exc))
        LOGGER.error("Next results failed: %s", describe_error(exc))
        raise SystemExit(1) from None
    if broken:
        raise SystemExit(1)
