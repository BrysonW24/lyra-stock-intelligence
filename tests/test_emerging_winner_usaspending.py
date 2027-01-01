"""Unit pins for the USAspending government-awards source (usaspending_source) - no network ever.

The honesty invariants these protect (from the 2026-08-02 name-bridge feasibility probe):
  * Normalization is invariant to CORP/CORPORATION/Inc. spelling drift and EDGAR state markers,
    and is applied identically to both sides of the exact compare.
  * The single-generic-token guard refuses CELSIUS-class collisions WITHOUT touching the network.
  * Point-in-time discipline: a transaction dated after as_of NEVER counts in any aggregate.
  * cached_only never networks and is all-or-nothing - a missing cache entry is None, never a
    fake partial.
  * Transient failures return None and are never cached; genuinely-empty answers ARE cached.
  * A bounded fetch that hit the page cap is LABELLED truncated, in the cache and the aggregates.
"""
import json
import os

import pytest

from workers.emerging_winner import usaspending_source as us
from workers.emerging_winner.usaspending_source import (
    aggregates_from_transactions,
    awards_asof,
    build_recipient_bridge,
    government_features,
    load_transactions,
    normalize_company_name,
    passes_single_token_guard,
    search_keyword,
)


def _no_network(monkeypatch):
    def _boom(*args, **kwargs):
        raise AssertionError("network call attempted - this test must never network")
    monkeypatch.setattr(us, "_post_json", _boom)


# --- (a) normalization table -------------------------------------------------------------------

def test_normalization_table_pins_the_probes_traps():
    # CORP vs CORPORATION collapse to the same form - the bridge's core invariance.
    assert normalize_company_name("LOCKHEED MARTIN CORPORATION") == "LOCKHEED MARTIN"
    assert normalize_company_name("LOCKHEED MARTIN CORP") == "LOCKHEED MARTIN"
    # EDGAR state-of-incorporation markers are stripped.
    assert normalize_company_name("NORTHROP GRUMMAN CORP /DE/") == "NORTHROP GRUMMAN"
    assert normalize_company_name("L3HARRIS TECHNOLOGIES, INC. /DE/") == "L3HARRIS TECHNOLOGIES"
    # Leading THE drops; suffix strip never eats the last token.
    assert normalize_company_name("The Boeing Company") == "BOEING"
    # Punctuation becomes token boundaries.
    assert normalize_company_name("e.l.f. Beauty, Inc.") == "E L F BEAUTY"
    assert normalize_company_name("KRATOS DEFENSE & SECURITY SOLUTIONS, INC.") == \
        "KRATOS DEFENSE SECURITY SOLUTIONS"
    # Iterative suffix stripping: HOLDINGS then INC both come off.
    assert normalize_company_name("Celsius Holdings, Inc.") == "CELSIUS"
    assert normalize_company_name("Leidos Holdings, Inc.") == "LEIDOS"
    # Degenerates.
    assert normalize_company_name("") == ""
    assert normalize_company_name("...") == ""


def test_single_token_guard_refuses_generic_words_and_short_tokens():
    assert passes_single_token_guard("LOCKHEED MARTIN") is True     # multi-token always passes
    assert passes_single_token_guard("CELSIUS") is False            # the probe's failure case
    assert passes_single_token_guard("DUOLINGO") is True            # 8 chars, not generic
    assert passes_single_token_guard("BOEING") is False             # single token under 8 chars
    assert passes_single_token_guard("AMERICAN") is False           # blocklisted despite length
    assert passes_single_token_guard("") is False


def test_celsius_holdings_never_matches_plain_celsius_and_never_networks(monkeypatch, tmp_path):
    _no_network(monkeypatch)
    out = build_recipient_bridge(1341766, "Celsius Holdings, Inc.", str(tmp_path))
    assert out is not None and out["match"] is None
    assert out["reason"] == "generic_single_token"
    assert out["normalized"] == "CELSIUS"
    # The guard rejection is a REAL answer - it must be cached.
    again = build_recipient_bridge(1341766, "Celsius Holdings, Inc.", str(tmp_path), cached_only=True)
    assert again == out


def test_search_keyword_preserves_internal_punctuation_but_strips_suffixes():
    # The live recipient keyword search is phrase-style and punctuation-sensitive (the Kratos
    # lesson): the QUERY keeps "&" and "." while the COMPARE form strips them.
    assert search_keyword("KRATOS DEFENSE & SECURITY SOLUTIONS, INC.") == \
        "KRATOS DEFENSE & SECURITY SOLUTIONS"
    assert search_keyword("LOCKHEED MARTIN CORP") == "LOCKHEED MARTIN"
    assert search_keyword("NORTHROP GRUMMAN CORP /DE/") == "NORTHROP GRUMMAN"
    assert search_keyword("The Boeing Company") == "BOEING"
    assert search_keyword("") == ""


# --- bridge: exact match + guards over a monkeypatched search ------------------------------------

def _recipient_response(rows):
    return {"results": rows, "page_metadata": {"page": 1, "hasNext": False}}


