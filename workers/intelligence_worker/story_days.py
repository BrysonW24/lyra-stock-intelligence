"""A count of each company's stories by day, kept after the stories are deleted at 10 days (company_story_days): numbers
only. A stock's news page works out what is usual for a company from it.

The database counts the stories it holds, which are the ones the page lists, so nothing is downloaded and the two agree.
Only a company the source answered for is counted: one it refused has no row, so it can never pass for a quiet day.
Nothing is counted unless ENABLE_COMPANY_STORY_DAYS is "true", which is the founder's.
"""

from __future__ import annotations

import logging
import os
from collections import defaultdict
from collections.abc import Iterable
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from workers.intelligence_worker.company_names import SAME_COMPANY
from workers.intelligence_worker.news_provider import NewsItem

logger = logging.getLogger(__name__)

MIGRATION = "171"
NEW_YORK = ZoneInfo("America/New_York")
# How far back each read asks. DAYS_BACK in src/lib/news/story-days.ts is the same number.
DAYS_BACK = 7
# Goes up when company_names.py or relevance_engine.py changes which stories name a company, so days counted by two
# rules are never set against each other. 2: a headline several outlets ran in one day counts once (migration 171).
# 3: Microchip Technology and PTC are found by name in the stories sent for them.
COUNTING_RULE = 3
# The source sends about 250 stories at most, newest first, so a reply this long may stop short of the week it was asked for.
FULL_REPLY = 240


def switched_on() -> bool:
    return os.getenv("ENABLE_COMPANY_STORY_DAYS") == "true"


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


def names_by_first_day(names: Iterable[str], stories: Iterable[NewsItem], first: date) -> dict[date, list[str]]:
    """The first day to count for each company. A full reply covers whole days only from the day after its oldest story,
    so a company with that much news is counted from there: a day the reply cut through would be saved as a quiet one."""
    replies: dict[str, list[date]] = defaultdict(list)
    for story in stories:
        replies[story.symbol.upper()].append(story.published_at.astimezone(NEW_YORK).date())
    starts: dict[date, list[str]] = defaultdict(list)
    for name in names:
        days = replies.get(name, [])
        # The source is asked for stories from the evening before `first`. An older date is a story it gave no time for.
        dated = [day for day in days if day >= first - timedelta(days=1)]
        start = first
        if len(days) >= FULL_REPLY:
            start = max(first, min(dated) + timedelta(days=1)) if dated else date.max
        starts[start].append(name)
    return dict(starts)


def count_story_days(client: Any, answered: Iterable[str], started: datetime, finished: datetime, stories: Iterable[NewsItem] = ()) -> int | str:
    """Count the days this read covers; `stories` is what the source sent. Returns the rows added or changed, or why none were."""
    first, last = days_covered(started, finished)
    written = 0
    for start, names in sorted(names_by_first_day(counted_names(answered), stories, first).items()):
        if start > last:
            logger.warning("no whole day in the reply for %s: not counted this time", ", ".join(names))
            continue
        added = _count(client, names, start, last)
        if isinstance(added, str):
            return added
        written += added
    return written


def _count(client: Any, names: list[str], first: date, last: date) -> int | str:
    try:
        written = client.rpc(
            "count_company_story_days_once",
            {"names": names, "first_day": first.isoformat(), "last_day": last.isoformat(), "counting_rule": COUNTING_RULE},
        ).execute().data
    except Exception as exc:  # noqa: BLE001 - only "no such function" means "not applied yet"
        if getattr(exc, "code", "") == "PGRST202":
            logger.warning("count_company_story_days_once is not there yet (migration %s): no story counted by day", MIGRATION)
            return f"waiting for migration {MIGRATION}"
        raise
    if type(written) is not int:
        raise RuntimeError("the database did not say how many story counts it saved")
    logger.info("stories counted by day for %d companies, %s to %s: %d rows added or changed", len(names), first, last, written)
    return written
