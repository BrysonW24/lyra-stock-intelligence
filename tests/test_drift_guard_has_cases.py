"""The nightly drift check must not pass when it had nothing to check."""
import json
import math

import pytest

from workers.emerging_winner.monitor import _ARTIFACT_PATH, needs_attention, verify_drift_guard


def saved(tmp_path, change):
    with open(_ARTIFACT_PATH) as fh:
        artifact = json.load(fh)
    change(artifact)
    path = tmp_path / "model.json"
    path.write_text(json.dumps(artifact))
    return str(path)


def test_the_saved_model_has_cases_and_matches_them():
    guard = verify_drift_guard()
    assert guard["ok"] and guard["n"] > 0


@pytest.mark.parametrize("change", [
    lambda a: a.update(fixtures=[]),
    lambda a: a.update(fixtures=None),
    lambda a: a.pop("fixtures"),
    lambda a: a["fixtures"][-1].update(probability=math.nan),
], ids=["empty", "null", "missing", "not a number"])
def test_nothing_proved_is_a_failure_and_turns_the_job_red(tmp_path, change):
    guard = verify_drift_guard(saved(tmp_path, change))
    assert not guard["ok"]
    assert guard["reason"] and guard["max_error"] is None
    assert needs_attention({"drift_guard": guard, "reading": "too early"})


def test_one_changed_answer_is_still_caught(tmp_path):
    guard = verify_drift_guard(saved(tmp_path, lambda a: a["fixtures"][0].update(probability=a["fixtures"][0]["probability"] + 0.01)))
    assert not guard["ok"] and guard["max_error"] == pytest.approx(0.01, abs=1e-4)
