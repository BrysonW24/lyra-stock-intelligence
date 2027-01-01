"""Synthetic controls for the independent published-cohort replay gate."""
import importlib.util
import json
from pathlib import Path

import pytest


MODULE = Path(__file__).resolve().parents[1] / "lyra-evals/verify-cohorts.py"
SPEC = importlib.util.spec_from_file_location("verify_cohorts", MODULE)
verify_cohorts = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(verify_cohorts)


def fixture():
    rows = [
        {"symbol": symbol, "t": "2024-04-02", "y": y,
         "p_champion": score, "p_reference": score, "p_vol_null": score * 10}
        for symbol, y, score in [("AAA", 1, .8), ("BBB", 0, .8), ("CCC", 1, .2), ("DDD", 0, .1)]
    ]
    block = {"n": 4, "n_symbols": 4, "n_positive_symbols": 2, "base_rate": .5,
             "precision_at_k": .5, "k": 1,
             "k_scan": {"0.25": {"precision": .5, "k": 1}},
             "by_cohort": {"per_cohort": [
        {"cohort": "2024Q2", "n": 4, "k": 1, "precision_at_k": .5, "base_rate": .5}
    ]}}
    report = {"rows_filter": "holdout", "holdout_start": "2024-01-01",
              "corpus": {"corpus_sha256": "frozen"},
              "models": {name: {"random_sample": block} for name in verify_cohorts.COLUMNS}}
    report["models"]["challenger_real_v1"] = {"random_sample": block}
    return report, {"corpus_sha256": "frozen"}, rows


def test_tied_boundary_replays_covered_models_but_never_invents_challenger():
    report, meta, rows = fixture()
    result = verify_cohorts.verify(report, meta, rows, covered_only=True)
    assert result["cohort_rows_reproduced"] == 3
    assert result["headline_checks_reproduced"] == 6
    assert result["unreplayed_models"] == ["challenger_real_v1"]
    with pytest.raises(ValueError, match="challenger_real_v1"):
        verify_cohorts.verify(report, meta, rows)


def test_drifted_cohort_and_future_row_fail():
    report, meta, rows = fixture()
    report["models"]["champion"]["random_sample"] = {
        **report["models"]["champion"]["random_sample"], "by_cohort": {"per_cohort": [
        {"cohort": "2024Q2", "n": 4, "k": 1, "precision_at_k": 1, "base_rate": .5}
    ]}}
    with pytest.raises(ValueError, match="precision"):
        verify_cohorts.verify(report, meta, rows, covered_only=True)
    report, meta, rows = fixture()
    rows[0]["t"] = "2023-12-31"
    with pytest.raises(ValueError, match="development row"):
        verify_cohorts.verify(report, meta, rows, covered_only=True)


def test_headline_and_benchmark_scan_drift_fail_even_if_cohorts_match():
    report, meta, rows = fixture()
    report["models"]["volatility_null"]["random_sample"] = {
        **report["models"]["volatility_null"]["random_sample"],
        "k_scan": {"0.25": {"precision": 1, "k": 1}},
    }
    with pytest.raises(ValueError, match="selection scan"):
        verify_cohorts.verify(report, meta, rows, covered_only=True)
    report, meta, rows = fixture()
    report["models"]["champion"]["random_sample"] = {
        **report["models"]["champion"]["random_sample"], "n_positive_symbols": 3,
    }
    with pytest.raises(ValueError, match="headline"):
        verify_cohorts.verify(report, meta, rows, covered_only=True)


def test_archive_duplicate_and_invalid_score_fail(tmp_path):
    _, meta, rows = fixture()
    archive = tmp_path / "scores.jsonl"
    archive.write_text("\n".join(json.dumps(item) for item in [{"_meta": meta}, *rows, rows[0]]))
    with pytest.raises(ValueError, match="duplicate"):
        verify_cohorts.rows_from(archive)
    rows[0]["p_vol_null"] = float("nan")
    archive.write_text("\n".join(json.dumps(item) for item in [{"_meta": meta}, *rows]))
    with pytest.raises(ValueError, match="p_vol_null"):
        verify_cohorts.rows_from(archive)
    rows[0]["p_vol_null"] = .8
    rows[0]["t"] = "2024-02-30"
    archive.write_text("\n".join(json.dumps(item) for item in [{"_meta": meta}, *rows]))
    with pytest.raises(ValueError, match="invalid score date"):
        verify_cohorts.rows_from(archive)