def test_bridge_exact_match_requires_uei_and_prefers_parent(monkeypatch, tmp_path):
    rows = [
        # Higher amount child record...
        {"id": "hash-c1-C", "uei": "UEICHILD1111", "name": "LOCKHEED MARTIN CORPORATION",
         "recipient_level": "C", "amount": 99e9},
        # ...but the parent must win the tie-break (its hash pulls linked children too).
        {"id": "hash-p1-P", "uei": "UEIPARENT111", "name": "LOCKHEED MARTIN CORP",
         "recipient_level": "P", "amount": 63e9},
        # Fuzzy stranger that does not normalize equal - must be ignored.
        {"id": "hash-x1-R", "uei": "UEISTRANGER1", "name": "LOCKHEED MARTIN INTEGRATED SYSTEMS LLC",
         "recipient_level": "R", "amount": 1e9},
    ]
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: _recipient_response(rows))
    out = build_recipient_bridge(936468, "LOCKHEED MARTIN CORP", str(tmp_path))
    assert out["match"] == "exact"
    assert out["recipient_id"] == "hash-p1-P"
    assert out["uei"] == "UEIPARENT111"
    assert out["matched_name"] == "LOCKHEED MARTIN CORP"
    assert "registered_no_recent_awards" not in out


DROPBOX = (1467623, "Dropbox, Inc.")
DROPBOX_ROWS = [
    # The Kentucky company of the same name, with the larger contracts.
    {"id": "hash-k-P", "uei": "PHQ1D9CDYV21", "name": "DROPBOX INCORPORATED", "recipient_level": "P", "amount": 9e6},
    {"id": "hash-d-C", "uei": "HAULH3E9MTU3", "name": "DROPBOX INC", "recipient_level": "C", "amount": 115000.0},
    {"id": "hash-d-P", "uei": "HAULH3E9MTU3", "name": "DROPBOX INC", "recipient_level": "P", "amount": 0.0},
]


def test_a_checked_company_is_found_by_its_recipient_id_and_never_as_its_namesake(monkeypatch, tmp_path):
    asked = []
    monkeypatch.setattr(us, "_post_json", lambda url, body, **k: asked.append(body["keyword"]) or _recipient_response(DROPBOX_ROWS))
    out = build_recipient_bridge(*DROPBOX, str(tmp_path))
    assert asked == ["HAULH3E9MTU3"]
    assert (out["match"], out["uei"], out["recipient_id"]) == ("checked", "HAULH3E9MTU3", "hash-d-P")


def test_a_checked_company_whose_id_is_not_found_is_no_match_not_the_next_best_name(monkeypatch, tmp_path):
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: _recipient_response(DROPBOX_ROWS[:1]))
    out = build_recipient_bridge(*DROPBOX, str(tmp_path))
    assert out["match"] is None and out["reason"] == "checked_recipient_not_found"


def test_an_unchecked_company_with_a_one_word_name_is_still_refused(monkeypatch, tmp_path):
    _no_network(monkeypatch)
    # SNAP, INC of Virginia holds large contracts. It is not Snap of Santa Monica.
    assert build_recipient_bridge(1564408, "Snap Inc", str(tmp_path))["reason"] == "generic_single_token"


def test_an_older_cached_refusal_does_not_hide_a_checked_company(monkeypatch, tmp_path):
    _no_network(monkeypatch)
    monkeypatch.setattr(us, "CHECKED_RECIPIENTS", {})
    assert build_recipient_bridge(*DROPBOX, str(tmp_path))["reason"] == "generic_single_token"
    monkeypatch.setattr(us, "CHECKED_RECIPIENTS", {DROPBOX[0]: "HAULH3E9MTU3"})
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: _recipient_response(DROPBOX_ROWS))
    assert build_recipient_bridge(*DROPBOX, str(tmp_path))["match"] == "checked"


def test_every_checked_recipient_id_is_well_formed_and_belongs_to_one_company():
    ids = list(us.CHECKED_RECIPIENTS.values())
    assert len(ids) == len(set(ids))
    assert all(len(uei) == 12 and uei.isalnum() and uei.isupper() for uei in ids)


def test_bridge_uei_less_shells_are_an_honest_no_match_and_cached(monkeypatch, tmp_path):
    # The WINGSTOP class: exact-normalized franchisee DBA shells with no UEI.
    rows = [{"id": "hash-s1-R", "uei": None, "name": "WINGSTOP INC", "recipient_level": "R",
             "amount": 0.0}]
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: _recipient_response(rows))
    out = build_recipient_bridge(1636222, "Wingstop Inc.", str(tmp_path))
    assert out["match"] is None and out["reason"] == "uei_less_name_shells_only"
    # Cached: serving again must not network.
    _no_network(monkeypatch)
    assert build_recipient_bridge(1636222, "Wingstop Inc.", str(tmp_path)) == out


def test_bridge_zero_amount_uei_match_is_registered_no_recent_awards(monkeypatch, tmp_path):
    # The KTOS pattern: a real UEI-bearing parent whose obligations sit under subsidiaries.
    rows = [{"id": "hash-k1-P", "uei": "UEIKRATOS111", "name": "KRATOS DEFENSE SECURITY SOLUTIONS",
             "recipient_level": "P", "amount": 0.0}]
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: _recipient_response(rows))
    out = build_recipient_bridge(1069258, "KRATOS DEFENSE & SECURITY SOLUTIONS, INC.", str(tmp_path))
    assert out["match"] == "exact"
    assert out["registered_no_recent_awards"] is True


