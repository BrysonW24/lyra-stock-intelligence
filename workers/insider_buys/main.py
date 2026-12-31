"""Nightly insider purchases: when a director, officer or large owner of a scanned US company buys its shares on the
open market, keep one small row of it (`insider_buys`).

Only purchases. Insiders sell for many reasons (tax, a house, a set plan) and those trades say little; a purchase with
their own money is the one the evidence is about (Cohen, Malloy and Pomorski: 0.82% a month after non-routine trades,
1986 to 2007, and almost nothing after routine ones). Purchases are rare, so the table stays tiny. A purchase made
under a plan set in advance is kept but marked, and never counts towards a cluster.

Source: SEC EDGAR Form 4, free, no key. Each night reads only the filings of the last few days; a filing never changes,
so reading one twice writes the same row. After a stop longer than that, the filings it missed are read too, at most 90
days back and a few minutes a night until they are done (missed_after_a_stop). The person is kept as SEC's number, not by name: it is only needed to tell two
buyers from one buying twice.

Run: python -m workers.insider_buys.main
First fill: INSIDER_BUYS_LOOKBACK_DAYS=365
"""

from __future__ import annotations

import os
import re
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable

from workers.emerging_winner.form4_source import FORM4_DOC_URL, form4_issuer_matches
from workers.emerging_winner.submissions_source import compact_submissions, fetch_submissions
from workers.emerging_winner.universe_source import DEFAULT_UA, cik_by_symbol
from workers.stock_scanner.config import load_settings
from workers.stock_scanner.leaving_watch import leaving_notice, moved_exchange
from workers.stock_scanner.log_safety import describe_error
from workers.stock_scanner.logger import get_logger
from workers.stock_scanner.supabase_repo import SupabaseRepository

LOGGER = get_logger("insider_buys")

# Filings are due two business days after the trade and the job runs nightly: a week covers a holiday and a missed night.
LOOKBACK_DAYS = 7
MAX_LOOKBACK_DAYS = 400
# Weekends and a Monday holiday leave four days between runs, which the week above covers with days to spare for a read
# that failed. A longer gap is a stop.
STOPPED_AFTER_DAYS = 4
MISSED_DAYS = 90
# The nightly run has about ten of its 25 minutes to spare, and the outcome checks and the digest come after this job.
MISSED_SECONDS = 240
MISSED_FAILURES = 3
# SEC allows ten requests a second.
SPACING_SECONDS = 0.15


def lookback_days() -> int:
    raw = os.getenv("INSIDER_BUYS_LOOKBACK_DAYS", "").strip()
    if not raw:
        return LOOKBACK_DAYS
    if not raw.isdigit() or not 1 <= int(raw) <= MAX_LOOKBACK_DAYS:
        raise SystemExit(f"INSIDER_BUYS_LOOKBACK_DAYS must be a whole number of days from 1 to {MAX_LOOKBACK_DAYS}")
    return int(raw)


def _number(node: ET.Element | None) -> float | None:
    if node is None:
        return None
    try:
        return float(str(node.findtext("value") or node.text or "").replace(",", "").strip())
    except ValueError:
        return None


def _true(text: str | None) -> bool:
    return (text or "").strip().lower() in ("1", "true")


def parse_purchase(text: str) -> dict[str, Any] | None:
    """One Form 4 -> its open-market purchases added together, or None when it holds none or cannot be read."""
    try:
        root = ET.fromstring(re.sub(r'xmlns="[^"]+"', "", text, count=1))
    except ET.ParseError:
        return None
    shares = value = 0.0
    days: list[str] = []
    for trade in root.iter("nonDerivativeTransaction"):
        code = (trade.findtext("transactionCoding/transactionCode") or "").strip().upper()
        side = (trade.findtext("transactionAmounts/transactionAcquiredDisposedCode/value") or "").strip().upper()
        count = _number(trade.find("transactionAmounts/transactionShares"))
        price = _number(trade.find("transactionAmounts/transactionPricePerShare"))
        # Code P is a purchase in the market; grants, option exercises and gifts have codes of their own.
        if code != "P" or side != "A" or not count or not price or count <= 0 or price <= 0:
            continue
        shares += count
        value += count * price
        day = (trade.findtext("transactionDate/value") or "").strip()[:10]
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
            days.append(day)
    if shares <= 0:
        return None
    # A joint filing names a person and their funds: the first owner stands for the one decision to buy.
    owner = (root.findtext("reportingOwner/reportingOwnerId/rptOwnerCik") or "").strip()
    relation = root.find("reportingOwner/reportingOwnerRelationship")
    role = "other"
    if relation is not None:
        for field, name in (("isOfficer", "officer"), ("isDirector", "director"), ("isTenPercentOwner", "large owner")):
            if _true(relation.findtext(field)):
                role = name
                break
    return {
        "owner_cik": int(owner) if owner.isdigit() else None,
        "role": role,
        "traded_on": max(days) if days else None,
        "shares": round(shares, 4),
        "value_usd": round(value),
        "planned": _true(root.findtext("aff10b5One")),
    }


