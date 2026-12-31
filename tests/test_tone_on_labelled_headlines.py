"""
The tone rules held to two sets of 100 made-up headlines. A labeller who had not seen the rules wrote each set and its tones.

Each row is [set, tone, headline]. The rules were widened after each set was read, so passing here shows a reading that has
not slipped, and is not a measure of how they do on news they have not met. On the second set, before it was read, they
got 76 of 100, and every miss was "unknown" (31 Dec 2026, worked through by hand).
"""

import json
from pathlib import Path

import pytest

from workers.intelligence_worker.sentiment_engine import score_sentiment

ROWS = json.loads((Path(__file__).parent / "fixtures" / "labelled-headlines.json").read_text())
SAID = {"good": "positive", "bad": "negative", "mixed": "mixed", "neutral": "neutral", "unknown": "unknown"}


@pytest.mark.parametrize("which", ["first", "second"])
def test_reads_at_least_nine_in_ten_as_the_labeller_did(which):
    rows = [(tone, headline) for name, tone, headline in ROWS if name == which]
    assert len(rows) == 100
    missed = [(tone, score_sentiment(headline)[0], headline) for tone, headline in rows if score_sentiment(headline)[0] != SAID[tone]]
    assert len(missed) <= 10, missed


def test_no_miss_on_these_two_sets_is_a_reading_the_story_does_not_support():
    """On these headlines, what it cannot read it calls unknown: never the other side, and never one side of a story that has two or none."""
    wrong = [(tone, score_sentiment(headline)[0], headline) for _, tone, headline in ROWS if score_sentiment(headline)[0] not in (SAID[tone], "unknown")]
    assert wrong == []


@pytest.mark.parametrize("topic", ["earnings", "revenue", "guidance", "first", "FDA", "compliance", "regulatory", "competition", "announces", "partner event"])
def test_a_topic_word_alone_is_not_a_tone(topic):
    assert score_sentiment(f"Aster Chips {topic} page")[0] == "unknown"


def test_words_match_whole_and_a_denied_word_does_not_count():
    assert score_sentiment("Aster Chips opens its mission control room")[0] == "unknown"
    assert score_sentiment("Aster Chips says it found no breach")[0] == "unknown"
    assert score_sentiment("Aster Chips did not miss a payment")[0] == "unknown"
    # May is a month. "may" is a maybe.
    assert score_sentiment("Aster Chips beat estimates in May")[0] == "positive"
    assert score_sentiment("Aster Chips may beat estimates")[0] == "unknown"


@pytest.mark.parametrize(
    "headline, said",
    [
        # A full stop in a short form is not the end of the headline.
        ("Aster Inc. beats estimates but warns of weak demand", "mixed"),
        ("Aster Corp. beats estimates but warns of weak demand", "mixed"),
        ("U.S. chipmaker Aster Co. beats estimates but warns of weak demand", "mixed"),
        # Words with another meaning.
        ("Aster makes its own model the default assistant", "unknown"),
        ("Aster prices $1 billion of senior secured notes", "unknown"),
        ("Aster secured a five-year supply contract", "positive"),
        ("US tariffs on chips raised to 50%", "unknown"),
        ("Aster sees an explosion in AI demand", "unknown"),
        ("Aster brings its Recall feature to more laptops", "unknown"),
        ("Aster recalls 80,000 vans", "negative"),
        ("Aster defaults on its bonds", "negative"),
        # A loss that shrinks is good.
        ("Aster net loss narrows", "positive"),
        ("Aster posts narrower net loss", "positive"),
        ("Aster reports net loss for the quarter", "negative"),
        # What was done to a target or a forecast, in either order, both ways.
        ("Aster price target raised to $110", "positive"),
        ("Aster price target cut to $90", "negative"),
        ("Aster rating lowered to hold", "negative"),
        ("Aster guidance reduced for the year", "negative"),
        ("Aster outlook lowered", "negative"),
        ("Aster forecast cut again", "negative"),
        ("Aster estimates trimmed at two brokers", "negative"),
        # A word that describes the costs was not done to the estimates.
        ("Aster beats estimates on reduced costs", "positive"),
        ("Aster misses estimates on increased costs", "negative"),
        ("Aster reports weight loss drug data", "unknown"),
    ],
)
def test_the_faults_a_reader_found(headline, said):
    assert score_sentiment(headline)[0] == said
    assert score_sentiment(headline, "The company is based in Ohio.")[0] == said


def test_the_whole_headline_is_read_as_one_when_it_comes_with_a_summary():
    assert score_sentiment("Aster beats estimates. Shares fall", "More at eleven.")[0] == "mixed"


def test_a_headline_with_only_one_of_its_two_sides_read_is_unknown():
    assert score_sentiment("Aster Chips profit rises but its chairman is unwell")[0] == "unknown"
