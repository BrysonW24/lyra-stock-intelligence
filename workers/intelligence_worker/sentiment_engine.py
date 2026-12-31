"""
Which way a story leans, from fixed lists of words. No model.

Returns ('positive'|'negative'|'mixed'|'neutral'|'unknown', score in -1..1).

The lists hold words that say something went well or badly. A word that only names a topic ("earnings", "guidance",
"FDA", "compliance", "competition") is on neither: naming a subject says nothing about how it went. Words match whole, so
"mission" holds no "miss". A sentence that asks, or says something may happen, reports nothing yet, and a denied word
("not cutting its outlook") does not count.
"""

from __future__ import annotations

import re

_FIGURES = r"(?:shares?|stock|profits?|revenues?|sales|earnings|income|orders?|order book|bookings|margins?|deliveries|deposits|subscriptions|occupancy|property values|cash flow|volumes)"
_PLANS = r"(?:guidance|outlook|forecasts?|targets?|dividends?|estimates?)"
_FEW = r"(?:[\w'&%$.,-]+ ){0,3}"

# Each entry is one sign, however many of its words are found.
_GOOD = (
    r"beats?|beating|tops|topped|exceeds?|exceeded|surpass(?:es|ed)?|(?:better|stronger)[- ]than[- ]expected",
    r"outperform(?:s|ed)?",
    r"upgrade[sd]?",
    r"strong(?:er|est)?|strength|robust",
    r"accelerat(?:es?|ed|ing|ion)",
    r"positive|upbeat|bullish|optimistic",
    r"momentum",
    r"raised to",
    rf"(?:rais(?:es?|ed|ing)|lift(?:s|ed)?|boost(?:s|ed)?|hik(?:es?|ed)|increas(?:es?|ed)) {_FEW}(?:{_PLANS}|buyback|sales|revenues?|profits?|income)",
    r"record[- ](?:\w+ )?(?:high|revenues?|sales|profits?|earnings|orders|quarter|year|backlog|bookings|results|deliveries|subscriptions|demand)",
    rf"(?:hits?|sets?|breaks?|broke) {_FEW}record(?! (?:date|low|loss))|all-time high|(?:largest|highest|strongest|best) ever",
    rf"{_FIGURES} {_FEW}(?:rises?|rose|gain(?:s|ed)?|climb(?:s|ed)?|jump(?:s|ed)?|surg(?:es?|ed)|soar(?:s|ed)?|rall(?:y|ies|ied)|doubl(?:es?|ed)|tripl(?:es?|ed)|grows?|grew|swells?|recover(?:s|ed)?|rebound(?:s|ed)?)",
    r"margins? (?:widen|expand)(?:s|ed)?|shares up|buyback|investment grade|gain(?:s|ed)? market share",
    rf"doubl(?:es?|ed) {_FEW}(?:backlog|orders|sales|profits?|revenues?)",
    r"(?:hits?|meets?|met) (?:\w+ )?(?:goals?|endpoints?)",
    r"surg(?:es?|ed) past",
    r"(?:above|ahead of) (?:\w+ )?(?:expectations|estimates|forecasts?)",
    rf"(?:adds?|added|gains?|gained) {_FEW}(?:users|customers|members|subscribers)",
    r"partnership",
    rf"(?:lands?|landed|signs?|signed|clinch(?:es|ed)?|strikes?|struck) {_FEW}(?:deal|contract|order|agreement)",
    r"wins?|awarded|secur(?:es|ed)",
    rf"(?:receives?|received|gets?|gains?|gained|granted) {_FEW}approval|approves|(?:approved|cleared) (?:by|for)",
    r"improv(?:es?|ed|ing|ement)",
    r"breakthrough",
    r"(?:returns?|returned|swings?|swung) to (?:a )?profit|turns? profitable",
    rf"(?:cuts?|reduc(?:es?|ed)|trim(?:s|med)?|(?:pays?|paid) (?:off|down)) {_FEW}(?:debts?|costs)",
    r"reopen(?:s|ed)?|rehir(?:es?|ed)",
    r"(?:lawsuit|suit|case|charges) (?:(?:is|was|were) )?(?:thrown out|dismissed|dropped)|patent (?:is |was )?upheld",
    r"narrow(?:s|ed|er|ing) (?:\w+ ){0,2}loss(?:es)?|loss(?:es)? narrow(?:s|ed)?",
)