def test_bridge_twin_parent_tie_breaks_to_the_registered_hierarchy(monkeypatch, tmp_path):
    # The live Kratos lesson: two exact-matched P records, both $0. The UEI that ALSO appears at
    # C level marks the SAM-registered operating hierarchy (its parent hash rolls up the
    # subsidiary family); the P-only twin is a bare shell with zero transactions.
    rows = [
        {"id": "hash-shell-P", "uei": "UEISHELL1111",
         "name": "KRATOS DEFENSE & SECURITY SOLUTIONS, INC.", "recipient_level": "P", "amount": 0.0},
        {"id": "hash-real-P", "uei": "UEIFAMILY111",
         "name": "KRATOS DEFENSE & SECURITY SOLUTIONS, INC.", "recipient_level": "P", "amount": 0.0},
        {"id": "hash-real-C", "uei": "UEIFAMILY111",
         "name": "KRATOS DEFENSE & SECURITY SOLUTIONS, INC.", "recipient_level": "C", "amount": 0.0},
    ]
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: _recipient_response(rows))
    out = build_recipient_bridge(1069258, "KRATOS DEFENSE & SECURITY SOLUTIONS, INC.", str(tmp_path))
    assert out["recipient_id"] == "hash-real-P"
    assert out["uei"] == "UEIFAMILY111"


def test_bridge_queries_with_punctuated_keyword_and_falls_back_to_normalized(monkeypatch, tmp_path):
    # Primary query carries the punctuation-preserving keyword; when it finds nothing usable the
    # bridge tries the normalized form ONCE, then settles. Pin both the keyword strings and the
    # bounded call count.
    seen: list[str] = []

    def _by_keyword(url, payload, **k):
        kw = payload["keyword"]
        seen.append(kw)
        if kw == "KRATOS DEFENSE & SECURITY SOLUTIONS":
            return _recipient_response([
                {"id": "hash-k1-P", "uei": "UEIKRATOS111",
                 "name": "KRATOS DEFENSE & SECURITY SOLUTIONS, INC.",
                 "recipient_level": "P", "amount": 0.0}])
        return _recipient_response([])

    monkeypatch.setattr(us, "_post_json", _by_keyword)
    out = build_recipient_bridge(1069258, "KRATOS DEFENSE & SECURITY SOLUTIONS, INC.", str(tmp_path))
    assert out["match"] == "exact" and out["recipient_id"] == "hash-k1-P"
    assert seen == ["KRATOS DEFENSE & SECURITY SOLUTIONS"], "punctuated hit needs no fallback"

    # Reverse drift: punctuated phrase misses, normalized phrase hits - exactly two calls.
    seen.clear()

    def _normalized_only(url, payload, **k):
        kw = payload["keyword"]
        seen.append(kw)
        if kw == "SMITH WESSON BRANDS":
            return _recipient_response([
                {"id": "hash-s2-R", "uei": "UEISMITH1111", "name": "SMITH WESSON BRANDS INC",
                 "recipient_level": "R", "amount": 5.0e6}])
        return _recipient_response([])

    monkeypatch.setattr(us, "_post_json", _normalized_only)
    out = build_recipient_bridge(1092796, "SMITH & WESSON BRANDS, INC.", str(tmp_path))
    assert out["match"] == "exact" and out["recipient_id"] == "hash-s2-R"
    assert seen == ["SMITH & WESSON BRANDS", "SMITH WESSON BRANDS"]


def test_bridge_fallback_failure_is_transient_and_uncached(monkeypatch, tmp_path):
    # Primary look completes empty, fallback dies: no-match may NOT be cached off half a search.
    def _flaky(url, payload, **k):
        if payload["keyword"] == "SMITH WESSON BRANDS":
            raise ConnectionError("simulated outage on fallback")
        return _recipient_response([])

    monkeypatch.setattr(us, "_post_json", _flaky)
    assert build_recipient_bridge(1092796, "SMITH & WESSON BRANDS, INC.", str(tmp_path)) is None
    assert not os.path.exists(us._cache_path(str(tmp_path), "bridge", "1092796"))


# --- (b) as-of discipline -------------------------------------------------------------------------

def _blob(txs, truncated=False):
    return {"recipient_id": "hash-t1-P", "fetched_through": "2026-08-03",
            "transactions": txs, "truncated": truncated}


def test_transaction_after_as_of_never_counts():
    txs = [
        {"action_date": "2024-01-10", "amount_usd": 100.0, "award_id": "AW-OLD"},
        {"action_date": "2025-06-01", "amount_usd": 250.0, "award_id": "AW-1"},
        {"action_date": "2026-09-15", "amount_usd": 1_000_000.0, "award_id": "AW-FUTURE"},
    ]
    agg = aggregates_from_transactions(_blob(txs), "2026-08-01")
    # The 2026-09-15 transaction is after as_of: not in the count, not in the sum, not the first
    # date. 2024-01-10 (before as_of minus 730d = 2024-08-01) is outside the trailing window so it
    # never enters the 2y aggregates, but it IS visible history for first_award_date.
    assert agg == {
        "award_count_2y": 1,
        "obligations_2y_usd": 250.0,
        "first_award_date": "2024-01-10",
        "as_of": "2026-08-01",
        "truncated": False,
    }


def test_as_of_before_all_transactions_is_a_real_zero_with_no_first_date():
    txs = [{"action_date": "2025-06-01", "amount_usd": 250.0, "award_id": "AW-1"}]
    agg = aggregates_from_transactions(_blob(txs), "2024-01-01")
    assert agg["award_count_2y"] == 0
    assert agg["obligations_2y_usd"] == 0.0
    assert agg["first_award_date"] is None


