"""
What a story is about, held to 200 made-up headlines. A labeller who had not seen the rules gave each its category.

Each row is [category, a second that fits about as well or "", headline]. Before the labels were read, these rules agreed on
174 of 200 and gave 2 a category they should not have; the rule before them agreed on 112 and gave 50 (1 Jan 2027). The
writer of the rules had read the headlines, so this is not a measure of how they do on news they have not met.
"""

import json
from pathlib import Path

import pytest

from workers.intelligence_worker.news_provider import FinnhubNewsProvider
from workers.intelligence_worker.story_category import story_category

ROWS = json.loads((Path(__file__).parent / "fixtures" / "labelled-headline-categories.json").read_text())


def _fits(said: str, *labels: str) -> bool:
    return said in {"News" if label == "None" else label for label in labels if label}


def test_reads_at_least_seventeen_in_twenty_as_the_labeller_did():
    assert len(ROWS) == 200
    missed = [(story_category(headline), first, headline) for first, second, headline in ROWS if not _fits(story_category(headline), first, second)]
    assert len(missed) <= 30, missed


def test_no_miss_gives_a_story_a_category_it_does_not_have():
    """What it cannot place it leaves as News, which the app shows as Unclassified."""
    wrong = [(story_category(headline), first, headline) for first, second, headline in ROWS
             if story_category(headline) != "News" and not _fits(story_category(headline), first, second)]
    assert wrong == []


@pytest.mark.parametrize("headline", [
    "Retail chain opens a store", "Chairman said trains run again", "Aster steps up and keeps its reps", "Aster does well",
    "Bestseller list names Aster's founder", "Aster shows integrity", "FedEx adds vans", "Probed soil shows promise",
])
def test_a_word_inside_another_word_is_not_a_category(headline):
    assert story_category(headline) == "News"


@pytest.mark.parametrize("headline, said", [
    ("Aster announces a dividend", "News"),
    ("Aster launches investigation into a data leak", "News"),
    ("Insiders sell shares of Aster", "News"),
    ("Aster upgrades its network", "News"),
    ("Aster's artificial sweetener sells out", "News"),
    ("Aster names a head of regulatory affairs", "News"),
    ("Aster credit rating upgraded, shares rise", "News"),
    ("Analyst upgrades Aster to buy", "Analyst upgrade"),
    ("Aster downgraded to sell on weak prices", "Analyst downgrade"),
    ("Aster raises full-year guidance", "Guidance"),
    ("FDA issues guidance on labels", "Regulatory"),
    ("Aster Q3 revenue climbs", "Earnings"),
    ("Aster beats estimates", "Earnings"),
    ("Aster to acquire Birch for $2 billion", "M&A"),
    ("Aster settles a lawsuit", "Litigation"),
    ("Aster partners with Birch on batteries", "Partnership"),
    ("Aster unveils a laptop", "Product launch"),
    ("Aster builds an AI data center", "AI announcement"),
    ("Aster builds an AI-powered tractor", "AI announcement"),
    ("Fed holds interest rates", "Macro"),
])
def test_each_category_needs_what_it_says(headline, said):
    assert story_category(headline) == said


def test_the_news_reader_uses_it():
    article = {"headline": "Retail chain said it opens a store", "datetime": 1767225600, "source": "Example", "url": "https://example.org/a"}
    assert [item.category for item in FinnhubNewsProvider._items("AST", [article])] == ["News"]
