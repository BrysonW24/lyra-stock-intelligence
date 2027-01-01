"""Read each tracked manager's latest 13F-HR from SEC EDGAR into investor_filings (board row 391).

Run: python -m workers.investor_filings.main        (daily on weekdays; does nothing without a new filing)

The roster (manager id, firm, CIK) is content/investors.jsonl. For each manager the job reads the
SEC submissions list, takes the two newest 13F-HR filings, parses their information tables, and stores
the newer one with each position's change against the older. Recheck when either accession changes
or a comparison is out of date. SEC asks for a declared User-Agent and at most ten requests a second; calls here are spaced.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Callable

from workers.investor_filings.parse import _action, aggregate, build_positions, in_thousands, parse_info_table, tidy_name
from workers.stock_scanner.config import load_settings
from workers.stock_scanner.logger import get_logger
from workers.stock_scanner.splits import YahooSplits
from workers.stock_scanner.supabase_repo import SupabaseRepository

LOGGER = get_logger("investor_filings")

DEFAULT_UA = "Lyra research audit (contact: research@vivacityai.com.au)"
ROSTER = Path(__file__).resolve().parents[2] / "content" / "investors.jsonl"
SUBMISSIONS = "https://data.sec.gov/submissions/CIK{cik:010d}.json"
ARCHIVE = "https://www.sec.gov/Archives/edgar/data/{cik}/{acc}/"
OPENFIGI = "https://api.openfigi.com/v3/mapping"
PAUSE_SECONDS = 0.25
COMPARISON_VERSION = 2  # 2: every line on a scanned company is kept, not only the large ones and the complete sales
FIGI_BATCH = 10
FIGI_PAUSE_SECONDS = 2.6  # 25 requests a minute without a key


def user_agent() -> str:
    return os.environ.get("SEC_USER_AGENT", DEFAULT_UA)


def http_get(url: str, timeout: int = 60) -> bytes:
    time.sleep(PAUSE_SECONDS)
    req = urllib.request.Request(url, headers={"User-Agent": user_agent()})
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 - fixed SEC hosts
        return resp.read()


def roster() -> list[dict[str, Any]]:
    rows = [json.loads(line) for line in ROSTER.read_text().splitlines() if line.strip()]
    return [r for r in rows if r.get("cik")]


def amendment_type(primary_doc: str) -> str | None:
    """RESTATEMENT (a full replacement table) or NEW HOLDINGS (only the added lines), from primary_doc.xml."""
    match = re.search(r"<amendmentType>\s*([^<]*?)\s*</amendmentType>", primary_doc)
    return match.group(1).upper() if match else None


class AmendmentUnreadable(Exception):
    """An amendment could not be read tonight: the stored row for the manager must be left as it is."""


def usable_amendment(cik: int, filing: dict[str, str], get: Callable[[str], bytes] = http_get) -> bool:
    """True for an original or an amendment that restates the quarter; False for one positively read as
    NEW HOLDINGS (only the added lines, so using it would replace a whole book with a handful: the original
    stays, and `later_lines` adds them to it). A failed or typeless read is not "no": it raises AmendmentUnreadable so
    the caller keeps whatever is stored this run instead of flipping a stored restatement to the original."""
    if filing["form"] != "13F-HR/A":
        return True
    try:
        doc = get(ARCHIVE.format(cik=cik, acc=filing["accession"].replace("-", "")) + "primary_doc.xml").decode("utf-8", "replace")
    except Exception as exc:  # noqa: BLE001
        raise AmendmentUnreadable(type(exc).__name__) from exc
    kind = amendment_type(doc)
    if kind is None:
        raise AmendmentUnreadable("no amendmentType")
    if kind == "RESTATEMENT":
        return True
    LOGGER.info("13F-HR/A %s is %s, not a restatement: the original stays", filing["accession"], kind)
    return False


def latest_13f(submissions: dict[str, Any], count: int = 2, accept: Callable[[dict[str, str]], bool] | None = None) -> list[dict[str, str]]:
    """The newest `count` quarters' 13F-HR filings: {accession, filing_date, period_end, form}.

    A manager may amend a quarter (13F-HR/A). For each quarter the newest filing wins, so a restated
    quarter replaces the original; the stored accession tells the run when that has happened.
    """
    recent = submissions.get("filings", {}).get("recent", {})
    candidates = []
    for i, form in enumerate(recent.get("form", [])):
        if form in ("13F-HR", "13F-HR/A"):
            candidates.append({"accession": recent["accessionNumber"][i], "filing_date": recent["filingDate"][i], "period_end": recent["reportDate"][i], "form": form})
    newest: dict[str, dict[str, str]] = {}
    kept_quarters = set(sorted({c["period_end"] for c in candidates}, reverse=True)[:count])  # only these are ever fetched
    for item in sorted(candidates, key=lambda f: (f["filing_date"], f["accession"]), reverse=True):
        if item["period_end"] in newest or item["period_end"] not in kept_quarters:
            continue
        if accept is None or accept(item):
            newest[item["period_end"]] = item
    return sorted(newest.values(), key=lambda f: f["period_end"], reverse=True)[:count]


def info_table_xml(cik: int, accession: str, get: Callable[[str], bytes] = http_get) -> str:
    base = ARCHIVE.format(cik=cik, acc=accession.replace("-", ""))
    index = json.loads(get(base + "index.json"))
    xmls = [i for i in index["directory"]["item"] if i["name"].lower().endswith(".xml") and i["name"].lower() != "primary_doc.xml"]
    if not xmls:
        raise RuntimeError(f"{accession}: no information table in the filing")
    biggest = max(xmls, key=lambda i: int(i.get("size") or 0))
    return get(base + biggest["name"]).decode("utf-8", errors="replace")


def later_lines(cik: int, period_end: str, supplements: list[dict[str, str]], first: str,
                get: Callable[[str], bytes] = http_get) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """The lines later NEW HOLDINGS filings add to a quarter's book, and each filing with whether it was counted.

    SEC has such a filing read together with the original, so its lines belong in the book. One that names a security
    the book already has is not counted at all: it may be more shares, or the same ones told again, and the filing
    does not say which. Its values are read in the units of the `first` filing, as a line or two cannot show their own.
    One that cannot be fetched raises AmendmentUnreadable, so tonight's stored row is kept."""
    book = parse_info_table(first, period_end, strict=True, thousands=False, repeats=[])  # build_row checks any repeat
    thousands = in_thousands(book)
    seen = {line["cusip"] for line in book}
    added: list[dict[str, Any]] = []
    told: list[dict[str, Any]] = []
    for filing in sorted(supplements, key=lambda f: (f["filing_date"], f["accession"])):
        try:
            table = info_table_xml(cik, filing["accession"], get)
        except Exception as exc:  # noqa: BLE001
            raise AmendmentUnreadable(f"later holdings: {type(exc).__name__}") from exc
        try:
            lines = parse_info_table(table, period_end, strict=True, thousands=thousands)
        except (ValueError, ET.ParseError):
            lines = []
        counted = bool(lines) and not seen & {line["cusip"] for line in lines}
        if counted:
            seen |= {line["cusip"] for line in lines}
            added += [{**line, "filing": filing} for line in lines]
        else:
            LOGGER.warning("13F-HR/A %s: its added holdings are not counted (repeated or unreadable)", filing["accession"])
        told.append({"accession": filing["accession"], "filing_date": filing["filing_date"], "counted": counted})
    return added, told[::-1]


