"""
Horizon-2 NEWS INTELLIGENCE orchestrator.

Coordinates fetching, scoring, and persistence of company news.
Entry point: run_intelligence_worker(settings, repo).
"""

from __future__ import annotations

import logging
import os
import re
import time
import unicodedata
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote, urlsplit

from workers.finnhub_http import skip_without_key
from workers.intelligence_worker.company_names import MESSAGE_NAMES, SAME_COMPANY, Names, companies_from, how_named, prepared
from workers.intelligence_worker.hype_engine import build_hype_map, compute_hype_per_ticker
from workers.intelligence_worker.news_provider import NewsCutShort, create_news_provider
from workers.intelligence_worker.opening_outlet import name_openings
from workers.intelligence_worker.outlet_clocks import put_right
from workers.intelligence_worker.relevance_engine import map_news_to_tickers
from workers.intelligence_worker.sentiment_engine import score_sentiment
from workers.intelligence_worker import story_days
from workers.intelligence_worker.story_days import DAYS_BACK
from workers.stock_scanner.config import Settings
from workers.stock_scanner.supabase_repo import SupabaseRepository

logger = logging.getLogger(__name__)


@dataclass
class HeldBack:
    """Companies with a story this read could not store as it was sent. `failures` holds those of the run's failures that
    are only about such stories, so the other companies' reads are whole and can still be counted. `edited` is the stories
    the source reworded or retimed after they were stored, with every company they name tagged already. Nothing is saved
    over them: the stored copy stays as it is, and is still the story. Each goes with the link it is stored under."""

    companies: set[str] = field(default_factory=set)
    failures: list[str] = field(default_factory=list)
    edited: dict[tuple, str] = field(default_factory=dict)

    def add(self, tickers: Iterable[str]) -> None:
        self.companies.update(SAME_COMPANY.get(ticker, ticker) for ticker in tickers)

    def whole(self, answered: list[str], failures: list[str]) -> list[str]:
        """The companies whose read is stored whole. None when anything else failed: that could be any company's story."""
        if len(failures) != len(self.failures):
            return []
        return [symbol for symbol in answered if SAME_COMPANY.get(symbol, symbol) not in self.companies]

    def widest(self, failures: list[str]) -> str:
        """The failure to name first: one that could touch any company, before one that is only about a single story."""
        return next((failure for failure in failures if failure not in self.failures), failures[0])


