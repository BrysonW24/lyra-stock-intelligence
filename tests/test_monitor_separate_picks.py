"""Only separate evidence can earn the shadow model a place on screen."""

from datetime import date, timedelta

import pytest

from workers.emerging_winner import monitor, repo

TODAY = date(2027, 12, 30)


def pick(pid, days_ago, symbol):
    return {"id": pid, "symbol": symbol, "predicted_at": f"{TODAY - timedelta(days=days_ago)}T01:00:00+00:00"}


def result(pid, symbol, won):
    return {"prediction_id": pid, "symbol": symbol, "horizon_days": 252, "still_listed": True,
            "liquidity_grew": True, "barrier_hit": "up_100" if won else "neither"}


def test_a_pick_counts_once_its_year_is_over_whatever_it_did():
    assert monitor.separate_picks([pick("over", 370, "AAA"), pick("early-winner", 369, "BBB")], TODAY) == {"over"}


def test_a_company_counts_once_a_year():
    nightly = [pick(str(days), days, "AAA") for days in range(760, 369, -1)]
    assert monitor.separate_picks(nightly, TODAY) == {"760", "390"}
    assert monitor.separate_picks(list(reversed(nightly)), TODAY) == {"760", "390"}


@pytest.mark.parametrize("change", [{"id": None}, {"symbol": " "}, {"symbol": None}, {"predicted_at": None}])
def test_a_pick_without_a_name_or_a_day_is_not_evidence(change):
    assert monitor.separate_picks([{**pick("p", 500, "AAA"), **change}], TODAY) == set()


def report_for(monkeypatch, picks, results):
    class Ledger:
        enabled = True

        def fetch_predictions(self):
            return []

        def fetch_outcomes(self):
            return results

        def fetch_predictions_by_ids(self, ids):
            return [{"id": p["id"], "symbol": p["symbol"], "probability": p["probability"]} for p in picks if p["id"] in ids]

        def fetch_predictions_before(self, cutoff):
            return [p for p in picks if p["predicted_at"] <= cutoff]

    monkeypatch.setattr(monitor, "verify_drift_guard", lambda: {"ok": True, "n": 0})
    monkeypatch.setattr(repo, "EmergingWinnerRepo", Ledger)
    return monitor.run_monitor(TODAY)


def test_early_doublers_and_repeats_cannot_earn_a_place(monkeypatch):
    doublers = [{**pick(f"new-{i}", 60, f"N{i}"), "probability": 1} for i in range(4)]
    repeats = [{**pick(f"old-{i}", 700 - i, "SAME"), "probability": 0} for i in range(20)]
    results = [result(p["id"], p["symbol"], True) for p in doublers] + [result(p["id"], "SAME", False) for p in repeats]
    # Counted as they arrive, these 24 look like a model that finds every winner.
    assert "candidate" in monitor.model_health(doublers + repeats, results)["verdict"]
    report = report_for(monkeypatch, doublers + repeats, results)
    assert report["matured"] == 1
    assert "live" not in report
    assert report["coverage"]["not_separate"] == 23


def test_separate_picks_with_every_result_can_still_earn_it(monkeypatch):
    picks = [{**pick(f"p{i}", 400, f"S{i}"), "probability": int(i < 4)} for i in range(20)]
    results = [result(p["id"], p["symbol"], i < 4) for i, p in enumerate(picks)]
    report = report_for(monkeypatch, picks, results)
    assert report["matured"] == 20
    assert "candidate" in report["verdict"]


def test_a_finished_pick_with_no_result_is_counted_and_blocks_it(monkeypatch):
    picks = [{**pick(f"p{i}", 400, f"S{i}"), "probability": int(i < 4)} for i in range(21)]
    results = [result(p["id"], p["symbol"], i < 4) for i, p in enumerate(picks[:20])]
    report = report_for(monkeypatch, picks, results)
    assert report["coverage"]["no_result"] == 1
    assert "candidate" not in report["verdict"]
