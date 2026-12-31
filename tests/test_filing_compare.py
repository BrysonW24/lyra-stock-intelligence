"""Two reports compared section by section. Every company, passage and figure here is made up."""
import pytest

from workers.filing_compare.compare import Report, changed_figures, compare_passages, compare_reports
from workers.filing_compare.sections import sections

CONTENTS = """<table><tr><td>Part I</td></tr>
<tr><td><a href="#d">Item 2.</a></td><td>Management's Discussion</td><td>9</td></tr>
<tr><td>Item 3.</td><td>Market Risk</td><td>20</td></tr><tr><td>Item 4.</td><td>Controls</td><td>21</td></tr>
<tr><td>Part II</td></tr><tr><td>Item 1.</td><td>Legal Proceedings</td><td>22</td></tr>
<tr><td>Item 1A.</td><td>Risk Factors</td><td>23</td></tr><tr><td>Item 6.</td><td>Exhibits</td><td>30</td></tr></table>"""


def quarter(talk, risks="<p>We rely on one supplier.</p>", legal="<p>None.</p>", contents=CONTENTS):
    return f"""<html><head><title>10-Q</title></head><body><ix:header><p>Item 4. Hidden</p></ix:header>
<div style="display:none"><p>Item 3. Hidden</p></div>{contents}<p>PART I. FINANCIAL INFORMATION</p>
<div id="d"></div><p><b>Item 2.</b> Management's Discussion and Analysis</p>{talk}
<p>Item 3. Quantitative and Qualitative Disclosures About Market Risk</p><p>Rates moved little.</p>
<p>Item 4. Controls and Procedures</p><p>Our controls were effective.</p>
<p>PART II. OTHER INFORMATION</p><p>Item 1. Legal Proceedings</p>{legal}
<p>Item 1A. Risk Factors</p>{risks}<p>Item 6. Exhibits</p><p>31.1</p></body></html>"""


def report(html, period="2026-09-30", accession="0000000077-26-000002", form="10-Q", cik=77):
    return Report(cik, form, accession, period, period, f"https://www.sec.gov/{accession}.htm", html)


def both(old, new, **after):
    return compare_reports(report(old, "2026-06-30", "0000000077-26-000001"), report(new, **after))


def section(result, title):
    return next(entry for entry in result["sections"] if entry["title"] == title)


def test_each_section_is_read_from_the_body_not_the_contents_or_hidden_text():
    found, unclear = sections(quarter("<p>Sales rose.</p><p>12</p><p>Table of Contents</p>"), "10-Q")
    assert not unclear
    assert {key: part.paragraphs for key, part in found.items()} == {
        ("I", "2"): ["Sales rose."], ("I", "3"): ["Rates moved little."], ("I", "4"): ["Our controls were effective."],
        ("II", "1"): ["None."], ("II", "1A"): ["We rely on one supplier."],
    }
    assert found[("I", "2")].anchor == "d" and found[("I", "3")].anchor is None


def test_a_changed_figure_keeps_its_own_period_currency_and_unit():
    result = both(
        quarter("<p>Sales were $1.2 billion for the three months ended June 30, 2026.</p>"),
        quarter("<p>Sales were $1.5 billion for the three months ended September 30, 2026.</p>"),
    )
    talk = section(result, "Management's discussion")
    assert result["state"] == "compared" and talk["state"] == "changed"
    assert talk["after_url"].endswith("#d") and section(result, "Market risk")["after_url"] is None
    [change] = talk["changes"]
    assert change["before"].startswith("Sales were $1.2 billion") and change["after"].startswith("Sales were $1.5 billion")
    assert change["figures"] == [{
        "before": {"value": "1.2", "currency": "$", "unit": "billion", "period": "three months ended June 30, 2026"},
        "after": {"value": "1.5", "currency": "$", "unit": "billion", "period": "three months ended September 30, 2026"},
    }]
    assert section(result, "Controls")["state"] == "same"


def test_a_figure_whose_words_changed_too_is_counted_and_not_given():
    figures, unmatched = changed_figures("Margin rose to 41% on higher prices.", "Margin fell to 38% on higher prices.")
    assert (figures, unmatched) == ([], 1)


def test_a_period_or_unit_the_sentence_does_not_state_is_none():
    figures, _ = changed_figures("We had 1,250 people in 2025 and 2026.", "We had 1,300 people in 2025 and 2026.")
    assert figures == [{"before": {"value": "1250", "currency": None, "unit": None, "period": None}, "after": {"value": "1300", "currency": None, "unit": None, "period": None}}]


def test_a_note_or_form_number_is_not_a_figure():
    assert changed_figures("See Note 5 and Form 10-K.", "See Note 6 and Form 10-K.")[0] == []


def test_passages_added_taken_out_and_moved():
    changes, moved = compare_passages(
        ["We sell chips to many buyers.", "A flood closed one plant in May.", "Tariffs may raise our costs."],
        ["Tariffs may raise our costs.", "We sell chips to many buyers.", "One buyer is a tenth of our sales now."],
    )
    assert moved == 1
    assert sorted((change["kind"], change["before"], change["after"]) for change in changes) == [
        ("added", None, "One buyer is a tenth of our sales now."), ("removed", "A flood closed one plant in May.", None),
    ]


def test_a_table_of_figures_is_left_out_and_said_so():
    table = "<table><tr><td>Sales</td><td>10</td><td>12</td></tr></table>"
    talk = section(both(quarter(f"<p>Sales rose.</p>{table}"), quarter("<p>Sales rose.</p>")), "Management's discussion")
    assert talk["state"] == "same" and talk["tables_left_out"] == {"before": 1, "after": 0}


TALE = "We make chips in one plant and we sell them to a small number of large buyers who may stop at any time."


