"""
Monitoring for the Emerging Winner Classifier - the fourth stage of the model lifecycle (train ->
deploy -> MONITOR -> infer).

Two jobs, both honest and dependency-free:

1. DRIFT GUARD (`verify_drift_guard`). The frozen champion artifact ships drift fixtures (domain scores ->
   probability). This re-runs each fixture through the DEPLOYED inference path and asserts they still match,
   so the training-time model and the serving-time model can never silently diverge (the same guarantee
   recovery_model.py gets from its TS mirror). Runs in CI via the test suite.

2. LIVE MODEL HEALTH (`model_health` + `run_monitor`). Reads the 056 shadow-live ledger: prediction volume,
   stage + confidence distribution, mean completeness (coverage), and - once outcomes mature - the LIVE
   calibration (predicted probability vs realised winner rate) + precision@k + lift over the base rate. This
   is how we decide, honestly and slowly, whether the shadow-live model has earned the right to be surfaced.

Nothing here surfaces a number to a user or decides an action. Research only.

    python -m workers.emerging_winner.monitor        # print the live model-health report (demo-safe)
"""
from __future__ import annotations

import json
import logging
import math
import os
from datetime import date, timedelta
from typing import Optional

from .backtest import _symbol_bootstrap_ci, paired_delta_ci
from .dataset import FEATURE_ORDER, HORIZON_TRADING_DAYS, label_from_outcome
from .train import average_precision, calibration_bins, expected_calibration_error, precision_at_k

logger = logging.getLogger("emerging_winner.monitor")

_ARTIFACT_PATH = os.path.join(
    os.path.dirname(__file__), "..", "..", "src", "lib", "generated", "emerging-winner-model.json"
)


# --- 1. drift guard -------------------------------------------------------------------------------

def verify_drift_guard(path: str = _ARTIFACT_PATH) -> dict:
    """Re-run every frozen fixture through the deployed classifier and report the max probability error.
    max_error ~0 means training-time and serving-time inference agree exactly. With no fixture to run, or a
    probability that is not a number, nothing was proved, so that is a failure and never a pass."""
    from .classifier import _classify_trained, load_champion_model
    from .domains import DomainResult

    model = load_champion_model(path)
    if model is None:
        return {"ok": False, "reason": "no champion artifact", "max_error": None, "n": 0}
    with open(os.path.abspath(path)) as fh:
        fixtures = json.load(fh).get("fixtures") or []
    if not fixtures:
        return {"ok": False, "reason": "no fixtures in the artifact", "max_error": None, "n": 0,
                "model_version": model.model_version}
    max_error = 0.0
    for fx in fixtures:
        domains = [
            DomainResult(k, k, s, "full" if s is not None else "unavailable", "")
            for k, s in zip(FEATURE_ORDER, fx["scores"])
        ]
        got = _classify_trained(domains, model).probability
        error = abs(got - fx["probability"])
        if not math.isfinite(error):  # max() would keep the 0 and call it a match
            return {"ok": False, "reason": "a fixture's probability is not a number", "max_error": None,
                    "n": len(fixtures), "model_version": model.model_version}
        max_error = max(max_error, error)
    return {"ok": max_error < 1e-6, "max_error": max_error, "n": len(fixtures),
            "model_version": model.model_version}


# --- 2. live model health (pure functions over ledger rows) ---------------------------------------

def summarize_predictions(predictions: list[dict]) -> dict:
    """Volume + distribution summary of a set of ledger predictions."""
    n = len(predictions)
    if n == 0:
        return {"n": 0}
    stages: dict[str, int] = {}
    confid: dict[str, int] = {}
    sim_sum = 0.0
    comp_sum = 0.0
    for p in predictions:
        stages[str(p.get("stage_label", "?"))] = stages.get(str(p.get("stage_label", "?")), 0) + 1
        payload = p.get("payload") or {}
        conf = str(payload.get("confidence") or p.get("confidence") or "?")
        confid[conf] = confid.get(conf, 0) + 1
        sim_sum += float(p.get("winner_similarity") or 0.0)
        comp_sum += float(p.get("completeness") or 0.0)
    return {
        "n": n,
        "mean_similarity": round(sim_sum / n, 2),
        "mean_completeness": round(comp_sum / n, 3),
        "stage_distribution": stages,
        "confidence_distribution": confid,
    }


def _identity(value) -> str:
    if type(value) not in (str, int):
        return ""
    return str(value).strip()


def _eligible_outcomes(outcomes: list[dict]) -> list[dict]:
    return [o for o in outcomes if o.get("horizon_days") == HORIZON_TRADING_DAYS]