def _same_later(stored: list[dict[str, Any]] | None, supplements: list[dict[str, str]]) -> bool:
    """Whether a stored row already dealt with exactly these later filings. One stored before they were counted did not."""
    rows = stored or []
    return ([(f.get("accession"), f.get("filing_date")) for f in rows] == [(f["accession"], f["filing_date"]) for f in supplements]
            and all("counted" in f for f in rows))


def figi_symbols(cusips: list[str], post: Callable[[list[dict[str, str]]], list[Any]] | None = None, classes: dict[str, str] | None = None,
                 failed: list[str] | None = None) -> dict[str, str]:
    """US ticker per CUSIP from OpenFIGI. A CUSIP with no listing is absent: it shows by name only.

    `classes`, when given, is filled for a CUSIP OpenFIGI knows but only as something that is not
    common shares (a bond, a preferred, a convertible): what OpenFIGI calls it, in words. The issuer's
    ticker may still be found by name, but the line must not read as the common stock.
    `failed`, when given, is filled with the CUSIPs whose lookup did not answer, which is not the same as no listing."""
    def default_post(jobs: list[dict[str, str]]) -> list[Any]:
        time.sleep(FIGI_PAUSE_SECONDS)
        req = urllib.request.Request(OPENFIGI, data=json.dumps(jobs).encode(), headers={"Content-Type": "application/json", "User-Agent": user_agent()})
        with urllib.request.urlopen(req, timeout=30) as resp:  # noqa: S310 - fixed host
            return json.load(resp)

    post = post or default_post

    def ask(batch: list[str], us_only: bool) -> None:
        # A company registered abroad has a CINS, which starts with a letter. Asked for as a CUSIP, it is never found.
        jobs = [{"idType": "ID_CINS" if c[:1].isalpha() else "ID_CUSIP", "idValue": c, **({"exchCode": "US"} if us_only else {})} for c in batch]
        try:
            answers = post(jobs)
        except Exception as exc:  # noqa: BLE001 - a failed lookup leaves those names unlabelled, never wrong
            LOGGER.warning("OpenFIGI lookup failed: %s", type(exc).__name__)
            if failed is not None:
                failed.extend(batch)
            return
        for cusip, answer in zip(batch, answers):
            data = (answer or {}).get("data") or []
            pool = data if us_only else [d for d in data if d.get("exchCode") == "US"]
            ticker = next((d.get("ticker") for d in pool if d.get("securityType") in ("Common Stock", "ADR", "REIT", "ETP", "NY Reg Shrs") and d.get("ticker")), None)
            if ticker:
                out[cusip] = ticker
            elif classes is not None and data and cusip not in classes:
                classes[cusip] = describe_class(data[0])

    out: dict[str, str] = {}
    for i in range(0, len(cusips), FIGI_BATCH):
        ask(cusips[i:i + FIGI_BATCH], True)
    # Some foreign-incorporated names list in the US under a CUSIP the US-only search misses.
    missed = [c for c in cusips if c not in out]
    for i in range(0, len(missed), FIGI_BATCH):
        ask(missed[i:i + FIGI_BATCH], False)
    return out