def paged(*pages, footer="Made Up Co | {year} Form 10-Q | {page}", year=2026, header=""):
    return "".join(f"{header}{page}<p>{footer.format(year=year, page=number)}</p>" for number, page in enumerate(pages, 5))


def test_a_sentence_cut_by_a_page_break_is_one_passage():
    half = TALE.index("and we sell")
    old = paged(f"<p>{TALE[:half]}</p>", f"<p>{TALE[half:]}</p>", "<p>Sales rose.</p>", footer="{page}")
    new = paged(f"<p>{TALE}</p>", "<p>Sales rose.</p>", footer="{page}")
    assert section(both(quarter(old), quarter(new)), "Management's discussion")["state"] == "same"


def test_the_same_words_in_other_paragraphs_are_not_a_change():
    assert compare_passages(["Sales rose. Costs fell.", "Cash grew."], ["Sales rose.", "Costs fell.", "Cash grew."]) == ([], 0)


@pytest.mark.parametrize("header", ["", "<p>MADE UP CO</p>"])
def test_a_running_footer_and_header_are_not_passages(header):
    old = paged("<p>Sales rose.</p>", "<p>Costs fell.</p>", "<p>Cash grew.</p>", year=2025, header=header)
    new = paged("<p>Sales rose.</p><p>Costs fell.</p>", "<p>Cash grew.</p>", "<p>We hired.</p>", "<p>We moved.</p>", header=header)
    talk = section(both(quarter(old), quarter(new)), "Management's discussion")
    assert [(change["kind"], change["after"]) for change in talk["changes"]] == [("added", "We hired."), ("added", "We moved.")]


@pytest.mark.parametrize("number", ["12", "Page 12", "Page 12 of 140", "- 12 -", "\u2013 12 \u2013", "\u201412\u2014"])
def test_a_page_number_is_not_a_passage_however_it_is_written(number):
    found, _ = sections(quarter(f"<p>Sales rose.</p><p>{number}</p><p>Costs fell.</p>"), "10-Q")
    assert found[("I", "2")].paragraphs == ["Sales rose.", "Costs fell."]


@pytest.mark.parametrize("line", ["Page 12 of the lease", "12 of 140", "- 12", "- 12 stores -"])
def test_a_line_that_is_not_only_a_page_number_is_kept(line):
    found, _ = sections(quarter(f"<p>Sales rose.</p><p>{line}</p><p>Costs fell.</p>"), "10-Q")
    assert line in found[("I", "2")].paragraphs


def test_lines_that_only_look_alike_are_kept():
    years = "<p>Sales in 2023</p><p>Sales in 2024</p><p>Sales in 2025</p>"
    found, _ = sections(quarter(years), "10-Q")
    assert found[("I", "2")].paragraphs == ["Sales in 2023", "Sales in 2024", "Sales in 2025"]


def test_a_short_title_before_a_page_break_is_not_joined_to_what_follows():
    found, _ = sections(quarter("<p>Competition</p><p>12</p><p>We have many rivals.</p>"), "10-Q")
    assert found[("I", "2")].paragraphs == ["Competition", "We have many rivals."]


def test_a_part_that_runs_on_into_an_unmatched_one_is_not_compared():
    missing = quarter("<p>Sales rose.</p>").replace("<p>Item 1A. Risk Factors</p>", "")
    legal = section(both(quarter("<p>Sales rose.</p>"), missing), "Legal proceedings")
    assert (legal["state"], legal["changes"]) == ("ends_differ", [])


def test_a_heading_that_is_missing_or_there_twice_is_never_called_a_change():
    missing = quarter("<p>Sales rose.</p>").replace("<p>Item 1A. Risk Factors</p>", "")
    result = section(both(quarter("<p>Sales rose.</p>"), missing), "Risk factors")
    assert (result["state"], result["not_found_in"], result["changes"]) == ("not_found", ["after"], [])
    twice = quarter("<p>Sales rose.</p>", risks="<p>One.</p><p>Item 6. Exhibits</p><p>x</p><p>Item 1A. Risk Factors</p><p>Two.</p>")
    result = section(both(quarter("<p>Sales rose.</p>"), twice), "Risk factors")
    assert (result["state"], result["changes"]) == ("unclear", [])


@pytest.mark.parametrize(
    ("changed", "reason"),
    [
        ({"cik": 78}, "two_companies"), ({"accession": "0000000077-26-000001"}, "same_filing"), ({"form": "10-K"}, "forms_not_comparable"),
        ({"period": "2026-06-30"}, "not_in_order"), ({"period": "2026-03-31"}, "not_in_order"),
    ],
)
def test_reports_that_do_not_go_together_are_withheld(changed, reason):
    result = both(quarter("<p>Sales rose.</p>"), quarter("<p>Sales fell.</p>"), **changed)
    assert (result["state"], result["reason"], result["sections"]) == ("withheld", reason, [])


def test_a_document_with_no_sections_is_withheld_and_not_called_unchanged():
    result = both(quarter("<p>Sales rose.</p>"), "<html><body><p>Access denied</p></body></html>")
    assert (result["state"], result["reason"], result["sections"]) == ("withheld", "sections_not_found", [])


def test_an_annual_report_has_one_run_of_items():
    html = "<p>PART I</p><p>Item 1. Business</p><p>We make chips.</p><p>Item 1A. Risk Factors</p><p>Item 7 of this report says more.</p><p>PART II</p><p>Item 7. Management's Discussion</p><p>Sales rose.</p><p>Item 8. Financial Statements</p>"
    found, _ = sections(html, "10-K")
    assert [part.title for part in found.values()] == ["Business", "Risk factors", "Management's discussion"]
