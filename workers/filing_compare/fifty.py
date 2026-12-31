"""Fetch the real SEC filings for the hand check, on GitHub, with what Lyra's own readers need to be scored on them.

fifty.json holds the filings, each pinned to its accession number (a rule, such as the newest 10-Q, still works too).
This finds each on SEC's own free lists, saves the documents, and writes, into the folder it is given:
  picks.json            each pick's filing: accession, dates, document, address, size and SHA-256, the form an
                        amendment corrects, and for a 13F what the investors job reads in it
  companyfacts/         SEC's figures for each company with an annual or quarterly pick
  labels-to-fill.json   the questions for each, all blank. Nothing Lyra worked out is put in them: a label copied
                        from the code being checked would check nothing
  comparisons.json      each annual and quarterly pick against the company's report before it (compare.py)
  documents/            the filings as SEC sent them
lyra-evals/filing-labels compares all of it with labels.json.

SEC's rules are kept: a declared User-Agent, at most four requests a second, and the first refusal ends the run.
It stores nothing in the database and uses no model and no key. The log carries symbols, forms and counts only.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
import urllib.error
from collections.abc import Callable
from datetime import date
from pathlib import Path
from typing import Any

from workers.filing_compare.compare import Report, compare_reports
from workers.filing_compare.sections import TITLES
from workers.investor_filings.main import amendment_type
from workers.investor_filings.parse import parse_info_table
from workers.filing_summaries.filing_summary import ARCHIVE, SEC_TICKERS, SUBMISSIONS, another_company, cik_map, disputed_accessions, http_get, scanned_symbols

PICKS = Path(__file__).with_name("fifty.json")
INVESTORS = Path(__file__).resolve().parents[2] / "src/lib/generated/investors.json"
OLDER = "https://data.sec.gov/submissions/{name}"
COMPANY_FACTS = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json"
FORMS_LOOKED_AT = 6  # how many of a company's newest insider forms are opened while looking for a trade code

Get = Callable[[str], bytes]
Row = dict[str, str]

_COLUMNS = {"accession": "accessionNumber", "form": "form", "filed": "filingDate", "period": "reportDate", "accepted_at": "acceptanceDateTime", "document": "primaryDocument", "items": "items"}
_COMMON = ("company_name_on_the_filing", "form_on_the_filing", "filed_on", "period_end", "accession_it_amends")
_REPORT = ("currency", "figures_are_in", "revenue_this_period", "revenue_year_earlier", "net_income_this_period", "net_income_year_earlier", "one_passage_changed_since_the_report_before")
QUESTIONS: dict[str, tuple[str, ...]] = {
    "10-Q": _REPORT,
    "10-K": _REPORT,
    "20-F": _REPORT,
    "8-K": ("item_numbers", "what_happened_in_one_line"),
    "4": ("issuer", "owner", "owner_role", "each_trade_date_code_shares_price_and_whether_it_was_bought_sold_or_awarded"),
    "13F-HR": ("quarter_end", "number_of_holdings", "total_value", "largest_holding", "amendment_replaces_all_or_adds"),
}


class Refused(Exception):
    """SEC said no. The run ends: it is never asked again."""


def careful(get: Get) -> Get:
    def ask(url: str) -> bytes:
        try:
            return get(url)
        except urllib.error.HTTPError as error:
            if error.code in (403, 429):
                raise Refused(f"HTTP {error.code}") from None
            raise

    return ask


def rows_of(block: dict[str, Any]) -> list[Row]:
    count = len(block.get("accessionNumber") or [])
    columns = {name: block.get(source) or [] for name, source in _COLUMNS.items()}
    return [{name: str(column[i] or "") if i < len(column) else "" for name, column in columns.items()} for i in range(count)]


class Lists:
    """Each company's filing list, read once, with the older files that reach back to `since`."""

    def __init__(self, get: Get, since: str) -> None:
        self.get, self.since = get, since
        self.kept: dict[int, list[Row]] = {}
        self.unread: set[int] = set()
        self.disputed: dict[int, set[str]] = {}  # the forms of filings a list contradicts itself about, which are left out

    def of(self, cik: int, symbol: str | None = None) -> list[Row]:
        if cik in self.kept:
            return self.kept[cik]
        self.kept[cik] = []  # a list that fails to read once is not asked for again
        self.unread.add(cik)
        reply = json.loads(self.get(SUBMISSIONS.format(cik=cik)))
        if str(reply.get("cik", "")).lstrip("0") != str(cik) or (symbol and another_company(symbol, cik, reply)):
            raise ValueError("another company's list")
        filings = reply.get("filings") or {}
        blocks = [filings.get("recent") or {}]
        for file in filings.get("files") or []:
            name = str(file.get("name"))
            if str(file.get("filingTo") or "") >= self.since and re.fullmatch(rf"CIK{cik:010d}-submissions-\d{{3}}\.json", name):
                blocks.append(json.loads(self.get(OLDER.format(name=name))))
        whole = {source: [row[name] for block in blocks for row in rows_of(block)] for name, source in _COLUMNS.items()}
        disputed = disputed_accessions(whole)
        self.disputed[cik] = {row["form"] for row in rows_of(whole) if row["accession"] in disputed}
        seen: set[str] = set()
        rows = []
        for row in rows_of(whole):
            if row["accession"] in disputed or row["accession"] in seen or not row["document"]:
                continue
            seen.add(row["accession"])
            rows.append(row)
        self.kept[cik] = sorted(rows, key=lambda row: (row["filed"], row["accepted_at"], row["accession"]), reverse=True)
        self.unread.discard(cik)
        return self.kept[cik]