_BOND_TICKER = re.compile(r"\d+(\.\d+)?\s+\d{2}/\d{2}/\d{2,4}$")


def describe_class(entry: dict[str, Any]) -> str:
    """What OpenFIGI calls a non-common line, in words: a coupon-and-date ticker is a bond or note."""
    if _BOND_TICKER.search(str(entry.get("ticker") or "")):
        return "a bond or note"
    kind = str(entry.get("securityType") or "").strip()
    return kind if kind and kind.upper() != "PUBLIC" else "not a common share"


SEC_TICKERS = "https://www.sec.gov/files/company_tickers.json"
# Only the legal form is dropped. HOLDINGS and GROUP stay significant ("Acme Holdings" is not "Acme Group").
_LEGAL_FORMS = {"INC", "CORP", "CORPORATION", "CO", "LTD", "LIMITED", "PLC", "NV", "SA", "AG", "LP"}
# The 13F form abbreviates some words; expanded mechanically, never fuzzily.
_ABBREVIATIONS = {"HLDG": "HOLDING", "HLDNGS": "HOLDINGS", "HLDGS": "HOLDINGS", "PL": "PLC", "COMPANY": "CO"}


def _name_key(name: str) -> str:
    text = name.upper().replace(".", "").replace(",", "")
    words = "".join(ch if ch.isalnum() else " " for ch in text).split()
    # The 13F spells some legal forms with a space ("N V", "S A", "A G"); the SEC list writes them "N.V.", "S.A.", "AG".
    if len(words) > 2 and words[-2:] in (["N", "V"], ["S", "A"], ["A", "G"]):
        words = words[:-2] + ["".join(words[-2:])]
    words = [_ABBREVIATIONS.get(w, w) for w in words]
    return " ".join(w for w in words if w not in _LEGAL_FORMS)


