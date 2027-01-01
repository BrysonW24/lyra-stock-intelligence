"""Offline characterization of Daily News identity, recovery and bounded reads."""
import unittest
from types import SimpleNamespace as NS
from unittest.mock import patch

from workers.intelligence_worker import main as worker
from workers.intelligence_worker.news_provider import FinnhubNewsProvider


def item(name, at=1_798_000_000, **extra):
    return dict({"headline": name, "source": "Desk", "datetime": at, "summary": "one",
                 "url": "https://feed.invalid/" + name}, **extra)


class Store:
    """Model 049 conflict keys and apply each IN predicate before the requested row cap."""
    enabled = True
    keys = {"news_items": "headline,source", "ticker_news_map": "ticker,headline,source"}

    def __init__(self):
        self.client = self
        self.tables = {name: {} for name in self.keys}
        self.reads = []

    def load_active_tickers(self):
        return [NS(symbol="TEST")]

    def table(self, name):
        return Query(self, name)


class Query:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.records, self.filters, self.start, self.stop = None, {}, 0, 1000

    def upsert(self, rows, *, on_conflict, ignore_duplicates):
        if self.db.keys[self.name] != on_conflict or ignore_duplicates is not True:
            raise AssertionError("unmodelled upsert")
        self.records = rows
        return self

    def select(self, _columns):
        return self

    def in_(self, field, values):
        if field not in ("published_at", "headline", "source") or field in self.filters:
            raise AssertionError("unexpected lookup")
        self.filters[field] = set(values)
        return self

    def limit(self, n):
        self.stop = n
        return self

    def order(self, field):
        if field != "id":
            raise AssertionError("unexpected order")
        return self  # increasing synthetic ids in insertion order

    def range(self, low, high):
        self.start, self.stop = low, high + 1
        return self

    def execute(self):
        table = self.db.tables[self.name]
        if self.records is None:
            matching = [r for r in table.values() if all(r[k] in vals for k, vals in self.filters.items())]
            found = matching[self.start:self.stop]
            shape = {k: len(vals) for k, vals in self.filters.items()}
            self.db.reads.append((shape, len(matching), len(found)))
            return NS(data=found)
        added = []
        for r in self.records:
            key = tuple(r[f] for f in self.db.keys[self.name].split(","))
            if key not in table:
                table[key] = dict(r, id=len(table) + 1)
                added.append(table[key])
        return NS(data=added)


def run_feed(store, reply):
    provider = FinnhubNewsProvider("offline")
    with (
        patch("workers.finnhub_http.finnhub_get", return_value=reply),
        patch.object(worker, "os", NS(getenv=lambda *_: None)),
        patch.object(worker, "create_news_provider", return_value=provider),
        patch.object(worker, "companies_from", return_value={}),
        patch.object(worker, "map_news_to_tickers", return_value=[("TEST", "high", 1)]),
        patch.object(worker, "_compute_and_persist_hype", return_value=1) as hype,
        patch.object(worker.story_days, "switched_on", return_value=True),
        patch.object(worker.story_days, "count_story_days", return_value=1) as days,
        patch.object(worker.logger, "error") as errors,
    ):
        summary = worker.run_intelligence_worker(None, store)
        detail = [str(call.args[0]) for call in errors.call_args_list]
        print(summary["status"], summary["news_items_fetched"], summary["news_items_persisted"],
              "reads", store.reads[-3:], "diagnostics", detail[:2])
        if summary["status"] == "failed":
            hype.assert_not_called()
            days.assert_not_called()
        return summary, " ".join(detail)


