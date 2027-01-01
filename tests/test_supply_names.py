"""Which named customers and suppliers are found in an annual report, and what an empty answer means. Made-up reports."""
import json
import urllib.error
from datetime import date

from workers.filing_compare import fifty, supply_names

NAMES = {"scanned": {"AAA": ["Aaa Chips"], "BBB": ["Bbb Cloud"], "BBBL": ["Bbb Cloud"], "CCC": ["Ccc"], "DDD": ["Ddd"]}, "others": ["Foundry One", "Foundry One Asia"]}
REPORT = """<html><head><title>x customer Bbb Cloud</title></head><body>
<p>We rely on Foundry One Asia, Inc. to make most of our chips.</p>
<p>Our competitors include Bbb Cloud, which sells to many of our customers.</p>
<p>Aaa Chips sells to customers in forty countries around the world.</p>
<p>One customer accounted for 14% of our revenue in the last fiscal year.</p>
<table><tr><td>Sales to Bbb Cloud, percent of revenue</td><td>21</td><td>18</td></tr></table>
<p>Bbb Cloud opened an office near ours in the spring of this year.</p>
</body></html>"""


def test_a_sentence_is_kept_when_it_names_a_company_and_speaks_of_supply():
    read = supply_names.read_report(REPORT, NAMES, "AAA")
    assert read["state"] == "named"
    assert [(p["names"], p["speaks_of"]) for p in read["passages"]] == [
        ([{"name": "Foundry One Asia", "symbol": None}], ["supplier"]),
        ([{"name": "Bbb Cloud", "symbol": "BBB"}], ["customer"]),
        ([{"name": "Bbb Cloud", "symbol": "BBB"}], ["customer"]),
    ]
    assert [p["speaks_of_rivals"] for p in read["passages"]] == [False, False, True]
    assert read["passages"][0]["words"] == "We rely on Foundry One Asia, Inc. to make most of our chips."
    assert (read["unnamed"], read["elsewhere"]) == (1, 1)


def one(words):
    return supply_names.read_report(f"<p>{words}</p>", NAMES, "AAA")


def test_a_share_of_the_business_is_enough_without_the_word_customer():
    read = one("Bbb Cloud accounted for 21% of our total net revenue in fiscal 2026.")
    assert (read["state"], read["passages"][0]["gives_a_share"], read["passages"][0]["speaks_of"]) == ("named", True, [])


def test_a_supplier_is_kept_when_the_sentence_also_speaks_of_rivals():
    read = one("We rely on Foundry One to make our chips, and a loss of its capacity would harm our competitive position.")
    assert (read["state"], read["passages"][0]["speaks_of_rivals"]) == ("named", True)


def test_revenue_that_comes_from_a_company_is_a_customer_and_a_part_that_does_is_a_supplier():
    assert one("A large part of our revenues comes from Bbb Cloud.")["passages"][0]["speaks_of"] == ["customer"]
    assert one("Most of our wafers come from Foundry One.")["passages"][0]["speaks_of"] == ["supplier"]


def test_a_share_is_never_the_sentence_cut():
    plain = "".join(f"<p>Customer {n} of ours is Bbb Cloud in region {n}.</p>" for n in range(supply_names.MOST_KEPT))
    read = supply_names.read_report(plain + "<p>Bbb Cloud, with whom we also compete, represented 21% of our revenue.</p>", NAMES, "AAA")
    assert (read["sentences"], len(read["passages"])) == (supply_names.MOST_KEPT + 1, supply_names.MOST_KEPT)
    assert (read["passages"][0]["gives_a_share"], read["passages"][0]["speaks_of_rivals"]) == (True, True)


def test_a_name_with_nothing_to_say_what_it_is_leaves_the_report_unclear():
    table = supply_names.read_report("<p>Largest customers</p><table><tr><td>Bbb Cloud</td><td>21%</td></tr></table>", NAMES, "AAA")
    assert (table["state"], table["elsewhere"], table["elsewhere_words"]) == ("unclear", 1, ["Bbb Cloud 21%"])
    long = one("We rely on Foundry One, " + "and on many others, " * 60 + "for our parts.")
    assert (long["state"], long["too_long"]) == ("unclear", 1)


def test_a_name_in_capitals_is_the_same_company():
    assert one("OUR CHIPS ARE FABRICATED BY FOUNDRY ONE.")["passages"][0]["names"] == [{"name": "FOUNDRY ONE", "symbol": None}]


def test_a_company_is_never_its_own_customer():
    assert supply_names.read_report("<p>Customers of Bbb Cloud renew their plans every year.</p>", NAMES, "BBBL")["state"] == "none_named"


def test_a_part_of_a_longer_word_is_not_a_name():
    assert supply_names.read_report("<p>We depend on Cccentric Partners for some of our parts.</p>", NAMES, "AAA")["state"] == "none_named"


def sec(refuse=None):
    def listing(cik, ticker, form):
        recent = {"form": [form], "filingDate": ["2026-02-01"], "accessionNumber": [f"{cik:010d}-26-000001"], "primaryDocument": ["r.htm"], "reportDate": ["2025-12-31"]}
        return {"cik": str(cik), "tickers": ticker, "filings": {"recent": recent, "files": []}}

    lists = {
        fifty.SEC_TICKERS: {str(i): {"ticker": t, "cik_str": c} for i, (t, c) in enumerate([("AAA", 1), ("BBB", 2), ("BBBL", 2), ("CCC", 3)])},
        fifty.SUBMISSIONS.format(cik=1): listing(1, ["AAA"], "10-K"),
        fifty.SUBMISSIONS.format(cik=2): listing(2, ["BBB", "BBBL"], "20-F"),
        fifty.SUBMISSIONS.format(cik=3): listing(3, ["CCC"], "8-K"),
    }
    asked = []

    def get(url):
        asked.append(url)
        if refuse and refuse in url:
            raise urllib.error.HTTPError(url, 403, "no", None, None)
        return json.dumps(lists[url]).encode() if url in lists else REPORT.encode()

    return get, asked


def test_each_company_ends_in_the_state_that_is_true():
    get, asked = sec()
    rows = supply_names.read_all(get, NAMES, date(2027, 1, 1))
    assert {symbol: row["state"] for symbol, row in rows.items()} == {"AAA": "named", "BBB": "named", "BBBL": "named", "CCC": "no_report", "DDD": "not_read"}
    assert (rows["BBB"]["form"], rows["BBB"]["filed"]) == ("20-F", "2026-02-01")
    assert sum(url.endswith("r.htm") for url in asked) == 2  # two share classes, one report


def test_a_refusal_ends_the_run_and_the_rest_stay_not_read():
    get, asked = sec(refuse="CIK0000000002")
    rows = supply_names.read_all(get, NAMES, date(2027, 1, 1))
    assert {symbol: row["state"] for symbol, row in rows.items()} == {"AAA": "named", "BBB": "not_read", "BBBL": "not_read", "CCC": "not_read", "DDD": "not_read"}
    assert "CIK0000000002" in asked[-1]


def test_a_page_with_no_words_is_not_a_report_that_names_nobody():
    get, _ = sec()
    rows = supply_names.read_all(lambda url: b"" if url.endswith("r.htm") else get(url), NAMES, date(2027, 1, 1))
    assert rows["AAA"]["state"] == "not_read"


def test_the_list_has_every_scanned_company_once():
    names = json.loads(supply_names.NAMES.read_text(encoding="utf-8"))
    assert len(names["scanned"]) == 98
    assert all(names["scanned"].values())
    assert len(names["others"]) == len(set(names["others"]))
