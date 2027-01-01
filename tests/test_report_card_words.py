"""The report card on the Model page is the one the worker writes: a hand edit to either is caught here."""
import json

from workers.emerging_winner.backtest import EVIDENCE_GRADES, MODEL_EVIDENCE


def test_the_page_shows_the_grades_and_reasons_the_worker_holds():
    with open(MODEL_EVIDENCE, encoding="utf-8") as f:
        assert json.load(f)["grades"] == EVIDENCE_GRADES
