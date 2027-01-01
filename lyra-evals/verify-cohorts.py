#!/usr/bin/env python3
"""Independent replay of archived, non-curated holdout cohort precision.

Run from the repository root: python3 lyra-evals/verify-cohorts.py
The default gate fails if any published model has no matching per-row score column.
Use --covered-only to inspect the models the archive can actually replay.
"""
from __future__ import annotations

import argparse
import json
import math
from collections import defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GEN = ROOT / "lyra-evals/generations/gen-003"
# The archive's p_challenger is explicitly the REFUSED boosted artifact, not
# the report's challenger_real_v1. Never silently map one to the other.
COLUMNS = {
    "champion": "p_champion",
    "reference_scorecard": "p_reference",
    "volatility_null": "p_vol_null",
}


def rows_from(path: Path) -> tuple[dict, list[dict]]:
    lines = [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
    if not lines or set(lines[0]) != {"_meta"}:
        raise ValueError("score archive needs a first-line provenance record")
    rows = lines[1:]
    keys = [(row.get("symbol"), row.get("t")) for row in rows]
    if len(keys) != len(set(keys)) or any(not symbol or not day for symbol, day in keys):
        raise ValueError("duplicate or missing symbol/date in score archive")
    for row in rows:
        try:
            if date.fromisoformat(row["t"]).isoformat() != row["t"]:
                raise ValueError("invalid score date")
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError("invalid score date") from exc
        if type(row.get("y")) is not int or row["y"] not in (0, 1):
            raise ValueError("outcome must be a measured binary label")
        for col in COLUMNS.values():
            value = row.get(col)
            if not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
                raise ValueError(f"missing or invalid {col}")
            if col != "p_vol_null" and value > 1:
                raise ValueError(f"missing or invalid {col}")
    return lines[0]["_meta"], rows


def precision(rows: list[dict], column: str, fraction: float = 0.05) -> tuple[float, int]:
    if not rows:
        raise ValueError("empty cohort is unavailable, not zero")
    k = max(1, int(len(rows) * fraction))
    boundary = sorted((row[column] for row in rows), reverse=True)[k - 1]
    above = [row for row in rows if row[column] > boundary]
    tied = [row for row in rows if row[column] == boundary]
    hits = sum(row["y"] for row in above)
    hits += (k - len(above)) * sum(row["y"] for row in tied) / len(tied)
    return round(hits / k, 4), k


def verify(report: dict, meta: dict, rows: list[dict], covered_only: bool = False) -> dict:
    if report.get("rows_filter") != "holdout" or meta.get("corpus_sha256") != report.get("corpus", {}).get("corpus_sha256"):
        raise ValueError("report/archive provenance or holdout scope differs")
    if len(rows) != report["models"]["champion"]["random_sample"]["n"]:
        raise ValueError("archive row count differs from published champion")
    groups: dict[str, list[dict]] = defaultdict(list)
    for row in rows:
        day = row["t"]
        if day < report["holdout_start"]:
            raise ValueError("development row entered holdout archive")
        quarter = f"{day[:4]}Q{(int(day[5:7]) - 1) // 3 + 1}"
        groups[quarter].append(row)
    checked = 0
    headline_checks = 0
    for model, column in COLUMNS.items():
        block = report["models"][model]["random_sample"]
        base = round(sum(row["y"] for row in rows) / len(rows), 4)
        symbols = {row["symbol"] for row in rows}
        positive_symbols = {row["symbol"] for row in rows if row["y"] == 1}
        value, k = precision(rows, column)
        if (len(rows), len(symbols), len(positive_symbols), base, value, k) != (
            block["n"], block["n_symbols"], block["n_positive_symbols"],
            block["base_rate"], block["precision_at_k"], block["k"]
        ):
            raise ValueError(f"{model}: published headline sample or precision differs")
        headline_checks += 1
        for fraction, expected_scan in block["k_scan"].items():
            scan_value, scan_k = precision(rows, column, float(fraction))
            if (scan_value, scan_k) != (expected_scan["precision"], expected_scan["k"]):
                raise ValueError(f"{model}: published {fraction} selection scan differs")
            headline_checks += 1
        expected = block["by_cohort"]["per_cohort"]
        if set(groups) != {item["cohort"] for item in expected}:
            raise ValueError(f"{model}: cohort set differs")
        for item in expected:
            cohort = groups[item["cohort"]]
            value, k = precision(cohort, column)
            base = round(sum(row["y"] for row in cohort) / len(cohort), 4)
            if (len(cohort), k, value, base) != (item["n"], item["k"], item["precision_at_k"], item["base_rate"]):
                raise ValueError(f"{model} {item['cohort']}: n, k, precision or base rate differs")
            checked += 1
    missing = sorted(set(report["models"]) - set(COLUMNS))
    if missing and not covered_only:
        raise ValueError(f"published models lack matching per-row archive columns: {', '.join(missing)}")
    return {"cohort_rows_reproduced": checked, "headline_checks_reproduced": headline_checks,
            "models_reproduced": sorted(COLUMNS), "unreplayed_models": missing}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--covered-only", action="store_true")
    args = parser.parse_args()
    report = json.loads((GEN / "eval-report-holdout.json").read_text())
    meta, rows = rows_from(GEN / "scores-holdout.jsonl")
    print(json.dumps(verify(report, meta, rows, args.covered_only), sort_keys=True))


if __name__ == "__main__":
    main()