def test_award_count_dedupes_transaction_modifications():
    # Three transactions on one award + one on another = 2 awards, sums keep everything.
    txs = [
        {"action_date": "2026-01-10", "amount_usd": 10.0, "award_id": "AW-1"},
        {"action_date": "2026-02-10", "amount_usd": 20.0, "award_id": "AW-1"},
        {"action_date": "2026-03-10", "amount_usd": -5.0, "award_id": "AW-1"},  # deobligation
        {"action_date": "2026-04-10", "amount_usd": 40.0, "award_id": "AW-2"},
    ]
    agg = aggregates_from_transactions(_blob(txs), "2026-08-01")
    assert agg["award_count_2y"] == 2
    assert agg["obligations_2y_usd"] == 65.0


def test_window_days_boundary_is_half_open():
    # Window is (as_of - window_days, as_of]: a transaction exactly window_days old is excluded,
    # one dated exactly as_of is included.
    txs = [
        {"action_date": "2024-08-01", "amount_usd": 1.0, "award_id": "AW-EDGE"},   # = as_of - 730d
        {"action_date": "2026-08-01", "amount_usd": 2.0, "award_id": "AW-TODAY"},  # = as_of
    ]
    agg = aggregates_from_transactions(_blob(txs), "2026-08-01", window_days=730)
    assert agg["award_count_2y"] == 1
    assert agg["obligations_2y_usd"] == 2.0


# --- (c) cached_only never networks ---------------------------------------------------------------

def test_cached_only_bridge_returns_none_when_cache_absent(monkeypatch, tmp_path):
    _no_network(monkeypatch)
    assert build_recipient_bridge(936468, "LOCKHEED MARTIN CORP", str(tmp_path),
                                  cached_only=True) is None


def test_cached_only_awards_return_none_when_cache_absent(monkeypatch, tmp_path):
    _no_network(monkeypatch)
    assert awards_asof("hash-p1-P", str(tmp_path), "2026-08-01", cached_only=True) is None


def test_cached_only_government_features_all_or_nothing(monkeypatch, tmp_path):
    _no_network(monkeypatch)
    cache_dir = str(tmp_path)
    # Seed ONLY the bridge cache - the transactions half is missing, so the whole read is None.
    bridge = {"cik": 936468, "name": "LOCKHEED MARTIN CORP", "normalized": "LOCKHEED MARTIN",
              "search_complete": True, "unique_best": True,
              "match": "exact", "recipient_id": "hash-p1-P", "uei": "UEIPARENT111",
              "matched_name": "LOCKHEED MARTIN CORP", "recipient_level": "P"}
    path = us._cache_path(cache_dir, "bridge", "936468")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(bridge, fh)
    assert government_features(936468, "LOCKHEED MARTIN CORP", cache_dir, "2026-08-01",
                               cached_only=True) is None
    # Now seed the transactions too - the read completes offline.
    tx_path = us._cache_path(cache_dir, "transactions", "hash-p1-P")
    with open(tx_path, "w", encoding="utf-8") as fh:
        json.dump(_blob([{"action_date": "2026-05-01", "amount_usd": 5.0, "award_id": "AW-1"}]), fh)
    out = government_features(936468, "LOCKHEED MARTIN CORP", cache_dir, "2026-08-01",
                              cached_only=True)
    assert out["available"] is True
    assert out["award_count_2y"] == 1 and out["obligations_2y_usd"] == 5.0
    assert out["recipient_id"] == "hash-p1-P" and out["uei"] == "UEIPARENT111"


def test_unmatched_bridge_reads_as_unavailable_reason(monkeypatch, tmp_path):
    _no_network(monkeypatch)
    out = government_features(1341766, "Celsius Holdings, Inc.", str(tmp_path), "2026-08-01")
    assert out == {"available": False, "reason": "no_recipient_match"}


@pytest.mark.parametrize("response", [
    {}, {"results": None}, {"results": []}, _recipient_response([None]), _recipient_response([{}]),
    {"results": [], "page_metadata": {"hasNext": True}},
])
def test_incomplete_recipient_search_cannot_claim_no_match(monkeypatch, tmp_path, response):
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: response)
    args = (9999999, "FICTIONAL MOON SYSTEMS", str(tmp_path), "2026-12-30")
    assert government_features(*args) is None
    assert government_features(*args, cached_only=True) is None
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: _recipient_response([]))
    assert government_features(*args)["searched"] is True
    assert government_features(*args, cached_only=True)["searched"] is True


def test_recipient_positive_coverage(monkeypatch):
    args = (9999999, "FICTIONAL MOON SYSTEMS", "unused")
    row = {"id": "first-P", "uei": "UEIFIRST1111", "name": args[1],
           "recipient_level": "P", "amount": 0}
    cache = {}
    calls = []
    response = {"results": [row]}
    monkeypatch.setattr(us, "CHECKED_RECIPIENTS", {})
    monkeypatch.setattr(us, "_cache_path", lambda *args: "key")
    monkeypatch.setattr(us, "_read_cache", cache.get)
    monkeypatch.setattr(us, "_write_cache", cache.__setitem__)
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: calls.append(1) or response)

    assert build_recipient_bridge(*args) is None
    response["page_metadata"] = {"hasNext": True}
    assert build_recipient_bridge(*args) is None
    assert not cache
    legacy = {"match": "exact", "uei": row["uei"], "recipient_id": "old-P"}
    for entry in (legacy, dict(legacy, search_complete=False)):
        cache["key"] = entry
        assert build_recipient_bridge(*args, cached_only=True) is None
        assert build_recipient_bridge(*args) is None
        assert cache["key"] == entry
    assert len(calls) == 4
    response = _recipient_response([row])
    hit = build_recipient_bridge(*args)
    assert hit["search_complete"] is True and hit["recipient_id"] == "first-P"
    assert build_recipient_bridge(*args, cached_only=True) == hit
    assert len(calls) == 5

    monkeypatch.setattr(us, "CHECKED_RECIPIENTS", {args[0]: row["uei"]})
    cache["key"] = dict(legacy, match="checked", uei="OTHERUEI1111", search_complete=True)
    assert build_recipient_bridge(*args, cached_only=True) is None
    checked = build_recipient_bridge(*args)
    assert checked["match"] == "checked" and checked["search_complete"] is True
    assert build_recipient_bridge(*args, cached_only=True) == checked
    assert len(calls) == 6


