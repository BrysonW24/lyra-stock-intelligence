"""Keeps each followed company's daily close for good, with its splits and dividends (migration 169).

The ranking is tested over 20, 126 and 756 trading days, and the hourly prices go at 380 days. One request a company a
night, to the source the scan already reads. Nothing a reader sees is changed.

- A close is stored as it TRADED. Yahoo restates every old close when a share splits, so each one is turned back with the
  splits in the same answer. Two closes read months apart are then always on the same footing.
- A day with no close says why. The exchange's own calendar gives the days it was open. Nobody traded is not the same as
  the source having lost the day, and a night the source was down is neither: that day is asked for again. A company the
  run never got to has nothing written, and the day reached waits for it.
- A company with no answer in the last three weeks, or none ever, is asked for everything since the start until it answers.
- A company that leaves the scan is still followed, because the ranking may have picked it. One that was bought or failed
  is followed to the day before its ending in contracts/ended-listings.json, and until each of those days has a row.
- `price_read_to` moves only over days where every followed company has a row, and never back.

The log is public, so it holds counts only. Without the tables nothing is read.

Run: python -m workers.price_history.main   (.github/workflows/nightly-maintenance.yml)
"""
from __future__ import annotations

import math
import time
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Iterable

from postgrest.types import ReturnMethod

from workers.coverage_rehearsal.main import STOP_AFTER_SILENT
from workers.stock_scanner.candle_persistence import exchange_zone
from workers.stock_scanner.config import load_settings
from workers.stock_scanner.ended_listings import ENDED
from workers.stock_scanner.log_safety import describe_error
from workers.stock_scanner.logger import get_logger
from workers.stock_scanner.market_data import download_with_retry, supply_timezone
from workers.stock_scanner.same_company import AnotherCompany, CompanyCheck, saved_names
from workers.stock_scanner.supabase_repo import SupabaseRepository, every_row
from workers.stock_scanner.trading_days import trading_day_after, trading_days

LOGGER = get_logger("price_history")

# The ranking's first assessments are from the last days of December 2026: a month before them is room enough.
START = "2026-12-01"
# The funds the ranking is compared with, one an exchange: INDEX_FUND in src/lib/research/forward-test.ts.
INDEX_FUNDS = {"US": "QQQ", "ASX": "STW.AX"}
READ_BACK_DAYS = 21
# The database refuses a change after ten days (price_closes_stand in migration 169). One less here, as a run can cross midnight.
CORRECT_FOR_DAYS = 9
SETTLES_AFTER_SESSIONS = 5
# An hour after the last trade in New York and Sydney, by the exchange's own clock.
FINISHED_HOUR = 17
SAME = 0.0005
WRITE_BATCH = 500
SYMBOLS_A_READ = 100
TIME_LIMIT_SECONDS = 10 * 60


@dataclass(frozen=True)
class Answer:
    """What the source holds for one company, as traded. A day with no trades is there with None."""

    closes: dict[str, float | None]
    splits: list[tuple[str, float]] = field(default_factory=list)
    dividends: list[tuple[str, float]] = field(default_factory=list)


def exchange(symbol: str) -> str:
    return "ASX" if symbol.upper().endswith(".AX") else "US"


def as_traded(frame: Any) -> Answer:
    """Yahoo's daily answer with every price and dividend turned back to what it was on its own day."""
    rows = sorted((stamp.date().isoformat(), row) for stamp, row in zip(frame.index, frame.to_dict(orient="records"), strict=True))

    def number(row: dict[str, Any], name: str) -> float:
        value = float(row.get(name) or 0)
        return value if math.isfinite(value) else 0.0

    splits = [(day, number(row, "Stock Splits")) for day, row in rows if number(row, "Stock Splits") > 0]

    def then(day: str, value: float) -> float:
        return round(value * math.prod(ratio for when, ratio in splits if when > day), 6)

    closes: dict[str, float | None] = {}
    for day, row in rows:
        if number(row, "Volume") <= 0:
            closes[day] = None
        elif number(row, "Close") > 0:
            closes[day] = then(day, number(row, "Close"))
    return Answer(closes, splits, [(day, then(day, number(row, "Dividends"))) for day, row in rows if number(row, "Dividends") > 0])


def fetch(symbol: str, since: str, company: CompanyCheck) -> Answer | None:
    """None when the source gave nothing. AnotherCompany when the letters are now somebody else's."""
    import yfinance as yf

    supply_timezone(symbol)
    listing = yf.Ticker(symbol)
    frame = download_with_retry(lambda: listing.history(start=since, auto_adjust=False))
    if frame.empty:
        return None
    company.after_read(symbol, listing)
    return as_traded(frame)


def ended_day(symbol: str) -> str:
    """From this day on the letters are not the company's. A far day when nothing has happened to it."""
    return ENDED[symbol]["ended"] if symbol in ENDED else "9999-12-31"


