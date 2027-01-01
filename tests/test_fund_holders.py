"""The count over SEC's quarterly 13F files, on made-up files with the columns of SEC's form_13f_readme.pdf."""
import io
import zipfile
from datetime import date

import pytest

from workers.investor_filings import all_funds as af

SCANNED = {"TXN": "Texas Instruments", "ASML": "ASML Holding"}
TXN, TXI, ASML = "882508104", "882491103", "N07059210"
PAGE = """<a href="/files/old/data/form-13f-data-sets/01mar2026-31may2026_form13f.zip">x</a>
<a href="/files/new/data/form-13f-data-sets/01sep2026-30nov2026_form13f.zip">x</a>
<a href="/files/new/data/form-13f-data-sets/01jun2026-31aug2026_form13f.zip">x</a>"""


def archive(reports, lines):
    """reports: (accession, filed, type, cik, period, report type, amendment type). lines: (accession, name, cusip, shares, unit, putcall)."""
    def tsv(head, rows):
        return "\n".join("\t".join(map(str, r)) for r in [head, *rows]) + "\n"

    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("SUBMISSION.tsv", tsv(("ACCESSION_NUMBER", "FILING_DATE", "SUBMISSIONTYPE", "CIK", "PERIODOFREPORT"), [r[:5] for r in reports]))
        z.writestr("COVERPAGE.tsv", tsv(("ACCESSION_NUMBER", "REPORTTYPE", "AMENDMENTTYPE"), [(r[0], r[5], r[6]) for r in reports]))
        z.writestr("INFOTABLE.tsv", tsv(("ACCESSION_NUMBER", "NAMEOFISSUER", "CUSIP", "SSHPRNAMT", "SSHPRNAMTTYPE", "PUTCALL"), lines))
    return out.getvalue()


WHOLE = "13F HOLDINGS REPORT"


def report(accession, cik, period="30-SEP-2026", filed="10-NOV-2026", form="13F-HR", kind=WHOLE, amendment=""):
    return (accession, filed, form, cik, period, kind, amendment)


def test_the_two_newest_files_are_found_by_date_wherever_sec_put_them():
    assert af.newest_files(PAGE) == [
        ("https://www.sec.gov/files/new/data/form-13f-data-sets/01sep2026-30nov2026_form13f.zip", date(2026, 9, 30)),
        ("https://www.sec.gov/files/new/data/form-13f-data-sets/01jun2026-31aug2026_form13f.zip", date(2026, 6, 30))]
    with pytest.raises(RuntimeError):
        af.newest_files("<html></html>")


def test_only_a_manager_that_reported_the_quarter_whole_is_read():
    data = archive([
        report("a1", "0001"), report("b1", "2"), report("b2", "2", filed="20-NOV-2026", form="13F-HR/A", amendment="RESTATEMENT"),
        report("c1", "3"), report("c2", "3", filed="20-NOV-2026", form="13F-HR/A", amendment="NEW HOLDINGS"),
        report("d1", "4", kind="13F COMBINATION REPORT"), report("e1", "5", form="13F-NT", kind="13F NOTICE"), report("f1", "6", period="30-JUN-2026"),
    ], [])
    assert af.whole_reports([zipfile.ZipFile(io.BytesIO(data))], date(2026, 9, 30)) == {"a1": "1", "b2": "2"}


def test_each_manager_counts_once_and_one_missing_a_quarter_is_only_a_holder():
    now = {"new": 5, "more": 20, "same": 100, "less": 5, "alone": 7}
    before = {"more": 10, "same": 99, "less": 10, "gone": 10}
    counts = af.count_moves(now, before, {"new", "more", "same", "less", "gone", "neither"})
    assert counts == {"holders": 5, "compared": 5, "new": 1, "increase": 1, "hold": 1, "reduce": 1, "exit": 1, "ratio": 1.01}


def _count(monkeypatch, post, names=b'{"0": {"cik_str": 97476, "ticker": "TXN", "title": "TEXAS INSTRUMENTS INC"}}'):
    monkeypatch.setattr(af, "MIN_MANAGERS", 2)
    monkeypatch.setattr("workers.investor_filings.main.FIGI_PAUSE_SECONDS", 0)
    newest = archive([report("n1", "1"), report("n2", "2"), report("late", "3", period="30-JUN-2026"), report("n3", "3")], [
        ("n1", "TEXAS INSTRS INC", TXN, 15, "SH", ""), ("n1", "TEXAS INSTRS INC", TXN, 5, "SH", ""), ("n1", "TEXAS INSTRS INC", TXN, 900, "SH", "Put"),
        ("n2", "TEXAS INSTRS INC", TXN, 10, "SH", ""), ("n1", "TEXAS INDS INC", TXI, 9, "SH", ""), ("n2", "TEXAS INDS INC", TXI, 9, "SH", ""),
        ("n1", "OTHER CO", "111111111", 9, "SH", ""), ("late", "TEXAS INSTRS INC", TXN, 10, "SH", "")])
    older = archive([report("o1", "1", period="30-JUN-2026"), report("o2", "2", period="30-JUN-2026")], [
        ("o1", "TEXAS INSTRS INC", TXN, 10, "SH", ""), ("o2", "TEXAS INSTRS INC", TXN, 10, "SH", ""), ("o2", "TEXAS INSTRS INC", TXN, 500, "PRN", "")])

    def get(url, timeout=60):
        if url.endswith("company_tickers.json"):
            return names
        return PAGE.encode() if url == af.PAGE else newest if "01sep2026" in url else older

    return af.count(SCANNED, get, post)


def test_the_count_reads_shares_only_and_a_late_report_from_the_newer_file(monkeypatch):
    tickers = {TXN: "TXN", TXI: "TXI"}
    asked = []

    def post(jobs):
        asked.extend(j["idValue"] for j in jobs)
        return [{"data": [{"ticker": tickers[j["idValue"]], "securityType": "Common Stock"}]} for j in jobs]

    period, prior, counts, managers = _count(monkeypatch, post)
    assert (period, prior, managers) == (date(2026, 9, 30), date(2026, 6, 30), 3)
    assert counts == {"TXN": {"holders": 2, "compared": 3, "new": 0, "increase": 1, "hold": 1, "reduce": 0, "exit": 1, "ratio": 1.5}}
    assert sorted(asked) == [TXI, TXN]
    said = af.report(SCANNED, period, prior, counts, managers)
    assert "found: 1 of 2. Not found: ASML" in said and "Probably split, so no change can be read: TXN" in said


def test_an_unread_list_of_company_names_stops_the_count(monkeypatch):
    with pytest.raises(RuntimeError, match="list of company names did not answer"):
        _count(monkeypatch, lambda jobs: [{} for _ in jobs], names=b"down")


def test_a_lookup_that_failed_stops_the_count(monkeypatch):
    def down(jobs):
        raise OSError("down")

    with pytest.raises(RuntimeError, match="OpenFIGI did not answer"):
        _count(monkeypatch, down)
