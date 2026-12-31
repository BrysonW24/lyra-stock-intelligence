"""Isolated evidence checks. No model or real prediction ledger is required."""

import itertools
from datetime import date, timedelta
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from workers.emerging_winner import monitor, outcome_job, repo, train
from workers.emerging_winner.repo import EmergingWinnerRepo


FIELDS = (
    "prediction_id",
    "symbol",
    "horizon_days",
    "forward_return_pct",
    "barrier_hit",
    "still_listed",
    "liquidity_grew",
)


class Query:
    def __init__(self, rows):
        self.rows = rows
        self.columns = None

    def select(self, columns):
        self.columns = columns
        return self

    def order(self, *_args, **_kwargs):
        return self

    def execute(self):
        names = {x.strip() for x in self.columns.split(",")}
        return SimpleNamespace(data=[{k: row[k] for k in names if k in row} for row in self.rows])


class FakeClient:
    def __init__(self, rows):
        self.rows = rows

    def table(self, name):
        assert name == "emerging_winner_outcomes"
        return Query(self.rows)


def read(rows):
    repo = EmergingWinnerRepo.__new__(EmergingWinnerRepo)
    repo.client = FakeClient(rows)
    # Keep the real repo projection/query, replacing only the pagination transport.
    with patch(
        "workers.stock_scanner.supabase_repo.every_row",
        side_effect=lambda query, *_args, **_kwargs: query().execute().data,
    ):
        return repo.fetch_outcomes()


def made(barrier, listed, liquid, pid):
    bars = [SimpleNamespace(close=10.0), SimpleNamespace(close=21.0)]
    result = dict(
        barrier_hit=barrier, still_listed=listed, liquidity_grew=liquid, fwd_bars=252, immature=False
    )
    with (
        patch.object(outcome_job.hs, "bar_index_at", return_value=0),
        patch.object(outcome_job.hs, "label_forward", return_value=result),
    ):
        row = outcome_job.mature_prediction("2025-01-02", bars, data_end="2026-01-02")
    return dict(prediction_id=pid, symbol="SYN", **row)


def test_projection_preserves_real_negative_positive_and_unknown():
    rows = [
        made("up_100", False, True, "negative"),
        made("up_100", True, True, "positive"),
        made("up_100", None, None, "unknown"),
    ]
    projected = read(rows)
    assert all(set(FIELDS) <= set(row) for row in projected)
    predictions = [
        {"id": r["prediction_id"], "symbol": "SYN", "probability": p} for r, p in zip(rows, (0.2, 0.8, 0.5))
    ]
    pairs = monitor.matured_pairs(predictions, projected)
    assert pairs == [(0.2, 0), (0.8, 1)]  # unknown must not become a measured negative


def test_only_252_day_unique_matched_outcomes_count_toward_threshold():
    base = made("up_100", True, True, "one")
    rows = [base, dict(base, horizon_days=30), dict(base), dict(base, prediction_id="unmatched")]
    projected = read(rows)
    pairs = monitor.matured_pairs([{"id": "one", "symbol": "SYN", "probability": 0.7}], projected)
    assert pairs == [(0.7, 1)]
    # Duplicates/other horizons must not inflate the >=20 live-health gate.
    crowded = projected * 7
    report = monitor.model_health([{"id": "one", "symbol": "SYN", "probability": 0.7}], crowded)
    assert "live" not in report


TODAY = date(2026, 12, 30)
OLD_DAY = (TODAY - timedelta(days=252)).isoformat()
RECENT_DAY = (TODAY - timedelta(days=1)).isoformat()


def prediction(pid: str, day: str, symbol: str, probability: float) -> dict:
    return {
        "id": pid,
        "symbol": symbol,
        "predicted_at": day,
        "probability": probability,
        "winner_similarity": probability * 100,
        "stage_label": "forming",
        "completeness": 1.0,
        "payload": {},
    }