def test_checked_negative_only_covers_the_requested_uei(monkeypatch):
    args = (9999999, "FICTIONAL MOON SYSTEMS", "unused")
    first, second = "A12345678901", "B12345678901"
    mapping = {args[0]: first}
    cache = {}
    queries = []
    response = _recipient_response([])
    monkeypatch.setattr(us, "CHECKED_RECIPIENTS", mapping)
    monkeypatch.setattr(us, "_cache_path", lambda *args: "key")
    monkeypatch.setattr(us, "_read_cache", cache.get)
    monkeypatch.setattr(us, "_write_cache", cache.__setitem__)
    monkeypatch.setattr(us, "_post_json", lambda url, body, **kw: queries.append(body["keyword"]) or response)

    miss = build_recipient_bridge(*args)
    assert government_features(*args, "2026-12-30", cached_only=True)["searched"] is True
    mapping[args[0]] = second
    assert government_features(*args, "2026-12-30", cached_only=True) is None
    cache["key"] = {k: v for k, v in miss.items() if k != "requested_uei"}
    assert build_recipient_bridge(*args, cached_only=True) is None
    cache["key"] = dict(miss, requested_uei=second, search_complete=False)
    assert build_recipient_bridge(*args, cached_only=True) is None

    cache["key"] = miss
    response = _recipient_response([{"name": args[1], "uei": second, "id": "moon-P", "recipient_level": "P"}])
    response["page_metadata"]["hasNext"] = True
    assert build_recipient_bridge(*args) is None
    assert cache["key"] == miss
    response["page_metadata"]["hasNext"] = False
    assert build_recipient_bridge(*args)["recipient_id"] == "moon-P"
    assert build_recipient_bridge(*args, cached_only=True)["uei"] == second
    assert queries == [first, second, second]


def test_checked_child_cannot_establish_family_on_incomplete_page(monkeypatch):
    args = (9999999, "FICTIONAL MOON SYSTEMS", "unused")
    child = {"id": "moon-C", "uei": "UEIFIRST1111", "name": args[1],
             "recipient_level": "C", "amount": 100}
    parent = dict(child, id="moon-P", recipient_level="P", amount=0)
    cache = {}
    pages = []
    response = {"results": [child], "page_metadata": {"hasNext": True}}
    monkeypatch.setattr(us, "CHECKED_RECIPIENTS", {args[0]: child["uei"]})
    monkeypatch.setattr(us, "_cache_path", lambda *args: "key")
    monkeypatch.setattr(us, "_read_cache", cache.get)
    monkeypatch.setattr(us, "_write_cache", cache.__setitem__)
    monkeypatch.setattr(us, "_post_json", lambda url, body, **kw: pages.append(body["page"]) or response)

    assert build_recipient_bridge(*args) is None
    assert not cache
    assert build_recipient_bridge(*args, cached_only=True) is None
    legacy = {"match": "checked", "uei": child["uei"], "recipient_id": child["id"]}
    for entry in (legacy, dict(legacy, search_complete=False)):
        cache["key"] = entry
        assert build_recipient_bridge(*args, cached_only=True) is None
    response = {"results": [child]}
    assert build_recipient_bridge(*args) is None
    assert cache["key"] == dict(legacy, search_complete=False)

    # A subsequent complete search includes the previously unseen parent.
    response = _recipient_response([child, parent])
    hit = build_recipient_bridge(*args)
    assert hit["recipient_id"] == "moon-P" and hit["search_complete"] is True
    assert build_recipient_bridge(*args, cached_only=True) == hit
    assert pages == [1, 1, 1]


def test_legacy_negative_cannot_prove_a_complete_search(monkeypatch, tmp_path):
    _no_network(monkeypatch)
    monkeypatch.setattr(us, "_read_cache", lambda path: {"match": None, "reason": "no_exact_normalized_match"})
    assert government_features(9999999, "FICTIONAL MOON SYSTEMS", str(tmp_path), "2026-12-30", cached_only=True) is None


def test_only_a_search_that_ran_counts_as_searched(monkeypatch, tmp_path):
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: _recipient_response([]))
    out = government_features(1090727, "CHIPOTLE MEXICAN GRILL INC", str(tmp_path), "2026-08-01")
    assert out == {"available": False, "reason": "no_recipient_match", "searched": True}

    def down(*_a, **_k):
        raise OSError("down")
    monkeypatch.setattr(us, "_post_json", down)
    assert government_features(936468, "LOCKHEED MARTIN CORP", str(tmp_path), "2026-08-01") is None


# --- (d) transient failure never cached / empty answer cached -------------------------------------