class DailyPersistence(unittest.TestCase):
    def test_two_and_seven_ignored_keys_with_changed_publication_times(self):
        for n in (2, 7):
            db = Store()
            before = [item(f"old{i}") for i in range(n)]
            self.assertEqual(run_feed(db, before)[0]["news_items_persisted"], n)
            db.tables["ticker_news_map"].clear()  # model a prior interrupted tag write
            reply = [dict(x, datetime=x["datetime"] + 60) for x in before]
            if n == 2:
                reply += [item("links"), item("links", url="https://feed.invalid/other"),
                          item("no-link", url=None), item("no-link", at=1_798_000_060, url=None)]
            report, details = run_feed(db, reply + [item("safe", at=1_798_000_060)])
            self.assertEqual((report["status"], report["news_items_persisted"]), ("failed", 1))
            self.assertIn(f"times={n}", details)
            self.assertNotIn("not_returned", details)
            # The last read asks which companies the retimed stories are tagged with. None, so the run still fails.
            self.assertEqual(db.reads, [({"published_at": 1}, 1, 1), ({"headline": n, "source": 1}, n, n),
                                        ({"headline": n, "source": 1}, 0, 0)])
            if n == 2:
                self.assertIn("2 ambiguous headline/source keys, 4 reports withheld", details)
            self.assertEqual(list(db.tables["ticker_news_map"]), [("TEST", "safe", "Desk")])
            self.assertEqual(len(db.tables["news_items"]), n + 1)

    def test_another_requested_timestamp_does_not_need_the_fallback(self):
        db = Store()
        run_feed(db, [item("revised"), item("anchor")])
        db.tables["ticker_news_map"].clear()
        report, details = run_feed(db, [item("revised", at=1_798_000_060), item("anchor")])
        self.assertEqual(report["status"], "failed")
        self.assertIn("times=1", details)
        # The second read is for the retimed story's tags, and not for the story itself.
        self.assertEqual(db.reads, [({"published_at": 2}, 2, 2), ({"headline": 1, "source": 1}, 0, 0)])
        self.assertEqual(list(db.tables["ticker_news_map"]), [("TEST", "anchor", "Desk")])

    def test_equal_retry_tracking_distinct_publishers_and_corrected_url(self):
        db = Store()
        originals = [item("same"), item("same", source="Other")]
        self.assertEqual(run_feed(db, originals)[0]["news_items_persisted"], 2)
        db.tables["ticker_news_map"].clear()
        retry = [dict(x, url=x["url"] + "?utm_campaign=test") for x in originals]
        report, _ = run_feed(db, retry)
        self.assertEqual((report["status"], report["news_items_persisted"]), ("success", 0))
        self.assertEqual(len(db.tables["ticker_news_map"]), 2)
        db.tables["ticker_news_map"].clear()
        report, details = run_feed(db, [item("same", summary="correction"), originals[1]])
        self.assertEqual(report["status"], "failed")
        self.assertIn("summaries=1", details)
        self.assertEqual(list(db.tables["ticker_news_map"]), [("TEST", "same", "Other")])

    def test_dense_exact_retry_must_recover_the_last_tag(self):
        db = Store()
        run_feed(db, [item("tail")])
        articles = db.tables["news_items"]
        tail = articles.pop(("tail", "Desk"))
        for i in range(1000):
            articles[(str(i), "Desk")] = dict(tail, headline=str(i), id=i + 1)
        articles[("tail", "Desk")] = dict(tail, id=1001)
        db.tables["ticker_news_map"].clear()
        report, _ = run_feed(db, [item("tail")])
        self.assertEqual(db.reads, [({"published_at": 1}, 1001, 1000), ({"headline": 1, "source": 1}, 1, 1)])
        self.assertEqual((report["status"], list(db.tables["ticker_news_map"])),
                         ("success", [("TEST", "tail", "Desk")]))

    def test_genuinely_truncated_fallback_withholds_every_unresolved_pair(self):
        db = Store()
        batch = [item(f"h{i}", source=f"s{i}") for i in range(33)]
        run_feed(db, batch)
        rows = db.tables["news_items"]
        originals = list(rows.values())
        rows.clear()
        # Two INs retrieve the cross-product. Put unrelated pairs ahead of all 33 true pairs.
        for x in originals:
            for y in originals:
                if x is not y:
                    rows[x["headline"], y["source"]] = dict(x, source=y["source"], id=len(rows)+1)
        for x in originals:
            rows[x["headline"], x["source"]] = dict(x, id=len(rows)+1)
        db.tables["ticker_news_map"].clear()
        report, details = run_feed(db, batch)
        self.assertEqual(db.reads, [({"published_at": 1}, 1089, 1000), ({"headline": 33, "source": 33}, 1089, 1000)])
        self.assertEqual(report["status"], "failed")
        self.assertIn("truncated=33", details)
        self.assertFalse(db.tables["ticker_news_map"])

    def test_wrong_pairs_cannot_rescue_a_shifted_time_or_missing_article(self):
        db = Store()
        run_feed(db, [item("alpha", source="A"), item("beta", source="B")])
        rows = db.tables["news_items"]
        a, b = rows["alpha", "A"], rows["beta", "B"]
        wanted = [dict(a, published_at="2026-01-01T00:00:00+00:00"), dict(b, published_at="2026-01-01T00:00:00+00:00")]
        rows.pop(("beta", "B"))
        rows["alpha", "B"] = dict(a, source="B", id=3)
        rows["beta", "A"] = dict(b, source="A", id=4)
        failures = []
        with patch.object(worker.logger, "error"):
            verified = worker._verified_articles(db, wanted, set(), failures)
        print("cross pairs", db.reads, failures)
        self.assertEqual(db.reads, [({"published_at": 1}, 0, 0), ({"headline": 2, "source": 2}, 3, 3)])
        self.assertEqual(verified, set())
        self.assertIn("not_returned=1, times=1", failures[0])

    def test_recheck_batches_40_and_one(self):
        db = Store()
        before = [item(f"row{i}") for i in range(41)]
        run_feed(db, before)
        db.tables["ticker_news_map"].clear()
        report, details = run_feed(db, [dict(x, datetime=x["datetime"]+60) for x in before])
        self.assertEqual(db.reads, [({"published_at": 1}, 0, 0), ({"headline": 40, "source": 1}, 40, 40),
                                    ({"headline": 1, "source": 1}, 1, 1),
                                    # Then the tags of the same 41, in batches of the same size.
                                    ({"headline": 40, "source": 1}, 0, 0), ({"headline": 1, "source": 1}, 0, 0)])
        self.assertIn("times=41", details)
        self.assertEqual(report["status"], "failed")
        self.assertFalse(db.tables["ticker_news_map"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
