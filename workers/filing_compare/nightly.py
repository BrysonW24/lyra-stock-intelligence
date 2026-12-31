"""Compare each new annual and quarterly report with the company's report of a year before, and keep the result.

Run: python -m workers.filing_compare.nightly   (a step of .github/workflows/filing-summaries.yml)

Which reports: every 10-K and 10-Q the scanned companies filed in the last LOOKBACK_DAYS, newest first, at most
MAX_PER_RUN a night. An annual report is set against the annual report before it, and a quarterly one against the
same quarter a year earlier. When it is not clear which report that is, no row is
written. A list read far enough back with none in it is kept as `no_earlier`.

A corrected report (10-K/A, 10-Q/A) is compared where it holds a part, with the rest taken from the first version.
A row is written again when a correction arrives, when METHOD changes, or when one of the two did not load.

No model and no key. SEC's rules are kept: a declared User-Agent, at most four requests a second, and the first
refusal ends the run. Public logs: symbols, forms, states and counts only, never a passage.
"""

from __future__ import annotations

import sys
import time
from collections.abc import Callable
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from typing import Any

from workers.filing_compare.compare import Report, compare_reports, marked
from workers.filing_compare.fifty import Lists, Refused, Row, address, careful
from workers.filing_summaries.filing_summary import cik_map, http_get, scanned_symbols
from workers.stock_scanner.logger import get_logger

LOGGER = get_logger("filing_compare")

TABLE = "filing_comparisons"
METHOD = "filing-compare-v1"
FORMS = ("10-K", "10-Q")
LOOKBACK_DAYS = 100
LIST_DAYS = 600  # back past the end of the period a year before the oldest report looked at
YEAR = (350, 380)  # a year, with 52 and 53 week years
MAX_PER_RUN = 12
BUDGET_SECONDS = 480  # a report is several megabytes; the rest wait for the next night
MOST_CHANGES = 30  # kept for one part; the row says how many there were
MOST_LETTERS = 1_500  # kept of one passage
LEAD_IN = 200  # letters kept before the first word that differs, when a passage is cut


def _days(later: str, earlier: str) -> int | None:
    try:
        return (date.fromisoformat(later) - date.fromisoformat(earlier)).days
    except ValueError:
        return None


def corrections(rows: list[Row], row: Row) -> list[Row]:
    """The corrected versions of a report, oldest first."""
    return sorted(
        (other for other in rows if other["form"] == f"{row['form']}/A" and other["period"] == row["period"] and other["filed"] >= row["filed"]),
        key=lambda other: (other["filed"], other["accepted_at"], other["accession"]),
    )


def year_before(rows: list[Row], row: Row) -> tuple[str, Row | None]:
    """("found", the report), ("none", None) when the list holds none, or ("unknown", None)."""
    near = [other for other in rows if other["form"].removesuffix("/A") == row["form"] and other is not row]
    if any(_days(row["period"], other["period"]) is None for other in near):
        return "unknown", None
    fits = [other for other in near if YEAR[0] <= (_days(row["period"], other["period"]) or 0) <= YEAR[1]]
    originals = [other for other in fits if other["form"] == row["form"]]
    if len(originals) == 1 and originals[0]["filed"] < row["filed"]:
        return "found", originals[0]
    return ("unknown", None) if fits else ("none", None)


def shortened(runs: list[list[Any]]) -> list[list[Any]]:
    """The passage, cut to what is kept, with the first words that differ still in it. A cut is shown as '...'."""
    if sum(len(text) for text, _ in runs) <= MOST_LETTERS:
        return runs
    out: list[list[Any]] = []
    runs = [list(run) for run in runs]
    if len(runs) > 1 and not runs[0][1] and len(runs[0][0]) > LEAD_IN:
        runs[0][0] = "..." + runs[0][0][-LEAD_IN:]
    left = MOST_LETTERS
    for text, mark in runs:
        if left <= 0:
            break
        out.append([text[:left], mark])
        left -= len(text)
    if left < 0:
        out.append(["...", False])
    return out


def kept(section: dict[str, Any]) -> dict[str, Any]:
    """One part as the screen reads it: its state, its word counts, and its first changes with the words that differ marked."""
    changes = []
    for change in section["changes"][:MOST_CHANGES]:
        if change["kind"] == "changed":
            before, after = marked(change["before"], change["after"])
        else:
            before = [[change["before"], True]] if change["before"] is not None else None
            after = [[change["after"], True]] if change["after"] is not None else None
        changes.append({
            "kind": change["kind"],
            "before": shortened(before) if before else None,
            "after": shortened(after) if after else None,
            **{name: change[name] for name in ("moved_from", "moved_to") if name in change},
        })
    names = ("part", "item", "state", "before_url", "after_url", "before_report", "after_report", "words", "moved", "tables_left_out")
    return {
        **{name: section[name] for name in names},
        **({"not_found_in": section["not_found_in"]} if "not_found_in" in section else {}),
        "changes_total": len(section["changes"]),
        "changes": changes,
    }