def fits(row: Row, pick: dict[str, Any], since: str, as_of: str) -> bool:
    items = {item.strip() for item in row["items"].split(",")}
    return (
        row["form"] == pick["form"]
        and since < row["filed"] <= as_of
        and ("items" not in pick or pick["items"] in items)
        and ("without_items" not in pick or pick["without_items"] not in items)
    )


def address(cik: int, row: Row) -> str:
    return ARCHIVE.format(cik=cik, acc=row["accession"].replace("-", ""), doc=row["document"].split("/")[-1])


def report_before(rows: list[Row], row: Row) -> Row | None:
    """The one report of the same form for the period before: the quarter before, else the same quarter a year before."""
    def gap(other: Row) -> int:
        try:
            return (date.fromisoformat(row["period"]) - date.fromisoformat(other["period"])).days
        except ValueError:
            return -1

    for low, high in ((77, 105), (350, 380)) if row["form"] == "10-Q" else ((350, 380),):
        found = [other for other in rows if other["form"] == row["form"] and low <= gap(other) <= high]
        if found:
            return found[0] if len(found) == 1 else None
    return None


def choose(picks: list[dict[str, Any]], since: str, as_of: str, lists: Lists, numbers: dict[str, int], scanned: list[str], investors: list[int]) -> list[dict[str, Any]]:
    """Each pick with its filing, or with why there is none."""
    taken: set[str] = set()
    companies: set[tuple[str, str | None, int]] = set()

    def holds(cik: int, row: Row, code: str) -> bool:
        text = lists.get(address(cik, row)).decode("utf-8", errors="replace")
        return re.search(rf"<transactionCode>\s*{code}\s*</transactionCode>", text) is not None

    def search(pick: dict[str, Any], where: list[tuple[str | None, int]]) -> dict[str, Any]:
        code = pick.get("code")
        for symbol, cik in where:
            # A search moves on to another company each time. A pick that names its company can have several filings from it.
            if "search" in pick and (pick["form"], code, cik) in companies:
                continue
            try:
                rows = [row for row in lists.of(cik, symbol) if fits(row, pick, since, as_of) and row["accession"] not in taken]
                for row in rows[pick["nth"] - 1 :][: FORMS_LOOKED_AT if code else 1]:
                    if code is None or holds(cik, row, code):
                        companies.add((pick["form"], code, cik))
                        taken.add(row["accession"])
                        return {**pick, "state": "found", "company": symbol, "cik": cik, **row}
            except Refused:
                raise
            except Exception:  # noqa: BLE001 - one unread company: a named pick is then missing, a search goes on
                continue
        return {**pick, "state": "missing"}

    everyone = [(symbol, numbers[symbol.replace(".", "-")]) for symbol in sorted(scanned) if symbol.replace(".", "-") in numbers]
    out = []
    for pick in picks:
        if "accession" in pick:
            out.append(pinned(pick, lists))
            continue
        if "search" in pick:
            where: list[tuple[str | None, int]] = list(everyone) if pick["search"] == "scanned" else [(None, cik) for cik in sorted(investors)]
        elif "cik" in pick:
            where = [(None, pick["cik"])]
        else:
            where = [(pick["company"], numbers[pick["company"]])] if pick["company"] in numbers else []
        out.append(search(pick, where))
    return out