def test_transient_bridge_failure_returns_none_and_caches_nothing(monkeypatch, tmp_path):
    def _fail(*a, **k):
        raise ConnectionError("simulated outage")
    monkeypatch.setattr(us, "_post_json", _fail)
    assert build_recipient_bridge(936468, "LOCKHEED MARTIN CORP", str(tmp_path)) is None
    assert not os.path.exists(us._cache_path(str(tmp_path), "bridge", "936468"))


def test_empty_recipient_search_caches_an_honest_no_match(monkeypatch, tmp_path):
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: _recipient_response([]))
    out = build_recipient_bridge(1090727, "CHIPOTLE MEXICAN GRILL INC", str(tmp_path))
    assert out["match"] is None and out["reason"] == "no_exact_normalized_match"
    # Cached: a later cached_only read serves the no-match without any network.
    _no_network(monkeypatch)
    assert build_recipient_bridge(1090727, "CHIPOTLE MEXICAN GRILL INC", str(tmp_path),
                                  cached_only=True) == out


def test_transient_transaction_failure_returns_none_and_caches_nothing(monkeypatch, tmp_path):
    def _fail(*a, **k):
        raise TimeoutError("simulated timeout")
    monkeypatch.setattr(us, "_post_json", _fail)
    assert load_transactions("hash-p1-P", str(tmp_path)) is None
    assert not os.path.exists(us._cache_path(str(tmp_path), "transactions", "hash-p1-P"))


def test_zero_transaction_recipient_is_a_real_empty_and_cached(monkeypatch, tmp_path):
    monkeypatch.setattr(us, "_post_json",
                        lambda *a, **k: {"results": [], "page_metadata": {"hasNext": False}})
    blob = load_transactions("hash-k1-P", str(tmp_path))
    assert blob["transactions"] == [] and blob["truncated"] is False
    agg = awards_asof("hash-k1-P", str(tmp_path), "2026-08-01")
    assert agg["award_count_2y"] == 0 and agg["obligations_2y_usd"] == 0.0
    assert agg["first_award_date"] is None
    # And it now serves offline.
    _no_network(monkeypatch)
    assert awards_asof("hash-k1-P", str(tmp_path), "2026-08-01", cached_only=True) == agg


def test_partial_page_failure_voids_the_whole_fetch(monkeypatch, tmp_path):
    # Page 1 succeeds with hasNext, page 2 dies: the whole fetch must be None with nothing cached -
    # a silently short list would bias every aggregate computed from it.
    calls = {"n": 0}

    def _flaky(url, payload, **k):
        calls["n"] += 1
        if payload.get("page", 1) >= 2:
            raise ConnectionError("simulated mid-pagination outage")
        return {"results": [{"Action Date": "2026-05-01", "Transaction Amount": 1.0,
                             "Recipient Name": "X", "Award ID": "AW-1", "Awarding Agency": "DoD"}],
                "page_metadata": {"hasNext": True}}
    monkeypatch.setattr(us, "_post_json", _flaky)
    assert load_transactions("hash-p9-P", str(tmp_path)) is None
    assert calls["n"] == 2
    assert not os.path.exists(us._cache_path(str(tmp_path), "transactions", "hash-p9-P"))


# --- (e) truncation is labelled --------------------------------------------------------------------

def test_truncation_is_labelled_in_cache_and_aggregates(monkeypatch, tmp_path):
    def _pages(url, payload, **k):
        page = payload.get("page", 1)
        rows = [{"Action Date": f"2026-0{page}-15", "Transaction Amount": 10.0,
                 "Recipient Name": "BIGCO", "Award ID": f"AW-{page}-{i}",
                 "Awarding Agency": "DoD"} for i in range(us.PAGE_LIMIT)]
        return {"results": rows, "page_metadata": {"hasNext": True}}  # always more than the cap
    monkeypatch.setattr(us, "_post_json", _pages)
    blob = load_transactions("hash-big-P", str(tmp_path))
    assert blob["truncated"] is True
    assert len(blob["transactions"]) == us.PAGE_LIMIT * us.MAX_PAGES
    agg = awards_asof("hash-big-P", str(tmp_path), "2026-08-01")
    assert agg["truncated"] is True


def test_untruncated_fetch_is_labelled_false(monkeypatch, tmp_path):
    monkeypatch.setattr(us, "_post_json",
                        lambda *a, **k: {"results": [{"Action Date": "2026-05-01",
                                                      "Transaction Amount": 3.0,
                                                      "Recipient Name": "SMALLCO",
                                                      "Award ID": "AW-1",
                                                      "Awarding Agency": "NASA"}],
                                         "page_metadata": {"hasNext": False}})
    blob = load_transactions("hash-small-P", str(tmp_path))
    assert blob["truncated"] is False
    agg = awards_asof("hash-small-P", str(tmp_path), "2026-08-01")
    assert agg["truncated"] is False


# --- misc honesty edges -----------------------------------------------------------------------------

