"""The nightly comparison: which report is set against which, what is kept, and corrected reports. Everything here is made up."""
import json
import urllib.error
from datetime import datetime, timezone

import pytest

from workers.filing_compare import nightly
from workers.filing_compare.compare import Report, compare_reports, marked, words_in
from workers.filing_compare.fifty import Refused

NOW = datetime(2026, 12, 18, 12, tzinfo=timezone.utc)
A = "0000000077-26-00000"
ITEMS = (("1", "Business"), ("1A", "Risk Factors"), ("3", "Legal Proceedings"), ("7", "Discussion"), ("7A", "Market Risk"), ("9A", "Controls"))
LONG = "Our lease on the northern warehouse ends in the spring of next year."


def annual(leave_out=(), **parts):
    names = [(item, title) for item, title in ITEMS if item not in leave_out]
    contents = "".join(f"<p>Item {item}. {title}</p>" for item, title in names)
    return contents + "".join(f"<p>Item {item}. {title}</p>{parts.get('i' + item, '<p>Nothing of note.</p>')}" for item, title in names) + "<p>Item 15. Exhibits</p>"


def filing(number, form, filed, period):
    return {"accession": A + str(number), "form": form, "filed": filed, "period": period, "accepted_at": "", "document": f"d{number}.htm", "items": ""}


THIS = filing(1, "10-K", "2026-11-20", "2026-09-30")
LAST = filing(2, "10-K", "2025-11-21", "2025-09-30")


class Table:
    def __init__(self, rows):
        self.rows = rows

    def table(self, _):
        return self

    select = gte = limit = lambda self, *_: self

    def upsert(self, row, on_conflict):
        assert on_conflict == "accession"
        json.dumps(row)
        self.rows[:] = [each for each in self.rows if each["accession"] != row["accession"]] + [row]
        return self

    def execute(self):
        return type("Answer", (), {"data": [dict(row) for row in self.rows]})()


def sec(rows, documents, broken=()):
    asked = []

    def get(url):
        asked.append(url)
        if url.endswith("company_tickers.json"):
            return json.dumps({"0": {"ticker": "TEST", "cik_str": 77}}).encode()
        if "/submissions/" in url:
            columns = {"accessionNumber": "accession", "form": "form", "filingDate": "filed", "reportDate": "period", "acceptanceDateTime": "accepted_at", "primaryDocument": "document", "items": "items"}
            return json.dumps({"cik": "77", "tickers": ["TEST"], "filings": {"files": [], "recent": {name: [row[key] for row in rows] for name, key in columns.items()}}}).encode()
        name = url.rsplit("/", 1)[-1]
        if name in broken:
            raise urllib.error.HTTPError(url, broken[name], "no", {}, None)
        return documents[name].encode()

    get.asked = asked
    return get


def run(rows, documents, stored=None, broken=()):
    table = Table(stored if stored is not None else [])
    get = sec(rows, documents, dict(broken))
    counts = nightly.run(table, get=get, now=NOW, symbols=["TEST"])
    return counts, {row["accession"]: row for row in table.rows}, get.asked


def part(row, item):
    return next(section for section in row["sections"] if section["item"] == item)


def test_a_quarter_is_set_against_the_same_quarter_a_year_earlier():
    this = filing(1, "10-Q", "2026-11-05", "2026-09-30")
    before = filing(2, "10-Q", "2026-08-05", "2026-06-30")
    earlier = filing(3, "10-Q", "2025-11-05", "2025-09-30")
    assert nightly.year_before([this, before, earlier], this) == ("found", earlier)
    assert nightly.year_before([this, before], this) == ("none", None)
    assert nightly.year_before([this, earlier, {**earlier, "accession": A + "4"}], this) == ("unknown", None)
    assert nightly.year_before([this, {**earlier, "period": ""}], this) == ("unknown", None)
    # Only its correction is listed: something was filed for that quarter, so it is not "none".
    assert nightly.year_before([this, {**earlier, "form": "10-Q/A"}], this) == ("unknown", None)