def scan_mark(scanned: dict[str, str]) -> str:
    """A short name for the list of scanned companies a row was read for, so a changed list is read for again."""
    return hashlib.sha256(",".join(sorted(scanned)).encode()).hexdigest()[:12]


def may_be_scanned(scanned: dict[str, str], by_name: dict[str, str]) -> Callable[[str], bool]:
    """Says whether a filing's issuer name could be a scanned company, so its CUSIP is worth a lookup. Never a match.

    Filers shorten names ("TEXAS INSTRS INC"), so the first word and the next one's first letter are enough to ask."""
    def start(name: str) -> tuple[str, str]:
        first, _, rest = _name_key(name).partition(" ")
        return first, rest[:1]

    starts: dict[str, set[str]] = {}
    for title in [*scanned.values(), *(title for title, symbol in by_name.items() if symbol in scanned)]:
        for spelling in (title, title.replace(".", " ")):  # a filer writes C3.ai as "C3 AI INC"
            first, then = start(spelling)
            starts.setdefault(first, set()).add(then)

    def asks(name: str) -> bool:
        first, then = start(name)
        after = starts.get(first) if first else None
        return bool(after and (not then or then in after or "" in after))

    return asks


def issuers_to_ask(names: set[str], scanned: dict[str, str], by_name: dict[str, str]) -> set[str]:
    return set(filter(may_be_scanned(scanned, by_name), names))


def name_symbols(get: Callable[[str], bytes] = http_get) -> dict[str, str]:
    """Normalised company name -> ticker from the SEC's own list, only where the name is unambiguous.

    OpenFIGI has no listing for many foreign-incorporated issuers (CINS CUSIPs: IREN, Seagate, Nebius,
    Bitdeer), so those showed no ticker. An exact normalised-name match to one SEC filer is safe; two
    filers with one name key is dropped, never guessed. Any failure gives {} (names stay unlabelled).
    """
    try:
        data = json.loads(get(SEC_TICKERS))
    except Exception:  # noqa: BLE001
        return {}
    # One issuer often lists several lines under one name (common + warrant, common + preferred, a
    # foreign ordinary): the same CIK. That is ONE company, so the plainest line is used: the shortest
    # ticker, the SEC's own file order breaking a tie. Two different companies under one name key
    # (two CIKs) is still dropped, never guessed.
    seen: dict[str, dict[int, list[str]]] = {}
    for row in data.values():
        seen.setdefault(_name_key(row["title"]), {}).setdefault(row.get("cik_str", row["ticker"]), []).append(row["ticker"])
    return {k: min(next(iter(v.values())), key=len) for k, v in seen.items() if k and len(v) == 1}


def _original_pair(submissions, filings):
    """Both quarters must be consecutive, uniquely identified originals, with no later supplement."""
    if len(filings) != 2:
        return False
    current, previous = filings
    end = date.fromisoformat(current["period_end"])
    prior = date.fromisoformat(previous["period_end"])
    if ((end.month, end.day) not in ((3, 31), (6, 30), (9, 30), (12, 31))
            or end.replace(month=end.month - 2, day=1) - timedelta(days=1) != prior
            or current["accession"] == previous["accession"]
            or current["filing_date"] < previous["filing_date"]):
        return False
    recent = submissions["filings"]["recent"]
    periods = {current["period_end"], previous["period_end"]}
    forms = [form for form, period in zip(recent["form"], recent["reportDate"])
             if form.startswith("13F-") and period in periods]
    return forms == ["13F-HR", "13F-HR"]


