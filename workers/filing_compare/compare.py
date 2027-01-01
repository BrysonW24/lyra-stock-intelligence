"""Two reports of one company, compared section by section: what was added, taken out or changed, as data.

Pure functions, no network, no model, no opinion. Nothing here says whether a change is good, bad or important.

What it will not do:
  * compare two forms that are not the same kind, two companies, or reports in the wrong order;
  * call a section new or gone because its heading was not found: it says the heading was not found;
  * compare a section that stops at another heading in the other report: it may hold the next section's words too;
  * give a changed figure when the words around it changed too: it counts the passage in `figures_not_matched`;
  * give a figure a period or a unit the sentence does not state: both are None then.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Any

from workers.filing_compare.sections import TITLES, Key, Section, sections
from workers.filing_summaries.guard import fold

SAME_PASSAGE = 0.6  # at least this alike, word by word, to be one passage changed and not one out and one in
MOST_PAIRS = 2_500
MOVED_WORDS = 8  # a shorter passage ("None.") found in two parts is not one that moved

_DAY = r"(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2},\s+(?:19|20)\d\d"
_COUNT = r"(?:one|two|three|six|nine|twelve|thirteen|twenty-six|thirty-nine|fifty-two|fifty-three|\d{1,2})"
_PERIOD = re.compile(
    rf"(?:{_COUNT}[\s-]+(?:months?|weeks?)\s+ended\s+)?{_DAY}"
    r"|(?:first|second|third|fourth)\s+(?:fiscal\s+)?quarters?\s+of\s+(?:fiscal\s+)?(?:year\s+)?(?:19|20)\d\d"
    r"|fiscal\s+(?:year\s+)?(?:19|20)\d\d"
    r"|(?<![\d,.$])(?:19|20)\d\d(?![\d,.]*\d|%)",
    re.IGNORECASE,
)
_FIGURE = re.compile(
    r"(?P<currency>US\$|\$|\u20ac|\u00a3)?\s?(?P<number>\d[\d,]*(?:\.\d+)?)"
    r"(?:\s?(?P<unit>billion|million|thousand|percentage points?|basis points?|percent|%))?",
    re.IGNORECASE,
)
_REFERENCE = re.compile(r"(?:\b(?:notes?|items?|pages?|sections?|rules?|parts?|forms?|exhibits?|topics?|asc|asu)\s*|[-\w])$", re.IGNORECASE)
_PIECE = re.compile(r"\s+|\w+(?:[.,'\u2019-]\w+)*|[^\w\s]")
_SENTENCE = re.compile(r"(?<=[.!?])\s+(?=[A-Z\"\u201c])")


@dataclass(frozen=True)
class Report:
    cik: int
    form: str
    accession: str
    period: str  # the last day of the period reported on
    filed: str
    url: str
    html: str
    amendments: tuple["Report", ...] = ()  # corrected versions filed later, oldest first; one often holds only some parts

    def as_source(self) -> dict[str, Any]:
        return {"accession": self.accession, "form": self.form, "period": self.period, "filed": self.filed, "url": self.url}


def _parts(report: Report) -> tuple[dict[Key, tuple[Section, Report]], set[Key], list[dict[str, Any]]]:
    """Each section with the document it is taken from: a corrected version's own sections, and the rest from the first."""
    found, unclear = sections(report.html, report.form)
    placed = {key: (section, report) for key, section in found.items()}
    corrected = []
    for amendment in report.amendments:
        theirs, doubtful = sections(amendment.html, report.form)
        held = {key: (section, amendment) for key, section in theirs.items() if section.paragraphs}
        for section, _ in held.values():
            section.ends = None  # it often holds one part only, so what comes next says nothing
        placed.update(held)
        unclear = (unclear - held.keys()) | doubtful
        corrected.append({**amendment.as_source(), "parts": [list(key) for key in TITLES[report.form] if key in held]})
    return placed, unclear, corrected


def words_in(text: str) -> int:
    return sum(piece[0].isalnum() for piece in _PIECE.findall(text))


def marked(before: str, after: str) -> tuple[list[list[Any]], list[list[Any]]]:
    """Both versions of a passage as [text, differs] runs: the words taken out of one and the words new in the other."""
    sides = [_PIECE.findall(text) for text in (before, after)]
    at = [[i for i, piece in enumerate(side) if not piece.isspace()] for side in sides]
    keys = [[fold(side[i]) for i in where] for side, where in zip(sides, at)]
    differs: list[set[int]] = [set(), set()]
    for tag, i, i2, j, j2 in SequenceMatcher(None, *keys, autojunk=False).get_opcodes():
        if tag != "equal":
            differs[0].update(at[0][i:i2])
            differs[1].update(at[1][j:j2])
    out: tuple[list[list[Any]], list[list[Any]]] = ([], [])
    for side, places, runs in zip(sides, differs, out):
        for i, piece in enumerate(side):
            mark = i in places or (piece.isspace() and i - 1 in places and i + 1 in places)
            if runs and runs[-1][1] == mark:
                runs[-1][0] += piece
            else:
                runs.append([piece, mark])
    return out