def fetch_text(url: str) -> str | None:
    try:
        request = urllib.request.Request(url, headers={"User-Agent": os.environ.get("SEC_USER_AGENT", DEFAULT_UA)})
        with urllib.request.urlopen(request, timeout=30) as response:  # noqa: S310 - fixed, trusted SEC host
            if response.geturl() != url:
                return None
            return response.read().decode("utf-8", errors="replace")
    except Exception:  # noqa: BLE001 - counted by the caller, read again tomorrow
        return None


def purchases_for(
    symbol: str,
    cik: int,
    since: str,
    submissions: Callable[[int], dict[str, Any] | None],
    fetch: Callable[[str], str | None],
    pause: Callable[[], None],
    before: str = "9999",
) -> tuple[list[dict[str, Any]], int]:
    """(rows, reads that failed) for one company's filings filed on or after `since`, and earlier than `before`."""
    pause()
    bundle = compact_submissions(submissions(cik))
    if "form4_index" not in bundle:
        return [], 1
    rows: list[dict[str, Any]] = []
    failed = 0
    for entry in bundle["form4_index"]:
        if not since <= entry["filed"] < before:
            continue
        url = FORM4_DOC_URL.format(cik=cik, accession_nodash=entry["accession"].replace("-", ""), doc=entry["doc"].split("/")[-1])
        pause()
        text = fetch(url)
        if text is None:
            failed += 1
            continue
        if not form4_issuer_matches(text, cik):
            failed += 1
            continue
        # An amended form can repeat the purchase of the form it corrects, which has a row of its own.
        if entry.get("amended"):
            continue
        purchase = parse_purchase(text)
        if purchase:
            rows.append({"accession": entry["accession"], "symbol": symbol, "filed_on": entry["filed"], "source_url": url, **purchase})
    return rows, failed


def last_good_run(client: Any) -> dict[str, Any] | None:
    query = client.table("stock_scanner_runs").select("started_at,payload").eq("job_name", "insider_buys").eq("status", "success")
    rows = query.order("started_at", desc=True).limit(1).execute().data
    return rows[0] if rows else None


def missed_after_a_stop(last: dict[str, Any] | None, week: str, today: date, names: list[str]) -> dict[str, Any] | None:
    """The filings a long stop missed and no night has read yet: filed from `since` to before `before`, for the companies
    in `left`. None when nothing was missed. `week` is where tonight's ordinary read starts. The 90 days move on each
    night, so after a very long stop a company read on a later night loses its earliest days."""
    if last is None:
        return None  # never ran: the first fill is done by hand
    payload = last.get("payload") or {}
    owed = payload.get("missed")
    # A partial run is successful overall. Once its oldest day leaves the rolling
    # read, retry only the expired days via the existing bounded catch-up.
    incomplete = payload.get("incomplete")
    if incomplete and incomplete["since"] < week:
        owed = {
            "since": min(incomplete["since"], owed["since"]) if owed else incomplete["since"],
            "before": week,
            "left": list(dict.fromkeys((owed["left"] if owed else []) + incomplete["left"])),
        }
    oldest = (today - timedelta(days=MISSED_DAYS)).isoformat()
    ran = datetime.fromisoformat(last["started_at"]).date()
    if (today - ran).days > STOPPED_AFTER_DAYS:
        # From a week before the last good run, as that run's own failed reads were still to be tried again.
        start = (ran - timedelta(days=LOOKBACK_DAYS)).isoformat()
        if start < oldest:
            LOGGER.warning("insider_buys: filings from %s to %s are too far back to be read", start, oldest)
        owed = {"since": min(start, owed["since"]) if owed else start, "before": week, "left": names}
    if not owed:
        return None
    since, left = max(owed["since"], oldest), [name for name in owed["left"] if name in names]
    before = min(week, owed["before"])
    return {"since": since, "before": before, "left": left} if left and since < before else None