def test_exact_replay_only_within_one_recipient_fetch(monkeypatch):
    funding = {"Action Date": "2026-06-01", "Transaction Amount": 100, "Award ID": "X",
               "Recipient Name": "Fir Tools", "Awarding Agency": "Test Agency"}
    reversal = {**funding, "Action Date": "2026-06-02", "Transaction Amount": -40}

    def read(*pages):
        def respond(url, payload, **kwargs):
            page = payload["page"]
            return {"results": pages[page - 1], "page_metadata": {"hasNext": page < len(pages)}}
        monkeypatch.setattr(us, "_post_json", respond)
        return aggregates_from_transactions(us._fetch_transactions("synthetic"), "2026-06-03")

    assert read([funding, dict(funding)])["obligations_2y_usd"] == 100
    net = read([reversal], [dict(reversal), funding])
    assert (net["award_count_2y"], net["obligations_2y_usd"]) == (1, 60)
    assert read([{**funding, "transaction_id": "A"},
                 {**funding, "transaction_id": "B"}])["obligations_2y_usd"] == 200
    assert read([funding, {**funding, "Recipient Name": "Ash Tools"}])["obligations_2y_usd"] == 200
    assert read([{**funding, "Recipient Name": None}] * 2) is None


def test_exact_replay_legacy_collision_only_within_window():
    row = {"action_date": "2026-06-02", "award_id": "X", "amount_usd": -40.0,
           "recipient_name": "Fir Tools", "awarding_agency": "Test Agency"}
    blob = _blob([row, dict(row)])
    assert aggregates_from_transactions(blob, "2026-06-01")["obligations_2y_usd"] == 0
    assert aggregates_from_transactions(blob, "2026-06-02") is None


def test_bad_as_of_reads_as_unavailable_not_a_crash():
    assert aggregates_from_transactions(_blob([]), "not-a-date") is None


def test_bridge_result_keys_match_the_contract(monkeypatch, tmp_path):
    rows = [{"id": "hash-p1-P", "uei": "UEIPARENT111", "name": "PALANTIR TECHNOLOGIES INC",
             "recipient_level": "P", "amount": 1.8e9}]
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: _recipient_response(rows))
    out = build_recipient_bridge(1321655, "Palantir Technologies Inc.", str(tmp_path))
    for key in ("cik", "name", "normalized", "recipient_id", "uei", "matched_name", "match"):
        assert key in out

def test_signed_modifications_keep_award_amount_and_ceiling_out_of_net(monkeypatch):
    rows = [{"Action Date": f"2026-06-0{day}", "Transaction Amount": change, "Award ID": "X",
             "Award Amount": 125, "Potential Award Amount": 900, "Recipient Name": recipient}
            for day, change, recipient in [(3, 25, "Child"), (2, -40, "Parent"), (1, 100, "Parent")]]
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: {"results": rows})
    blob = us._fetch_transactions("synthetic")
    assert aggregates_from_transactions(blob, "2026-06-01")["obligations_2y_usd"] == 100
    assert aggregates_from_transactions(blob, "2026-06-02")["obligations_2y_usd"] == 60
    full = aggregates_from_transactions(blob, "2026-06-03")
    assert (full["award_count_2y"], full["obligations_2y_usd"]) == (1, 85)
    cut = _blob(blob["transactions"][:1], truncated=True)
    assert aggregates_from_transactions(cut, "2026-06-03")["obligations_2y_usd"] is None
    assert aggregates_from_transactions({**blob, "truncated": True}, "2026-06-03", window_days=2)["obligations_2y_usd"] == -15
    rows[0]["Currency"] = "AUD"
    assert us._fetch_transactions("synthetic") is None


def test_cut_before_visible_history_is_not_a_zero_award_signal():
    from workers.emerging_winner.domains import domain_government
    from workers.emerging_winner.timing import _assess_network

    later = {"action_date": "2026-06-04", "amount_usd": 25, "award_id": "X"}
    for cut, expected in [(True, None), (False, 0)]:
        row = aggregates_from_transactions(_blob([later], truncated=cut), "2026-06-03")
        assert row["award_count_2y"] == row["obligations_2y_usd"] == expected
        features = {"government": {"award_count": row["award_count_2y"], "contract_value_usd": row["obligations_2y_usd"]}}
        domain = domain_government(features)
        assert domain.score == expected
        assert _assess_network(features)[1] == (None if cut else 40)


def test_cache_horizon_and_missing_change_are_distinct_from_measured_zero():
    row = {"action_date": "2026-06-01", "award_id": "X", "amount_usd": None}
    for cut in (True, False):
        blob = _blob([row], truncated=cut)
        assert aggregates_from_transactions(blob, "2026-08-04") is None
        held = aggregates_from_transactions(blob, "2026-08-03")
        assert held["award_count_2y"] == 1 and held["obligations_2y_usd"] is None
    assert aggregates_from_transactions(_blob([{**row, "amount_usd": 0}]), "2026-08-03")["obligations_2y_usd"] == 0
    assert aggregates_from_transactions(_blob([{**row, "action_date": ""}]), "2026-08-03") is None


def test_no_transaction_list_is_unavailable(monkeypatch):
    for response in ({}, {"results": None}, {"results": [{"Transaction Amount": 12}]}):
        monkeypatch.setattr(us, "_post_json", lambda *a, **k: response)
        assert us._fetch_transactions("synthetic") is None


def test_full_unmarked_page_does_not_establish_a_complete_net(monkeypatch):
    row = {"Action Date": "2026-06-03", "Transaction Amount": 25, "Award ID": "X"}
    response = {"results": [row] * us.PAGE_LIMIT}
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: response)
    assert us._fetch_transactions("synthetic")["truncated"] is True
    response["page_metadata"] = {"hasNext": False}
    assert us._fetch_transactions("synthetic")["truncated"] is False


# --- a company with more changes than the capped list holds ----------------------------------------