def run_intelligence_worker(settings: Settings, repo: SupabaseRepository, *, by_address: bool = False) -> dict[str, Any]:
    """
    Run the intelligence worker: fetch news, score, and persist. `by_address` is what _kept_by_address said of the database.

    Returns a summary dict with counts.
    """
    try:
        summary = {
            "status": "running",
            "news_items_fetched": 0,
            "news_items_persisted": 0,
            "hype_scores_computed": 0,
            "tickers_processed": 0,
            "error": None,
        }

        # Load active tickers
        tickers = repo.load_active_tickers()
        if not tickers:
            logger.warning("No active tickers to process")
            summary["status"] = "no_tickers"
            return summary

        summary["tickers_processed"] = len(tickers)
        logger.info(f"Processing {len(tickers)} active tickers")

        # Create news provider (Finnhub or Demo)
        provider = create_news_provider()

        # Fetch news for each ticker
        all_news = []
        answered: list[str] = []
        fetch_errors = 0
        started = datetime.now(timezone.utc)
        for ticker in tickers:
            try:
                news_items = provider.fetch_company_news(ticker.symbol, days=DAYS_BACK)
                all_news.extend(news_items)
                answered.append(ticker.symbol)
                logger.info(f"Fetched {len(news_items)} news items for {ticker.symbol}")
            except NewsCutShort as part:
                # What came is kept. The days before it were not read, so this company is not one that answered.
                all_news.extend(part.items)
                logger.error(f"Only part of the news for {ticker.symbol}: {part}")
                fetch_errors += 1
            except Exception as e:
                logger.error(f"Failed to fetch news for {ticker.symbol}: {e}")
                fetch_errors += 1
                continue
        finished = datetime.now(timezone.utc)

        summary["news_items_fetched"] = len(all_news)
        if not all_news:
            # A live provider that returns nothing for the whole universe over a week has not
            # found a quiet news week - its calls are failing (bad key, rate limit, outage). The
            # per-ticker errors are already logged above; make the run say so instead of
            # reporting a harmless-looking "no_news".
            if getattr(provider, "is_live", False):
                summary["status"] = "failed"
                summary["error"] = (
                    f"the live news provider returned 0 items for all {len(tickers)} tickers - "
                    "every call failed or came back empty (see the warnings above)"
                )
                logger.error(summary["error"])
                return summary
            logger.warning("No news items fetched")
            summary["status"] = "no_news"
            return summary

        if provider.is_live and repo.enabled and repo.client:
            all_news = put_right(all_news, repo.client, finished)

        # Score sentiment and relevance
        companies = companies_from(tickers)
        scored_items = _score_news_items(all_news, companies)
        names_past_the_cut(all_news, companies)

        # Persist to Supabase ONLY when the source is live (mirror events_worker). The demo
        # provider (used when FINNHUB_API_KEY is unset) returns FABRICATED items; persisting
        # those to the live news_items / hype_scores tables would surface invented analyst
        # calls and price targets on /intelligence as if real. The demo run still fetches +
        # scores for shape, but writes nothing.
        persisted_count = 0
        hype_count = 0
        save_failures: list[str] = []
        held = HeldBack()
        whole: list[str] = []
        # Keep this off for now: with it on, ticker_news_map gets no new tags, so stock pages get no new stories of their own.
        snapshot_enabled = os.getenv("ENABLE_NEWS_TAG_SNAPSHOT") == "true"
        if provider.is_live:
            if snapshot_enabled and fetch_errors:
                save_failures.append("news tag snapshot kept: provider fetch incomplete")
            else:
                # The messages read the snapshot whole, so it holds the names they may take news about and no others.
                to_save = [item for item in scored_items if item["ticker"] in MESSAGE_NAMES] if snapshot_enabled else scored_items
                if repo.enabled and repo.client:
                    to_save = name_openings(to_save, repo.client)
                persisted_count = _persist_news_to_supabase(repo, to_save, save_failures, snapshot=snapshot_enabled, held=held, by_address=by_address)
            # A count must not date a partial read as complete, and one company's clash must not stop the others' counts.
            whole = held.whole(answered, save_failures)
            if whole:
                hype_count = _compute_and_persist_hype(repo, all_news, companies, whole)
        elif repo.enabled:
            logger.info("demo news provider (no FINNHUB_API_KEY) - fetched for shape, NOT persisted to live tables")
        summary["news_items_persisted"] = persisted_count
        summary["hype_scores_computed"] = hype_count

        # Only for a company whose every story is saved: a count of part of them would pass for a quiet day. The snapshot
        # path adds no tags to count.
        days_error: Exception | None = None
        if whole and story_days.switched_on() and repo.enabled and repo.client and not snapshot_enabled:
            try:
                summary["story_days_counted"] = story_days.count_story_days(repo.client, whole, started, finished, all_news)
            except Exception as error:  # noqa: BLE001 - the stories are saved; the next read counts these days again
                days_error = error
                logger.error(f"Stories by day were not counted: {error}")

        # Nothing added is a failure when the database refused a write, and a pass when it already has every story
        # (_verified_articles): the 23:40 UTC read can come an hour after the nightly one, on a holiday with no news.
        # Only holds for a LIVE provider: a demo run deliberately persists nothing (see above).
        if repo.enabled and provider.is_live and len(scored_items) > 0 and persisted_count == 0 and not snapshot_enabled:
            if save_failures:
                summary["status"] = "failed"
                summary["error"] = (
                    f"fetched {len(all_news)} news items but persisted 0 - {len(save_failures)} save step(s) failed: {held.widest(save_failures)}"
                )
                logger.error(summary["error"])
                return summary
            newest = max(item["published_at"] for item in scored_items)
            logger.info(f"Nothing new: the database already has every story in this read. The newest was published at {newest}")

        # Part of the night saved and part did not: stored either way, but not a success, and the count says how much.
        if save_failures:
            summary["status"] = "failed"
            summary["error"] = f"{len(save_failures)} save step(s) failed after {persisted_count} news items were stored: {held.widest(save_failures)}"
            logger.error(summary["error"])
            return summary

        if days_error:
            summary["status"] = "failed"
            summary["error"] = f"{persisted_count} news items were stored, but the stories by day were not counted: {days_error}"
            logger.error(summary["error"])
            return summary

        # What arrived is stored either way; a night where most calls were refused is not a success.
        if fetch_errors * 2 > len(tickers):
            summary["status"] = "failed"
            summary["error"] = f"news fetch failed for {fetch_errors} of {len(tickers)} tickers"
            logger.error(summary["error"])
            return summary

        summary["status"] = "success"
        logger.info(f"Intelligence worker completed: {summary}")
        return summary

    except Exception as e:
        logger.error(f"Intelligence worker failed: {e}", exc_info=True)
        return {
            "status": "failed",
            "error": str(e),
            "news_items_fetched": 0,
            "news_items_persisted": 0,
            "hype_scores_computed": 0,
            "tickers_processed": 0,
        }