def outcome(pid: str, symbol: str, barrier: bool) -> dict:
    return {
        "prediction_id": pid,
        "symbol": symbol,
        "horizon_days": 252,
        "forward_return_pct": 120.0 if barrier else 2.0,
        "barrier_hit": "up_100" if barrier else "neither",
        "still_listed": True,
        "liquidity_grew": True,
    }


@pytest.fixture(autouse=True)
def drift_without_file(monkeypatch):
    monkeypatch.setattr(monitor, "verify_drift_guard", lambda: {"ok": True, "n": 0})


def fake_repo(monkeypatch, matched_old: bool):
    recent = [prediction(f"recent-{i}", RECENT_DAY, f"S{i}", 0.1) for i in range(1000)]
    recent[0] = prediction("recent-0", RECENT_DAY, "REC", 0.7)
    old = prediction("old-1", OLD_DAY, "OLD", 0.8)
    rows = [outcome("recent-0", "REC", False), outcome("old-1", "OLD", True)]
    calls = []

    class FakeRepo:
        enabled = True

        def fetch_predictions(self, limit=1000):
            assert limit <= 1000
            return recent

        def fetch_outcomes(self, limit=5000):
            assert limit <= 5000
            return rows

        def fetch_predictions_by_ids(self, ids):
            calls.append(set(ids))
            assert set(ids) == {"old-1"}
            return (
                [{"id": old["id"], "symbol": old["symbol"], "probability": old["probability"]}]
                if matched_old
                else []
            )

    monkeypatch.setattr(repo, "EmergingWinnerRepo", FakeRepo)
    return calls


def test_older_matured_prediction_is_counted_without_expanding_recent_summary(monkeypatch):
    calls = fake_repo(monkeypatch, matched_old=True)
    report = monitor.run_monitor()
    assert calls == [{"old-1"}]
    assert report["summary"]["n"] == 1000
    assert report["matured"] == 2  # two distinct qualified matched predictions
    assert report["coverage"]["unmatched_ids"] == 0
    assert report["coverage"]["matched_prediction_ids"] == 2
    assert "< 20" in report["verdict"]  # small sample cannot promote


def test_missing_older_prediction_is_explicit_and_cannot_promote(monkeypatch):
    calls = fake_repo(monkeypatch, matched_old=False)
    report = monitor.run_monitor()
    assert calls == [{"old-1"}]
    assert report["summary"]["n"] == 1000
    assert report["matured"] == 1  # actual qualified matched unique count
    assert report["coverage"]["unmatched_ids"] == 1
    assert report["coverage"]["matched_prediction_ids"] == 1
    assert "candidate to earn surfacing" not in report["verdict"]


def test_ties_across_quantile_cutoffs_get_proportional_credit():
    rows = [(0.1, 0), (0.5, 1), (0.5, 0), (0.9, 1)]
    for permutation in itertools.permutations(rows):
        p, y = map(list, zip(*permutation))
        bins = train.calibration_bins(y, p, 2)
        assert [b["actual"] for b in bins] == [0.25, 0.75]
        assert train.expected_calibration_error(y, p, 2) == pytest.approx(0.05)
    for y in ([1, 0] * 10, [1] * 10 + [0] * 10):
        assert train.expected_calibration_error(y, [0.5] * 20) == 0
    assert train.expected_calibration_error([], []) is None
    assert "candidate" not in monitor._read({"lift_at_k": 4, "calibration": []})[1]


@pytest.mark.parametrize("value", [None, float("nan"), "0.7", -0.1, 1.2, True])
def test_invalid_probability_never_becomes_zero(value):
    pred = {"id": "p", "symbol": "SYN", "probability": value}
    row = outcome("p", "SYN", True)
    with pytest.raises(ValueError):
        train.calibration_bins([1], [value])
    assert monitor.matured_pairs([pred], [row]) == []
    assert monitor.matured_pairs([dict(pred, probability=0)], [row]) == [(0, 1)]


