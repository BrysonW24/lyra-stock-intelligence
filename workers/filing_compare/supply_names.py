"""Read each scanned company's newest annual report for the customers and suppliers it names, in its own words.

Run: python -m workers.filing_compare.supply_names <folder>   (.github/workflows/supply-names.yml, started by hand)

It writes names.json into the folder: for each company the report it read, and every sentence that names a company on
the list beside this file and speaks of buying, selling or making, or gives a share of the business. A person reads
those sentences before anything is kept as a supply record: a name near the word "customer" is not yet a customer.
Nothing here is a ranking.

WHAT AN EMPTY ANSWER MEANS. Each company ends in one of these, and they are never mixed:
  named        the report was read and at least one such sentence names a company
  unclear      no such sentence, but a listed name stands somewhere else in the report: in a table or a list whose
               heading says what it is, or in a sentence too long to keep. A person has to look
  none_named   the report was read and no name on the list stands anywhere in it. A name not on the list is missed
  no_report    SEC's list holds no annual report for it
  not_read     the list or the report did not load. Nothing is known
`elsewhere` and `too_long` count what `unclear` is about, for every report read. `unnamed` counts the sentences that
give a customer's or supplier's share of the business without naming them.

SEC's rules are kept: a declared User-Agent, at most four requests a second, and the first refusal ends the run.
No database, no model, no key. The log carries counts only.
"""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from datetime import date, timedelta
from html import unescape
from pathlib import Path
from typing import Any

from workers.filing_compare.fifty import Get, Lists, Refused, address, careful
from workers.filing_summaries.filing_summary import cik_map, http_get

NAMES = Path(__file__).with_suffix(".json")
ANNUAL = ("10-K", "20-F", "40-F")
LIST_DAYS = 800  # the newest annual report is at most about fifteen months old
LONGEST = 900  # letters in a sentence kept for a person to read. A longer one is counted
MOST_KEPT = 40  # sentences kept for one company; the row says how many there were
MOST_ELSEWHERE = 15  # the same, for a name standing where nothing says what it is

_DROP = re.compile(r"<(script|style|head|ix:header)\b.*?</\1\s*>", re.IGNORECASE | re.DOTALL)
_CELL = re.compile(r"</t[dh]\s*>", re.IGNORECASE)
_BREAK = re.compile(r"</(?:p|div|tr|li|h[1-6]|table)\s*>|<br\s*/?>", re.IGNORECASE)
_TAG = re.compile(r"<[^>]+>")
_SPACE = re.compile(r"[^\S\n]+")
_SENTENCE = re.compile(r"(?<=[.;])\s+(?=[A-Z\u201c\"(])")
_ABBREVIATION = re.compile(r"\b(Inc|Corp|Co|Ltd|No|U\.S|N\.V|S\.A)\.\s+(?=[A-Z(])")
_MARK = "\u0001"

CUSTOMER = re.compile(r"\b(?:customers?|clients?|distributors?|resellers?|channel partners?|sales to|sold to|sell to|revenue from|supply to)\b", re.IGNORECASE)
SUPPLIER = re.compile(
    r"\b(?:suppliers?|vendors?|foundry|foundries|contract manufacturers?|manufacturing partners?|(?:manufactured|fabricated|made|produced|supplied) by|(?:comes?|came) from|hosted (?:on|by)"
    r"|sole[- ]sourced?|single[- ]sourced?|purchase[sd]? from|source[sd]? from|rely on|relies on|depend(?:s|ent)? on)\b",
    re.IGNORECASE,
)
# "Our revenue comes from" speaks of a customer, and "our wafers come from" of a supplier.
REVENUE_COMES = re.compile(r"\b(?:revenues?|sales)\b[^.;]{0,80}?\b(?:comes?|came) from\b", re.IGNORECASE)
SHARE = re.compile(r"\b(?:accounted for|represented|comprised|generated)\b.{0,160}?\d+(?:\.\d+)?\s?%|\d+(?:\.\d+)?\s?%.{0,80}?\b(?:of (?:our |total |net |consolidated )*(?:revenues?|sales|purchases|receivables?))", re.IGNORECASE)
RIVALS = re.compile(r"\bcompet(?:e|es|itors?|ition|itive|ing)\b", re.IGNORECASE)


def sentences(html: str) -> list[str]:
    """The report's words, a sentence at a time. A table row is one sentence: a list of large customers is often a table."""
    text = _CELL.sub(" ", _DROP.sub(" ", html))
    text = unescape(_TAG.sub("", _BREAK.sub("\n", text.replace("\n", " "))))
    found: list[str] = []
    for block in _SPACE.sub(" ", text).split("\n"):
        whole = _ABBREVIATION.sub(lambda m: f"{m.group(1)}.{_MARK}", block.strip())
        found += [part.replace(_MARK, " ").strip() for part in _SENTENCE.split(whole)]
    return [one for one in found if one]