def finished_sessions(symbol: str, now: datetime) -> list[str]:
    """Every trading day since the start that is over. Raises when the calendar no longer reaches today."""
    local = now.astimezone(exchange_zone(symbol))
    last = local.date() if local.hour >= FINISHED_HOUR else local.date() - timedelta(days=1)
    if trading_day_after(symbol, last.isoformat(), 1) is None:
        raise RuntimeError(f"the {exchange(symbol)} calendar in contracts/ ends before today, so no day can be checked")
    return trading_days(symbol, START, last.isoformat())


def owes_days(symbol: str, kept: Iterable[str]) -> bool:
    """Whether a company that ended still has a trading day, from its first to the one before its ending, with no row."""
    have = set(kept)
    last = date.fromisoformat(ended_day(symbol)) - timedelta(days=1)
    return any(day not in have for day in trading_days(symbol, min(have, default=START), last.isoformat()))


def followed(scanned: Iterable[str], kept: Iterable[str], read_to: dict[str, str], owing: Iterable[str] = ()) -> list[str]:
    """The scanned names, the funds, every name with a recent row, and names that ended or changed letters since the start."""
    recent = [row for row in ENDED.values() if row["ended"] >= START]
    names = {*scanned, *kept, *INDEX_FUNDS.values(), *(row["symbol"] for row in recent), *(row["now"] for row in recent if row["now"])}
    # Once every day up to an ending is kept there is nothing left to ask.
    return sorted(name for name in names if name in owing or ended_day(name) > max(START, read_to.get(exchange(name), "")))


def day_rows(symbol: str, answer: Answer | None, sessions: list[str], settled: set[str], busy: set[str]) -> list[dict[str, Any]]:
    """One row for each trading day whose answer is known. A day still in doubt has none."""
    closes = answer.closes if answer else {}
    newest = max(closes, default="")
    rows = []
    for day in sessions:
        if closes.get(day):
            state = "closed"
        elif day in closes:
            state = "not-traded"
        elif day in settled and (day < newest or day in busy):
            state = "missing"
        else:
            continue
        rows.append({"symbol": symbol, "day": day, "close": closes.get(day), "state": state})
    return rows


def verdict(kept: dict[str, Any] | None, row: dict[str, Any], today: date) -> str:
    """write, same, or disagrees: the source now says something else about a close that stands."""
    if kept is None:
        return "write"
    if kept["state"] != "closed":
        return "write" if row["state"] == "closed" or (kept["state"], row["state"]) == ("missing", "not-traded") else "same"
    if row["state"] != "closed" or abs(row["close"] / float(kept["close"]) - 1) <= SAME:
        return "same"
    return "disagrees" if today > date.fromisoformat(row["day"]) + timedelta(days=CORRECT_FOR_DAYS) else "write"


def complete_to(sessions: list[str], before: str, have: dict[str, set[str]], first: dict[str, str]) -> str:
    """The last day by which every name that was trading has a row."""
    last = before
    for day in sessions:
        if day <= before:
            continue
        if not all(day in have[name] for name in have if first[name] <= day < ended_day(name)):
            break
        last = day
    return last


