"""Which outlet a new story really opens at. Finnhub names the site it found a story on, not always the one its link opens:
of 45 stored as "Yahoo" on 1 January 2027, 29 opened somewhere else. Its link answers with one redirect, so the address it
sends the reader to is read from that answer. The outlet's own page is never opened.

The host goes in news_items.source_domain, which held "finnhub.io" on every row. The outlet's name as Finnhub gave it
(`source`) is left alone: a story is stored, counted and matched by it.
"""

from __future__ import annotations

import http.client
import logging
import re
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

logger = logging.getLogger(__name__)

LINK = re.compile(r"https://finnhub\.io/api/news\?id=[0-9a-zA-Z]+")
HOST = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}")
PAGE = 1000
AT_ONCE = 4
ANSWER_SECONDS = 10
# A night brings 100 to 1,100 new stories, at about a third of a second each.
ALL_SECONDS = 240
# This many without an answer in one batch means Finnhub has stopped answering, so the rest are not asked.
BATCH = 40
REFUSED = 20


def opening_host(url: str) -> str | None:
    """The host one of Finnhub's links sends a reader to, or None when it does not say."""
    parts = urlsplit(url)
    connection = http.client.HTTPSConnection(parts.netloc, timeout=ANSWER_SECONDS)
    try:
        connection.request("GET", f"{parts.path}?{parts.query}")
        answer = connection.getresponse()
        return host_of(answer.getheader("Location")) if answer.status in (301, 302, 303, 307, 308) else None
    except (OSError, http.client.HTTPException):
        return None
    finally:
        connection.close()


def host_of(address: str | None) -> str | None:
    try:
        parts = urlsplit(address or "")
        host = (parts.hostname or "").lower().removeprefix("www.")
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not HOST.fullmatch(host) or host == "finnhub.io" or host.endswith(".finnhub.io"):
        return None
    return host


def name_openings(scored: list[dict], client: Any, ask: Callable[[str], str | None] | None = None) -> list[dict]:
    """The same rows, in the same order, with the host each new story opens at.

    Runs after scoring, so it changes no score. A story already stored keeps its row, so it is not asked about. One whose link
    does not answer is saved as before. Nothing here can stop the stories being saved.
    """
    links = list(dict.fromkeys(row["url"] for row in scored if row.get("url") and LINK.fullmatch(row["url"])))
    if not links:
        return scored
    try:
        stored = _stored_links(client, min(datetime.fromisoformat(row["published_at"]) for row in scored))
        new = [link for link in links if link not in stored]
        hosts = _ask_all(new, ask or opening_host)
    except Exception as error:  # noqa: BLE001 - the name is an extra: the stories are saved without it
        logger.error(f"The outlets new stories open at were not read ({type(error).__name__}), so they keep Finnhub's name alone")
        return scored
    if new:
        said = f"{len(hosts)} of {len(new)} new stories say which outlet they open at, {len(new) - len(hosts)} do not"
        logger.info(said) if len(hosts) == len(new) else logger.warning(said)
    return [{**row, "source_domain": hosts[row["url"]]} if row.get("url") in hosts else row for row in scored]


def _ask_all(links: list[str], ask: Callable[[str], str | None]) -> dict[str, str]:
    hosts: dict[str, str] = {}
    stop = time.monotonic() + ALL_SECONDS
    with ThreadPoolExecutor(AT_ONCE) as pool:
        for start in range(0, len(links), BATCH):
            if time.monotonic() > stop:
                logger.warning(f"Stopped after {ALL_SECONDS} seconds: {len(links) - start} links were not asked")
                break
            batch = links[start:start + BATCH]
            answers = list(pool.map(ask, batch))
            hosts.update({link: host for link, host in zip(batch, answers) if host})
            if answers.count(None) >= REFUSED:
                logger.warning(f"Finnhub did not answer {answers.count(None)} of {len(batch)} links, so the other {len(links) - start - len(batch)} were not asked")
                break
    return hosts


def _stored_links(client: Any, since: datetime) -> set[str]:
    links: set[str] = set()
    start = 0
    while True:
        rows = client.table("news_items").select("url").gte("published_at", since.isoformat()).order("id").range(start, start + PAGE - 1).execute().data
        links.update(row["url"] for row in rows if row.get("url"))
        if len(rows) < PAGE:
            return links
        start += PAGE
