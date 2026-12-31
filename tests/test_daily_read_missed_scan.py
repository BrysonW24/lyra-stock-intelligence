"""The daily read never calls an older score "the previous session's close", nor says what changed since it."""
from __future__ import annotations

import re

import pytest

from tests.test_daily_read import PRIOR, _ny, _settings, _universe
from workers.stock_scanner import daily_read as dr
from workers.stock_scanner.read_meaning import count_problems

FRIDAY = "2026-10-02"  # the read is about Tue 6 Oct, so Mon 5 Oct was missed


def _facts(*missed: str, before: str = FRIDAY, daily: bool = False, leave_out: str = "") -> dr.SessionFacts:
    """The usual made-up names, where the ones in `missed` were last scanned at `before`'s close."""
    rows = [row for row in _universe() if row["symbol"] != leave_out]
    for row in rows:
        if row["symbol"] in missed:
            for signal in row["stock_signals"]:
                if signal["candle_time"] == _ny(PRIOR, 15).isoformat():
                    signal["candle_time"] = _ny(before, 15).isoformat()
    facts = dr.build_facts(rows, _settings(), daily=daily)
    assert facts is not None
    return facts


EVERY = ("NVDA", "AMD", "SNOW", "GAPPY")


def test_a_session_nobody_was_scanned_in_leaves_out_what_changed() -> None:
    facts = _facts(*EVERY)
    assert not facts.compared
    assert facts.newly_strong == facts.lost_strong == facts.newly_watch == facts.score_risers == facts.score_fallers == []
    sheet, shown = dr.build_sheet(facts).text, "\n".join(dr.figure_sections(facts))
    for words in ("previous session's close:", "Became strong", "Dropped out", "No setup changed status", "Biggest score"):
        assert words not in sheet
    assert not re.search(r", from \d", sheet)  # a name's old score, as in "NVDA (score 82, from 50)"
    for words in ("Previous close:", "New strong", "Left strong", "Firming", "Fading", "No status changes"):
        assert words not in shown
    # What the session itself showed is still said: how many are strong now, the prices, and a setup that failed in it.
    assert "2 strong setups" in sheet and "2 strong" in shown
    assert [t.symbol for t in facts.invalidated] == ["AMD"]
    assert facts.up == 2 and facts.down == 1


# Two strong setups at the close, and none that failed in the session.
NONE_FAILED = ("NVDA", "SNOW", "GAPPY")


def _none_failed(*missed: str) -> dr.SessionFacts:
    facts = _facts(*missed, leave_out="AMD")
    assert facts.status_counts == {"strong_setup": 2} and facts.invalidated == []
    return facts


@pytest.mark.parametrize("sentence", [
    "There were no strong setups at the previous close.",
    "At the previous close there were no strong setups.",
    "There were 2 strong setups at the previous close.",
    "2 names became strong setups.",
    "Two strong setups newly formed.",
    "There were no new strong setups.",
    "No strong setups dropped out.",
    "2 strong setups dropped out.",
    "No setups changed status over the session.",
    "Strong setups rose to 2 from 1.",
    "Strong setups fell to 2.",
    "No names became strong setups.",
    "No names became strong.",
    "No new names joined the strong setups.",
    "No new names on the watchlist.",
    "No stocks moved onto the watchlist.",
    "None of the strong setups dropped out.",
    "No names changed status.",
    "Strong setups held at 2.",
    "Strong setups held steady at two.",
    "Strong setups were unchanged.",
    "2 strong setups, up from 0.",
    "Two strong setups, up from zero.",
    "There are 2 strong setups now, unchanged from the previous close.",
    "2 strong setups, the same as before.",
])
def test_the_written_read_cannot_say_what_was_not_scanned(sentence: str) -> None:
    assert count_problems(sentence, dr.build_meaning(_none_failed(*NONE_FAILED)))


@pytest.mark.parametrize("sentence", [
    "There are now 2 strong setups.",
    "2 strong setups at the close.",
    "Two names are strong setups.",
    "Strong setups stood at 2.",
    "The 2 strong setups held up well as prices fell.",
    "2 strong setups, NVDA up from its low.",
    "No names on your watchlist became strong setups.",
    "No names were invalidated.",
    "No names rose more than 5%.",
])
def test_the_written_read_may_still_say_how_setups_stand(sentence: str) -> None:
    assert count_problems(sentence, dr.build_meaning(_none_failed(*NONE_FAILED))) == []


def test_a_few_names_scanned_among_many_missed_are_not_listed_as_what_changed() -> None:
    usual = _facts()
    assert [t.symbol for t in usual.newly_strong] == ["NVDA"] and usual.score_risers
    facts = _facts("AMD", "SNOW", "GAPPY")  # NVDA alone was scanned the session before
    assert not facts.compared
    assert facts.newly_strong == facts.lost_strong == facts.newly_watch == facts.score_risers == facts.score_fallers == []
    assert "Became strong" not in dr.build_sheet(facts).text and "New strong" not in "\n".join(dr.figure_sections(facts))
    assert count_problems("1 name became a strong setup.", dr.build_meaning(facts))