def _index(rows: list[dict], key: str, fields: tuple[str, ...]) -> dict[str, Optional[dict]]:
    """Collapse equivalent records. A conflicting ID stays unusable regardless of read order."""
    result: dict[str, Optional[dict]] = {}
    for row in rows:
        pid = _identity(row.get(key))
        if not pid:
            continue
        if pid not in result:
            result[pid] = row
            continue
        prior = result[pid]
        if prior and any(type(prior.get(f)) is not type(row.get(f)) or prior.get(f) != row.get(f)
                         for f in fields):
            result[pid] = None
    return result


def _volatility(prediction: dict) -> Optional[float]:
    """The volatility kept with the pick. None for one made before it was kept (January 2027)."""
    value = prediction.get("volatility")
    if value is None:
        value = (prediction.get("payload") or {}).get("volatility")
    return float(value) if type(value) in (int, float) and math.isfinite(value) and value > 0 else None


def _matched(predictions: list[dict], outcomes: list[dict]) -> tuple[list[tuple[float, int, str, Optional[float]]], dict]:
    """Each result that counts: its probability, whether it won, its company and its volatility on the day."""
    by_id = _index(predictions, "id", ("symbol", "probability"))
    eligible = _eligible_outcomes(outcomes)
    results = _index(eligible, "prediction_id", ("symbol", "barrier_hit", "still_listed", "liquidity_grew"))
    pairs = []
    for pid, outcome in results.items():
        pred = by_id.get(pid)
        if not pred or not outcome:
            continue
        symbol = pred.get("symbol")
        if not isinstance(symbol, str) or not symbol or symbol.strip() != symbol or symbol != outcome.get("symbol"):
            continue
        prob = pred.get("probability")
        if type(prob) not in (int, float) or not 0 <= prob <= 1 or not math.isfinite(prob):
            continue
        barrier = outcome.get("barrier_hit")
        if barrier not in ("up_100", "down_80", "neither"):
            continue
        # A failed condition disproves a winner. A price double alone cannot establish one.
        quality = (outcome.get("still_listed"), outcome.get("liquidity_grew"))
        if barrier == "up_100" and not any(v is False for v in quality) and not all(v is True for v in quality):
            continue
        pairs.append((float(prob), label_from_outcome(outcome), symbol, _volatility(pred)))
    missing_ids = sum(not _identity(o.get("prediction_id")) for o in eligible)
    return pairs, {
        "outcome_rows": len(outcomes),
        "horizon_days": HORIZON_TRADING_DAYS,
        "other_horizons": len(outcomes) - len(eligible),
        "distinct_ids": len(results),
        "matched_prediction_ids": len(results.keys() & by_id.keys()),
        "unmatched_ids": len(results.keys() - by_id.keys()),
        "missing_id_rows": missing_ids,
        "excluded": len(results) - len(pairs) + missing_ids,
    }


def matured_pairs(predictions: list[dict], outcomes: list[dict]) -> list[tuple[float, int]]:
    """One observed probability and determined winner label per prediction at the model horizon."""
    return [(prob, won) for prob, won, _, _ in _matched(predictions, outcomes)[0]]


MIN_MATURED_PAIRS = 20
# The pass line: the interim waypoint and the calibration guardrail of lyra-evals/MODEL-REGISTRY.md, written down before
# any live result. All of them together make the model a candidate and no more: the arrived bar there is higher still.
TOP_SHARE = 0.05        # the record's measure is the top 5%
MIN_TOP_PICKS = 10      # chosen 31 December 2026: with fewer, one lucky pick decides it and a range means little
MIN_TOP_COMPANIES = 10  # the range is drawn company by company, so picks of a few companies give it no width
PASS_LIFT = 2.0
PASS_LIFT_LOW = 1.5     # the low end of the 90% range
PASS_CALIBRATION = 0.05
# 252 trading days is about 366 calendar days. A few more, so a window is never called over before it is.
WINDOW_CALENDAR_DAYS = 370


def separate_picks(dated: list[dict], today: date) -> set[str]:
    """The predictions that are separate evidence: their year is over, and no company counts twice in one year.

    A pick that doubles is marked the day it does, while one that goes nowhere waits the full year. Counting
    results as they arrive would fill the first months with big movers, so a pick counts only once its year is
    over, whatever it did. The same company picked night after night is one result, not many: its first pick
    counts, then the next one made after that year."""
    window = timedelta(days=WINDOW_CALENDAR_DAYS)
    counted: dict[str, date] = {}
    ids: set[str] = set()
    for row in sorted(dated, key=lambda r: (str(r.get("predicted_at")), _identity(r.get("id")))):
        pid, symbol = _identity(row.get("id")), row.get("symbol")
        try:
            made = date.fromisoformat(str(row.get("predicted_at"))[:10])
        except ValueError:
            continue
        if not pid or not isinstance(symbol, str) or not symbol.strip() or made + window > today:
            continue
        if symbol in counted and made < counted[symbol] + window:
            continue
        counted[symbol] = made
        ids.add(pid)
    return ids


