"""Read a 13F information table and turn it into positions (board row 391).

A 13F lists one line per holding per investment-discretion group. Three things the hand-typed page
got wrong are fixed here by construction:
  1. A line is a share line, an option line (putCall is Put or Call) or a debt line (type PRN). Option
     lines carry the *notional value of the underlying*, so adding them into a weight misstates the
     book. Weights are over share lines only; options are reported beside them.
  2. Lines for the same CUSIP are summed.
  3. Values are whole dollars from the first 2023 filings and thousands before, read from the quarter.
"""

from __future__ import annotations

import logging
import re
import xml.etree.ElementTree as ET
from collections import defaultdict
from typing import Any

LOGGER = logging.getLogger(__name__)
TOP_POSITIONS = 15
MATERIAL_WEIGHT_PCT = 0.5
# A share count that moves by less than this is "hold" (rounding, small corporate actions).
HOLD_BAND = 0.05


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _text(node: ET.Element, name: str) -> str:
    for child in node.iter():
        if _local(child.tag) == name and child.text:
            return child.text.strip()
    return ""


def parse_info_table(xml_text: str, period_end: str, *, strict: bool = False, thousands: bool | None = None,
                     repeats: list[str] | None = None) -> list[dict[str, Any]]:
    """Every line: {cusip, name, kind: 'shares'|'put'|'call'|'debt', shares, value_usd}.

    `thousands` says whether the values are in thousands against the rules, when another filing has settled it. Left
    out, the filing's own prices tell (`in_thousands`), which needs a whole book: one or two lines prove nothing.

    A fund may list two lots that read the same. With `repeats` given, a strict read puts such a line's CUSIP there and
    counts it, and the caller must check the cover's own count of lines; without it, a repeat is refused.

    Less than one share is told as 0 shares with a value (ARK, 30 June 2026: $344 of an S&P 500 fund). Such a line
    counts towards the cover's total and is never a holding."""
    scale = 1000 if period_end < "2023-01-01" else 1
    root = ET.fromstring(xml_text)
    if strict and (_local(root.tag) != "informationTable" or not len(root) or "\ufffd" in xml_text):
        raise ValueError("missing or malformed 13F information table")
    lines: list[dict[str, Any]] = []
    seen = set()
    for node in root.iter():
        if _local(node.tag) != "infoTable":
            continue
        cusip = _text(node, "cusip").upper()
        kind_raw = _text(node, "putCall").lower()
        unit = _text(node, "sshPrnamtType").upper()
        if strict:
            # A skipped line can manufacture a disappearance. Fail closed in the importer.
            cells = tuple((_local(c.tag), (c.text or "").strip()) for c in node.iter() if not len(c))
            if (not re.fullmatch(r"[0-9A-Z*@#]{9}", cusip) or not _text(node, "nameOfIssuer")
                    or kind_raw not in ("", "put", "call") or unit not in ("PRN", "SH")
                    or not re.fullmatch(r"[0-9]{1,20}", _text(node, "value"))
                    or not re.fullmatch(r"[0-9]{1,20}", _text(node, "sshPrnamt"))
                    or (int(_text(node, "sshPrnamt")) == 0 and (kind_raw or unit != "SH"))):
                raise ValueError(f"invalid 13F line {len(lines) + 1}, CUSIP {cusip[:12]!r}")
            if cells in seen:
                if repeats is None:
                    raise ValueError(f"repeated 13F line {len(lines) + 1}, CUSIP {cusip[:12]!r}")
                repeats.append(cusip)
            seen.add(cells)
        if not cusip:
            continue
        kind = kind_raw if kind_raw in ("put", "call") else ("debt" if unit == "PRN" else "shares")
        try:
            value = float(_text(node, "value") or 0) * scale
            shares = float(_text(node, "sshPrnamt") or 0)
        except ValueError:
            continue
        lines.append({"cusip": cusip, "name": _text(node, "nameOfIssuer"), "kind": kind, "shares": shares, "value_usd": value})
    if strict and (len(lines) != len(root) or any(_local(n.tag) != "infoTable" for n in root)):
        raise ValueError("unexpected 13F table layout")
    if in_thousands(lines) if thousands is None else thousands:
        return [{**l, "value_usd": l["value_usd"] * 1000} for l in lines]
    return lines