def names_past_the_cut(stories: list, companies: dict[str, Names]) -> dict[str, tuple[int, int, int]]:
    """How many stories were sent for each company, how many name it as stored, and how many name it only past the cut.
    Just the companies with a name lost to the cut, or with none of their stories naming them.

    Names are looked for in the summary as stored, so a company named later is missed. This measures how often. The log
    gets counts and never a story's words.
    """
    counts: dict[str, list[int]] = {}
    for story in stories:
        company = companies.get(story.symbol)
        if company is None or story.symbol in SAME_COMPANY:
            continue
        kept = any(how_named(prepared(story.headline, story.summary), company, sent=True))
        whole = kept or any(how_named(prepared(story.headline, story.whole_summary), company, sent=True))
        count = counts.setdefault(story.symbol, [0, 0, 0])
        count[0] += 1
        count[1] += kept
        count[2] += whole and not kept
    found = {symbol: (sent, kept, past) for symbol, (sent, kept, past) in sorted(counts.items()) if past or not kept}
    for symbol, (sent, kept, past) in found.items():
        logger.info(f"{symbol}: {sent} stories sent, {kept} name it as stored, {past} only past the summary's cut")
    return found


def _score_news_items(
    news_items: list,
    companies: dict[str, Names] | None = None,
) -> list[dict[str, Any]]:
    """
    Score each news item: sentiment, relevance, mapping to tickers.

    Returns list of dicts with all scoring attached.
    """
    scored = []

    for item in news_items:
        # Score sentiment
        sentiment, sentiment_score = score_sentiment(item.headline, item.summary)

        # Map to tickers and compute relevance
        ticker_matches = map_news_to_tickers(
            headline=item.headline,
            summary=item.summary,
            source_domain=item.source_domain,
            published_at=item.published_at,
            companies=companies,
            sent_for=(item.symbol,),
        )

        # Create a record for each ticker match
        for ticker, relevance_level, relevance_score in ticker_matches:
            record = {
                "headline": item.headline,
                "summary": item.summary,
                "source": item.source,
                "source_domain": item.source_domain,
                "category": item.category,
                "published_at": item.published_at.isoformat(),
                "ticker": ticker,
                "sentiment": sentiment,
                "sentiment_score": sentiment_score,
                "relevance": relevance_level,
                "relevance_score": relevance_score,
                "url": item.url,
            }
            scored.append(record)

    return scored


# One upsert of thousands of rows runs past the database's statement timeout (57014) and writes none of
# them (row 630: news_items had 5,583 rows a day, ticker_news_map had none, ever). A small chunk finishes
# well inside it. A chunk that fails is counted, the rest still go, and the run is then marked failed.
# Each chunk is tried twice (_twice) before it counts as failed.
NEWS_UPSERT_CHUNK = 200


def _save_in_chunks(rows: list[dict[str, Any]], save: Any, label: str, failures: list[str], size: int = NEWS_UPSERT_CHUNK) -> int:
    """Calls `save(chunk)` for each chunk of `size` rows; returns rows saved. A failed chunk adds one line to `failures`."""
    saved = 0
    for start in range(0, len(rows), size):
        chunk = rows[start : start + size]
        try:
            result = save(chunk)
            saved += len(result.data) if getattr(result, "data", None) is not None else len(chunk)
        except Exception as error:  # noqa: BLE001 - one bad chunk must not lose the rest, and must not be hidden
            failures.append(f"{label}: {len(chunk)} rows from {start} not saved ({error})")
            logger.error(failures[-1])
    return saved


RETRY_PAUSE_SECONDS = 1


def _twice(save: Callable[[list], Any]) -> Callable[[list], Any]:
    """`save`, tried once more when it fails. Safe to repeat: both tables ignore a row they already have."""

    def attempt(chunk: list) -> Any:
        try:
            return save(chunk)
        except Exception as error:  # noqa: BLE001 - the second failure is raised, and counted by _save_in_chunks
            logger.warning(f"{len(chunk)} rows not saved, trying once more ({type(error).__name__})")
            time.sleep(RETRY_PAUSE_SECONDS)
            return save(chunk)

    return attempt


