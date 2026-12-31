"""The filings for the hand check: how the list is made up, and how a pin or a rule becomes one filing. Made-up filings."""
import json
import urllib.error
from collections import Counter

from workers.filing_compare import fifty

PLAN = json.loads(fifty.PICKS.read_text(encoding="utf-8"))


def test_the_list_is_the_49_labelled_filings_across_the_five_kinds():
    picks = PLAN["picks"]
    assert [pick["id"] for pick in picks] == [n for n in range(1, 51) if n != 48]  # no scanned company filed a 10-Q/A
    assert Counter(pick["kind"] for pick in picks) == {"quarterly": 10, "annual": 10, "current": 8, "ownership": 10, "institutional": 4, "amended": 7}
    assert all(pick["form"].endswith("/A") == (pick["kind"] == "amended") for pick in picks)
    labels = json.loads(fifty.PICKS.with_name("labels.json").read_text(encoding="utf-8"))["filings"]
    assert [(pick["id"], pick["accession"], pick["form"]) for pick in picks] == [(row["id"], row["accession"], row["form"]) for row in labels]
    assert len({pick["accession"] for pick in picks}) == 49
    codes = {line["transaction_code"] for row in labels if row["form"] == "4" for line in row["lines"]}
    assert {"P", "A", "M", "S"} <= codes
    assert all(pick["form"].removesuffix("/A") in fifty.QUESTIONS for pick in picks)


def listing(cik, ticker, rows, files=()):
    keys = ("form", "filingDate", "accessionNumber", "primaryDocument", "reportDate", "items")
    recent = {key: [row[i] for row in rows] for i, key in enumerate(keys)}
    return {"cik": f"{cik:010d}", "tickers": [ticker], "filings": {"recent": recent, "files": list(files)}}


def row(form, filed, accession, period="", items=""):
    return (form, filed, accession, f"{form.replace('/', '')}.xml", period, items)


A = "0000000077-26-00000"
B = "0000000078-26-00000"
OLDER = "CIK0000000077-submissions-001.json"
AAA = listing(77, "AAA", [
    row("10-Q", "2026-12-20", A + "9", "2026-11-30"),  # after the last day
    row("10-Q", "2026-11-05", A + "1", "2026-09-30"),
    row("10-Q", "2026-08-05", A + "2", "2026-06-30"),
    row("4", "2026-12-02", A + "3"),
    row("8-K", "2026-11-05", A + "4", items="2.02,9.01"),
    row("8-K", "2026-10-05", A + "5", items="5.02"),
], [{"name": OLDER, "filingTo": "2026-01-01"}, {"name": "../other.json", "filingTo": "2026-01-01"}])
OLD = listing(77, "AAA", [row("10-K/A", "2025-04-01", A + "6", "2024-12-31")])["filings"]["recent"]
BBB = listing(78, "BBB", [row("4", "2026-12-03", B + "1"), row("4", "2026-12-01", B + "2")])


def sec(asked, refuse=None):
    lists = {fifty.SEC_TICKERS: {"0": {"ticker": "AAA", "cik_str": 77}, "1": {"ticker": "BBB", "cik_str": 78}}, fifty.SUBMISSIONS.format(cik=77): AAA, fifty.SUBMISSIONS.format(cik=78): BBB, fifty.OLDER.format(name=OLDER): OLD}

    def get(url):
        asked.append(url)
        if refuse and refuse in url:
            raise urllib.error.HTTPError(url, 403, "no", None, None)
        if url in lists:
            return json.dumps(lists[url]).encode()
        bought = B.replace("-", "") + "2" in url
        return f"<transactionCode>{'P' if bought else 'S'}</transactionCode>".encode()

    return get


def plan(*picks):
    return {"since": "2023-12-18", "as_of": "2026-12-18", "picks": [{"id": i, "kind": "x", "nth": 1, **pick} for i, pick in enumerate(picks, 1)]}


def run(tmp_path, *picks, asked=None, refuse=None):
    asked = asked if asked is not None else []
    counts = fifty.fetch(sec(asked, refuse), tmp_path, plan(*picks), ["BBB", "AAA"], [])
    return counts, json.loads((tmp_path / "picks.json").read_text()), asked