def compared(symbol: str, cik: int, row: Row, rows: list[Row], get: Callable[[str], bytes], now: datetime) -> dict[str, Any] | None:
    """The row to keep for one report, or None when which report to set it against is not known."""
    found, earlier = year_before(rows, row)
    if found == "unknown":
        return None
    base = {
        "accession": row["accession"], "symbol": symbol, "form": row["form"], "period": row["period"], "filed": row["filed"],
        "url": address(cik, row), "corrected_by": [other["accession"] for other in corrections(rows, row)], "corrected": [],
        "earlier": None, "state": "no_earlier", "reason": None, "sections": [], "method": METHOD, "read_at": now.isoformat(),
    }
    if earlier is None:
        return base

    def report(of: Row) -> Report:
        def one(each: Row) -> Report:
            html = get(address(cik, each)).decode("utf-8", errors="replace")
            return Report(cik, of["form"], each["accession"], each["period"], each["filed"], address(cik, each), html)

        return replace(one(of), amendments=tuple(one(each) for each in corrections(rows, of)))

    base["earlier"] = {"accession": earlier["accession"], "period": earlier["period"], "filed": earlier["filed"], "url": address(cik, earlier)}
    sides: dict[str, Report] = {}
    for name, of in (("before", earlier), ("after", row)):
        try:
            sides[name] = report(of)
        except Refused:
            raise
        except Exception:  # noqa: BLE001 - said on the screen, and tried again the next night
            return {**base, "state": "not_loaded", "reason": name}
    result = compare_reports(sides["before"], sides["after"])
    return {
        **base,
        "state": result["state"],
        "reason": result["reason"],
        "sections": [kept(section) for section in result["sections"]],
        "corrected": result["after"].get("corrected", []),
    }


def done(stored: dict[str, Any] | None, corrected_by: list[str]) -> bool:
    return stored is not None and stored["state"] != "not_loaded" and stored["method"] == METHOD and list(stored["corrected_by"] or []) == corrected_by


def run(client: Any, *, get: Callable[[str], bytes] = http_get, now: datetime | None = None, symbols: list[str] | None = None, clock: Callable[[], float] = time.monotonic) -> dict[str, int]:
    now = now or datetime.now(timezone.utc)
    started = clock()
    ask = careful(get)
    since = (now.date() - timedelta(days=LOOKBACK_DAYS)).isoformat()
    lists = Lists(ask, (now.date() - timedelta(days=LIST_DAYS)).isoformat())
    stored = {
        str(entry["accession"]): entry
        for entry in client.table(TABLE).select("accession,state,method,corrected_by").gte("filed", since).execute().data or []
    }
    counts = {"companies": 0, "unread": 0, "waiting": 0, "chosen": 0}
    ciks = cik_map(ask)
    waiting: list[tuple[str, int, Row]] = []
    for symbol in symbols if symbols is not None else scanned_symbols():
        cik = ciks.get(symbol.replace(".", "-"))
        if not cik:
            continue
        counts["companies"] += 1
        try:
            rows = lists.of(cik, symbol)
        except Refused:
            raise
        except Exception as error:  # noqa: BLE001 - one company failing must not stop the rest
            LOGGER.warning("filing compare: %s list unread (%s)", symbol, type(error).__name__)
            counts["unread"] += 1
            continue
        if {form.removesuffix("/A") for form in lists.disputed[cik]} & set(FORMS):  # a report may be missing from the list, so which one came before is not known
            counts["disputed"] = counts.get("disputed", 0) + 1
            continue
        for row in rows:
            if row["form"] in FORMS and row["filed"] >= since and not done(stored.get(row["accession"]), [other["accession"] for other in corrections(rows, row)]):
                waiting.append((symbol, cik, row))
    # Two listed tickers can be one company: its report is compared once, under the first.
    first = {row["accession"]: (symbol, cik, row) for symbol, cik, row in reversed(waiting)}
    # One that did not load goes last, so it never holds back a report not tried yet.
    order = sorted(first.values(), key=lambda each: (each[2]["accession"] not in stored, each[2]["filed"], each[2]["accession"]), reverse=True)
    counts["waiting"] = len(order)
    for symbol, cik, row in order[:MAX_PER_RUN]:
        if clock() - started > BUDGET_SECONDS:
            break
        counts["chosen"] += 1
        try:
            entry = compared(symbol, cik, row, lists.of(cik), ask, now)
            label = entry["state"] if entry else "earlier_unknown"
        except Refused:
            raise
        except Exception as error:  # noqa: BLE001 - one report failing must not stop the rest
            entry, label = None, f"error_{type(error).__name__}"
        if entry is not None:
            client.table(TABLE).upsert(entry, on_conflict="accession").execute()
        counts[label] = counts.get(label, 0) + 1
        LOGGER.info("filing compare %s %s %s: %s", symbol, row["form"], row["filed"], label)
    return counts


def table_missing(client: Any) -> bool:
    try:
        client.table(TABLE).select("accession").limit(1).execute()
        return False
    except Exception as error:  # noqa: BLE001 - only "no such table" means "not applied yet"
        if getattr(error, "code", "") == "PGRST205":
            return True
        raise


def main() -> None:
    from workers.stock_scanner.config import load_settings
    from workers.stock_scanner.supabase_repo import SupabaseRepository

    repo = SupabaseRepository(load_settings())
    if not repo.enabled:
        print("::notice::filing comparisons skipped: the database is not set, so there is nothing to store.")
        return
    if table_missing(repo.client):
        print("::notice::filing_comparisons does not exist yet (migration 173 not applied), so nothing was compared.")
        return
    try:
        counts = run(repo.client)
    except Refused as error:
        raise SystemExit(f"filing comparisons: SEC refused ({error}), so the run stopped") from None
    LOGGER.info("Filing comparisons: %s", counts)
    if counts["companies"] and counts["unread"] > counts["companies"] // 2:
        raise SystemExit(f"filing comparisons: more than half the companies could not be read from SEC EDGAR ({counts})")


if __name__ == "__main__":
    sys.exit(main())