def _full_report(cover: bytes, cik: int, filing: dict[str, str], count: int) -> bool:
    """Reconcile raw entry counts, including debt and options, before aggregating by CUSIP."""
    doc = ET.fromstring(cover)
    def field(tag):
        # Only the filing CIK identifies the manager. Other included managers
        # may also list their own CIKs later in the summary page.
        path = "headerData/filerInfo/filer/credentials/cik" if tag == "cik" else tag
        matches = doc.findall(".//{*}" + path.replace("/", "/{*}"))
        if len(matches) > 1:
            return "ambiguous"
        return (matches[0].text or "").strip() if matches else ""

    period = date.fromisoformat(filing["period_end"]).strftime("%m-%d-%Y")
    # Both flags can be omitted in SEC XML. Positive or unfamiliar values veto comparison.
    return (doc.tag.rsplit("}", 1)[-1] == "edgarSubmission"
            and field("submissionType") == "13F-HR" and field("liveTestFlag") == "LIVE"
            and field("cik").lstrip("0") == str(cik)
            and field("periodOfReport") == period and field("reportCalendarOrQuarter") == period
            and field("reportType") == "13F HOLDINGS REPORT"
            and field("isAmendment").lower() in ("", "false", "0") and not field("amendmentType")
            and field("isConfidentialOmitted").lower() in ("", "false", "0")
            and count > 0 and field("tableEntryTotal") == str(count))


def split_between(symbol: str, before: dict[str, Any], now: dict[str, Any], start: str, end: str,
                  splits: Callable[[str], list[tuple[str, float]]] | None) -> float | None:
    """How many shares one became after `start` and by `end`: 1.0 for no split, None when that could not be read.

    CrowdStrike's 4 for 1 in the September 2026 quarter read as every holder buying. The split history is asked for only
    when the filings' own price moved by a quarter or more, as a split makes it: a large fall alone is no split."""
    if not all(r.get("shares") and r.get("value_usd") for r in (before, now)):
        return 1.0
    price = (now["value_usd"] / now["shares"]) / (before["value_usd"] / before["shares"])
    if 0.8 < price < 1.25:
        return 1.0
    try:
        if splits is None:
            raise ConnectionError("no split history to read")
        return math.prod(ratio for day, ratio in splits(symbol) if start < day <= end)
    except Exception as exc:  # noqa: BLE001 - one unread history leaves one change unchecked, never the filing
        LOGGER.warning("splits for %s unread: %s", symbol, type(exc).__name__)
        return None