def test_each_rule_gives_the_filing_it_describes(tmp_path):
    counts, picks, _ = run(
        tmp_path,
        {"form": "10-Q", "company": "AAA"},
        {"form": "8-K", "company": "AAA", "items": "2.02"},
        {"form": "8-K", "company": "AAA", "without_items": "2.02"},
        {"form": "4", "search": "scanned", "code": "P"},
        {"form": "4", "search": "scanned", "code": "S"},
        {"form": "4", "search": "scanned", "code": "S"},
        {"form": "10-K/A", "search": "scanned"},
    )
    assert [pick["accession"] for pick in picks] == [A + "1", A + "4", A + "5", B + "2", A + "3", B + "1", A + "6"]
    assert counts["saved"] == 7 and all(pick["files"][0]["sha256"] for pick in picks)
    assert (tmp_path / "documents" / f"01-{A}1" / "10-Q.xml").exists()


def test_a_rule_with_no_filing_is_missing_and_never_replaced(tmp_path):
    counts, picks, asked = run(tmp_path, {"form": "10-Q/A", "search": "scanned"}, {"form": "10-K", "company": "AAA"}, {"form": "10-K", "company": "ZZZ"})
    assert [pick["state"] for pick in picks] == ["missing"] * 3 and counts["saved"] == 0
    assert not [url for url in asked if "other.json" in url]


def test_a_pinned_filing_is_that_one_or_missing_and_brings_the_form_it_amends(tmp_path):
    counts, picks, _ = run(
        tmp_path,
        {"form": "10-Q", "cik": 77, "accession": A + "2"},
        {"form": "10-K", "cik": 77, "accession": A + "2"},
        {"form": "10-Q", "cik": 77, "accession": A + "8"},
        {"form": "10-K/A", "cik": 77, "accession": A + "6", "amends": A + "2"},
        {"form": "10-K/A", "cik": 77, "accession": A + "6", "amends": A + "8"},
    )
    assert [pick["state"] for pick in picks] == ["saved", "missing", "missing", "saved", "missing"]
    assert picks[3]["original"]["accession"] == A + "2" and counts["saved"] == 2
    assert (tmp_path / "companyfacts" / "77.json").exists()


def test_a_13f_is_read_as_the_investors_job_reads_it():
    line = "<infoTable><nameOfIssuer>MADE UP CO</nameOfIssuer><cusip>{}</cusip><value>{}</value><shrsOrPrnAmt><sshPrnamt>10</sshPrnamt><sshPrnamtType>SH</sshPrnamtType></shrsOrPrnAmt>{}</infoTable>"
    table = "<informationTable>" + line.format("000000001", 500, "") + line.format("000000002", 900, "<putCall>Put</putCall>") + "</informationTable>"
    read = fifty.holdings_read("<amendmentType>NEW HOLDINGS</amendmentType>", table, "2026-09-30")
    assert read == {"lines": 2, "total_usd": 1400, "largest": {"name": "MADE UP CO", "kind": "put", "value_usd": 900}, "amendment_type": "NEW HOLDINGS"}
    assert fifty.holdings_read("", "<other/>", "2026-09-30") == {"error": "ValueError"}


def test_the_labels_are_blank_and_say_where_the_filing_is(tmp_path):
    run(tmp_path, {"form": "10-Q", "company": "AAA"})
    [label] = json.loads((tmp_path / "labels-to-fill.json").read_text())
    assert label["url"].startswith("https://www.sec.gov/Archives/edgar/data/77/") and label["filing_page"].endswith(f"{A}1-index.htm")
    assert "revenue_this_period" in label["labels"] and set(label["labels"].values()) == {None} and label["labelled_by"] is None


def test_a_quarterly_pick_is_compared_with_the_quarter_before(tmp_path):
    run(tmp_path, {"form": "10-Q", "company": "AAA"})
    [comparison] = json.loads((tmp_path / "comparisons.json").read_text())
    assert (comparison["before"]["accession"], comparison["after"]["accession"]) == (A + "2", A + "1")
    assert (comparison["state"], comparison["reason"]) == ("withheld", "sections_not_found")


def test_the_first_refusal_ends_the_run_and_keeps_what_was_read(tmp_path):
    asked: list[str] = []
    counts, picks, _ = run(tmp_path, {"form": "8-K", "company": "AAA", "items": "2.02"}, {"form": "4", "company": "BBB"}, {"form": "10-Q", "company": "AAA"}, asked=asked, refuse=B.replace("-", "") + "1")
    assert (counts["refused"], counts["saved"]) == (1, 1)
    assert [pick["state"] for pick in picks] == ["saved", "not_fetched", "found"]
    assert B.replace("-", "") + "1" in asked[-1]