def _address(raw: str | None) -> str | None:
    """Discard only unambiguous tracking parameters for comparison. Never rewrite a stored URL.
    Migration 176 keeps the same rule in news_address()."""
    if not raw:
        return None
    try:
        url = urlsplit(raw)
    except ValueError:
        return raw
    if not url.netloc or url.scheme not in ("https", "http") or url.path in ("", "/"):
        return raw
    query = "&".join(pair for pair in url.query.split("&") if not re.match(
        r"^(?:utm_[^=]+|fbclid|gclid|msclkid|mc_cid|mc_eid)=", pair, re.I
    ))
    return url._replace(query=query).geturl()


# The app's rule for the same headline from another outlet (src/lib/market-story/distinct-reports.ts): within six hours, and
# at least six words long, as a short one ("Micron shares rise") can be about two different days' news.
COPY_WINDOW = timedelta(hours=6)
COPY_WORDS = 6


def _is_copy(told: dict[tuple[str, str], list], ticker: str, item: Any) -> bool:
    """Whether another outlet's copy of this headline already counts for this company. `item` must come newest first."""
    title = re.sub(r"[.!]$", "", " ".join(unicodedata.normalize("NFKC", item.headline).split()).lower())
    if len(title.split()) < COPY_WORDS:
        return False
    kept = told.setdefault((ticker, title), [])
    if any(source != item.source and at - item.published_at <= COPY_WINDOW for source, at in kept):
        return True
    kept.append((item.source, item.published_at))
    return False


def _kept_by_address(repo: SupabaseRepository) -> bool:
    """Whether the database keeps two stories with one headline and outlet apart by their address (migration 176).

    A failed answer is read as no. If that is wrong the write names a rule the database no longer has, so it is refused
    and the run fails out loud: nothing is stored under the wrong rule.
    """
    try:
        return repo.client.table("news_rule").select("by_address").execute().data == [{"by_address": True}]
    except Exception as error:  # noqa: BLE001 - before 176 there is no such view
        logger.info("News is kept by headline and outlet (%s)", type(error).__name__)
        return False


def _article_key(item: dict, by_address: bool = False) -> tuple[str, ...]:
    key = item["headline"], item["source"]
    return (*key, _address(item.get("url")) or "") if by_address else key


def _reason_counts(reasons: Counter[str]) -> str:
    """Log only aggregate counts with fixed labels. Never include article text or URLs."""
    return ", ".join(f"{key}={count}" for key, count in sorted(reasons.items()))


def _one_revision(
    scored: list[dict], failures: list[str], held: HeldBack | None = None, *, by_address: bool = False
) -> list[dict]:
    """049 and 105 can store one article per headline and publisher. Do not mix two into one.

    With 176 (`by_address`) two addresses are two stories, and each is judged alone. One with no address could be any of
    the others, so its headline is held back as before.
    """
    groups: dict[tuple, list[dict]] = {}
    for item in scored:
        groups.setdefault(_article_key(item), []).append(item)
    if by_address:
        apart: dict[tuple, list[dict]] = {}
        for key, group in groups.items():
            known = all(_address(row["url"]) for row in group)
            for row in group:
                apart.setdefault(_article_key(row, True) if known else key, []).append(row)
        groups = apart
    selected = []
    conflicts: Counter[str] = Counter()
    reports = 0
    for group in groups.values():
        addresses = {_address(row["url"]) for row in group}
        # A tag belongs to a particular revision. A linkless copy from another time or two
        # different summaries at one instant cannot be resolved by arrival order.
        newest = max(row["published_at"] for row in group)
        current = [row for row in group if row["published_at"] == newest]
        # Count the first reason once per group, even if it matched several tickers.
        if len(addresses) > 1:
            conflicts["links"] += 1
        elif len({row["summary"] for row in current}) > 1:
            conflicts["summaries"] += 1
        elif None in addresses and len(current) < len(group):
            conflicts["linkless_revisions"] += 1
        else:
            selected.extend(current)
            continue
        if held:
            held.add(row["ticker"] for row in group)
        reports += len({(row["url"], row["published_at"], row["summary"]) for row in group})
    if conflicts:
        failures.append(f"news_items: {sum(conflicts.values())} ambiguous headline/source keys, "
                        f"{reports} reports withheld from this write ({_reason_counts(conflicts)})")
        logger.error(failures[-1])
        if held:
            held.failures.append(failures[-1])
    return selected


def _news_keys(query: Any, column: str, values: list[str]) -> Any:
    # The Python client wraps commas but does not escape quotes inside the value.
    if not any('"' in value or '\\' in value for value in values):
        return query.in_(column, values)
    quoted = ['"' + value.replace('\\', '\\\\').replace('"', '\\"') + '"' for value in values]
    return query.filter(column, "in", "(" + ",".join(quoted) + ")")