def finder(names: dict[str, Any], own: str) -> tuple[re.Pattern[str], dict[str, str | None]]:
    """A pattern for every listed name but the company's own, and the ticker behind each name where it is a scanned one."""
    mine = set(names["scanned"][own])
    ticker: dict[str, str | None] = {name: None for name in names["others"]}
    for symbol, called in names["scanned"].items():
        for name in called:
            ticker.setdefault(name, symbol)
    # A heading or a table may print a name in capitals. Small letters are not looked for: "square" is a word.
    ticker = {form: symbol for name, symbol in ticker.items() if name not in mine for form in (name, name.upper())}
    longest_first = sorted(ticker, key=len, reverse=True)
    return re.compile(r"(?<![\w&])(" + "|".join(map(re.escape, longest_first)) + r")(?!\w)"), ticker


def read_report(html: str, names: dict[str, Any], own: str) -> dict[str, Any]:
    pattern, ticker = finder(names, own)
    kept: list[dict[str, Any]] = []
    elsewhere: list[str] = []
    unnamed = too_long = 0
    for sentence in dict.fromkeys(sentences(html)):
        called = list(dict.fromkeys(pattern.findall(sentence)))
        rest = REVENUE_COMES.sub(" ", sentence)
        sides = [side for side, speaks in (("customer", CUSTOMER.search(sentence) or rest != sentence), ("supplier", SUPPLIER.search(rest))) if speaks]
        share = bool(SHARE.search(sentence))
        if not called:
            unnamed += bool(sides and share)
        elif len(sentence) > LONGEST:
            too_long += 1
        elif sides or share:
            kept.append({"words": sentence, "speaks_of": sides, "gives_a_share": share, "speaks_of_rivals": bool(RIVALS.search(sentence)), "names": [{"name": name, "symbol": ticker[name]} for name in called]})
        else:
            elsewhere.append(sentence)
    # A share of the business says the most, whatever else is in the sentence, and a word about rivals alone the least.
    kept.sort(key=lambda one: (one["speaks_of_rivals"] and not one["gives_a_share"], not one["gives_a_share"]))
    elsewhere.sort(key=lambda one: "%" not in one)
    state = "named" if kept else "unclear" if elsewhere or too_long else "none_named"
    return {
        "state": state, "sentences": len(kept), "unnamed": unnamed, "elsewhere": len(elsewhere), "too_long": too_long,
        "passages": kept[:MOST_KEPT], "elsewhere_words": elsewhere[:MOST_ELSEWHERE],
    }


def read_all(get: Get, names: dict[str, Any], today: date) -> dict[str, dict[str, Any]]:
    """One row a company. After a refusal the rest stay `not_read`."""
    rows: dict[str, dict[str, Any]] = {symbol: {"state": "not_read"} for symbol in names["scanned"]}
    ask = careful(get)
    lists = Lists(ask, (today - timedelta(days=LIST_DAYS)).isoformat())
    bodies: dict[str, str] = {}  # two classes of one company's shares have one report
    try:
        ciks = cik_map(ask)
        for symbol in rows:
            cik = ciks.get(symbol)
            if cik is None:
                continue
            try:
                report = next((row for row in lists.of(cik, symbol) if row["form"] in ANNUAL), None)
                if cik in lists.unread:
                    continue
                if report is None:
                    rows[symbol] = {"state": "no_report"}
                    continue
                url = address(cik, report)
                if url not in bodies:
                    bodies = {url: ask(url).decode("utf-8", errors="replace")}
                if not sentences(bodies[url]):
                    continue  # a page with no words in it is not a report that names nobody
                rows[symbol] = {"form": report["form"], "filed": report["filed"], "period": report["period"], "url": url, **read_report(bodies[url], names, symbol)}
            except Refused:
                raise
            except Exception as error:  # noqa: BLE001 - one company not read; its row says so
                rows[symbol] = {"state": "not_read", "error": type(error).__name__}
    except Refused:
        pass
    return rows


def main(argv: list[str]) -> int:
    folder = Path(argv[0]) if argv else Path("supply-names")
    rows = read_all(http_get, json.loads(NAMES.read_text(encoding="utf-8")), date.today())
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "names.json").write_text(json.dumps(rows, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    counts = Counter(row["state"] for row in rows.values())
    print(f"supply names: {len(rows)} companies, " + ", ".join(f"{state} {count}" for state, count in sorted(counts.items())))
    # A company not read is a question still open, so the run does not pass for a finished one.
    return 1 if counts["not_read"] else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
