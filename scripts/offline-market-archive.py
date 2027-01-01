"""Offline append-only P18 archive intake. No provider or database access.

Input JSONL has all replay-input.schema.json record fields except checksum,
plus payload: an exact original UTF-8 JSON text string. Caller supplies observed
published_at, first_read_at and display_cutoff; this program never invents them.
Run with input.jsonl and a new output.jsonl. Existing output is refused.
"""
import hashlib
import json
import math
import os
import sys
from datetime import date, datetime
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

ZONES = {"US": "America/New_York", "AU": "Australia/Sydney"}
FIELDS = ("symbol", "session_day", "value", "unit", "source_id", "version", "published_at")


@lru_cache(maxsize=2)
def market_calendar(exchange):
    name = {"AU": "asx", "US": "us"}[exchange]
    path = Path(__file__).resolve().parents[1] / "contracts" / f"{name}-market-days.json"
    calendar = json.loads(path.read_text(encoding="utf-8"))
    return (date.fromisoformat(calendar["start"]), date.fromisoformat(calendar["end"]),
            frozenset(date.fromisoformat(day) for day in calendar["closed"]))


def stamp(value):
    if not isinstance(value, str):
        raise ValueError("missing timestamp")
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError("timestamp needs offset")
    return parsed


def accept(row):
    if not isinstance(row, dict):
        raise ValueError("row must be object")
    exchange = "AU" if row.get("exchange") == "ASX" else row.get("exchange")
    if exchange not in ZONES or row.get("session_zone") != ZONES[exchange]:
        raise ValueError("exchange zone")
    day = date.fromisoformat(row["session_day"])
    if day.isoformat() != row["session_day"]:
        raise ValueError("noncanonical day")
    # Validate the local day only. Short sessions and intraday observations are eligible.
    start, end, closed = market_calendar(exchange)
    if not start <= day <= end:
        raise ValueError("session outside market calendar")
    if day.weekday() >= 5 or day in closed:
        raise ValueError("closed market session")
    pub, read, shown = (stamp(row[k]) for k in ("published_at", "first_read_at", "display_cutoff"))
    if not pub <= read <= shown:
        raise ValueError("time order")
    if any(t.astimezone(ZoneInfo(ZONES[exchange])).date() != day for t in (pub, read, shown)):
        raise ValueError("not same local session")
    if type(row.get("value")) not in (int, float) or not math.isfinite(row["value"]):
        raise ValueError("value")
    if type(row.get("version")) is not int or row["version"] < 1:
        raise ValueError("version")
    if any(not isinstance(row.get(k), str) or not row[k].strip() for k in ("symbol", "source_id", "unit")):
        raise ValueError("identity")
    url = urlsplit(row.get("provider_url", ""))
    if url.scheme != "https" or not url.hostname or url.username or url.password:
        raise ValueError("provider URL")
    payload = row.get("payload")
    if not isinstance(payload, str) or not payload:
        raise ValueError("original payload required")
    body = json.loads(payload)
    if not isinstance(body, dict) or any(type(body.get(k)) is not type(row[k]) or body.get(k) != row[k] for k in FIELDS):
        raise ValueError("payload fields disagree")
    result = {k: row[k] for k in ("symbol", "source_id", "session_day", "session_zone", "published_at",
                                    "first_read_at", "display_cutoff", "value", "unit", "version", "provider_url")}
    result.update(exchange=exchange, payload=payload, checksum=hashlib.sha256(payload.encode("utf-8")).hexdigest())
    return result


def main(source, target):
    src, dst = Path(source), Path(target)
    if src.resolve() == dst.resolve() or dst.exists():
        raise ValueError("output must be new")
    rows = [accept(json.loads(line)) for line in src.read_text(encoding="utf-8").splitlines() if line.strip()]
    if not rows:
        raise ValueError("empty input")
    seen = set()
    versions = {}
    for row in rows:
        key = (row["exchange"], row["symbol"], row["session_day"], row["source_id"])
        identity = (*key, row["version"])
        if identity in seen:
            raise ValueError("duplicate version")
        seen.add(identity)
        previous = versions.get(key)
        if previous and (row["version"] <= previous[0] or stamp(row["published_at"]) <= previous[1]):
            raise ValueError("nonordered revision")
        versions[key] = (row["version"], stamp(row["published_at"]))
    fd = os.open(dst, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as out:
        for row in rows:
            out.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("usage: offline-market-archive.py input.jsonl NEW-output.jsonl")
    main(sys.argv[1], sys.argv[2])