def test_a_setup_that_failed_in_the_session_may_still_be_counted() -> None:
    assert count_problems("1 strong setup was invalidated.", dr.build_meaning(_facts(*EVERY))) == []


def test_a_session_that_was_scanned_is_checked_as_before() -> None:
    meaning = dr.build_meaning(_none_failed())
    assert meaning.compared
    for sentence in ("1 name became a strong setup.", "There was 1 strong setup at the previous close.", "Strong setups rose to 2 from 1.", "No strong setups dropped out.", "2 strong setups, up from 1.", "No names left the strong setups."):
        assert count_problems(sentence, meaning) == []
    for sentence in ("2 names became strong setups.", "There were 2 strong setups at the previous close."):
        assert count_problems(sentence, meaning) == ["2 strong"]


def test_one_name_that_was_missed_is_left_out_and_the_rest_are_compared() -> None:
    facts = _facts("NVDA")
    assert facts.compared
    assert facts.newly_strong == []  # NVDA is strong, and whether that is new is not known
    assert [t.symbol for t in facts.lost_strong] == ["AMD"]
    assert "Setups at the previous session's close: 2 strong" in dr.build_sheet(facts).text


def test_nothing_missed_reads_as_it_did() -> None:
    facts = _facts()
    assert facts.compared and [t.symbol for t in facts.newly_strong] == ["NVDA"]
    assert "Previous close: 2 strong" in "\n".join(dr.figure_sections(facts))


def test_a_weekend_and_a_holiday_are_not_a_missed_session() -> None:
    def signal(stamp: str, score: float) -> dict:
        return {"candle_time": stamp, "signal_score": score, "signal_status": "strong_setup" if score >= 75 else "no_signal", "volume_ratio": 1.0}

    # Thu 2 Jul to Mon 6 Jul 2026: the market was shut on Fri 3 Jul.
    row = {"symbol": "NVDA", "category": "semiconductor", "stock_candles": [], "stock_signals": [signal(_ny("2026-07-06", 15).isoformat(), 80), signal(_ny("2026-07-02", 15).isoformat(), 50)]}
    facts = dr.build_facts([row], _settings())
    assert facts is not None and facts.compared
    assert [(t.symbol, t.previous_score) for t in facts.newly_strong] == [("NVDA", 50)]


def test_the_apps_own_daily_rows_are_counted_as_the_updates_page_counts_them() -> None:
    assert _facts(*EVERY, daily=True).prior_strong == _facts(daily=True).prior_strong == 2


def _by_rules(before: str | None, now: str | None, *names: str, daily: bool = False) -> dr.SessionFacts:
    """The usual made-up names with no day missed, where `names` were scored by `before` at the previous close."""
    rows = _universe()
    for row in rows:
        for signal in row["stock_signals"]:
            old = row["symbol"] in names and signal["candle_time"] == _ny(PRIOR, 15).isoformat()
            signal["signal_type"] = before if old else now
    facts = dr.build_facts(rows, _settings(), daily=daily)
    assert facts is not None
    return facts


@pytest.mark.parametrize("daily", [False, True])
def test_a_score_from_other_rules_is_not_what_changed(daily: bool) -> None:
    facts = _by_rules("rules_one", "rules_two", *EVERY, daily=daily)
    assert not facts.compared
    assert facts.newly_strong == facts.lost_strong == facts.newly_watch == facts.score_risers == facts.score_fallers == []
    assert not re.search(r", from \d", dr.build_sheet(facts).text)
    assert facts.up == 2 and facts.down == 1  # the prices still compare


def test_one_name_from_other_rules_leaves_only_that_name_out() -> None:
    facts = _by_rules("rules_one", "rules_two", "NVDA")
    assert facts.compared
    told = facts.newly_strong + facts.lost_strong + facts.newly_watch + facts.score_risers + facts.score_fallers
    assert "NVDA" not in [item.symbol for item in told]


@pytest.mark.parametrize("before, now", [("rules", "rules"), (None, "rules"), ("rules", None), (None, None)])
def test_the_same_rules_or_rules_not_kept_still_compare(before: str | None, now: str | None) -> None:
    usual, facts = _facts(), _by_rules(before, now, *EVERY)
    assert facts.compared and usual.score_risers
    assert (facts.score_risers, facts.score_fallers, facts.newly_strong) == (usual.score_risers, usual.score_fallers, usual.newly_strong)


def test_the_read_asks_for_the_rules_of_each_score() -> None:
    for select in (dr._SIGNAL_SELECT_LEAN, dr._SIGNAL_SELECT_FULL):
        assert "signal_type" in select.split(",")
