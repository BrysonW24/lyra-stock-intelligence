"""Count what every large US manager did in each scanned company, from SEC's own quarterly Form 13F files.

Run: python -m workers.investor_filings.all_funds        (by hand; prints the counts and writes nothing)

The eight funds Lyra follows name about half the scanned companies. SEC publishes every manager's holdings as one ZIP a
quarter, free (sec.gov/data-research/sec-markets-data/form-13f-data-sets; columns in form_13f_readme.pdf). The newest file
and the one before it give a quarter and the quarter before. Shares only: option and debt lines are left out.

Three requests to SEC for the files, one for its company names, and a lookup at OpenFIGI for each CUSIP that could be a
scanned company. The files are read in memory and never stored.
"""

from __future__ import annotations

import csv
import io
import re
import zipfile
from calendar import monthrange
from collections import Counter, defaultdict
from datetime import date, datetime
from functools import cache
from statistics import median
from typing import Any, Callable, Iterator

from workers.investor_filings.main import figi_symbols, http_get, may_be_scanned, name_symbols
from workers.investor_filings.parse import _action
from workers.stock_scanner.config import load_settings
from workers.stock_scanner.supabase_repo import SupabaseRepository

PAGE = "https://www.sec.gov/data-research/sec-markets-data/form-13f-data-sets"
# SEC moved the folder between the two newest files of 2026, so the address is read from the page and never built.
LINK = re.compile(r'href="((?:https://www\.sec\.gov)?/files/[\w/-]+/(\d{2}[a-z]{3}\d{4})-\d{2}[a-z]{3}\d{4}_form13f\.zip)"', re.I)
# A scanned company is held by hundreds of managers. A CUSIP fewer than this name is a note, a warrant or a slip.
MIN_MANAGERS = 20
# When the usual holder's count moved this far the company probably split its shares, and no change can be read from it.
SPLIT_LOW, SPLIT_HIGH = 0.67, 1.5
MOVES = ("new", "increase", "hold", "reduce", "exit")


def _day(text: str) -> date:
    return datetime.strptime(text.strip(), "%d-%b-%Y").date()


def newest_files(page: str, count: int = 2) -> list[tuple[str, date]]:
    """The newest files' addresses, newest first, each with the quarter end its reports are for."""
    found = {}
    for href, start in LINK.findall(page):
        first = datetime.strptime(start, "%d%b%Y").date()
        # A file runs for three months from the first day of the month a quarter ends in.
        found[first.replace(day=monthrange(first.year, first.month)[1])] = href if href.startswith("https") else "https://www.sec.gov" + href
    newest = sorted(found.items(), reverse=True)[:count]
    if len(newest) < count:
        raise RuntimeError(f"found {len(newest)} Form 13F files on SEC's page, not {count}")
    return [(href, period) for period, href in newest]


def _rows(archive: zipfile.ZipFile, table: str) -> Iterator[dict[str, str]]:
    name = next((n for n in archive.namelist() if n.rsplit("/", 1)[-1].upper() == f"{table}.TSV"), None)
    if name is None:
        raise RuntimeError(f"SEC's file has no {table} table: {archive.namelist()}")
    with archive.open(name) as raw:
        yield from csv.DictReader(io.TextIOWrapper(raw, "utf-8", errors="replace"), delimiter="\t", quoting=csv.QUOTE_NONE)


def whole_reports(archives: list[zipfile.ZipFile], period: date) -> dict[str, str]:
    """{accession: manager's CIK} of the one report to read for each manager that reported the quarter whole.

    The newest original or restatement counts. A manager that also added holdings in a later filing, or reports some of
    its book through another manager, is left out: part of a book would read as holdings bought or sold."""
    reports: dict[str, list[tuple[date, str, bool]]] = defaultdict(list)
    for archive in archives:
        covers = {r["ACCESSION_NUMBER"]: r for r in _rows(archive, "COVERPAGE")}
        for row in _rows(archive, "SUBMISSION"):
            if row["SUBMISSIONTYPE"] not in ("13F-HR", "13F-HR/A") or _day(row["PERIODOFREPORT"]) != period:
                continue
            cover = covers.get(row["ACCESSION_NUMBER"], {})
            whole = ((cover.get("REPORTTYPE") or "").strip().upper() == "13F HOLDINGS REPORT"
                     and (row["SUBMISSIONTYPE"] == "13F-HR" or (cover.get("AMENDMENTTYPE") or "").strip().upper() == "RESTATEMENT"))
            reports[row["CIK"].lstrip("0")].append((_day(row["FILING_DATE"]), row["ACCESSION_NUMBER"], whole))
    chosen = {}
    for cik, filed in reports.items():
        _, accession, whole = max(filed)
        if whole:
            chosen[accession] = cik
    return chosen