def _busy_company(total):
    """More changes than the cap in the window, and the source's own answer for the whole of it."""
    asked = []

    def post(url, payload, **_):
        asked.append((url, payload))
        if url == us.RECIPIENT_SEARCH_URL:
            return _recipient_response([{"id": "halden-P", "uei": "HALDENUEI001", "name": "HALDEN COMPUTE INC",
                                         "recipient_level": "P", "amount": 900.0}])
        if isinstance(total, Exception):
            raise total
        return total
    return asked, post


def _one_change_read(monkeypatch, *, truncated):
    monkeypatch.setattr(us, "_fetch_transactions", lambda rid, **_: {
        "recipient_id": rid, "fetched_through": "2026-12-31", "truncated": truncated,
        "transactions": [{"action_date": "2026-12-01", "amount_usd": 10.0, "award_id": "A1", "replay_checked": True}]})


def _read(tmp_path, **kwargs):
    return government_features(1, "Halden Compute Inc", str(tmp_path), "2026-12-31", **kwargs)


def test_a_cut_list_takes_the_sources_own_total_for_the_same_days(monkeypatch, tmp_path):
    asked, post = _busy_company({"results": [{"aggregated_amount": 900.5}, {"aggregated_amount": -100.25}, {"aggregated_amount": 0}]})
    monkeypatch.setattr(us, "_post_json", post)
    _one_change_read(monkeypatch, truncated=True)
    got = _read(tmp_path)
    assert got["obligations_2y_usd"] == 800.25
    url, payload = asked[-1]
    assert url == us.TOTAL_URL
    assert payload["filters"]["recipient_id"] == "halden-P"
    # 730 days, both ends counted: the day 730 before the last is outside, as in the list's own sum.
    assert payload["filters"]["time_period"] == [{"start_date": "2025-01-01", "end_date": "2026-12-31"}]


@pytest.mark.parametrize("total", [RuntimeError("403"), {"results": []}, {}, {"results": [{"aggregated_amount": None}]},
                                   {"results": [{"aggregated_amount": float("nan")}]}])
def test_no_whole_answer_leaves_the_net_unknown_and_never_the_part_read(monkeypatch, tmp_path, total):
    _, post = _busy_company(total)
    monkeypatch.setattr(us, "_post_json", post)
    _one_change_read(monkeypatch, truncated=True)
    got = _read(tmp_path)
    assert got["available"] is True and got["award_count_2y"] == 1
    assert got["obligations_2y_usd"] is None
    # A rebuild from stored files never asks.
    _no_network(monkeypatch)
    assert _read(tmp_path, cached_only=True)["obligations_2y_usd"] is None


def test_a_list_read_to_its_end_asks_for_no_total(monkeypatch, tmp_path):
    asked, post = _busy_company(AssertionError("asked for a total"))
    monkeypatch.setattr(us, "_post_json", post)
    _one_change_read(monkeypatch, truncated=False)
    assert _read(tmp_path)["obligations_2y_usd"] == 10.0
    assert [url for url, _ in asked] == [us.RECIPIENT_SEARCH_URL]


def test_refresh_recipient_after_cached_coverage_ends(monkeypatch):
    rid = "moon-P"
    old = dict(recipient_id=rid, fetched_through="2020-12-30", transactions=[], truncated=False)
    change = dict(action_date="2020-12-31", amount_usd=17, award_id="M", replay_checked=True)
    fresh = dict(old, fetched_through="2020-12-31", transactions=[change])
    saved = {"transactions": old}
    calls = []
    monkeypatch.setattr(us, "_cache_path", lambda folder, kind, key: kind)
    monkeypatch.setattr(us, "_read_cache", saved.get)
    monkeypatch.setattr(us, "_write_cache", saved.__setitem__)
    monkeypatch.setattr(us, "_fetch_transactions", lambda *a, **k: calls.append(1) or (fresh if len(calls) > 1 else None))

    assert awards_asof(rid, "unused", "2020-12-31", cached_only=True) is None
    assert awards_asof(rid, "unused", "2020-12-30")["obligations_2y_usd"] == 0
    assert not calls
    assert awards_asof(rid, "unused", "2020-12-31") is None
    assert saved["transactions"] == old
    assert awards_asof(rid, "unused", "2020-12-31")["obligations_2y_usd"] == 17
    assert awards_asof(rid, "unused", "2020-12-31", cached_only=True)["obligations_2y_usd"] == 17
    assert len(calls) == 2


def test_equal_recipient_records_remain_unresolved(monkeypatch, tmp_path):
    args = (9999999, "FICTIONAL MOON SYSTEMS", str(tmp_path))
    row = dict(id="first-P", name=args[1], uei="UEIFIRST1111", recipient_level="P", amount=0)
    rows = [row, dict(row, id="other-P", uei="UEIOTHER2222")]
    path = us._cache_path(args[2], "bridge", str(args[0]))
    us._write_cache(path, dict(match="exact", search_complete=True, recipient_id=row["id"], uei=row["uei"]))
    monkeypatch.setattr(us, "_post_json", lambda *a, **k: _recipient_response(rows))
    assert build_recipient_bridge(*args, cached_only=True) is None
    for _ in range(2):
        rows.reverse()
        assert build_recipient_bridge(*args) is None
    rows[:] = [dict(row, id=None)]
    assert build_recipient_bridge(*args) is None
    rows[:] = [row]
    assert build_recipient_bridge(*args)["recipient_id"] == "first-P"