_BAD = (
    r"miss(?:es|ed)?|(?:worse|weaker)[- ]than[- ]expected",
    r"downgrade[sd]?",
    r"underperform(?:s|ed)?",
    r"weak(?:er|est|ness|ens?|ened)?|sluggish",
    r"declin(?:es?|ed|ing)(?! to\b)",
    rf"{_FIGURES} {_FEW}(?:falls?|fell|drop(?:s|ped)?|slid(?:es?)?|sinks?|sank|shrinks?|shrank)",
    r"plung(?:es?|ed|ing)|tumbl(?:es?|ed|ing)|slump(?:s|ed|ing)?|(?:dry|dries|dried) up",
    r"(?:wider|widening|deeper|net|steep|heavy|bigger|larger) loss(?:es)?|loss(?:es)? (?:widen|deepen|grow|mount)(?:s|ed)?|(?:swings?|swung) to (?:\w+ )?loss|write-?downs?",
    rf"(?:cut(?:s|ting)?|lower(?:s|ed|ing)?|reduc(?:es?|ed|ing)|slash(?:es|ed)?|trim(?:s|med)?|suspend(?:s|ed)?) {_FEW}(?:{_PLANS}|jobs|staff|workforce|output|production)",
    r"layoffs?|lays? off|laid off|job cuts",
    r"lawsuit(?! (?:(?:is|was) )?(?:thrown out|dismissed|dropped))|sued|class action|(?:rules|ruled) against",
    r"investigation|investigated|probe into|subpoena(?:ed|s)?|arrested|indicted|bribery",
    r"breach(?:es|ed)?|hacked|outages?",
    r"recall(?:s|ed)?",
    r"warn(?:s|ed|ing)?",
    r"headwinds?|pressured|struggl(?:es?|ed|ing)",
    r"slowdown|slow(?:s|ed|ing)|stall(?:s|ed)?",
    r"disappoint(?:s|ed|ing)?|negative|bearish|concerns?",
    r"delay(?:s|ed)?|halt(?:s|ed)?",
    r"bankruptcy|(?<!by )defaults?|defaulted|fraud|fined|fines|deficit",
    r"rejects?|rejected|refus(?:es?|ed) to|loses|lost|beaten (?:by|to)",
    r"fail(?:s|ed|ure)?(?! to\b)",
    rf"clos(?:es?|ed|ing) {_FEW}(?:stores|plants?|branches|factories|factory|mines?)|shut(?:s|ting)? down",
    rf"(?:drops?|dropped|scrap(?:s|ped)|cancel(?:s|led|ed)|abandon(?:s|ed)) {_FEW}(?:program|programme|project|trial)|cancell?ations",
    r"(?:chemical|gas|oil) (?:leak|spill)|collaps(?:es?|ed)|contaminat(?:ed|ion)|explosion|injur(?:es|ed)|destroy(?:s|ed)",
    r"walk(?:s|ed)? out|walkouts?|strike (?:threatens|threat|action|looms)",
    r"auditor (?:quits|resigns|resigned)",
    r"stripped of|revoked|bans?|banned|pulled from",
    r"wip(?:es?|ed) out",
)

# Said to be holding as it was: a reading of its own, neither side.
_STEADY = (
    r"unchanged|little changed|stay(?:s|ed)? the same|flat",
    r"stable|steady",
    r"maintain(?:s|ed)?|reaffirm(?:s|ed)?|reiterat(?:es?|ed)",
    r"in line with",
    rf"(?:keeps?|kept|leaves|left) {_FEW}(?:{_PLANS})",
    r"range-bound",
)

# One phrase that says both.
_BOTH = r"mixed (?:\w+ )?(?:results?|quarter|picture|signals|reaction|outlook)"

# "may" only in small letters: May is a month.
_UNSURE = re.compile(r"\b(?:may|(?i:might|could|would|whether|considers?|considering|weighs?|expected to|rumou?rs?|rumou?red|reportedly))\b|\?")
# A headline that turns on one of these says two things. With only one of them read, the reading would be half of it.
_TURN = re.compile(r"\b(?:but|though|although|yet|while|even as)\b", re.IGNORECASE)
_DENIED = re.compile(r"(?:\b(?:not|no|never|without|den(?:y|ies|ied)|rules? out|ruled out|fail(?:s|ed)? to)|n't) (?:[\w'-]+ ){0,2}$", re.IGNORECASE)
_SENTENCE = re.compile(r"(?:[^.!?]|[.](?=\S))+[.!?]*")


def _compiled(signs: tuple[str, ...]) -> tuple[re.Pattern[str], ...]:
    return tuple(re.compile(rf"(?<![\w-])(?:{sign})(?![\w-])", re.IGNORECASE) for sign in signs)


GOOD, BAD, STEADY, BOTH = _compiled(_GOOD), _compiled(_BAD), _compiled(_STEADY), _compiled((_BOTH,))


def _found(signs: tuple[re.Pattern[str], ...], sentence: str) -> set[int]:
    """Which signs a sentence holds, leaving out any that is denied just before it."""
    return {place for place, sign in enumerate(signs) if any(not _DENIED.search(sentence[: hit.start()]) for hit in sign.finditer(sentence))}


def score_sentiment(text: str) -> tuple[str, float]:
    """
    Which way the text leans, and by how much.

    - 'positive': score > 0.2
    - 'negative': score < -0.2
    - 'mixed': good and bad signs in the first sentence, which is the headline, or about as many of each in all
    - 'neutral': the text says things are holding as they were
    - 'unknown': no sign was found, or a headline that turns ("but", "while") had only one of its sides read
    Empty text has no story to read and stays 'neutral'; every real story has a headline, so none gets that answer.
    """
    if not text:
        return "neutral", 0.0

    good: set[int] = set()
    bad: set[int] = set()
    steady: set[int] = set()
    both = turns = False
    for place, sentence in enumerate(_SENTENCE.findall(text.replace("\u2019", "'"))):
        if _UNSURE.search(sentence):
            continue
        ups, downs, says_both = _found(GOOD, sentence), _found(BAD, sentence), bool(_found(BOTH, sentence))
        turns = turns or (place == 0 and bool(_TURN.search(sentence)))
        both = both or says_both or (place == 0 and bool(ups) and bool(downs))
        good |= ups
        bad |= downs
        steady |= _found(STEADY, sentence)

    total = len(good) + len(bad) + len(steady)
    score = (len(good) - len(bad)) / total if total else 0.0
    if both:
        return "mixed", score
    if total == 0 or (turns and bool(good) != bool(bad)):
        return "unknown", 0.0
    if score > 0.2:
        return "positive", score
    if score < -0.2:
        return "negative", score
    return ("mixed" if good and bad else "neutral"), score