def _news_batches(keys: list[tuple], *, mismatches: dict[tuple, str] | None = None):
    # Reserve 128 bytes for /rest/v1/news_items, select, both IN wrappers and limit.
    # Each value allows for encoded quotes and a separator. Never shorten a key.
    budget = 4800 - 128
    batch: list[tuple] = []
    size = 0
    for key in keys:
        # The address is never asked for, so only the headline and the outlet take up room.
        asked = key[:2]
        # Reject obviously oversized keys before allocating their encoded form.
        cost = sum(len(field) for field in asked)
        if cost <= budget:
            cost = sum(len(quote(field, safe="")) + 3 * (field.count('"') + field.count('\\')) + 9 for field in asked)
        if cost > budget:
            if mismatches is not None:
                mismatches[key] = "key_too_long"
            continue
        if batch and (len(batch) >= 40 or size + cost > budget):
            yield batch
            batch = []
            size = 0
        batch.append(key)
        size += cost
    if batch:
        yield batch


def _news_key_rows(client: Any, keys: list[tuple]) -> list[dict]:
    query = client.table("news_items").select("headline, source, published_at, url, summary")
    query = _news_keys(query, "headline", list(dict.fromkeys(key[0] for key in keys)))
    query = _news_keys(query, "source", list(dict.fromkeys(key[1] for key in keys)))
    return query.limit(1000).execute().data


def _snapshot_keys_safe(client: Any, articles: dict[tuple, dict], failures: list[str], *, by_address: bool = False) -> bool:
    """105 joins by headline/source (176: and address) after ignoring conflicts. Keep the previous snapshot on a known collision."""
    rejected: dict[tuple, str] = {}
    for keys in _news_batches(list(articles), mismatches=rejected):
        try:
            rows = _news_key_rows(client, keys)
            if not isinstance(rows, list) or len(rows) >= 1000:
                rejected.update(dict.fromkeys(keys, "truncated"))
                continue
            wanted = set(keys)
            for row in rows:
                key = _article_key(row, by_address)
                if key not in wanted:
                    continue  # Two IN predicates can also return unrelated pairs.
                article = articles[key]
                if _address(row["url"]) != _address(article["url"]):
                    rejected[key] = "links"
                elif row["summary"] != article["summary"]:
                    rejected[key] = "summaries"
                elif datetime.fromisoformat(row["published_at"]) != datetime.fromisoformat(article["published_at"]):
                    rejected[key] = "times"
        except Exception:  # A failed lookup cannot prove that the stored row belongs to this report.
            rejected.update(dict.fromkeys(keys, "read_failed"))
    if rejected:
        failures.append(f"news tag snapshot kept: {len(rejected)} unverified keys ({_reason_counts(Counter(rejected.values()))})")
        logger.error(failures[-1])
    return not rejected


# What can be wrong with one stored story while the database itself is well. Anything else could be about any company.
ONE_STORY_REASONS = {"links", "summaries", "times", "key_too_long"}


def _tagged_edits(client: Any, edits: set[tuple], named: dict[tuple, set[str]], *, by_address: bool) -> set[tuple]:
    """The edited stories whose stored copy is tagged with every company they name now. One that names another company is
    left out: the words a reader would open do not name it. So is every one when the tags cannot be read whole."""
    tagged: set[tuple] = set()
    try:
        for keys in _news_batches(sorted(edits)):
            query = client.table("ticker_news_map").select("ticker, headline, source" + (", url" if by_address else ""))
            query = _news_keys(query, "headline", list(dict.fromkeys(key[0] for key in keys)))
            rows = _news_keys(query, "source", list(dict.fromkeys(key[1] for key in keys))).limit(1000).execute().data
            if not isinstance(rows, list) or len(rows) >= 1000:
                return set()
            tagged.update((row["ticker"], *_article_key(row, by_address)) for row in rows)
    except Exception as error:  # noqa: BLE001 - reported by the caller, as stories that are not held as sent
        logger.warning(f"could not read the tags of {len(edits)} edited stories ({type(error).__name__})")
        return set()
    return {key for key in edits if named.get(key) and all((ticker, *key) in tagged for ticker in named[key])}