def read_missed(
    client: Any,
    missed: dict[str, Any],
    ciks: dict[str, int],
    submissions: Callable[[int], dict[str, Any] | None],
    fetch: Callable[[str], str | None],
    pause: Callable[[], None],
    clock: Callable[[], float] = time.monotonic,
) -> tuple[dict[str, Any] | None, int]:
    """(what is still owed, purchases found). Only adds rows: a purchase already saved is left as it is. A company with a
    failed read stays owed, and three such companies in a row end it for the night: SEC is refusing. The companies not
    reached go first the next night and the failed ones last, so three that always fail cannot hold up the others."""
    stop_at = clock() + MISSED_SECONDS
    unreached: list[str] = []
    unread: list[str] = []
    found = refused = 0
    for position, symbol in enumerate(missed["left"]):
        if refused == MISSED_FAILURES or clock() >= stop_at:
            unreached = missed["left"][position:]
            break
        rows, failed = purchases_for(symbol, ciks[symbol], missed["since"], submissions, fetch, pause, missed["before"])
        if rows:
            client.table("insider_buys").upsert(rows, on_conflict="accession", ignore_duplicates=True).execute()
            found += len(rows)
        refused = refused + 1 if failed else 0
        if failed:
            unread.append(symbol)
    left = unreached + unread
    LOGGER.info(
        "insider_buys: missed filings from %s to before %s: %s companies read, %s purchases, %s companies left for the next night",
        missed["since"], missed["before"], len(missed["left"]) - len(left), found, len(left),
    )
    return ({**missed, "left": left} if left else None), found


def main() -> None:
    repo = SupabaseRepository(load_settings())
    if not repo.enabled:
        LOGGER.info("Supabase not configured - nothing to store")
        return
    try:
        repo.client.table("insider_buys").select("accession").limit(1).execute()
    except Exception as exc:  # noqa: BLE001 - only "no such table" means "not applied yet"
        if getattr(exc, "code", "") == "PGRST205":
            print("::notice::insider_buys does not exist yet (migration 125 not applied), so nothing was recorded.")
            return
        raise
    today = datetime.now(timezone.utc).date()
    since = (today - timedelta(days=lookback_days())).isoformat()
    run_id = repo.create_run("insider_buys", "1d")
    try:
        last = last_good_run(repo.client)
        ciks = cik_by_symbol()
        followed = repo.load_active_tickers()
        names = [ticker.symbol for ticker in followed if ciks.get(ticker.symbol)]
        on_file = {ticker.symbol: getattr(ticker, "exchange", "") or "" for ticker in followed}
        # A company that changed its ticker or left drops out of SEC's list. ASX names were never in it.
        not_listed = sorted(ticker.symbol for ticker in followed if not ciks.get(ticker.symbol) and not ticker.symbol.endswith(".AX"))
        if not names:
            raise RuntimeError("SEC gave no company numbers")
        rows: list[dict[str, Any]] = []
        failed = 0
        unread_names: list[str] = []

        def pause() -> None:
            time.sleep(SPACING_SECONDS)

        leaving: dict[str, dict[str, str]] = {}
        moved: dict[str, str] = {}
        for symbol in names:
            def filings(cik: int, symbol: str = symbol) -> dict[str, Any] | None:
                # The same answer says when a listing ends or moves (leaving_watch.py names it later tonight).
                submissions = fetch_submissions(cik)
                notice = leaving_notice(submissions, datetime.now(timezone.utc))
                if notice:
                    leaving[symbol] = notice
                place = moved_exchange(submissions, symbol, on_file[symbol])
                if place:
                    moved[symbol] = place
                return submissions

            found, unread = purchases_for(symbol, ciks[symbol], since, filings, fetch_text, pause)
            rows += found
            failed += unread
            if unread:
                unread_names.append(symbol)
        # One filing can reach two of our names only by mistake; the filing's own number keeps it to one row.
        unique = {row["accession"]: row for row in rows}
        if unique:
            repo.client.table("insider_buys").upsert(list(unique.values()), on_conflict="accession").execute()
        LOGGER.info("insider_buys: names=%s purchases=%s reads_failed=%s", len(names), len(unique), failed)
        # A night when SEC refused most reads must not look like a night when nobody bought.
        status = "failed" if failed > len(names) / 2 else "success"
        payload: dict[str, Any] = {"names": len(names), "purchases": len(unique), "reads_failed": failed}
        payload |= {kind: found for kind, found in (("leaving", leaving), ("moved", moved), ("not_in_sec_list", not_listed)) if found}
        if unread_names:
            payload["incomplete"] = {"since": since, "left": unread_names}
        missed = missed_after_a_stop(last, since, today, names) if status == "success" else None
        if missed:
            owed, payload["missed_purchases"] = read_missed(repo.client, missed, ciks, fetch_submissions, fetch_text, pause)
            if owed:
                payload["missed"] = owed
        repo.finish_run(run_id, status=status, payload=payload)
        if status == "failed":
            raise SystemExit(1)
    except Exception as exc:
        repo.finish_run(run_id, status="failed", error_message=describe_error(exc))
        LOGGER.error("Insider purchases failed: %s", describe_error(exc))
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