def test_only_determined_labels_and_unambiguous_identifiers_count():
    pred = {"id": "p", "probability": 0.75, "symbol": "SYN"}
    row = outcome("p", "SYN", True)
    for change in (
        {"symbol": "OTHER"},
        {"barrier_hit": "other"},
        {"horizon_days": None},
        {"still_listed": None},
        {"liquidity_grew": None},
    ):
        assert monitor.matured_pairs([pred], [dict(row, **change)]) == []
    for barrier in ("down_80", "neither"):
        assert monitor.matured_pairs([pred], [dict(row, barrier_hit=barrier, still_listed=None)]) == [
            (0.75, 0)
        ]
    assert monitor.matured_pairs([pred], [dict(row, liquidity_grew=False, still_listed=None)]) == [(0.75, 0)]
    assert monitor.matured_pairs([pred], [row, dict(row, still_listed=False), row]) == []
    assert monitor.matured_pairs([pred, dict(pred, probability=0.1)], [row]) == []


def test_incomplete_read_cannot_earn_a_positive_recommendation():
    preds = [{"id": i, "symbol": f"SYN{i}", "probability": int(i < 20), "volatility": 0.2 + i % 7 / 10} for i in range(200)]
    rows = [outcome(i, f"SYN{i}", i < 20) for i in range(200)]
    complete = monitor.model_health(preds, rows)
    assert "candidate" in complete["verdict"]
    partial = monitor.model_health(preds, rows + [outcome("lost", "SYN", False)])
    assert partial["live"]["n_matured_pairs"] == 200
    assert partial["coverage"]["unmatched_ids"] == 1
    assert "candidate" not in partial["verdict"]


def test_volatility_has_ranks_without_calibration_even_for_low_volatility():
    from workers.emerging_winner.backtest import _metric_block

    for high in (0.6, 1.6):
        block = _metric_block([0, 1], [0.4, high], ["x", "x"], rank_only=True)
        assert block["precision_at_k"] == 1
        for key in ("ece", "brier", "calibration", "calibration_weak"):
            assert block[key] is None


def test_older_predictions_have_a_bounded_projection(monkeypatch):
    batches = []

    class Client:
        def table(self, name):
            assert name == "emerging_winner_predictions"
            return self

        def select(self, fields):
            assert fields == "id, symbol, probability, volatility:payload->volatility"
            return self

        def in_(self, key, ids):
            assert key == "id"
            batches.append(ids)
            return self

        def order(self, key):
            assert key == "id"
            return self

    def page(query, limit, *, fail_if_truncated):
        query()
        assert limit == len(batches[-1]) <= 50 and fail_if_truncated
        return [{"id": key} for key in batches[-1]]

    monkeypatch.setattr("workers.stock_scanner.supabase_repo.every_row", page)
    ledger = EmergingWinnerRepo.__new__(EmergingWinnerRepo)
    ledger.client = Client()
    ids = [str(i) for i in range(103)]
    assert len(ledger.fetch_predictions_by_ids(ids + ids)) == 103
    assert list(map(len, batches)) == [50, 50, 3]


@pytest.mark.parametrize("symbol", [None, "", "  ", " SYN ", "OTHER", 42])
def test_missing_or_mismatched_company_identity_excludes_the_pair_and_blocks_recommendation(symbol):
    valid = [{"id": i, "symbol": f"SYN{i}", "probability": int(i < 20), "volatility": 0.2 + i % 7 / 10} for i in range(200)]
    known = [outcome(i, f"SYN{i}", i < 20) for i in range(200)]
    assert "candidate" in monitor.model_health(valid, known)["verdict"]
    invalid = {"id": "missing", "symbol": symbol, "probability": 0.3}
    report = monitor.model_health(valid + [invalid], known + [outcome("missing", "SYN", False)])
    assert report["matured"] == 200
    assert report["coverage"]["excluded"] == 1
    assert "candidate" not in report["verdict"]
    if symbol != "OTHER":
        assert monitor.matured_pairs([invalid], [outcome("missing", symbol, False)]) == []
