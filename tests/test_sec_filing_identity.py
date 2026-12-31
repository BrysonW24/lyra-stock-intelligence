"""SEC filings in the workers: an amended Form 4 is never a second trade, and a filing is only ever its own company's.

Every company, number and filing here is made up."""
import io
import json
from datetime import date, datetime, timezone

import pytest

from workers.emerging_winner import form4_source, universe_source
from workers.emerging_winner.engine import run_engine
from workers.emerging_winner.submissions_source import compact_submissions
from workers.filing_summaries import filing_summary as fs
from workers.insider_buys.main import purchases_for

FORM = """<ownershipDocument><issuer><issuerCik>77</issuerCik></issuer>
<reportingOwner><reportingOwnerId><rptOwnerCik>88</rptOwnerCik></reportingOwnerId>
<reportingOwnerRelationship><isDirector>1</isDirector></reportingOwnerRelationship></reportingOwner>
<nonDerivativeTable><nonDerivativeTransaction><transactionDate><value>2026-12-01</value></transactionDate>
<transactionCoding><transactionCode>P</transactionCode></transactionCoding><transactionAmounts>
<transactionShares><value>100</value></transactionShares><transactionPricePerShare><value>20</value></transactionPricePerShare>
<transactionAcquiredDisposedCode><value>A</value></transactionAcquiredDisposedCode></transactionAmounts></nonDerivativeTransaction></nonDerivativeTable></ownershipDocument>"""


def listed(*rows, **company):
    """The SEC's list: (form, filed, accession, document) for each filing."""
    keys = ("form", "filingDate", "accessionNumber", "primaryDocument")
    return {**company, "filings": {"recent": {key: [row[i] for row in rows] for i, key in enumerate(keys)}}}


ORIGINAL = ("4", "2026-12-02", "0000000077-26-000001", "own.xml")
AMENDED = ("4/A", "2026-12-05", "0000000077-26-000002", "own.xml")


def flow(monkeypatch, tmp_path, *rows):
    monkeypatch.setattr(form4_source, "fetch_form4_parsed", lambda *_a, **_k: {**form4_source.parse_form4_xml(FORM), "read_at": None})
    return form4_source.sponsorship_features(77, compact_submissions(listed(*rows)), str(tmp_path), as_of="2026-12-10")


def test_a_trade_said_again_in_an_amended_form_is_listed_once_and_gives_no_net(monkeypatch, tmp_path):
    read = flow(monkeypatch, tmp_path, AMENDED, ORIGINAL)
    assert "insider_net_buy_usd" not in read
    payload = run_engine("TEST", {"sponsorship": read}, generated_at="2026-12-10T01:00:00+00:00").to_dict()
    assert [filing["filed"] for filing in payload["insider_filings"]] == ["2026-12-02"]
    assert payload["insider_filings_not_read"] == 1


def line(code, shares, direction="A"):
    return f"""<nonDerivativeTransaction><transactionDate><value>2026-12-01</value></transactionDate>
<transactionCoding><transactionCode>{code}</transactionCode></transactionCoding><transactionAmounts>
<transactionShares><value>{shares}</value></transactionShares><transactionPricePerShare><value>10</value></transactionPricePerShare>
<transactionAcquiredDisposedCode><value>{direction}</value></transactionAcquiredDisposedCode></transactionAmounts></nonDerivativeTransaction>"""


def form(owner, lines):
    return f"<ownershipDocument><reportingOwner><reportingOwnerId><rptOwnerCik>{owner}</rptOwnerCik></reportingOwnerId></reportingOwner>{lines}</ownershipDocument>"


def both(monkeypatch, tmp_path, original, amendment, amended_day="2026-12-01"):
    """What the nightly read keeps of a form and a later amended one. None stands for a document SEC does not give."""
    texts = {ORIGINAL[2]: original, AMENDED[2]: amendment}
    def fetched(_cik, accession, *_a, **_k):
        text = texts[accession]
        return None if text is None else {**form4_source.parse_form4_xml(text), "read_at": None}
    monkeypatch.setattr(form4_source, "fetch_form4_parsed", fetched)
    subs = listed(AMENDED, ORIGINAL)
    subs["filings"]["recent"]["reportDate"] = [amended_day, "2026-12-01"]
    read = form4_source.sponsorship_features(77, compact_submissions(subs), str(tmp_path), as_of="2026-12-10")
    assert "insider_net_buy_usd" not in read
    payload = run_engine("TEST", {"sponsorship": read}, generated_at="2026-12-10T01:00:00+00:00").to_dict()
    trades = [f"{trade['side']} {trade['shares']:g}" for filing in payload["insider_filings"] for trade in filing["transactions"]]
    return trades, [f"{other['code']} {other['shares']:g}" for other in payload["insider_other"]], payload["insider_filings_not_read"]


@pytest.mark.parametrize(
    ("original", "amendment"),
    [
        (form(1, line("S", 402, "D")), form(1, line("A", 402))),  # a sale corrected to an award
        (form(1, line("A", 900)), form(1, line("A", 800))),  # an award at another share count
        (form(1, line("P", 5)), None),  # the amended form could not be read
        (form(1, line("P", 5)), "<not-xml"),
    ],
)
def test_a_trade_that_may_have_been_corrected_is_not_kept_as_first_filed(monkeypatch, tmp_path, original, amendment):
    assert both(monkeypatch, tmp_path, original, amendment) == ([], [], 2)


