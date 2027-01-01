"""A company's report, split into its numbered sections. Pure functions, no network, no model.

A section is given only when its heading is found once in the body of the report. When a heading is missing,
or found twice, the section is left out or marked unclear: a wrong split would compare the wrong passages.

Figures in tables are not read. A table of figures is taken out and counted, so whoever shows a comparison
can say so. The financial statements are tables, so their section is not one of those compared.

Page numbers, running headers and running footers are taken out, and a sentence they cut in two is put together again.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from html.parser import HTMLParser

# (part, item) for a quarterly report, whose item numbers start again in Part II; (None, item) for an annual one.
Key = tuple[str | None, str]

TITLES: dict[str, dict[Key, str]] = {
    "10-Q": {
        ("I", "2"): "Management's discussion",
        ("I", "3"): "Market risk",
        ("I", "4"): "Controls",
        ("II", "1"): "Legal proceedings",
        ("II", "1A"): "Risk factors",
    },
    "10-K": {
        (None, "1"): "Business",
        (None, "1A"): "Risk factors",
        (None, "3"): "Legal proceedings",
        (None, "7"): "Management's discussion",
        (None, "7A"): "Market risk",
        (None, "9A"): "Controls",
    },
}

_BREAKS = frozenset("p div br li ul ol h1 h2 h3 h4 h5 h6 hr section article table tr center title".split())
_VOID = frozenset("br hr img input meta link area base col embed source track wbr".split())
_UNSEEN = frozenset(("script", "style", "ix:header"))
_HIDDEN = re.compile(r"display\s*:\s*none", re.IGNORECASE)
_SPACE = re.compile(r"\s+")
_DASH = "\u2013\u2014-"
_CELL_FIGURE = re.compile(r"^[\s$\u20ac\u00a3(]*\d[\d,.]*[\s)%]*$")
_PART = re.compile(rf"^part\s+(iv|i{{1,3}})\b[\s.,:{_DASH}]*(.*)$", re.IGNORECASE)
_ITEM = re.compile(rf"^(?:part\s+(iv|i{{1,3}})\b[\s.,:{_DASH}]*)?item\s*(\d{{1,2}}[a-c]?)\b[\s.:{_DASH}]*(.*)$", re.IGNORECASE)
_PAGE_FURNITURE = re.compile(r"^(?:page\s*)?\d{1,3}$|^page\s*\d{1,3}\s*of\s*\d{1,3}$|^([-\u2013\u2014])\s*\d{1,3}\s*\1$|^table of contents$", re.IGNORECASE)
_LONGEST_HEADING = 200
_LONGEST_FOOTER = 160
_PAGES = 3  # a running line is one that comes back on at least this many pages
_CLOSED = tuple(".!?:;)\"'\u201d\u2019")
_END: Key = (None, "end")


@dataclass(frozen=True)
class Line:
    text: str
    anchor: str | None = None


@dataclass
class Section:
    key: Key
    title: str
    anchor: str | None
    paragraphs: list[str] = field(default_factory=list)
    tables_left_out: int = 0
    ends: Key | None = None  # the heading it stops at, or _END. None when that says nothing, as in a corrected report


_TABLE = object()  # stands where a table of figures was


class _Reader(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out: list[Line | object] = []
        self.text: list[str] = []
        self.anchor: str | None = None  # an id met since the last words
        self.line_anchor: str | None = None
        self.skipping: list[str] = []
        self.tables = 0
        self.cells: list[str] = []
        self.rows: list[tuple[list[str], str | None]] = []

    def _words(self) -> str:
        words = _SPACE.sub(" ", "".join(self.text)).strip()
        self.text = []
        return words

    def _break(self) -> None:
        if self.tables:
            self.text.append(" ")
            return
        words = self._words()
        if words:
            self.out.append(Line(words, self.line_anchor))
            self.line_anchor = None

    def _cell(self) -> None:
        words = self._words()
        if words:
            self.cells.append(words)

    def _row(self) -> None:
        self._cell()
        if self.cells:
            self.rows.append((self.cells, self.line_anchor))
            self.cells, self.line_anchor = [], None

    def _table(self) -> None:
        self._row()
        if any(sum(bool(_CELL_FIGURE.match(cell)) for cell in cells) >= 2 for cells, _ in self.rows):
            self.out.append(_TABLE)
        else:  # used for layout: a heading, a bullet, a contents list
            self.out += [Line(" ".join(cells), anchor) for cells, anchor in self.rows]
        self.rows = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        given = dict(attrs)
        if self.skipping:
            if tag == self.skipping[0]:
                self.skipping.append(tag)
            return
        if tag not in _VOID and (tag in _UNSEEN or _HIDDEN.search(given.get("style") or "")):
            self._break()
            self.skipping.append(tag)
            return
        if tag in _BREAKS:
            self._break()
        if tag == "table":
            self.tables += 1
        elif tag == "tr" and self.tables:
            self._row()
        elif tag in ("td", "th") and self.tables:
            self._cell()
        name = given.get("id") or (given.get("name") if tag == "a" else None)
        if name:
            self.anchor = name

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.handle_starttag(tag, attrs)
        if tag not in _VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag: str) -> None:
        if self.skipping:
            if tag == self.skipping[0]:
                self.skipping.pop()
            return
        if tag == "table" and self.tables:
            self.tables -= 1
            if not self.tables:
                self._table()
        elif tag == "tr" and self.tables:
            self._row()
        elif tag in _BREAKS:
            self._break()

    def handle_data(self, data: str) -> None:
        if self.skipping:
            return
        if data.strip() and self.anchor:
            self.line_anchor = self.line_anchor or self.anchor
            self.anchor = None
        self.text.append(data)

    def finish(self) -> list[Line | object]:
        self.close()
        if self.tables:
            self.tables = 0
            self._table()
        self._break()
        return self.out


def _heading(text: str) -> tuple[str | None, str] | None:
    """(part or None, item) when the line is an item's heading, not a sentence that mentions one."""
    match = _ITEM.match(text) if len(text) <= _LONGEST_HEADING else None
    if not match or (match[3] and not match[3][0].isupper()):
        return None
    return (match[1].upper() if match[1] else None), match[2].upper()