def _word_counts(old: Section, new: Section, changes: list[dict[str, Any]]) -> dict[str, int]:
    """The words in each version of a part, and how many of them are only in that version."""
    removed = added = 0
    for change in changes:
        if change["kind"] == "changed":
            was, now = marked(change["before"], change["after"])
            removed += sum(words_in(text) for text, mark in was if mark)
            added += sum(words_in(text) for text, mark in now if mark)
        else:
            removed += words_in(change["before"] or "")
            added += words_in(change["after"] or "")
    return {"before": sum(map(words_in, old.paragraphs)), "after": sum(map(words_in, new.paragraphs)), "removed": removed, "added": added}


def _moved_between(listed: list[dict[str, Any]]) -> None:
    """A passage taken out of one part and new in another is said to have moved, on both."""
    gone: dict[str, tuple[dict[str, Any], dict[str, Any]]] = {}
    for section in listed:
        for change in section["changes"]:
            if change["kind"] == "removed" and words_in(change["before"]) >= MOVED_WORDS:
                gone.setdefault(fold(change["before"]), (section, change))
    for section in listed:
        for change in section["changes"]:
            source = gone.pop(fold(change["after"]), None) if change["kind"] == "added" and fold(change["after"]) in gone else None
            if source and source[0] is not section:
                change["moved_from"] = [source[0]["part"], source[0]["item"]]
                source[1]["moved_to"] = [section["part"], section["item"]]


def _figures(sentence: str) -> tuple[str, list[dict[str, str | None]]]:
    """The sentence with its periods and figures taken out, and the figures."""
    periods = {fold(match[0]) for match in _PERIOD.finditer(sentence)}
    period = _PERIOD.search(sentence)[0] if len(periods) == 1 else None  # type: ignore[index]
    text = _PERIOD.sub("<period>", sentence)
    found: list[dict[str, str | None]] = []

    def take(match: re.Match[str]) -> str:
        if not match["currency"] and not match["unit"] and _REFERENCE.search(text[: match.start("number")]):
            return match[0]
        found.append({
            "value": match["number"].replace(",", ""),
            "currency": match["currency"],
            "unit": match["unit"].lower() if match["unit"] else None,
            "period": period,
        })
        return "<figure>" if not match[0].startswith(" ") else " <figure>"

    return fold(_FIGURE.sub(take, text)), found


def changed_figures(before: str, after: str) -> tuple[list[dict[str, Any]], int]:
    """Figures that differ between two versions of a passage, and how many sentences with figures could not be matched."""
    old, new = ([_figures(sentence) for sentence in _SENTENCE.split(text)] for text in (before, after))
    changes: list[dict[str, Any]] = []
    unmatched = 0
    for tag, i, i2, j, j2 in SequenceMatcher(None, [text for text, _ in old], [text for text, _ in new], autojunk=False).get_opcodes():
        if tag != "equal":
            unmatched += max(sum(bool(found) for _, found in old[i:i2]), sum(bool(found) for _, found in new[j:j2]))
            continue
        for (_, was), (_, now) in zip(old[i:i2], new[j:j2]):
            for one, other in zip(was, now):
                if any(one[key] != other[key] for key in ("value", "currency", "unit")):
                    changes.append({"before": one, "after": other})
    return changes, unmatched


def _alike(a: str, b: str) -> float:
    matcher = SequenceMatcher(None, a.split(), b.split(), autojunk=False)
    return matcher.ratio() if matcher.quick_ratio() >= SAME_PASSAGE else 0.0


def _pairs(old: list[str], new: list[str]) -> list[tuple[str | None, str | None]]:
    """The passages of one changed stretch, each matched to the most alike one after the last match."""
    if len(old) * len(new) > MOST_PAIRS:
        return [(text, None) for text in old] + [(None, text) for text in new]
    out: list[tuple[str | None, str | None]] = []
    start = 0
    for text in old:
        scores = [(_alike(fold(text), fold(other)), -at) for at, other in enumerate(new[start:], start)]
        best, at = max(scores, default=(0.0, 0))
        if best < SAME_PASSAGE:
            out.append((text, None))
            continue
        out += [(None, other) for other in new[start:-at]]
        out.append((text, new[-at]))
        start = -at + 1
    return out + [(None, other) for other in new[start:]]