def build_row(manager: dict[str, Any], filing: dict[str, str], current: str, previous: str | None,
              known: dict[str, str], post=None, by_name: dict[str, str] | None = None, *,
              previous_filing=None, covers=None, original_pair=False,
              added_later: list[dict[str, Any]] | None = None, added_lines: list[dict[str, Any]] | None = None,
              scanned: dict[str, str] | None = None,
              splits: Callable[[str], list[tuple[str, float]]] | None = None) -> dict[str, Any]:
    """`scanned` is {symbol: company name} for the companies Lyra ranks: every line on one of them is kept, and its
    earlier share count is restated for a split in the quarter. `splits` gives one symbol's [(day, ratio)]."""
    prior = previous_filing or {}
    repeats: list[str] = []
    repeats_before: list[str] = []
    current_lines = parse_info_table(current, filing["period_end"], strict=True, repeats=repeats)
    previous_lines = parse_info_table(previous, prior.get("period_end", "2023-01-01"), strict=True, repeats=repeats_before) if previous else []
    # A line told twice is two lots only when the filing's own cover counts both.
    for told, at, of, lines in ((repeats, 0, filing, current_lines), (repeats_before, 1, prior, previous_lines)):
        if told and not (covers and _full_report(covers[at], int(manager["cik"]), of, len(lines))):
            raise ValueError(f"repeated 13F line its cover does not vouch for, CUSIP {told[0][:12]!r}")
    cur = aggregate(current_lines + (added_lines or []))
    filed_later = {line["cusip"]: line["filing"] for line in added_lines or []}
    verified = bool(original_pair and covers and previous_lines
                    and _full_report(covers[0], int(manager["cik"]), filing, len(current_lines))
                    and _full_report(covers[1], int(manager["cik"]), prior, len(previous_lines)))
    # Direct parser callers can still inspect raw changes without attesting to the books.
    prev = aggregate(previous_lines) if previous_lines and (verified or previous_filing is None) else None
    names = {c: row["name"] for c, row in [*(prev or {}).items(), *cur.items()]}
    asking = issuers_to_ask(set(names.values()), scanned, by_name or {}) if scanned else set()
    ours = {c for c, name in names.items() if name in asking}
    built = build_positions(cur, prev, keep=ours)
    visible = {p["cusip"] for p in built["positions"] + built["options"] if not p.get("comparison_only")}
    extra = sorted((p for p in built["positions"] if p.get("comparison_only")
                    and p["cusip"] not in known and p["cusip"] not in visible and p["cusip"] not in ours),
                   key=lambda p: -max(p["weight_pct"], p["prev_weight_pct"]))
    # At most one extra batch (+ its existing non-US retry), even for a huge prior book.
    wanted = sorted(visible - set(known)) + [p["cusip"] for p in extra[:FIGI_BATCH]]
    classes: dict[str, str] = {}
    failed: list[str] = []
    symbols = {**known, **figi_symbols(wanted, post, classes, failed)}
    if more := sorted(ours - set(symbols) - set(wanted)):
        symbols.update(figi_symbols(more, post, classes, failed))
    # Be conservative about apparent exits/new stakes when the same issuer
    # appears under another identifier, or one CUSIP names two issuers.
    current_names = {_name_key(r["name"]) for r in cur.values()}
    previous_names = {_name_key(r["name"]) for r in (prev or {}).values()}
    for item in built["positions"]:
        cusip = item["cusip"]
        before, now = (prev or {}).get(cusip, {}), cur.get(cusip, {})
        name = _name_key(item["name"])
        ambiguous = (not name or (item["action"] == "exit" and name in current_names)
                     or (item["action"] == "new" and name in previous_names)
                     or (before and now and _name_key(before["name"]) != _name_key(now["name"])))
        item.update(previous_accession=prior.get("accession"), previous_period_end=prior.get("period_end"),
                    comparison_verified=verified and not ambiguous and item["action"] not in ("unknown", "options_only")
                    and not any(r.get("has_debt") or r.get("has_option") for r in (before, now)))
    if built["positions"]:
        built["positions"][0].update(comparison_version=COMPARISON_VERSION, original_pair=original_pair)
        if added_later:
            # Beside the other whole-filing marks: the page says these exist, and whether their lines are in this row.
            built["positions"][0]["added_later"] = added_later
    for item in built["positions"] + built["options"]:
        figi = symbols.get(item["cusip"])
        named = None if figi else (by_name or {}).get(_name_key(item["name"]))
        item["symbol"] = figi or named
        item["symbol_via"] = "figi" if figi else ("name" if named else None)  # how the ticker was found
        if named and item["cusip"] in classes:
            item["share_class"] = classes[item["cusip"]]  # the ticker is the ISSUER's; this line is not its common stock
        item["name"] = tidy_name(item["name"])
        if item["cusip"] in filed_later:
            filed = filed_later[item["cusip"]]  # the filing that reported this holding, after the row's own
            item.update(filed_later=filed["filing_date"], filed_later_accession=filed["accession"])
    if scanned:
        # A small line was kept only to be looked up: it goes again unless it is a scanned company's common shares.
        built["positions"] = [p for p in built["positions"]
                              if not p.pop("kept_for_scan", False) or (p["symbol"] in scanned and not p.get("share_class"))]
        for item in built["positions"]:
            if item["symbol"] not in scanned or item.get("share_class") or not item["comparison_verified"]:
                continue
            before, now = (prev or {}).get(item["cusip"], {}), cur.get(item["cusip"], {})
            ratio = split_between(item["symbol"], before, now, prior.get("period_end") or "", filing["period_end"], splits)
            if ratio is None:
                item["comparison_verified"] = False
                failed.append(item["cusip"])
            elif ratio != 1.0:
                item["prev_shares"] = float(round(before["shares"] * ratio))  # the page takes whole shares only
                item["action"] = _action(now["shares"], item["prev_shares"])
        # A lookup that failed leaves the row unmarked, so the next run asks again.
        if built["positions"] and not failed:
            built["positions"][0]["scan_list"] = scan_mark(scanned)
    return {
        "manager_id": manager["id"], "period_end": filing["period_end"], "cik": str(manager["cik"]), "accession": filing["accession"],
        "form": filing["form"], "filing_date": filing["filing_date"],
        "shares_value_usd": built["shares_value_usd"], "positions": built["positions"], "options": built["options"],
    }