def _is_heading(text: str) -> bool:
    return _heading(text) is not None or bool(_PART.match(text) and len(text) < 60)


def _running(lines: list[Line | object]) -> set[int]:
    """Where the page numbers and the lines that come back on every page are: "Name | 2025 Form 10-K | 12"."""
    alike: dict[str, list[tuple[int, list[int]]]] = {}
    for at, line in enumerate(lines):
        if isinstance(line, Line) and len(line.text) <= _LONGEST_FOOTER and not _is_heading(line.text) and re.search(r"\d", line.text):
            alike.setdefault(re.sub(r"\d+", "#", line.text.lower()), []).append((at, [int(number) for number in re.findall(r"\d+", line.text)]))
    pages = {at for at, line in enumerate(lines) if isinstance(line, Line) and _PAGE_FURNITURE.match(line.text)}
    for shape, found in alike.items():
        # The page number is the first or last thing in the line, and only goes up. Two such lines together are a list.
        ends = [i for i, there in ((0, shape.startswith("#")), (-1, shape.endswith("#"))) if there]
        apart = all(after[0] - before[0] > 1 for before, after in zip(found, found[1:]))
        if len(found) >= _PAGES and apart and any(all(before[1][i] < after[1][i] for before, after in zip(found, found[1:])) for i in ends):
            pages |= {at for at, _ in found}
    # A name with no number of its own, beside the page number. The first or last may stand alone, where no page ends.
    beside: dict[str, set[int]] = {}
    for page in pages:
        for at in (page - 1, page + 1):
            line = lines[at] if 0 <= at < len(lines) else None
            if at not in pages and isinstance(line, Line) and len(line.text) <= _LONGEST_FOOTER and not _is_heading(line.text):
                beside.setdefault(line.text.lower(), set()).add(at)
    everywhere: dict[str, set[int]] = {text: set() for text in beside}
    for at, line in enumerate(lines):
        if isinstance(line, Line) and line.text.lower() in everywhere:
            everywhere[line.text.lower()].add(at)
    return pages.union(*(all_of for text, all_of in everywhere.items() if len(all_of) >= _PAGES and len(all_of - beside[text]) <= 1))


def _cut_in_two(first: str, second: str) -> bool:
    if first.endswith(_CLOSED) or _is_heading(first) or _is_heading(second):
        return False
    return second[0].islower() or len(first.split()) >= 12  # a short line with no stop is a title


def _without_pages(lines: list[Line | object]) -> list[Line | object]:
    pages = _running(lines)
    out: list[Line | object] = []
    broken = False
    for at, line in enumerate(lines):
        if at in pages:
            broken = True
            continue
        last = out[-1] if out else None
        if broken and isinstance(last, Line) and isinstance(line, Line) and _cut_in_two(last.text, line.text):
            out[-1] = Line(f"{last.text} {line.text}", last.anchor)
        else:
            out.append(line)
        broken = False
    return out


def sections(html: str, form: str) -> tuple[dict[Key, Section], set[Key]]:
    """The report's sections that can be compared, and those whose heading was found more than once."""
    titles = TITLES.get(form)
    if titles is None:
        return {}, set()
    reader = _Reader()
    reader.feed(html)
    lines = _without_pages(reader.finish())

    heads: list[tuple[int, Key]] = []
    part: str | None = None
    for at, line in enumerate(lines):
        if not isinstance(line, Line):
            continue
        named = _PART.match(line.text)
        if named and len(line.text) <= _LONGEST_HEADING and (not named[2] or named[2][0].isupper()):
            part = named[1].upper()
        head = _heading(line.text)
        if head is None:
            continue
        key: Key = (head[0] or part, head[1]) if form == "10-Q" else (None, head[1])
        # The same heading again, with no other between: a page's running header.
        if not heads or heads[-1][1] != key:
            heads.append((at, key))
    if not heads:
        return {}, set()
    # The contents list names every item first, so the body starts where its first heading comes round again.
    again = next((i for i, (_, key) in enumerate(heads) if i and key == heads[0][1]), 0)
    body = heads[again:]

    times: dict[Key, int] = {}
    for _, key in body:
        times[key] = times.get(key, 0) + 1
    found: dict[Key, Section] = {}
    for i, (at, key) in enumerate(body):
        if key not in titles or times[key] > 1:
            continue
        first = lines[at]
        section = Section(key, titles[key], first.anchor if isinstance(first, Line) else None, ends=body[i + 1][1] if i + 1 < len(body) else _END)
        for line in lines[at + 1 : body[i + 1][0] if i + 1 < len(body) else len(lines)]:
            if not isinstance(line, Line):
                section.tables_left_out += 1
            elif not _is_heading(line.text):
                section.paragraphs.append(line.text)
        found[key] = section
    return found, {key for key, count in times.items() if count > 1 and key in titles}
