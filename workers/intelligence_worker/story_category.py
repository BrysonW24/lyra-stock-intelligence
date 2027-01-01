"""
What a story is about, from its headline: the one word shown beside it in the app.

Words match whole, so "retail" is not AI and "steps" is not EPS. A word with an everyday meaning too needs the words round
it: an upgrade is an analyst's only when a rating or an analyst is named. A headline that fits nothing is "News", which the
app shows as Unclassified.

The relevance score keeps its own older copy of this rule (relevance_engine.py). That score decides which stories are
counted for a company, so changing it would set new counts against old ones.
"""

from __future__ import annotations

import re

_ANALYST = r"\b(?:analysts?|brokers?|shares|stock|price target)\b|\bto (?:strong )?(?:buy|sell|hold|neutral|outperform|underperform|overweight|underweight|equal[- ]weight|market perform)\b"
# A lender's view of a company's debt is not an analyst's view of its shares.
_CREDIT = r"\bcredit rating\b|\bdebt rating\b|\bto junk\b|\binvestment grade\b|\b(?:moody's|fitch)\b"
_AGENCY = r"\b(?:FDA|FTC|FCC|EPA|DOJ|DOE|EMA)\b"
# Somebody's job, not what an authority did.
_A_JOB = r"\bformer regulator\b|\b(?:head|director|vice president|chief) of (?:regulatory|compliance)\b|\bcompliance (?:officer|chief|head)\b"
_NOT_A_PRODUCT = r"(?:an? |its |the )?(?:\w+ )?(?:investigations?|probes?|inquiry|review|lawsuit|offering|ipo|bid|offer|takeover|buyback|coverage|search|strike|attack|appeal)\b"

# Tried in this order: the first that fits is the category. (category, what must be there, what must not)
_RULES: tuple[tuple[str, re.Pattern[str], re.Pattern[str] | None], ...] = tuple(
    (category, re.compile(wanted), re.compile(unless, re.IGNORECASE) if unless else None)
    for category, wanted, unless in (
        ("Analyst upgrade", rf"(?i)^(?=.*\bupgrade[sd]?\b)(?=.*(?:{_ANALYST}))|\braised to (?:buy|outperform|overweight)\b", _CREDIT),
        ("Analyst downgrade", rf"(?i)^(?=.*\bdowngrade[sd]?\b)(?=.*(?:{_ANALYST}))|\b(?:cut|lowered) to (?:sell|hold|neutral|underperform|underweight|equal[- ]weight)\b", _CREDIT),
        ("Guidance", r"(?i)\bguidance\b|\b(?:full[- ]year|annual|profit|revenue|sales|earnings|production) (?:outlook|forecasts?|targets?)\b|\b(?:raise|lift|cut|lower|slashe?|trim|reaffirm|maintain|keep)(?:s|ed|ing)? (?:its |the )?(?:outlook|forecasts?)\b|\bprofit warning\b", _AGENCY + r"|\b(?:beat|top|miss|surge)(?:s|es|ed)?\b"),
        ("Earnings", r"(?i)\b(?:earnings|revenues?|eps|q[1-4]|[1-4]q)\b|\b(?:quarterly|annual|(?:first|second|third|fourth)[- ]quarter) (?:results|sales|profits?|loss(?:es)?)\b|\b(?:profits?|sales) (?:falls?|fell|rises?|rose|jumps?|doubles?|tumbles?|climbs?)\b"
         r"|\b(?:beat|top|miss)(?:s|es|ed)? (?:\w+ )?(?:estimates?|forecasts?|expectations)\b|\breturn(?:s|ed)? to profit\b", None),
        ("M&A", r"(?i)\b(?:mergers?|takeovers?|buyout|acquires?|acquired|to acquire|acquisitions?)\b|\bm&a\b", r"\b(?:customer|user|talent|data) acquisition"),
        ("Litigation", r"(?i)\b(?:lawsuits?|sue[sd]?|suing|litigation|class action|settlements?|settles|judge|courts?|bribery)\b|(?<!space )\bprobes?\b", None),
        ("Regulatory", rf"{_AGENCY}|(?i:\b(?:antitrust|regulators?|regulatory|regulations?|compliance)\b|\bfined\b)", _A_JOB),
        ("Partnership", r"(?i)\b(?:partnerships?|partners with|partnering|collaborat(?:es?|ion|ing)|teams up with|joint venture)\b", None),
        ("Product launch", r"(?i)\b(?:launch(?:es|ed|ing)?|unveil(?:s|ed|ing)?|introduc(?:es|ed|ing)|rolls out)\b(?! " + _NOT_A_PRODUCT + ")", r"\b(?:rocket|satellite|missile) launch"),
        ("AI announcement", r"(?<![\w.])(?:AI|A\.I\.|LLMs?)(?!\w)|(?i:\b(?:artificial intelligence|machine learning|copilot|chatbots?)\b)", None),
        ("Macro", r"\bFed\b|(?i:\b(?:federal reserve|interest rates?|rate (?:cut|hike)s?|inflation|macro)\b)", None),
    )
)


def story_category(headline: str) -> str:
    """The category a headline fits first, or "News" when it fits none."""
    for category, wanted, unless in _RULES:
        if wanted.search(headline) and not (unless and unless.search(headline)):
            return category
    return "News"