def run(client: Any, get: Callable[[str], bytes] = http_get, post=None, *, scanned: dict[str, str] | None = None,
        keep: Callable[[dict[str, Any]], None] | None = None,
        splits: Callable[[str], list[tuple[str, float]]] | None = None) -> dict[str, int]:
    """`keep` receives each new row instead of the database, for a run that only looks."""
    stored = client.table("investor_filings").select("manager_id,period_end,cik,accession,positions").execute().data or []
    have = {(r["manager_id"], r["period_end"]): r for r in stored}
    known = {p["cusip"]: p["symbol"] for r in stored for p in (r.get("positions") or []) if p.get("symbol") and p.get("symbol_via") == "figi"}
    counts = {"managers": 0, "written": 0, "current": 0, "failed": 0}
    by_name: dict[str, str] | None = None
    for manager in roster():
        counts["managers"] += 1
        try:
            cik_int = int(manager["cik"])
            submissions = json.loads(get(SUBMISSIONS.format(cik=cik_int)))
            if int(submissions.get("cik", cik_int)) != cik_int:
                raise ValueError("13F submissions CIK mismatch")
            supplements: list[dict[str, str]] = []

            def accept(filing: dict[str, str]) -> bool:
                usable = usable_amendment(cik_int, filing, get)
                if not usable:
                    supplements.append(filing)
                return usable

            # Newest first, stopping at the filing used, so a supplement a later restatement replaced is never listed.
            filings = latest_13f(submissions, accept=accept)
            if not filings:
                counts["failed"] += 1
                continue
            newest = filings[0]
            later = sorted((f for f in supplements if f["period_end"] == newest["period_end"]),
                           key=lambda f: (f["filing_date"], f["accession"]), reverse=True)
            for filing in filings:
                if (not re.fullmatch(r"[0-9]{10}-[0-9]{2}-[0-9]{6}", filing["accession"])
                        or date.fromisoformat(filing["filing_date"]) < date.fromisoformat(filing["period_end"])):
                    raise ValueError("invalid SEC filing identity")
            prior = filings[1] if len(filings) > 1 else {}
            original_pair = _original_pair(submissions, filings)
            cached = have.get((manager["id"], newest["period_end"]), {})
            first = next(iter(cached.get("positions") or []), None)
            # An empty display list has no comparison to upgrade. A late amendment to
            # either quarter invalidates an attestation even when the original is kept.
            if (cached.get("accession") == newest["accession"]
                    and int(cached.get("cik", cik_int)) == cik_int and (first is None or (
                    first.get("comparison_version") == COMPARISON_VERSION and first.get("original_pair") == original_pair
                    and first.get("previous_period_end") == prior.get("period_end")
                    and first.get("previous_accession") == prior.get("accession")
                    and (not scanned or first.get("scan_list") == scan_mark(scanned))
                    and _same_later(first.get("added_later"), later)))):
                counts["current"] += 1
                continue
            current = info_table_xml(cik_int, newest["accession"], get)
            previous = info_table_xml(cik_int, prior["accession"], get) if original_pair else None
            covers = [get(ARCHIVE.format(cik=cik_int, acc=f["accession"].replace("-", "")) + "primary_doc.xml")
                      for f in filings] if original_pair else None
            added_lines, added_later = later_lines(
                cik_int, newest["period_end"], later, current, get) if later else ([], [])
            if by_name is None:
                by_name = name_symbols(get)
            row = build_row(manager, newest, current, previous, known, post, by_name,
                            previous_filing=prior, covers=covers, original_pair=original_pair, added_later=added_later, added_lines=added_lines, scanned=scanned, splits=splits)
            if keep:
                keep(row)
            else:
                client.table("investor_filings").upsert(row, on_conflict="manager_id,period_end").execute()
            known.update({p["cusip"]: p["symbol"] for p in row["positions"] if p.get("symbol") and p.get("symbol_via") == "figi"})
            counts["written"] += 1
        except AmendmentUnreadable as exc:
            # Leave this manager's stored rows exactly as they are tonight; try again tomorrow.
            LOGGER.warning("13F for %s: amendment unreadable (%s); stored rows kept", manager["id"], exc)
            counts["current"] += 1
        except Exception as exc:  # noqa: BLE001 - one manager failing must not stop the rest
            # The reason is ours or the parser's and holds no secret. Without it two funds were refused nightly and nobody knew why.
            LOGGER.warning("13F for %s failed: %s: %s", manager["id"], type(exc).__name__, str(exc)[:200])
            counts["failed"] += 1
    return counts