def compare_passages(before: list[str], after: list[str]) -> tuple[list[dict[str, Any]], int]:
    """The changes in order, and how many passages only moved."""
    folded = [fold(text) for text in before], [fold(text) for text in after]
    raw: list[tuple[str | None, str | None]] = []
    for tag, i, i2, j, j2 in SequenceMatcher(None, *folded, autojunk=False).get_opcodes():
        # The same words with the paragraphs cut in other places, as a page break can do, are not a change.
        if tag != "equal" and fold(" ".join(before[i:i2])) != fold(" ".join(after[j:j2])):
            raw += _pairs(before[i:i2], after[j:j2])
    gone = [fold(old) for old, new in raw if old is not None and new is None]
    moved = 0
    skip: list[str] = []
    for old, new in raw:
        if old is None and new is not None and fold(new) in gone:
            gone.remove(fold(new))
            skip.append(fold(new))
            moved += 1
    leave_out = {"old": list(skip), "new": list(skip)}
    changes: list[dict[str, Any]] = []
    for old, new in raw:
        if old is not None and new is not None:
            if fold(old) == fold(new):
                continue
            figures, unmatched = changed_figures(old, new)
            changes.append({"kind": "changed", "before": old, "after": new, "figures": figures, "figures_not_matched": unmatched})
            continue
        side, text = ("old", old) if old is not None else ("new", new)
        if fold(text or "") in leave_out[side]:
            leave_out[side].remove(fold(text or ""))
            continue
        changes.append({"kind": "removed" if side == "old" else "added", "before": old, "after": new, "figures": [], "figures_not_matched": 0})
    return changes, moved


def _section(key: Key, title: str, was: tuple[Section, Report] | None, now: tuple[Section, Report] | None, unclear: bool) -> dict[str, Any]:
    (old, before), (new, after) = was or (None, None), now or (None, None)
    out: dict[str, Any] = {
        "part": key[0],
        "item": key[1],
        "title": title,
        # The section's own place in each document, or None when the document does not mark one.
        "before_url": f"{before.url}#{old.anchor}" if old and before and old.anchor else None,
        "after_url": f"{after.url}#{new.anchor}" if new and after and new.anchor else None,
        # The document each version is taken from: a corrected report where that holds the part.
        "before_report": {"filed": before.filed, "url": before.url} if before else None,
        "after_report": {"filed": after.filed, "url": after.url} if after else None,
        "tables_left_out": {"before": old.tables_left_out if old else None, "after": new.tables_left_out if new else None},
        "changes": [],
        "moved": 0,
        "words": None,
    }
    if unclear:
        return {**out, "state": "unclear"}
    if old is None or new is None or not old.paragraphs or not new.paragraphs:
        missing = [name for name, side in (("before", old), ("after", new)) if side is None or not side.paragraphs]
        return {**out, "state": "not_found", "not_found_in": missing}
    if old.ends and new.ends and old.ends != new.ends:
        return {**out, "state": "ends_differ"}
    changes, moved = compare_passages(old.paragraphs, new.paragraphs)
    return {**out, "state": "changed" if changes else "same", "changes": changes, "moved": moved, "words": _word_counts(old, new, changes)}


def compare_reports(before: Report, after: Report) -> dict[str, Any]:
    """The comparison, or `withheld` with the reason. A withheld one carries no sections."""
    out: dict[str, Any] = {"before": before.as_source(), "after": after.as_source(), "state": "withheld", "reason": None, "sections": []}
    if before.cik != after.cik:
        return {**out, "reason": "two_companies"}
    if before.accession == after.accession:
        return {**out, "reason": "same_filing"}
    if before.form != after.form or after.form not in TITLES:
        return {**out, "reason": "forms_not_comparable"}
    if not before.period < after.period:
        return {**out, "reason": "not_in_order"}
    (old, old_unclear, old_corrected), (new, new_unclear, new_corrected) = _parts(before), _parts(after)
    out = {**out, "before": {**before.as_source(), "corrected": old_corrected}, "after": {**after.as_source(), "corrected": new_corrected}}
    listed = [
        _section(key, title, old.get(key), new.get(key), key in old_unclear or key in new_unclear)
        for key, title in TITLES[after.form].items()
    ]
    if not any(section["state"] in ("changed", "same") for section in listed):
        return {**out, "reason": "sections_not_found"}
    _moved_between(listed)
    return {**out, "state": "compared", "sections": listed}