def _verified_articles(
    client: Any, records: list[dict], inserted: set[tuple], failures: list[str], held: HeldBack | None = None,
    *, by_address: bool = False, named: dict[tuple, set[str]] | None = None,
) -> set[tuple]:
    """Ignore-duplicates proves only the legacy key matched, not which URL owns the tags.

    Check all ignored rows, including a mixed batch. Ask by time in bounded groups (as on
    the stock page), avoiding long URLs and commas or quotes in headlines. A short read
    can only withhold tags and report failure, never certify another article.
    `named` is the companies each story names. With it, a story its source has edited goes in held.edited and is no failure.
    """
    pending = {_article_key(row, by_address): row for row in records if _article_key(row, by_address) not in inserted}
    mismatches: dict[tuple, str] = {}
    same_link: dict[tuple, str] = {}
    times = list(dict.fromkeys(row["published_at"] for row in pending.values()))
    for start in range(0, len(times), 60):
        try:
            rows = client.table("news_items").select("headline, source, published_at, url, summary").in_(
                "published_at", times[start:start + 60]
            ).limit(1000).execute().data
            for row in rows:
                key = _article_key(row, by_address)
                expected = pending.get(key)
                if not expected:
                    continue
                if _address(row["url"]) and _address(row["url"]) == _address(expected["url"]):
                    same_link[key] = row["url"]
                if row.get("summary") != expected["summary"]:
                    mismatches[key] = "summaries"
                elif _address(row["url"]) != _address(expected["url"]):
                    mismatches[key] = "links"
                elif datetime.fromisoformat(row["published_at"]) != datetime.fromisoformat(expected["published_at"]):
                    mismatches[key] = "times"
                else:
                    del pending[key]
        except Exception as error:  # noqa: BLE001 - no tags for a row we could not verify
            failures.append(f"news_items: could not check {len(pending)} existing stories ({type(error).__name__})")
            logger.error(failures[-1])
            break
    else:
        # Resolve only keys missed by the time read. Batch exact headline/source
        # predicates; never issue one request per article or certify a truncated page.
        unresolved = [key for key in pending if key not in mismatches]
        for keys in _news_batches(unresolved, mismatches=mismatches):
            try:
                rows = _news_key_rows(client, keys)
                if not isinstance(rows, list) or len(rows) >= 1000:
                    for key in keys:
                        mismatches[key] = "truncated"
                    continue
                by_key = {_article_key(row, by_address): row for row in rows}
                for key in keys:
                    row = by_key.get(key)
                    if row and _address(row.get("url")) and _address(row.get("url")) == _address(pending[key]["url"]):
                        same_link[key] = row["url"]
                    if row is None:
                        mismatches[key] = "not_returned"
                    elif row.get("summary") != pending[key]["summary"]:
                        mismatches[key] = "summaries"
                    elif _address(row.get("url")) != _address(pending[key]["url"]):
                        mismatches[key] = "links"
                    elif datetime.fromisoformat(row["published_at"]) != datetime.fromisoformat(pending[key]["published_at"]):
                        mismatches[key] = "times"
                    else:
                        del pending[key]
            except Exception as error:  # noqa: BLE001 - never turn an uncertain read green
                failures.append(f"news_items: could not check {len(keys)} existing keys ({type(error).__name__})")
                logger.error(failures[-1])
                for key in keys:
                    mismatches[key] = "read_failed"
        # Same headline, outlet and link: the source has edited a story that is already here, not sent another.
        edits = {key for key in pending if key in same_link and mismatches.get(key) in ("summaries", "times")}
        if held and named and edits:
            held.edited = {key: same_link[key] for key in _tagged_edits(client, edits, named, by_address=by_address)}
            logger.info(f"{len(held.edited)} stories were edited by their source after they were stored. The stored copies stay as they are")
        unmatched = pending.keys() - (held.edited.keys() if held else set())
        if unmatched:
            reasons = Counter(mismatches.get(key, "not_returned") for key in unmatched)
            failures.append("news_items: the database accepted the stories but does not have them "
                            f"as submitted in this read ({len(unmatched)} unmatched, {_reason_counts(reasons)})")
            logger.error(failures[-1])
            if held and reasons.keys() <= ONE_STORY_REASONS:
                held.failures.append(failures[-1])
    return {_article_key(row, by_address) for row in records} - pending.keys()


def _note_edits(client: Any, edited: dict[tuple, str], sent: dict[tuple, dict]) -> None:
    """Note on each edited story when Lyra first saw the edit, and the time its source gives it now. The source says that a
    story changed by sending it changed, never when, so `seen_at` is Lyra's own time and not the outlet's.

    Only the empty `payload` is filled, once: the words and the time a reader sees are not touched, and a later night does
    not move the note. A note that fails is tried again the next night, as the story will still differ from its stored copy.
    """
    seen_at = datetime.now(timezone.utc).isoformat()
    for key, url in edited.items():
        note = {"edited": {"seen_at": seen_at, "published_at": sent[key]["published_at"]}}
        try:
            client.table("news_items").update({"payload": note}).eq("headline", key[0]).eq("source", key[1]).eq("url", url).is_("payload", "null").execute()
        except Exception as error:  # noqa: BLE001 - the story is stored and counted either way
            logger.warning(f"an edit was not noted ({type(error).__name__})")