def table_missing(client: Any) -> bool:
    try:
        client.table("investor_filings").select("manager_id").limit(1).execute()
        return False
    except Exception as exc:  # noqa: BLE001 - only "no such table" means "not applied yet"
        if getattr(exc, "code", "") == "PGRST205":
            return True
        raise


FUND_STEP = {"new": 1, "increase": 1, "hold": 0, "reduce": -1, "exit": -1}  # as src/lib/research/factors.ts counts them


def fund_moves(rows: list[dict[str, Any]], scanned: dict[str, str]) -> dict[str, tuple[int, int]]:
    """{symbol: (funds that added less funds that cut, funds checked)}, from each fund's newest row."""
    newest: dict[str, dict[str, Any]] = {}
    for row in rows:
        if row["manager_id"] not in newest or row["period_end"] > newest[row["manager_id"]]["period_end"]:
            newest[row["manager_id"]] = row
    found: dict[str, tuple[int, int]] = {}
    for row in newest.values():
        steps: dict[str, int] = {}
        for p in row.get("positions") or []:
            if p.get("symbol") in scanned and p.get("comparison_verified") and p.get("action") in FUND_STEP:
                steps[p["symbol"]] = steps.get(p["symbol"], 0) + FUND_STEP[p["action"]]
        for symbol, total in steps.items():
            net, funds = found.get(symbol, (0, 0))
            found[symbol] = (net + (total > 0) - (total < 0), funds + 1)
    return found


def look(client: Any, scanned: dict[str, str]) -> None:
    """Print each scanned company's funds figure as stored and as it would be. Writes nothing."""
    stored = client.table("investor_filings").select("manager_id,period_end,positions").execute().data or []
    fresh: list[dict[str, Any]] = []
    counts = run(client, scanned=scanned, keep=fresh.append, splits=YahooSplits(scanned).splits)
    redone = {(r["manager_id"], r["period_end"]) for r in fresh}
    before = fund_moves(stored, scanned)
    after = fund_moves([r for r in stored if (r["manager_id"], r["period_end"]) not in redone] + fresh, scanned)
    print(f"Only looked, nothing written: {counts}")
    print(f"Companies with a funds figure: {len(before)} before, {len(after)} after, of {len(scanned)}")
    print("symbol, net before (funds), net after (funds)")
    for symbol in sorted(scanned):
        if before.get(symbol) != after.get(symbol):
            print(symbol, *("none" if v is None else f"{v[0]:+d} ({v[1]})" for v in (before.get(symbol), after.get(symbol))), sep=", ")
    for row in fresh:
        print(f"{row['manager_id']}: {len(row['positions'])} lines, {len(json.dumps(row['positions'])) // 1024} KB")


def main(argv: list[str] | None = None) -> None:
    repo = SupabaseRepository(load_settings())
    if not repo.enabled:
        print("::notice::investor filings skipped: the database is not set, so there is nothing to store.")
        return
    if table_missing(repo.client):
        print("::notice::investor_filings does not exist yet (migration 091 not applied), so nothing was recorded.")
        return
    scanned = {t.symbol: t.company_name for t in repo.load_active_tickers()}
    if "--look" in (argv or []):
        look(repo.client, scanned)
        return
    counts = run(repo.client, scanned=scanned, splits=YahooSplits(scanned).splits)
    LOGGER.info("Investor filings: %s", counts)
    if counts["failed"] > counts["managers"] // 2:
        raise SystemExit(f"investor filings: more than half the managers failed ({counts})")


if __name__ == "__main__":
    main(sys.argv[1:])