def in_thousands(lines: list[dict[str, Any]]) -> bool:
    """Whether a filing's values are in thousands although the rules say dollars.

    Some filers (Duquesne Family Office, 2026-09-30, accession 0001536411-26-000011) still report in
    thousands. The share lines' median implied price (value / shares) tells: listed stocks do not
    trade near a cent, so a median under $1 that becomes a price of $2 or more when multiplied by 1000
    is a book in thousands. Weights are unaffected either way; only the dollar figures are.

    Two limits, by design: a real book whose median price is between $0.20 and $1.00 would be inflated
    1000x (a penny-stock book), and a thousands book whose median price is $1,000 or more is missed.
    Every rescale is logged.
    """
    prices = sorted(l["value_usd"] / l["shares"] for l in lines if l["kind"] == "shares" and l["shares"] > 0 and l["value_usd"] > 0)
    if not prices:
        return False
    median = prices[len(prices) // 2]
    if median < 1.0 and 2.0 <= median * 1000 <= 5000:
        LOGGER.info("13F values rescaled x1000: median implied price was $%.4f a share (a filing in thousands)", median)
        return True
    return False


def aggregate(lines: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """By CUSIP: shares and value summed over share lines; option value summed per put/call."""
    book: dict[str, dict[str, Any]] = defaultdict(lambda: {"name": "", "shares": 0.0, "value_usd": 0.0, "put_usd": 0.0, "call_usd": 0.0})
    for line in lines:
        row = book[line["cusip"]]
        row["name"] = row["name"] or line["name"]
        if line["kind"] == "shares":
            row["shares"] += line["shares"]
            row["value_usd"] += line["value_usd"]
        elif line["kind"] in ("put", "call"):
            row["has_option"] = True  # reported value can round to zero
            row[line["kind"] + "_usd"] += line["value_usd"]
        elif line["kind"] == "debt":
            row["has_debt"] = True
    return dict(book)


def _action(shares: float, prev: float | None) -> str:
    if not prev:
        return "new"
    if shares <= 0:
        return "exit"
    change = shares / prev - 1
    if change > HOLD_BAND:
        return "increase"
    if change < -HOLD_BAND:
        return "reduce"
    return "hold"


def build_positions(current: dict[str, dict[str, Any]], previous: dict[str, dict[str, Any]] | None, top: int = TOP_POSITIONS,
                    keep: set[str] | frozenset[str] = frozenset()) -> dict[str, Any]:
    """Compare full share books. Preserve the short display list and flag analytical additions.

    Every complete sale is kept, and a change beyond the list only when it is large. Read alone, that leans to selling,
    so each line whose CUSIP is in `keep` stays too, whatever its size and whichever way it moved, marked `kept_for_scan`."""
    def ranked_shares(book):
        return sorted((c for c, r in book.items() if r["shares"] > 0), key=lambda c: -book[c]["value_usd"])

    ranked = ranked_shares(current)
    prior = previous or {}
    prev_ranked = ranked_shares(prior)
    total = sum(current[c]["value_usd"] for c in ranked)
    prev_total = sum(prior[c]["value_usd"] for c in prev_ranked)
    comparable = total > 0 and prev_total > 0
    display, extra = [], []
    for rank, cusip in enumerate(ranked):
        row = current[cusip]
        before = prior.get(cusip, {})
        prev_shares = before.get("shares", 0.0) if comparable else None
        action = _action(row["shares"], prev_shares) if comparable else "unknown"
        weight = row["value_usd"] * 100 / total if total else None
        prev_weight = before.get("value_usd", 0) * 100 / prev_total if comparable else None
        small = rank >= top and (action not in ("increase", "reduce", "new")
                                 or max(weight, prev_weight) < MATERIAL_WEIGHT_PCT)
        if small and cusip not in keep:
            continue
        (display if rank < top else extra).append({
            "cusip": cusip, "name": row["name"], "shares": row["shares"], "value_usd": row["value_usd"],
            "weight_pct": round(weight, 3) if weight is not None else None,
            "prev_weight_pct": round(prev_weight, 6) if prev_weight is not None else None,
            "action": action, "prev_shares": prev_shares, **({"kept_for_scan": True} if small else {}),
        })
    if comparable:
        for rank, cusip in enumerate(prev_ranked):
            held = current.get(cusip, {})
            if held.get("shares", 0) > 0:
                continue
            if held.get("has_option") or held.get("put_usd") or held.get("call_usd"):
                action = "options_only"
            elif held.get("has_debt"):
                action = "unknown"
            else:
                action = "exit"
            (display if rank < top else extra).append({
                "cusip": cusip, "name": prior[cusip]["name"], "shares": 0.0, "value_usd": 0.0,
                "weight_pct": 0.0, "prev_weight_pct": round(prior[cusip]["value_usd"] * 100 / prev_total, 6),
                "action": action, "prev_shares": prior[cusip]["shares"],
            })
    positions = display + [{**p, "comparison_only": True} for p in extra]
    options = []
    for cusip, row in current.items():
        for kind, key in (("put", "put_usd"), ("call", "call_usd")):
            if row[key] > 0:
                options.append({"cusip": cusip, "name": row["name"], "kind": kind, "value_usd": row[key], "pct_of_shares_book": round(row[key] / total * 100, 3) if total else None})
    options.sort(key=lambda o: -o["value_usd"])
    return {"shares_value_usd": total, "positions": positions, "options": options[:top]}


_SUFFIX = re.compile(r"\b(INC|CORP|CORPORATION|CO|LTD|PLC|HOLDINGS?|CLASS [A-Z]|CL [A-Z]|COM|NEW)\b\.?", re.I)


def tidy_name(name: str) -> str:
    """'NVIDIA CORP' -> 'Nvidia' for display; the filing's own text is kept in the row's cusip lookup."""
    cleaned = re.sub(r"\s+", " ", _SUFFIX.sub("", name)).strip(" ,.")
    return cleaned.title() if cleaned else name.title()