def _persist_news_to_supabase(
    repo: SupabaseRepository,
    scored_items: list[dict[str, Any]],
    failures: list[str] | None = None,
    *,
    snapshot: bool = False,
    held: HeldBack | None = None,
    by_address: bool = False,
) -> int:
    """
    Persist scored news items to Supabase.

    Returns count of persisted items. `held` gathers the companies whose stories could not be stored as sent.
    """
    if not repo.enabled or not scored_items:
        return 0
    failures = failures if failures is not None else []
    # A snapshot is published whole or not at all, so one story held back holds every company back.
    held = None if snapshot else held

    try:
        client = repo.client
        if not client:
            failures.append("news_items: no database connection, so nothing was saved")
            return 0

        scored_items = _one_revision(scored_items, failures, held, by_address=by_address)
        if not scored_items or (snapshot and failures):
            # Publishing a partial generation would replace the last complete snapshot.
            return 0

        # Persist news_items table. scored_items has one entry per (article, matched ticker), and
        # one upsert batch may not name the same conflict key twice, so keep one per article.
        articles: dict[tuple, dict] = {}
        for item in scored_items:
            record = {
                # 014 created `title` NOT NULL and the app has since moved to `headline`.
                "title": item["headline"],
                "headline": item["headline"],
                "summary": item["summary"],
                "source": item["source"],
                "source_domain": item["source_domain"],
                "category": item["category"],
                "published_at": item["published_at"],
                "sentiment": item["sentiment"],
                "relevance": item["relevance"],
                "url": item["url"],
            }
            # A story tagged to a message name keeps the relevance that name gives it, whoever else it names.
            if _article_key(item, by_address) not in articles or item["ticker"] in MESSAGE_NAMES:
                articles[_article_key(item, by_address)] = record
        records = list(articles.values())

        if snapshot:
            if not _snapshot_keys_safe(client, articles, failures, by_address=by_address):
                return 0
            tickers_by_article: dict[tuple, set[str]] = {}
            for item in scored_items:
                key = _article_key(item, by_address)
                tickers_by_article.setdefault(key, set()).add(item["ticker"])
            batch = [{**article, "tickers": sorted(tickers_by_article[key])} for key, article in articles.items()]
            result = client.rpc("publish_news_tag_snapshot", {"batch": batch}).execute()
            if type(result.data) is not int or result.data < 0:
                raise RuntimeError("invalid snapshot publish acknowledgement")
            logger.info("Published bounded news tag snapshot (%d new articles)", result.data)
            return result.data

        if records:
            inserted: set[tuple] = set()
            # A write must name the database's own rule for one story, or it is refused.
            address_rule = ",address_key" if by_address else ""
            accepted: list[dict] = []

            def save_articles(chunk):
                result = client.table("news_items").upsert(chunk, on_conflict="headline,source" + address_rule, ignore_duplicates=True).execute()
                if not isinstance(result.data, list):
                    raise RuntimeError("invalid news write acknowledgement")
                inserted.update(_article_key(row, by_address) for row in result.data)
                accepted.extend(chunk)
                return result

            saved = _save_in_chunks(records, _twice(save_articles), "news_items", failures)
            logger.info(f"Persisted {saved} of {len(records)} news items to Supabase")
            named: dict[tuple, set[str]] = {}
            for item in scored_items:
                named.setdefault(_article_key(item, by_address), set()).add(item["ticker"])
            verified = _verified_articles(client, accepted, inserted, failures, held, by_address=by_address, named=named)
            if held:
                held.add(item["ticker"] for item in scored_items if _article_key(item, by_address) not in verified | held.edited.keys())
                _note_edits(client, held.edited, {_article_key(row, by_address): row for row in records})

            # Build ticker_news_map
            ticker_news: dict[tuple, dict] = {}
            for item in scored_items:
                if _article_key(item, by_address) not in verified:
                    continue
                ticker_news[(item["ticker"], *_article_key(item, by_address))] = {
                    "ticker": item["ticker"],
                    "headline": item["headline"],
                    "source": item["source"],
                    "relevance": item["relevance"],
                    "relevance_score": item["relevance_score"],
                    "sentiment": item["sentiment"],
                    "sentiment_score": item["sentiment_score"],
                    "published_at": item["published_at"],
                }
                if by_address:
                    # The column came with 176, and says which of two stories the tag is for.
                    ticker_news[(item["ticker"], *_article_key(item, by_address))]["url"] = item["url"]

            if ticker_news:
                ticker_rows = list(ticker_news.values())
                # Each row has one (ticker, headline, source), and address with 176 - deduped above - and never a news_id or symbol,
                # so the other unique index, (news_id, symbol), sees only NULLs and cannot clash.
                tagged = _save_in_chunks(
                    ticker_rows,
                    _twice(lambda chunk: client.table("ticker_news_map").upsert(chunk, on_conflict="ticker,headline,source" + address_rule, ignore_duplicates=True).execute()),
                    "ticker_news_map",
                    failures,
                )
                logger.info(f"Persisted {tagged} of {len(ticker_rows)} ticker_news_map entries")

            return saved
        return 0
    except Exception as e:
        failures.append(f"news_items: persistence stopped before all batches completed ({e})")
        logger.error(f"Failed to persist news to Supabase: {e}")
        return 0