def pinned(pick: dict[str, Any], lists: Lists) -> dict[str, Any]:
    """The filing with this accession number, and the one it amends. Never another in its place."""
    try:
        rows = {row["accession"]: row for row in lists.of(pick["cik"])}
    except Refused:
        raise
    except Exception:  # noqa: BLE001 - the list was not read; the pick is then missing and the count says so
        return {**pick, "state": "missing"}
    row, original = rows.get(pick["accession"]), rows.get(pick.get("amends", ""))
    if row is None or row["form"] != pick["form"] or ("amends" in pick and original is None):
        return {**pick, "state": "missing"}
    return {**pick, "state": "found", "company": None, **row, **({"original": original} if original else {})}


def holdings_read(cover: str, table: str, period: str) -> dict[str, Any]:
    """What the investors job reads in a 13F: every line, and the largest single one."""
    try:
        lines = parse_info_table(table, period, strict=True)
    except Exception as error:  # noqa: BLE001 - Lyra refusing a real filing is an answer to be scored
        return {"error": type(error).__name__}
    largest = max(lines, key=lambda line: line["value_usd"])
    return {"lines": len(lines), "total_usd": round(sum(line["value_usd"] for line in lines)), "largest": {"name": largest["name"], "kind": largest["kind"], "value_usd": round(largest["value_usd"])}, "amendment_type": amendment_type(cover)}


def blank_labels(found: dict[str, Any]) -> dict[str, Any]:
    questions = _COMMON + QUESTIONS[found["form"].removesuffix("/A")]
    return {"id": found["id"], "url": found["url"], "filing_page": found["filing_page"], "labelled_by": None, "labelled_on": None, "labels": dict.fromkeys(questions)}