def record(
    client: Any,
    scanned: Iterable[str],
    *,
    read: Callable[[str, str], Answer | None],
    now: datetime,
    clock: Callable[[], float] = time.monotonic,
) -> dict[str, Any]:
    """Reads every followed name, writes what is new, and returns the counts for the log."""
    read_to = {row["exchange"]: row["day"] for row in client.table("price_read_to").select("exchange,day").execute().data or []}
    back = (now.date() - timedelta(days=READ_BACK_DAYS)).isoformat()
    since = {place: min(read_to[place], back) if place in read_to else START for place in INDEX_FUNDS}
    oldest = min(since.values())
    kept: dict[str, dict[str, dict[str, Any]]] = {}
    for row in every_row(lambda: client.table("price_closes").select("symbol,day,close,state").gte("day", oldest).order("symbol").order("day")):
        kept.setdefault(row["symbol"], {})[row["day"]] = row
    events = {
        (row["symbol"], row["day"], row["kind"]): float(row["value"])
        for row in every_row(lambda: client.table("share_events").select("symbol,day,kind,value").gte("day", oldest).order("symbol").order("day").order("kind"))
    }

    def every_kept_row(symbols: list[str]) -> None:
        for at in range(0, len(symbols), SYMBOLS_A_READ):
            some = symbols[at : at + SYMBOLS_A_READ]
            for row in every_row(lambda some=some: client.table("price_closes").select("symbol,day,close,state").in_("symbol", some).order("symbol").order("day")):
                kept.setdefault(row["symbol"], {})[row["day"]] = row

    left = [symbol for symbol, row in ENDED.items() if row["ended"] >= START]
    if oldest > START:
        every_kept_row(left)
    names = followed(scanned, kept, read_to, {symbol for symbol in left if owes_days(symbol, kept.get(symbol, ()))})
    # Nothing but gaps in the days just read: the days it owes may be older than those, so all of its rows are needed.
    unanswered = [name for name in names if all(row["state"] == "missing" for row in kept.get(name, {}).values())]
    if oldest > START:
        every_kept_row(unanswered)
    ask_from = {name: since[exchange(name)] for name in names} | dict.fromkeys(unanswered, START)
    counts: Counter[str] = Counter(followed=len(names))
    answers: dict[str, Answer | None] = {}
    not_asked: set[str] = set()
    started, silent = clock(), 0
    for name in names:
        answers[name] = None
        if silent >= STOP_AFTER_SILENT or clock() - started >= TIME_LIMIT_SECONDS:
            counts["not_asked"] += 1
            not_asked.add(name)
            continue
        try:
            answers[name] = read(name, ask_from[name])
        except AnotherCompany:
            counts["another_company"] += 1
            continue
        except Exception as exc:  # noqa: BLE001 - one bad name must not stop the rest, and its day is asked for again
            LOGGER.warning("a price history was not read: %s", type(exc).__name__)
        silent = 0 if answers[name] else silent + 1
        counts["answered" if answers[name] else "no_answer"] += 1

    new_rows: list[dict[str, Any]] = []
    new_events: list[dict[str, Any]] = []
    moved: list[dict[str, Any]] = []
    for place, fund in INDEX_FUNDS.items():
        here = [name for name in names if exchange(name) == place]
        sessions = finished_sessions(fund, now)
        settled = set(sessions[:-SETTLES_AFTER_SESSIONS])
        traded = Counter(day for name in here if answers[name] for day in answers[name].closes)
        busy = {day for day, count in traded.items() if count * 2 >= len(here)}
        have: dict[str, set[str]] = {}
        first: dict[str, str] = {}
        for name in here:
            answer, old = answers[name], kept.get(name, {})
            # A company listed since the start has no days before its first one. One that has ended is not new: an answer that
            # starts late has lost its days.
            first[name] = min([*old, *(answer.closes if answer and name not in ENDED else ())], default=START)
            have[name] = set(old)
            asked = [] if name in not_asked else [day for day in sessions if max(first[name], ask_from[name]) <= day < ended_day(name)]
            for row in day_rows(name, answer, asked, settled, busy):
                result = verdict(old.get(row["day"]), row, now.date())
                counts[result] += 1
                have[name].add(row["day"])
                if result == "write":
                    new_rows.append(row)
            for kind, found in (("split", answer.splits), ("dividend", answer.dividends)) if answer else ():
                for day, value in found:
                    before = events.get((name, day, kind))
                    if day < ended_day(name) and (before is None or abs(value / before - 1) > SAME):
                        new_events.append({"symbol": name, "day": day, "kind": kind, "value": value})
        reached = complete_to(sessions, read_to.get(place, ""), have, first)
        if reached > read_to.get(place, ""):
            moved.append({"exchange": place, "day": reached, "read_at": now.isoformat()})

    # Splits first: a close must never be there without the split that explains it. The day reached goes last.
    for table, rows, key in (("share_events", new_events, "symbol,day,kind"), ("price_closes", new_rows, "symbol,day"), ("price_read_to", moved, "exchange")):
        for at in range(0, len(rows), WRITE_BATCH):
            client.table(table).upsert(rows[at : at + WRITE_BATCH], on_conflict=key, returning=ReturnMethod.minimal).execute()
    counts["missing"] = sum(row["state"] == "missing" for row in new_rows)
    return {**counts, "events": len(new_events), "read_to": {**read_to, **{row["exchange"]: row["day"] for row in moved}}}


def table_missing(client: Any) -> bool:
    try:
        client.table("price_read_to").select("exchange").limit(1).execute()
        return False
    except Exception as exc:  # noqa: BLE001 - only "no such table" means "not applied yet"
        if getattr(exc, "code", "") == "PGRST205":
            return True
        raise


def main() -> int:
    repo = SupabaseRepository(load_settings())
    if not repo.enabled:
        LOGGER.info("Supabase not configured - nothing to keep")
        return 0
    if table_missing(repo.client):
        print("::notice::price_closes does not exist yet (migration 169 not applied), so nothing was read.")
        return 0
    company = CompanyCheck(saved_names(repo.client))
    run_id = repo.create_run("price_history", "1d")
    try:
        counts = record(
            repo.client, [ticker.symbol for ticker in repo.load_active_tickers()],
            read=lambda symbol, since: fetch(symbol, since, company), now=datetime.now(timezone.utc),
        )
    except Exception as exc:  # noqa: BLE001
        repo.finish_run(run_id, status="failed", error_message=describe_error(exc))
        LOGGER.error("Price history failed: %s", describe_error(exc))
        return 1
    LOGGER.info("Price history: %s", counts)
    # A night the source refused must not look like a night that went well.
    good = counts.get("answered", 0) * 2 > counts["followed"]
    repo.finish_run(run_id, status="success" if good else "failed", tickers_scanned=counts.get("answered", 0), payload=counts)
    return 0 if good else 1


if __name__ == "__main__":
    raise SystemExit(main())