def model_health(predictions: list[dict], outcomes: list[dict], k_frac: float = TOP_SHARE,
                 *, older_predictions: Optional[list[dict]] = None) -> dict:
    """Report recent volume separately from all matched, matured outcomes."""
    pairs, coverage = _matched(predictions + (older_predictions or []), outcomes)
    report: dict = {"summary": summarize_predictions(predictions), "matured": len(pairs), "coverage": coverage}
    if len(pairs) >= MIN_MATURED_PAIRS:  # need a minimum before calibration means anything
        p = [row[0] for row in pairs]
        y = [row[1] for row in pairs]
        symbols = [row[2] for row in pairs]
        base = sum(y) / len(y)
        prec, k = precision_at_k(y, p, k_frac)
        report["live"] = {
            "n_matured_pairs": len(pairs),
            "base_rate": round(base, 4),
            "precision_at_k": round(prec, 4),
            "lift_at_k": round(prec / base, 3) if base > 0 else None,
            "pr_auc": round(average_precision(y, p), 4),      # PRIMARY discrimination under imbalance
            "ece": round(expected_calibration_error(y, p), 4),  # adaptive (equal-mass) ECE
            "k": k,
            "top_companies": len({row[2] for row in sorted(pairs, key=lambda row: (-row[0], row[2]))[:k]}),
            "calibration": calibration_bins(y, p),  # equal-mass reliability bins
            "lift_range": _symbol_bootstrap_ci(y, p, symbols, k_frac)["lift_at_k"],  # 90%, by company
            "brier": round(sum((a - b) ** 2 for a, b in zip(p, y)) / len(y), 6),
            "base_rate_brier": round(base * (1 - base), 6),  # what always saying the base rate would score
            "against_volatility": _against_volatility(pairs, k_frac),
        }
        report["reading"], report["verdict"] = _read(report["live"])
        if coverage["excluded"]:
            _set_incomplete(report)
    else:
        report["reading"] = "too early"
        report["verdict"] = (
            f"shadow-live: {len(pairs)} matured pairs (< 20). Keep logging; calibration is not yet "
            "meaningful. The model stays behind the shadow gate."
        )
    return report


def _set_incomplete(report: dict) -> None:
    """A result that is missing can stop a pass. It never hides a failed reading."""
    if report["reading"] == "failed":
        return
    report["reading"], report["verdict"] = "incomplete", "Incomplete outcome coverage. Stay shadow-live."


def _against_volatility(rows: list[tuple[float, int, str, Optional[float]]], k_frac: float) -> dict:
    """The model against ranking by volatility alone, on the same picks. Only picks that kept their volatility can be
    compared, and how many did is always said."""
    known = [row for row in rows if row[3] is not None]
    result: dict = {"compared": len(known), "of": len(rows), "k": max(1, int(len(known) * k_frac)) if known else 0}
    won = [row[1] for row in known]
    if not known or not 0 < sum(won) < len(won):
        return result
    delta = paired_delta_ci(won, [row[3] for row in known], [row[0] for row in known], [row[2] for row in known], k_frac)
    return {**result, "lift_ahead": delta["point_delta_lift_at_k"], "lift_ahead_range": delta["lift_at_k"]}


