"""A count of each company's stories by day, kept after the stories are deleted at 10 days (company_story_days): numbers
only. A stock's news page works out what is usual for a company from it.

The database counts the stories it holds, which are the ones the page lists, so nothing is downloaded and the two agree.
Only a company the source answered for is counted: one it refused has no row, so it can never pass for a quiet day.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from workers.intelligence_worker.company_names import SAME_COMPANY

logger = logging.getLogger(__name__)

MIGRATION = "162"
NEW_YORK = ZoneInfo("America/New_York")
# How far back each read asks. DAYS_BACK in src/lib/news/story-days.ts is the same number.
DAYS_BACK = 7
# Goes up when company_names.py or relevance_engine.py changes which stories name a company, so days counted by two
# rules are never set against each other.
COUNTING_RULE = 1


def days_covered(started: datetime, finished: datetime) -> tuple[date, date]:
    """The first and last New York day a read covers whole. The source is asked from a UTC day, which starts the evening
    before in New York; a read that runs past midnight UTC asks its last companies from a day later. The day the read
    began on was not over."""
    first = finished.astimezone(timezone.utc).date() - timedelta(days=DAYS_BACK)
    last = started.astimezone(NEW_YORK).date() - timedelta(days=1)
    return first, last


def counted_names(answered: Iterable[str]) -> list[str]:
    """The companies to count: listed in the US, as the source covers no other, and one company once."""
    return sorted({symbol.upper() for symbol in answered if "." not in symbol} - set(SAME_COMPANY))


def count_story_days(client: Any, answered: Iterable[str], started: datetime, finished: datetime) -> int | str:
    """Count the days this read covers. Returns the rows added or changed, or why none were."""
    names = counted_names(answered)
    if not names:
        return 0
    first, last = days_covered(started, finished)
    try:
        written = client.rpc(
            "count_company_story_days",
            {"names": names, "first_day": first.isoformat(), "last_day": last.isoformat(), "counting_rule": COUNTING_RULE},
        ).execute().data
    except Exception as exc:  # noqa: BLE001 - only "no such function" means "not applied yet"
        if getattr(exc, "code", "") == "PGRST202":
            logger.warning("count_company_story_days is not there yet (migration %s): no story counted by day", MIGRATION)
            return f"waiting for migration {MIGRATION}"
        raise
    if type(written) is not int:
        raise RuntimeError("the database did not say how many story counts it saved")
    logger.info("stories counted by day for %d companies, %s to %s: %d rows added or changed", len(names), first, last, written)
    return written