def _compute_and_persist_hype(
    repo: SupabaseRepository,
    news_items: list,
    companies: dict[str, Names] | None,
    answered: list[str],
) -> int:
    """
    Count each ticker's relevant stories from this read and persist to Supabase (no score, trend or sentiment).
    Only a company in `answered` is written: its row is the proof that its own days were read, and one that only another
    company's story named was not. One with no story is written as nought, so an old count never stands for this read.

    Returns count of hype scores computed.
    """
    if not repo.enabled or not news_items:
        return 0

    try:
        # Group news by ticker, for the companies read. A second share class is read as its company.
        ticker_to_items = {SAME_COMPANY.get(symbol, symbol): [] for symbol in answered}
        # A story Finnhub gave for several companies is one story, so it is counted once for each it names.
        latest = {}
        sent_for: dict[tuple, set[str]] = {}
        for item in news_items:
            key = (item.headline, item.source, _address(item.url))
            sent_for.setdefault(key, set()).add(item.symbol)
            if key not in latest or item.published_at > latest[key].published_at:
                latest[key] = item
        told: dict[tuple[str, str], list] = {}
        for item in sorted(latest.values(), key=lambda story: story.published_at, reverse=True):
            # Map to all relevant tickers
            matches = map_news_to_tickers(
                headline=item.headline,
                summary=item.summary,
                source_domain=item.source_domain,
                published_at=item.published_at,
                companies=companies,
                sent_for=sent_for[(item.headline, item.source, _address(item.url))],
            )
            for ticker, relevance, score in matches:
                # Only a story that counts can stand for its copies, so the relevance is looked at first.
                if ticker in ticker_to_items and not (relevance in ("high", "medium") and _is_copy(told, ticker, item)):
                    ticker_to_items[ticker].append((ticker, relevance, score))

        # Compute hype per ticker
        hype_map = build_hype_map(ticker_to_items)

        # Persist hype_scores table
        records = []
        for ticker, hype_score in hype_map.items():
            record = {
                "ticker": ticker,
                # Always null: written explicitly so an old invented score or trend is overwritten.
                "hype_score": hype_score.hype_score,
                "recent_count": hype_score.recent_count,
                "positive_pct": hype_score.positive_pct,
                "trend": hype_score.trend,
                "computed_at": datetime.now(timezone.utc).isoformat(),
            }
            records.append(record)

        if records:
            client = repo.client
            if client:
                client.table("hype_scores").upsert(records, on_conflict="ticker").execute()
                logger.info(f"Persisted {len(records)} hype_scores to Supabase")

            return len(records)
        return 0

    except Exception as e:
        logger.error(f"Failed to compute/persist hype scores: {e}")
        return 0


def main() -> None:
    """CLI entrypoint so the scheduler can actually run this worker.

    (The run_* orchestrator existed with no caller - `python -m
    workers.intelligence_worker.main`, scheduled by nightly-maintenance.yml, is the fix.)
    """
    from workers.stock_scanner.config import load_settings

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    settings = load_settings()
    repo = SupabaseRepository(settings)
    if skip_without_key("Intelligence", repo):
        return
    summary = run_intelligence_worker(settings, repo, by_address=True) if _kept_by_address(repo) else run_intelligence_worker(settings, repo)
    # Fail on anything that is not an explicit good outcome - == "failed" left unknown
    # statuses (like a fatal handler returning "error") exiting 0 under a green step.
    if summary.get("status") not in ("success", "no_tickers", "no_news"):
        raise SystemExit("intelligence worker failed: " + str(summary.get("error") or summary.get("status")))


if __name__ == "__main__":
    main()