def test_the_words_that_differ_are_marked_and_counted():
    before, after = marked("We buy from one supplier.", "We buy from two suppliers, both far away.")
    assert "".join(text for text, _ in before) == "We buy from one supplier."
    assert [text for text, differs in before if differs] == ["one supplier"]
    assert [text for text, differs in after if differs] == ["two suppliers, both far away"]
    assert words_in("Sales were $1.2 billion, up 4%.") == 6


def test_a_new_report_is_compared_once_and_kept():
    documents = {"d1.htm": annual(i1A="<p>We buy from two suppliers.</p>"), "d2.htm": annual(i1A="<p>We buy from one supplier.</p>")}
    counts, rows, _ = run([THIS, LAST], documents)
    row = rows[A + "1"]
    assert counts["compared"] == 1 and list(rows) == [A + "1"]
    assert row["state"] == "compared" and row["earlier"]["accession"] == A + "2" and row["corrected"] == []
    risks = part(row, "1A")
    assert risks["state"] == "changed" and risks["changes_total"] == 1 and risks["words"] == {"before": 5, "after": 5, "removed": 2, "added": 2}
    assert risks["changes"] == [{"kind": "changed", "before": [["We buy from ", False], ["one supplier", True], [".", False]], "after": [["We buy from ", False], ["two suppliers", True], [".", False]]}]
    assert part(row, "3")["state"] == "same"
    counts, _, asked = run([THIS, LAST], documents, stored=[row])
    assert counts["waiting"] == 0 and not any(url.endswith(".htm") for url in asked)


def test_a_part_with_no_heading_is_never_new_or_taken_out():
    _, rows, _ = run([THIS, LAST], {"d1.htm": annual(), "d2.htm": annual(leave_out=("9A",))})
    controls = part(rows[A + "1"], "9A")
    assert controls["state"] == "not_found" and controls["not_found_in"] == ["before"] and controls["changes"] == [] and controls["words"] is None


def test_a_passage_that_went_to_another_part_is_said_to_have_moved():
    same = "<p>Nothing of note.</p>"
    _, rows, _ = run([THIS, LAST], {"d1.htm": annual(i1=f"{same}<p>{LONG}</p>"), "d2.htm": annual(i3=f"{same}<p>{LONG}</p>")})
    assert part(rows[A + "1"], "1")["changes"][0]["moved_from"] == [None, "3"]
    assert part(rows[A + "1"], "3")["changes"][0]["moved_to"] == [None, "1"]


def test_a_corrected_report_is_used_for_the_parts_it_holds_and_compared_again():
    documents = {
        "d1.htm": annual(i1A="<p>We buy from two suppliers.</p>"), "d2.htm": annual(i1A="<p>We buy from one supplier.</p>"),
        "d3.htm": "<p>Item 1A. Risk Factors</p><p>We buy from three suppliers.</p><p>Item 15. Exhibits</p>",
    }
    _, first, _ = run([THIS, LAST], documents)
    correction = filing(3, "10-K/A", "2026-12-10", "2026-09-30")
    counts, rows, _ = run([correction, THIS, LAST], documents, stored=list(first.values()))
    row = rows[A + "1"]
    assert counts["compared"] == 1 and row["corrected_by"] == [A + "3"]
    assert [(entry["filed"], entry["parts"]) for entry in row["corrected"]] == [("2026-12-10", [[None, "1A"]])]
    assert part(row, "1A")["changes"][0]["after"][1] == ["three suppliers", True]
    assert part(row, "1A")["after_report"]["filed"] == "2026-12-10" and part(row, "3")["after_report"]["filed"] == "2026-11-20"


def test_one_that_does_not_load_is_said_and_tried_again():
    documents = {"d1.htm": annual(), "d2.htm": annual()}
    _, rows, _ = run([THIS, LAST], documents, broken={"d2.htm": 500})
    assert (rows[A + "1"]["state"], rows[A + "1"]["reason"], rows[A + "1"]["sections"]) == ("not_loaded", "before", [])
    _, rows, _ = run([THIS, LAST], documents, stored=list(rows.values()))
    assert rows[A + "1"]["state"] == "compared"


