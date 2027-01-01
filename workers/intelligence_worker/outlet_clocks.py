"""Two outlets' stories reach Finnhub with the wrong time, always early. Measured on 21 to 30 December 2026:

- CNBC: New York's clock, sent as if it were UTC, so five hours early in winter. Three of its pages print 1:00 AM, 2:49 AM
  and 1:40 PM EST; Finnhub sent 01:00, 02:49 and 13:40 UTC.
- Benzinga: four hours early. All 14 stories it shared word for word with Yahoo came 240 minutes before Yahoo's copy, and
  Yahoo's times fit the market's day.

Yahoo and ChartMill fit the day as sent. Seeking Alpha could not be checked, so its times are left alone.
Only winter was measured. Look at both again after New York's clocks change on 14 March 2027.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from workers.intelligence_worker.news_provider import NewsItem

logger = logging.getLogger(__name__)

NEW_YORK = ZoneInfo("America/New_York")
PAGE = 1000

CLOCKS: dict[str, Callable[[datetime], datetime]] = {
    "CNBC": lambda sent: sent.astimezone(timezone.utc).replace(tzinfo=NEW_YORK).astimezone(timezone.utc),
    "Benzinga": lambda sent: sent + timedelta(hours=4),
}


def put_right(stories: list[NewsItem], client: Any, now: datetime) -> list[NewsItem]:
    """The same stories, in the same order, with these outlets' times put right.

    A story stored before this rule keeps the time it was stored with: the worker refuses a story whose time differs from
    its stored copy, and the pages find a story by the time on its tag. Those are deleted at ten days.
    """
    ours = [story for story in stories if story.source in CLOCKS]
    if not ours:
        return stories
    # A story cannot be published after it was read. If one would be, Finnhub has mended that outlet's clock.
    mended = {story.source for story in ours if CLOCKS[story.source](story.published_at) > now}
    if mended:
        logger.error(f"{', '.join(sorted(mended))}: times left as sent, as putting them right would date a story after this read. "
                     "Check outlet_clocks.py")
    try:
        stored = _stored_times(client, min(story.published_at for story in ours))
    except Exception as error:  # noqa: BLE001 - without it a stored story could be refused, so nothing is changed
        logger.error(f"Stored story times could not be read, so {len(ours)} times are left as sent ({type(error).__name__})")
        return stories

    def right(story: NewsItem) -> NewsItem:
        if story.source not in CLOCKS or story.source in mended or stored.get((story.headline, story.source)) == story.published_at:
            return story
        return replace(story, published_at=CLOCKS[story.source](story.published_at))

    return [right(story) for story in stories]


def _stored_times(client: Any, since: datetime) -> dict[tuple[str, str], datetime]:
    times: dict[tuple[str, str], datetime] = {}
    start = 0
    while True:
        rows = (
            client.table("news_items").select("headline, source, published_at").in_("source", list(CLOCKS))
            .gte("published_at", since.isoformat()).order("id").range(start, start + PAGE - 1).execute().data
        )
        times.update({(row["headline"], row["source"]): datetime.fromisoformat(row["published_at"]) for row in rows})
        if len(rows) < PAGE:
            return times
        start += PAGE
