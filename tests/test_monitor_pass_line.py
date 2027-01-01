"""The live model is held to the lines its own record set, and a reading can fail."""

import pytest

from workers.emerging_winner import monitor
from workers.emerging_winner.engine import run_engine
from workers.emerging_winner.volatility import trailing_volatility


def health(rows, companies=1000):
    """Each row: probability, whether it won, and the volatility kept with the pick."""
    picks = [{"id": i, "symbol": f"S{i % companies}", "probability": p, "volatility": v} for i, (p, _, v) in enumerate(rows)]
    results = [{"prediction_id": i, "symbol": f"S{i % companies}", "horizon_days": 252, "still_listed": True, "liquidity_grew": True,
                "barrier_hit": "up_100" if won else "neither"} for i, (_, won, _) in enumerate(rows)]
    return monitor.model_health(picks, results)


def calm(i):
    return 0.2 + i % 7 / 10


GOOD = [(int(i < 20), i < 20, calm(i)) for i in range(200)]


def test_every_line_met_makes_a_candidate_and_no_more():
    report = health(GOOD)
    assert report["reading"] == "candidate"
    assert "founder-gated" in report["verdict"]
    assert report["live"]["lift_range"]["p05"] >= 1.5
    assert report["live"]["against_volatility"]["compared"] == 200


def test_two_top_picks_are_too_few():
    report = health([(int(i < 4), i < 4, calm(i)) for i in range(40)])
    assert report["reading"] == "not yet"
    assert "2 top picks, 10 needed" in report["verdict"]


def test_top_picks_of_a_few_companies_are_not_enough():
    # No two of the top picks tie, so which ten they are is plain.
    report = health([(p - i / 10_000 if won else p, won, v) for i, (p, won, v) in enumerate(GOOD)], companies=9)
    assert report["live"]["top_companies"] == 9
    assert report["reading"] == "not yet"
    assert "top picks from 9 companies, 10 needed" in report["verdict"]


def test_the_records_calibration_line_is_used():
    # Orders them perfectly, and is 8 points too sure of the rest: inside the old 0.1, outside the record's 0.05.
    report = health([(1.0 if i < 20 else 0.08, i < 20, calm(i)) for i in range(200)])
    assert 0.05 < report["live"]["ece"] <= 0.1
    assert report["reading"] == "not yet"
    assert "calibration error" in report["verdict"]


def test_a_lift_whose_low_end_is_under_the_line_is_not_enough():
    # Ten top picks, three of them winners, on a base rate near one in seven.
    rows = [(0.3, i < 3, calm(i)) for i in range(10)] + [(0.13, i < 25, calm(i)) for i in range(190)]
    report = health(rows)
    assert report["live"]["lift_at_k"] >= 2.0 > 1.5 > report["live"]["lift_range"]["p05"]
    assert report["reading"] == "not yet"


def test_volatility_alone_doing_as_well_is_not_skill():
    report = health([(p, won, 2.0 if won else 0.3) for p, won, _ in GOOD])
    assert report["reading"] == "not yet"
    assert "not clearly ahead of volatility alone" in report["verdict"]


def test_picks_from_before_volatility_was_kept_are_counted_and_not_guessed():
    report = health([(p, won, None if i % 2 else v) for i, (p, won, v) in enumerate(GOOD)])
    assert report["live"]["against_volatility"] == {**report["live"]["against_volatility"], "compared": 100, "of": 200}
    assert report["reading"] == "not yet"
    assert "(100 of 200)" in report["verdict"]


def test_probabilities_no_better_than_the_base_rate_fail():
    report = health([(0.9, i < 20, calm(i)) for i in range(200)])
    assert report["reading"] == "failed"
    assert "FAILED READING" in report["verdict"]


def test_a_failed_reading_says_whether_the_model_was_only_too_sure():
    # Every winner is in the top picks, and every probability is far too high.
    report = health([(0.95 if i < 6 else 0.6, i < 6, calm(i)) for i in range(200)])
    live = report["live"]
    assert report["reading"] == "failed"
    assert live["lift_at_k"] > 2 and live["ece"] > 0.5
    assert f"Over 200 picks: lift {live['lift_at_k']}x with a low end of {live['lift_range']['p05']}" in report["verdict"]
    assert f"calibration error {live['ece']:.3f}" in report["verdict"]


def test_tied_picks_give_the_same_count_of_companies_in_any_order():
    # Twenty picks tie for ten places: ten of one company, ten of ten others.
    picks = [{"id": i, "symbol": "A" if i < 10 else f"B{i}", "probability": 1 if i < 20 else 0, "volatility": calm(i)} for i in range(200)]
    results = [{"prediction_id": p["id"], "symbol": p["symbol"], "horizon_days": 252, "still_listed": True,
                "liquidity_grew": True, "barrier_hit": "up_100" if p["id"] < 20 else "neither"} for p in picks]
    counts = {monitor.model_health(picks[::step], results[::step])["live"]["top_companies"] for step in (1, -1)}
    assert counts == {1}


def test_a_missing_result_never_hides_a_failed_reading():
    report = health([(0.9, i < 20, calm(i)) for i in range(200)])
    monitor._set_incomplete(report)
    assert report["reading"] == "failed"


@pytest.mark.parametrize("ok, reading, red", [
    (True, "too early", False), (True, "not yet", False), (True, "candidate", False), (True, "unavailable", False),
    (True, "failed", True), (False, "too early", True),
])
def test_the_nightly_job_goes_red_on_drift_or_a_failed_reading_only(ok, reading, red):
    assert monitor.needs_attention({"drift_guard": {"ok": ok}, "reading": reading}) is red


def test_volatility_is_kept_with_a_pick_and_never_scored():
    features = {"rsi": 45.0, "close": 10.0, "open": 9.5, "avg_dollar_volume": 3_000_000, "market_cap": 500_000_000}
    at = "2026-12-31T00:00:00+00:00"
    without = run_engine("SYN", features, generated_at=at).to_dict()
    with_it = run_engine("SYN", {**features, "volatility": 0.61234}, generated_at=at).to_dict()
    assert without.pop("volatility") is None
    assert with_it.pop("volatility") == 0.6123
    assert with_it == without


def test_volatility_needs_forty_moves_and_reads_only_the_last_three_months():
    assert trailing_volatility([10.0] * 40) is None
    assert trailing_volatility([10.0] * 41) == 0
    swinging = [10.0 if i % 2 else 11.0 for i in range(64)]
    assert trailing_volatility([1.0, 500.0, 2.0] + swinging) == trailing_volatility(swinging) > 1
