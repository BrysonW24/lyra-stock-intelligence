"""Compare each new annual and quarterly report with the company's report of a year before, and keep the result.

Run: python -m workers.filing_compare.nightly   (a step of .github/workflows/filing-summaries.yml)

Which reports: every 10-K and 10-Q the scanned companies filed in the last LOOKBACK_DAYS, newest first, at most
MAX_PER_RUN a night. An annual report is set against the annual report before it, and a quarterly one against the
same quarter a year earlier. When it is not clear which report that is, no row is
written, and it takes none of the night's places. A list read far enough back with none in it is kept as `no_earlier`.

A corrected report (10-K/A, 10-Q/A) is compared where it holds a part, with the rest taken from the first version.
A row is written again when a correction to either report arrives, when METHOD changes, or when one of the two did not load.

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


def _cut(runs: list[list[Any]], skip: int) -> list[list[Any]]:
    out: list[list[Any]] = []
    runs = [list(run) for run in runs]
    if skip:
        text = runs[0][0]
        space = text.find(" ", skip, skip + LEAD_IN)
        runs[0][0] = "..." + text[space + 1 if space >= 0 else skip:]
    left = MOST_LETTERS
    for text, mark in runs:
        if left <= 0:
            out.append(["...", False])
            break
        out.append([text[:left], mark])
        left -= len(text)
    else:
        if left < 0:
            out.append(["...", False])
    return out


def shortened(before: list[list[Any]] | None, after: list[list[Any]] | None) -> tuple[list[list[Any]] | None, list[list[Any]] | None]:
    """Both versions of a passage, cut to what is kept from the same place, just before the first words that differ.
    A cut is shown as '...'."""
    given = [side for side in (before, after) if side]
    if all(sum(len(text) for text, _ in side) <= MOST_LETTERS for side in given):
        return before, after
    alike = min(0 if side[0][1] else len(side[0][0]) for side in given)
    skip = max(0, alike - LEAD_IN)
    return _cut(before, skip) if before else None, _cut(after, skip) if after else None


def kept(section: dict[str, Any]) -> dict[str, Any]:
    """One part as the screen reads it: its state, its word counts, and its first changes with the words that differ marked."""
    changes = []
    for change in section["changes"][:MOST_CHANGES]:
        if change["kind"] == "changed":
            before, after = marked(change["before"], change["after"])
        else:
            before = [[change["before"], True]] if change["before"] is not None else None
            after = [[change["after"], True]] if change["after"] is not None else None
        before, after = shortened(before, after)
        changes.append({
            "kind": change["kind"],
            "before": before,
            "after": after,
            **{name: change[name] for name in ("moved_from", "moved_to") if name in change},
        })
    names = ("part", "item", "state", "before_url", "after_url", "before_report", "after_report", "words", "moved", "tables_left_out")
    return {
        **{name: section[name] for name in names},
        **({"not_found_in": section["not_found_in"]} if "not_found_in" in section else {}),
        "changes_total": len(section["changes"]),
        "changes": changes,
    }


def corrected_ids(rows: list[Row], row: Row, earlier: Row | None) -> list[str]:
    """Every correction to either report: one more than when they were compared means compare again."""
    return [other["accession"] for of in (row, earlier) if of for other in corrections(rows, of)]


def compared(symbol: str, cik: int, row: Row, earlier: Row | None, rows: list[Row], get: Callable[[str], bytes], now: datetime) -> dict[str, Any]:
    """The row to keep for one report."""
    base = {
        "accession": row["accession"], "symbol": symbol, "form": row["form"], "period": row["period"], "filed": row["filed"],
        "url": address(cik, row), "corrected_by": corrected_ids(rows, row, earlier), "corrected": [],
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
    try:
        result = compare_reports(sides["before"], sides["after"])
        parts = [kept(section) for section in result["sections"]]
    except Exception as error:  # noqa: BLE001 - one report failing must not stop the rest, or go first every night
        LOGGER.warning("filing compare: %s %s failed (%s)", symbol, row["form"], type(error).__name__)
        return {**base, "state": "withheld", "reason": "error"}
    return {
        **base,
        "state": result["state"],
        "reason": result["reason"],
        "sections": parts,
        "corrected": result["after"].get("corrected", []),
    }


def done(stored: dict[str, Any] | None, corrected_by: list[str]) -> bool:
    return stored is not None and stored["state"] != "not_loaded" and stored["reason"] != "error" and stored["method"] == METHOD and list(stored["corrected_by"] or []) == corrected_by


def run(client: Any, *, get: Callable[[str], bytes] = http_get, now: datetime | None = None, symbols: list[str] | None = None, clock: Callable[[], float] = time.monotonic) -> dict[str, int]:
    now = now or datetime.now(timezone.utc)
    started = clock()
    ask = careful(get)
    since = (now.date() - timedelta(days=LOOKBACK_DAYS)).isoformat()
    lists = Lists(ask, (now.date() - timedelta(days=LIST_DAYS)).isoformat())
    stored = {
        str(entry["accession"]): entry
        for entry in client.table(TABLE).select("accession,state,reason,method,corrected_by").gte("filed", since).execute().data or []
    }
    counts = {"companies": 0, "unread": 0, "waiting": 0, "chosen": 0}
    ciks = cik_map(ask)
    waiting: list[tuple[str, int, Row, Row | None]] = []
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
            if row["form"] not in FORMS or row["filed"] < since:
                continue
            found, earlier = year_before(rows, row)
            if found == "unknown":  # not one of the night's few: it would be asked about again every night
                counts["earlier_unknown"] = counts.get("earlier_unknown", 0) + 1
            elif not done(stored.get(row["accession"]), corrected_ids(rows, row, earlier)):
                waiting.append((symbol, cik, row, earlier))
    # Two listed tickers can be one company: its report is compared once, under the first.
    first = {each[2]["accession"]: each for each in reversed(waiting)}
    # One that did not load goes last, so it never holds back a report not tried yet.
    order = sorted(first.values(), key=lambda each: (each[2]["accession"] not in stored, each[2]["filed"], each[2]["accession"]), reverse=True)
    counts["waiting"] = len(order)
    for symbol, cik, row, earlier in order[:MAX_PER_RUN]:
        if clock() - started > BUDGET_SECONDS:
            break
        counts["chosen"] += 1
        entry = compared(symbol, cik, row, earlier, lists.of(cik), ask, now)
        label = "error" if entry["reason"] == "error" else entry["state"]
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
    if counts["chosen"] >= 3 and counts.get("error", 0) + counts.get("not_loaded", 0) == counts["chosen"]:
        raise SystemExit(f"filing comparisons: every report tried tonight failed or did not load ({counts})")


if __name__ == "__main__":
    sys.exit(main())