def fetch(get: Get, folder: Path, plan: dict[str, Any], scanned: list[str], investors: list[int]) -> dict[str, int]:
    """Everything the module says it writes. The files are written even when SEC ends the run part way."""
    ask = careful(get)
    chosen: list[dict[str, Any]] = [{**pick, "state": "not_reached"} for pick in plan["picks"]]
    comparisons: list[dict[str, Any]] = []
    counts = {"picks": len(chosen), "saved": 0, "compared": 0, "withheld": 0, "lists_not_read": 0, "refused": 0}
    lists = Lists(ask, plan["since"])
    try:
        chosen = choose(plan["picks"], plan["since"], plan["as_of"], lists, cik_map(ask), scanned, investors)
        for pick in chosen:
            if pick["state"] != "found":
                continue
            cik, bare = pick["cik"], pick["accession"].replace("-", "")
            pick["url"] = address(cik, pick)
            pick["filing_page"] = f"https://www.sec.gov/Archives/edgar/data/{cik}/{bare}/{pick['accession']}-index.htm"
            pick["state"] = "not_fetched"
            place = folder / "documents" / f"{pick['id']:02d}-{pick['accession']}"
            place.mkdir(parents=True, exist_ok=True)
            names = [pick["document"].split("/")[-1]]
            try:
                if pick["form"].startswith("13F"):  # the holdings are in a second document
                    listed = json.loads(ask(ARCHIVE.format(cik=cik, acc=bare, doc="index.json")))["directory"]["item"]
                    names += [item["name"] for item in listed if re.fullmatch(r"[\w][\w.-]*\.xml", item["name"], re.IGNORECASE) and item["name"] not in names]
                files = []
                for name in names:
                    body = ask(ARCHIVE.format(cik=cik, acc=bare, doc=name))
                    (place / name).write_bytes(body)
                    files.append({"name": name, "bytes": len(body), "sha256": hashlib.sha256(body).hexdigest()})
                if "original" in pick and pick["form"] == "4/A":
                    (place / "original.xml").write_bytes(ask(address(cik, pick["original"])))
                if pick["form"].startswith("13F"):
                    tables = [file["name"] for file in sorted(files[1:], key=lambda file: file["bytes"])]
                    text = {name: (place / name).read_text(encoding="utf-8", errors="replace") for name in (names[0], tables[-1])}
                    pick["lyra_reads"] = holdings_read(text[names[0]], text[tables[-1]], pick["period"])
                facts = folder / "companyfacts" / f"{cik}.json"
                if pick["form"].removesuffix("/A") in ("10-Q", "10-K", "20-F") and not facts.exists():
                    facts.parent.mkdir(parents=True, exist_ok=True)
                    facts.write_bytes(ask(COMPANY_FACTS.format(cik=cik)))
                pick["files"], pick["state"] = files, "saved"
                counts["saved"] += 1
                if pick["form"] in TITLES:
                    comparisons.append({"id": pick["id"], **compared(ask, lists.of(cik), pick, (place / names[0]).read_bytes())})
            except Refused:
                raise
            except Exception as error:  # noqa: BLE001 - one filing not read; the count says so
                pick["error"] = type(error).__name__
    except Refused:
        counts["refused"] = 1
    counts["compared"] = sum(entry["state"] == "compared" for entry in comparisons)
    counts["withheld"] = len(comparisons) - counts["compared"]
    counts["lists_not_read"] = len(lists.unread)  # a search passes over these, so a rerun could pick differently
    folder.mkdir(parents=True, exist_ok=True)
    for name, value in (("picks", chosen), ("comparisons", comparisons), ("labels-to-fill", [blank_labels(pick) for pick in chosen if pick["state"] == "saved"])):
        (folder / f"{name}.json").write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return counts


def compared(get: Get, rows: list[Row], pick: dict[str, Any], body: bytes) -> dict[str, Any]:
    before = report_before(rows, pick)
    if before is None:
        return {"state": "withheld", "reason": "no_report_before", "sections": []}

    def report(row: Row, html: bytes) -> Report:
        return Report(pick["cik"], row["form"], row["accession"], row["period"], row["filed"], address(pick["cik"], row), html.decode("utf-8", errors="replace"))

    try:
        earlier = get(address(pick["cik"], before))
    except Refused:
        raise
    except Exception:  # noqa: BLE001 - the filing itself is saved; only its comparison is not
        return {"state": "withheld", "reason": "report_before_not_read", "sections": []}
    return compare_reports(report(before, earlier), report(pick, body))


def main(argv: list[str]) -> int:
    folder = Path(argv[0]) if argv else Path("fifty-filings")
    investors = [int(entry["cik"]) for entry in _investors(json.loads(INVESTORS.read_text(encoding="utf-8")))]
    counts = fetch(http_get, folder, json.loads(PICKS.read_text(encoding="utf-8")), scanned_symbols(), investors)
    print("fifty filings: " + ", ".join(f"{name} {count}" for name, count in counts.items()))
    # Fewer than all of them is not the check that was asked for.
    return 0 if counts["saved"] == counts["picks"] else 1


def _investors(data: Any) -> list[dict[str, Any]]:
    entries = data if isinstance(data, list) else data.get("investors", [])
    return [entry for entry in entries if entry.get("cik")]


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