def test_no_earlier_report_is_kept_as_that_and_reads_no_document():
    _, rows, asked = run([THIS], {})
    assert rows[A + "1"]["state"] == "no_earlier" and rows[A + "1"]["earlier"] is None and not any(url.endswith(".htm") for url in asked)


def test_a_refusal_ends_the_run():
    with pytest.raises(Refused):
        run([THIS, LAST], {"d1.htm": annual()}, broken={"d2.htm": 403})


def test_a_list_that_contradicts_itself_about_a_report_is_left_alone():
    counts, rows, _ = run([THIS, LAST, {**LAST, "filed": "2025-11-30"}], {})
    assert counts["disputed"] == 1 and rows == {}


def test_a_long_passage_is_cut_with_its_first_difference_still_in_it():
    _, runs = nightly.shortened(None, [["a" * 5_000, False], ["new words", True], ["b" * 5_000, False]])
    assert runs[0] == ["..." + "a" * nightly.LEAD_IN, False] and runs[1] == ["new words", True] and runs[-1] == ["...", False]
    assert sum(len(text) for text, _ in runs) <= nightly.MOST_LETTERS + 6


@pytest.mark.parametrize("only_added", [True, False])
def test_both_versions_of_a_long_passage_are_cut_at_the_same_place(only_added):
    start, end = " ".join(f"word{n}" for n in range(600)), " ".join(f"later{n}" for n in range(600))
    sides = [f"{start} {end}.", f"{start} brand new {end}."]
    before, after = nightly.shortened(*marked(*(sides if only_added else sides[::-1])))
    assert before[0][0][:150] == after[0][0][:150] and before[0][0].startswith("...word")
    assert [text for text, differs in (after if only_added else before) if differs] == ["brand new"]


def test_a_correction_to_last_years_report_is_compared_again():
    documents = {"d1.htm": annual(i1A="<p>We buy from two suppliers.</p>"), "d2.htm": annual(i1A="<p>We buy from one supplier.</p>"), "d3.htm": "<p>Item 1A. Risk Factors</p><p>We buy from two suppliers.</p><p>Item 15. Exhibits</p>"}
    _, first, _ = run([THIS, LAST], documents)
    counts, rows, _ = run([filing(3, "10-K/A", "2026-12-10", "2025-09-30"), THIS, LAST], documents, stored=list(first.values()))
    assert counts["compared"] == 1 and rows[A + "1"]["corrected_by"] == [A + "3"] and part(rows[A + "1"], "1A")["state"] == "same"


def test_a_pair_that_cannot_be_decided_takes_no_place():
    counts, rows, _ = run([THIS, LAST, filing(4, "10-K", "2025-11-22", "2025-09-28")], {})
    assert (counts["earlier_unknown"], counts["waiting"], counts["chosen"]) == (1, 0, 0) and rows == {}


def test_a_pair_that_fails_is_kept_as_withheld_and_tried_after_the_others(monkeypatch):
    documents = {"d1.htm": annual(), "d2.htm": annual()}

    def fail(*_):
        raise RuntimeError("made up")

    with monkeypatch.context() as broken:
        broken.setattr(nightly, "compare_reports", fail)
        counts, rows, _ = run([THIS, LAST], documents)
    assert counts["error"] == 1 and (rows[A + "1"]["state"], rows[A + "1"]["reason"], rows[A + "1"]["sections"]) == ("withheld", "error", [])
    _, rows, _ = run([THIS, LAST], documents, stored=list(rows.values()))
    assert rows[A + "1"]["state"] == "compared"


def test_an_unchanged_pair_says_the_same():
    report = lambda number, period: Report(77, "10-K", A + str(number), period, period, "https://www.sec.gov/x.htm", annual())  # noqa: E731
    assert {section["state"] for section in compare_reports(report(2, "2025-09-30"), report(1, "2026-09-30"))["sections"]} == {"same"}