Books = dict[str, dict[str, float]]


def shares_held(archives: list[zipfile.ZipFile], chosen: dict[str, str], asks: Callable[[str], bool]) -> Books:
    """{cusip: {manager: shares}} over the chosen reports, for issuers `asks` says could be a scanned company."""
    held: Books = defaultdict(lambda: defaultdict(float))
    for archive in archives:
        for row in _rows(archive, "INFOTABLE"):
            cik = chosen.get(row["ACCESSION_NUMBER"])
            if (not cik or (row.get("PUTCALL") or "").strip() or (row.get("SSHPRNAMTTYPE") or "").strip().upper() != "SH"
                    or not asks(row["NAMEOFISSUER"])):
                continue
            held[row["CUSIP"].strip().upper()][cik] += float(row["SSHPRNAMT"] or 0)
    return held


def count_moves(now: dict[str, float], before: dict[str, float], both: set[str]) -> dict[str, Any]:
    """What the managers who reported both quarters whole did, one count each. `ratio` is the usual holder's change."""
    moves = Counter({move: 0 for move in MOVES})
    for cik in (set(now) | set(before)) & both:
        if now.get(cik) or before.get(cik):
            moves[_action(now.get(cik, 0.0), before.get(cik))] += 1
    ratios = [now[c] / before[c] for c in both if now.get(c) and before.get(c)]
    return {"holders": sum(1 for v in now.values() if v > 0), "compared": sum(moves.values()), **moves,
            "ratio": round(median(ratios), 3) if ratios else None}


def count(scanned: dict[str, str], get: Callable[[str], bytes] = http_get, post=None) -> tuple[date, date, dict[str, dict[str, Any]], int]:
    """(quarter end, the one before, {symbol: counts}, managers compared)."""
    files = newest_files(get(PAGE).decode("utf-8", "replace"))
    by_name = name_symbols(get)
    if not by_name:
        raise RuntimeError("SEC's list of company names did not answer, so the count would be short")
    archives = [zipfile.ZipFile(io.BytesIO(get(href, timeout=600))) for href, _ in files]
    period, prior = files[0][1], files[1][1]
    asks = cache(may_be_scanned(scanned, by_name))  # millions of lines, a few thousand names
    chosen_now, chosen_before = whole_reports(archives, period), whole_reports(archives, prior)
    now, before = shares_held(archives, chosen_now, asks), shares_held(archives, chosen_before, asks)
    both = set(chosen_now.values()) & set(chosen_before.values())
    wanted = sorted(c for c in set(now) | set(before) if max(len(now.get(c, {})), len(before.get(c, {}))) >= MIN_MANAGERS)
    failed: list[str] = []
    symbols = figi_symbols(wanted, post, {}, failed)
    if failed:
        raise RuntimeError(f"OpenFIGI did not answer for {len(failed)} of {len(wanted)} CUSIPs, so the count would be short")
    # One ticker can have two CUSIPs across a quarter (a new one after a change of name), so they are added first.
    merged: dict[str, tuple[dict[str, float], dict[str, float]]] = {}
    for cusip, symbol in symbols.items():
        if symbol in scanned:
            pair = merged.setdefault(symbol, (defaultdict(float), defaultdict(float)))
            for total, book in zip(pair, (now, before)):
                for cik, shares in book.get(cusip, {}).items():
                    total[cik] += shares
    return period, prior, {symbol: count_moves(*pair, both) for symbol, pair in merged.items()}, len(both)


def report(scanned: dict[str, str], period: date, prior: date, counts: dict[str, dict[str, Any]], managers: int) -> str:
    split = [s for s, c in counts.items() if c["ratio"] is not None and not SPLIT_LOW < c["ratio"] < SPLIT_HIGH]
    missing = sorted(set(scanned) - set(counts))
    lines = [
        "Count only: nothing was written.",
        f"Quarter to {period}, against {prior}. Managers that reported both whole: {managers}",
        f"Scanned companies found: {len(counts)} of {len(scanned)}. Not found: {', '.join(missing) or 'none'}",
        f"Probably split, so no change can be read: {', '.join(sorted(split)) or 'none'}",
        "symbol, holders, compared, " + ", ".join(MOVES) + ", usual holder's change",
    ]
    return "\n".join(lines + [", ".join(str(v) for v in (s, *(counts[s][k] for k in ("holders", "compared", *MOVES, "ratio")))) for s in sorted(counts)])


def main() -> None:
    repo = SupabaseRepository(load_settings())
    if not repo.enabled:
        raise SystemExit("the database is not set, so the list of scanned companies cannot be read")
    scanned = {t.symbol: t.company_name for t in repo.load_active_tickers()}
    print(report(scanned, *count(scanned)))


if __name__ == "__main__":
    main()