def _read(live: dict) -> tuple[str, str]:
    """One reading of the live picks: failed, not yet, or a candidate."""
    calib = live.get("calibration") or []
    tot = sum(b["n"] for b in calib)
    if not tot:
        return "unavailable", "Calibration unavailable. Stay shadow-live."
    if not 0 < live["base_rate"] < 1:
        return "too early", "Every pick ended the same way, so nothing can be told apart. Stay shadow-live."
    ece = sum(abs(b["predicted"] - b["actual"]) * b["n"] for b in calib) / tot
    lift, low = live["lift_at_k"], live["lift_range"]["p05"]
    # The record's failed reading: probabilities no better than saying the base rate every time. The lift and the
    # calibration error go with it: a good lift beside a large error is a model that is too sure, not one that orders badly.
    if live["brier"] >= live["base_rate_brier"]:
        return "failed", (f"FAILED READING: probabilities no better than the base rate (Brier {live['brier']} against "
                          f"{live['base_rate_brier']}). Over {live['n_matured_pairs']} picks: lift {lift}x with a low end "
                          f"of {low}, calibration error {ece:.3f}. It orders and recommends nothing until the owner "
                          "decides (lyra-evals/MODEL-REGISTRY.md).")
    against = live["against_volatility"]
    ahead = (against.get("lift_ahead_range") or {}).get("p05")
    short = []
    if live["k"] < MIN_TOP_PICKS:
        short.append(f"{live['k']} top picks, {MIN_TOP_PICKS} needed")
    elif live["top_companies"] < MIN_TOP_COMPANIES:
        short.append(f"top picks from {live['top_companies']} companies, {MIN_TOP_COMPANIES} needed")
    if lift < PASS_LIFT or low is None or low < PASS_LIFT_LOW:
        short.append(f"lift {lift}x with a low end of {low}, {PASS_LIFT}x and {PASS_LIFT_LOW} needed")
    if ece > PASS_CALIBRATION:
        short.append(f"calibration error {ece:.3f}, {PASS_CALIBRATION} or less needed")
    if against["k"] < MIN_TOP_PICKS or ahead is None:
        short.append(f"too few picks kept their volatility to compare ({against['compared']} of {against['of']})")
    elif ahead <= 0:
        short.append(f"not clearly ahead of volatility alone (low end {ahead})")
    if short:
        return "not yet", f"not yet earned: {'; '.join(short)}. Stay shadow-live."
    return "candidate", (f"calibrated (ECE {ece:.3f}) with {lift}x lift, low end {low}, ahead of volatility alone - candidate to earn "
                         "surfacing (founder-gated; the arrived bar still applies).")


# --- worker (demo-safe) ---------------------------------------------------------------------------

def run_monitor(today: Optional[date] = None) -> dict:
    """Read the ledger and produce the health report. Demo-safe: no Supabase -> reports drift-guard only."""
    today = today or date.today()
    drift = verify_drift_guard()
    older = []
    separate: Optional[set[str]] = None
    ledger = "unavailable"
    try:
        from .repo import EmergingWinnerRepo
        repo = EmergingWinnerRepo()
        predictions = repo.fetch_predictions() if repo.enabled else []
        outcomes = repo.fetch_outcomes() if repo.enabled else []
        # The 1,000 newest predictions may all be too recent to have matured.
        recent = {_identity(p.get("id")) for p in predictions}
        needed = {_identity(o.get("prediction_id")) for o in _eligible_outcomes(outcomes)}
        missing = sorted(needed - recent - {""})
        if missing:
            older = repo.fetch_predictions_by_ids(missing)
        # Enough results to be scored: from here only separate evidence may be.
        if len(matured_pairs(predictions + older, outcomes)) >= MIN_MATURED_PAIRS:
            cutoff = (today - timedelta(days=WINDOW_CALENDAR_DAYS)).isoformat() + "T23:59:59Z"
            separate = separate_picks(repo.fetch_predictions_before(cutoff), today)
        if repo.enabled:
            ledger = "read"
    except Exception as exc:  # pragma: no cover - env/dependency degrades to drift-only
        logger.warning("ledger read unavailable: %s", exc)
        predictions, outcomes, older, separate = [], [], [], None
    results = outcomes if separate is None else [o for o in outcomes if _identity(o.get("prediction_id")) in separate]
    report = model_health(predictions, results, older_predictions=older)
    if separate is not None:
        # A pick whose year is over with no result may be a company that failed, so it is never dropped quietly.
        no_result = len(separate - {_identity(o.get("prediction_id")) for o in _eligible_outcomes(results)})
        report["coverage"].update(separate_picks=len(separate), no_result=no_result, not_separate=len(outcomes) - len(results))
        if no_result and "live" in report:
            _set_incomplete(report)
    report["coverage"].update(ledger=ledger, recent_prediction_limit=1000)
    if ledger == "unavailable":
        report["reading"], report["verdict"] = "unavailable", "Ledger unavailable. Stay shadow-live."
    report["drift_guard"] = drift
    return report


def needs_attention(report: dict) -> bool:
    """The job goes red when the served model is not the trained one, or a reading failed. Not for a model still waiting."""
    return not report["drift_guard"]["ok"] or report["reading"] == "failed"


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    rep = run_monitor()
    dg = rep["drift_guard"]
    print(f"drift-guard: ok={dg['ok']} max_error={dg['max_error']} n={dg['n']} ({dg.get('model_version')})"
          + (f" - {dg['reason']}" if dg.get("reason") else ""))
    s = rep["summary"]
    if s.get("n"):
        print(f"ledger: {s['n']} predictions | mean similarity {s['mean_similarity']} | "
              f"mean completeness {s['mean_completeness']} | stages {s['stage_distribution']}")
    else:
        print("ledger: no predictions yet (demo mode or empty ledger)")
    print(f"verdict: {rep['verdict']}")
    raise SystemExit(1 if needs_attention(rep) else 0)