@pytest.mark.parametrize(
    ("amendment", "day"),
    [
        (form(2, line("P", 6)), "2026-12-01"),  # another insider's
        (form(1, line("P", 5)), "2026-12-01"),  # the same trade said again
        (form(1, "<derivativeTransaction></derivativeTransaction>"), "2026-12-01"),  # only options changed
        (form(1, line("P", 6)), "2026-11-20"),  # for another day
    ],
)
def test_a_trade_the_amended_form_does_not_correct_is_kept(monkeypatch, tmp_path, amendment, day):
    assert both(monkeypatch, tmp_path, form(1, line("P", 5)), amendment, day) == (["buy 5"], [], 1)


def test_without_an_amended_form_the_net_is_as_before(monkeypatch, tmp_path):
    assert flow(monkeypatch, tmp_path, ORIGINAL)["insider_net_buy_usd"] == 2000


def test_only_an_amended_form_in_the_window_is_unknown_not_zero(monkeypatch, tmp_path):
    assert flow(monkeypatch, tmp_path, AMENDED) is None


def test_an_amended_form_saves_no_second_purchase():
    rows, failed = purchases_for("TEST", 77, "2026-12-01", lambda _cik: listed(AMENDED, ORIGINAL), lambda _url: FORM, lambda: None)
    assert [row["accession"] for row in rows] == [ORIGINAL[2]] and failed == 0


TICKERS = {"0": {"ticker": "TEST", "cik_str": 77}, "1": {"ticker": "BOTH", "cik_str": 1}, "2": {"ticker": "BOTH", "cik_str": 2}, "3": {"ticker": "TEST", "cik_str": 77}}


def test_a_ticker_listed_for_two_companies_is_given_to_neither(monkeypatch):
    monkeypatch.setattr(universe_source.urllib.request, "urlopen", lambda *_a, **_k: io.BytesIO(json.dumps(TICKERS).encode()))
    assert universe_source.cik_by_symbol() == {"TEST": 77}
    assert fs.cik_map(lambda _url: json.dumps(TICKERS).encode()) == {"TEST": 77}


@pytest.mark.parametrize(
    ("reply", "other"),
    [
        ({"cik": "0000000077", "tickers": ["TEST"]}, False),
        ({"cik": 77, "tickers": []}, False),
        ({"cik": "0000000078", "tickers": ["TEST"]}, True),
        ({"cik": 77, "tickers": ["ELSE"]}, True),
        ({"tickers": ["TEST"]}, True),
        ({"cik": None, "tickers": ["TEST"]}, True),
        ({"cik": "", "tickers": []}, True),
    ],
)
def test_a_reply_about_another_company_is_told_apart(reply, other):
    assert fs.another_company("TEST", 77, reply) is other


def test_a_share_class_matches_with_a_dot_or_a_dash():
    assert not fs.another_company("TST.B", 77, {"cik": 77, "tickers": ["TST-A", "TST-B"]})


class Store:
    def table(self, _name):
        return self

    def select(self, *_):
        return self

    gte = limit = select

    def execute(self):
        return type("Reply", (), {"data": []})()


def test_no_filing_is_summarised_from_another_companys_list():
    asked: list[str] = []

    def get(url):
        asked.append(url)
        if url == fs.SEC_TICKERS:
            return json.dumps(TICKERS).encode()
        return json.dumps(listed(("8-K", "2026-12-09", "0000000078-26-000001", "a.htm"), cik=78, tickers=["ELSE"])).encode()

    counts = fs.run(Store(), [], get=get, ask=None, now=datetime(2026, 12, 10, tzinfo=timezone.utc), symbols=["TEST", "BOTH"])
    assert (counts["companies"], counts["unread"], counts["candidates"]) == (1, 1, 0)
    assert not [url for url in asked if "/Archives/" in url]


def test_no_filing_is_summarised_from_a_list_that_names_no_company():
    asked: list[str] = []

    def get(url):
        asked.append(url)
        if url == fs.SEC_TICKERS:
            return json.dumps(TICKERS).encode()
        reply = listed(("8-K", "2026-12-09", "0000000077-26-000001", "a.htm"))
        reply.pop("cik", None)
        return json.dumps(reply).encode()

    counts = fs.run(Store(), [], get=get, ask=None, now=datetime(2026, 12, 10, tzinfo=timezone.utc), symbols=["TEST"])
    assert (counts["companies"], counts["unread"], counts["candidates"]) == (1, 1, 0)
    assert not [url for url in asked if "/Archives/" in url]


def test_a_filing_the_list_contradicts_itself_about_is_left_out_and_a_plain_repeat_counts_once():
    repeat = ("8-K", "2026-12-09", "0000000077-26-000003", "a.htm")
    disputed = ("8-K", "2026-12-08", "0000000077-26-000004", "b.htm")
    # The other copy is older than the window: it still puts the filing in doubt.
    found = fs.recent_filings("TEST", 77, listed(repeat, disputed, (*disputed[:1], "2026-06-01", *disputed[2:]), repeat), date(2026, 12, 3))
    assert {filing.accession for filing in found} == {repeat[2]}
    assert len(fs.choose(found, stored=set())) == 1


def test_another_document_in_place_of_the_filing_is_refused(monkeypatch):
    class Reply(io.BytesIO):
        def geturl(self):
            return "https://www.sec.gov/Archives/edgar/data/77/000000007726000009/other.htm"

    monkeypatch.setattr(fs, "PAUSE_SECONDS", 0)
    monkeypatch.setattr(fs.urllib.request, "urlopen", lambda *_a, **_k: Reply(b"text"))
    with pytest.raises(ValueError):
        fs.http_get("https://www.sec.gov/Archives/edgar/data/77/000000007726000001/a.htm")
    assert fs.http_get("https://www.sec.gov/Archives/edgar/data/77/000000007726000009/other.htm") == b"text"
