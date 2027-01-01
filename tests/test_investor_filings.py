import json

import pytest

from workers.investor_filings.main import build_row, figi_symbols, fund_moves, info_table_xml, issuers_to_ask, latest_13f, run
from workers.investor_filings.parse import aggregate, build_positions, parse_info_table, tidy_name

NS = 'xmlns="http://www.sec.gov/edgar/document/thirteenf/informationtable"'


def line(name, cusip, value, shares, unit="SH", put_call=None):
    pc = f"<putCall>{put_call}</putCall>" if put_call else ""
    return (f"<infoTable><nameOfIssuer>{name}</nameOfIssuer><titleOfClass>COM</titleOfClass><cusip>{cusip}</cusip>"
            f"<value>{value}</value><shrsOrPrnAmt><sshPrnamt>{shares}</sshPrnamt><sshPrnamtType>{unit}</sshPrnamtType></shrsOrPrnAmt>{pc}</infoTable>")


def table(*lines):
    return f'<?xml version="1.0"?><informationTable {NS}>{"".join(lines)}</informationTable>'


CURRENT = table(
    line("NVIDIA CORP", "67066G104", 4_000, 20),                      # a tiny share line
    line("NVIDIA CORP", "67066G104", 1_000_000, 5_000, put_call="Put"),  # the big one is puts
    line("BROADCOM INC", "11135F101", 600_000, 3_000),
    line("BROADCOM INC", "11135F101", 400_000, 2_000),                # same CUSIP, second group
    line("TESLA INC", "88160R101", 300_000, 1_000),
    line("SOME NOTE", "123456AB1", 900_000, 900_000, unit="PRN"),
)
PREVIOUS = table(
    line("BROADCOM INC", "11135F101", 400_000, 2_500),
    line("TESLA INC", "88160R101", 300_000, 1_000),
    line("INTEL CORP", "458140100", 100_000, 4_000),
)


def test_options_and_bonds_are_never_in_a_share_weight():
    book = aggregate(parse_info_table(CURRENT, "2026-09-30"))
    nvda = book["67066G104"]
    assert nvda["shares"] == 20 and nvda["value_usd"] == 4_000 and nvda["put_usd"] == 1_000_000
    built = build_positions(book, None)
    weights = {p["cusip"]: p["weight_pct"] for p in built["positions"]}
    assert built["shares_value_usd"] == 4_000 + 1_000_000 + 300_000  # shares only: NVDA 4k, AVGO 1.0M, TSLA 0.3M
    assert weights["67066G104"] < 0.4            # not 76%: the puts are beside it, not in it
    assert "123456AB1" not in weights            # the bond line is excluded
    put = next(o for o in built["options"] if o["cusip"] == "67066G104")
    assert put["kind"] == "put" and put["pct_of_shares_book"] > 70


def test_lines_for_one_cusip_are_summed_and_changes_come_from_the_quarter_before():
    cur = aggregate(parse_info_table(CURRENT, "2026-09-30"))
    prev = aggregate(parse_info_table(PREVIOUS, "2026-06-30"))
    built = build_positions(cur, prev)
    by = {p["cusip"]: p for p in built["positions"]}
    assert by["11135F101"]["shares"] == 5_000 and by["11135F101"]["action"] == "increase" and by["11135F101"]["prev_shares"] == 2_500
    assert by["88160R101"]["action"] == "hold"
    assert by["67066G104"]["action"] == "new"
    assert by["458140100"]["action"] == "exit"   # in last quarter's book, gone now


def test_with_no_earlier_filing_no_action_is_claimed():
    built = build_positions(aggregate(parse_info_table(CURRENT, "2026-09-30")), None)
    assert {p["action"] for p in built["positions"]} == {"unknown"}


def test_values_before_2023_are_in_thousands():
    book = aggregate(parse_info_table(table(line("OLD CO", "000000AA0", 5, 10)), "2022-12-31"))
    assert book["000000AA0"]["value_usd"] == 5_000


def test_names_are_tidied_and_the_newest_filing_of_each_of_the_two_newest_quarters_is_chosen():
    assert tidy_name("NVIDIA CORP") == "Nvidia"
    subs = {"filings": {"recent": {"form": ["13F-HR/A", "13F-HR", "10-K", "13F-HR"], "accessionNumber": ["a", "b", "c", "d"],
                                    "filingDate": ["2026-12-01", "2026-11-16", "2026-11-01", "2026-08-14"], "reportDate": ["2026-09-30", "2026-09-30", "", "2026-06-30"]}}}
    assert [f["accession"] for f in latest_13f(subs)] == ["a", "d"]  # the amendment replaces its quarter


def test_a_symbol_comes_from_openfigi_and_an_unlisted_cusip_stays_unlabelled():
    def post(jobs):
        return [{"data": [{"ticker": "NVDA", "securityType": "Common Stock"}]}, {"warning": "No identifier found."}][: len(jobs)]
    assert figi_symbols(["67066G104", "999999999"], post) == {"67066G104": "NVDA"}


class Client:
    def __init__(self, stored=()):
        self.stored, self.written = list(stored), []

    def table(self, name):
        self.name = name
        return self

    def select(self, *_):
        return self

    def limit(self, *_):
        return self

    def execute(self):
        return type("R", (), {"data": self.stored})()

    def upsert(self, row, on_conflict=None):
        self.written.append(row)
        return self


def fake_get(url, timeout=60):
    if "submissions" in url:
        return json.dumps({"filings": {"recent": {"form": ["13F-HR", "13F-HR"], "accessionNumber": ["0000000001-26-000002", "0000000001-26-000001"],
                                                  "filingDate": ["2026-11-16", "2026-08-14"], "reportDate": ["2026-09-30", "2026-06-30"]}}}).encode()
    if url.endswith("index.json"):
        return json.dumps({"directory": {"item": [{"name": "primary_doc.xml", "size": "5000"}, {"name": "table.xml", "size": "9000"}]}}).encode()
    return (CURRENT if "000000000126000002" in url else PREVIOUS).encode()


def fake_post(jobs):
    # Stub only the OpenFIGI transport so both tests exercise the real lookup contract.
    return [{"data": [{"ticker": "T", "securityType": "Common Stock"}]} for _ in jobs]


def test_a_new_filing_is_stored_with_its_real_dates_and_a_stored_quarter_is_not_read_again(monkeypatch):
    monkeypatch.setattr("workers.investor_filings.main.roster", lambda: [{"id": "m1", "cik": 1}])
    client = Client()
    assert run(client, fake_get, fake_post)["written"] == 1
    row = client.written[0]
    assert any(p.get("symbol_via") == "figi" for p in row["positions"])
    assert (row["filing_date"], row["period_end"], row["form"]) == ("2026-11-16", "2026-09-30", "13F-HR")
    again = Client(stored=[{"manager_id": "m1", "period_end": "2026-09-30", "accession": row["accession"], "positions": []}])
    counts = run(again, fake_get, fake_post)
    assert counts["written"] == 0 and counts["current"] == 1


def test_an_amended_quarter_is_read_again_when_its_accession_changed(monkeypatch):
    monkeypatch.setattr("workers.investor_filings.main.roster", lambda: [{"id": "m1", "cik": 1}])
    again = Client(stored=[{"manager_id": "m1", "period_end": "2026-09-30", "accession": "an-older-accession", "positions": []}])
    assert run(again, fake_get, fake_post)["written"] == 1
    assert again.written[0]["accession"] == "0000000001-26-000002"


def _table(rows):
    body = "".join(
        f"<infoTable><nameOfIssuer>{n}</nameOfIssuer><cusip>{c}</cusip><value>{v}</value>"
        f"<shrsOrPrnAmt><sshPrnamt>{s}</sshPrnamt><sshPrnamtType>SH</sshPrnamtType></shrsOrPrnAmt></infoTable>"
        for n, c, v, s in rows
    )
    return f'<informationTable xmlns="http://www.sec.gov/edgar/document/thirteenf/informationtable">{body}</informationTable>'


def test_a_filing_in_thousands_is_rescaled_to_dollars():
    from workers.investor_filings.parse import parse_info_table

    # Duquesne Family Office, 30 Sep 2026, accession 0001536411-26-000011: values are in thousands.
    xml = _table([("Amazon Com Inc", "023135106", 192493, 772600), ("Agnico Eagle Mines Ltd", "008474108", 42345, 231050), ("Applovin Corp", "03831W108", 31790, 109460)])
    lines = parse_info_table(xml, "2026-09-30")
    assert round(lines[0]["value_usd"] / lines[0]["shares"]) == 249  # $249 a share, not 25 cents
    assert lines[0]["value_usd"] == 192_493_000


def test_a_filing_in_dollars_is_left_alone():
    from workers.investor_filings.parse import parse_info_table

    xml = _table([("Apple Inc", "037833100", 75_900_000_000, 227_900_000), ("Coca Cola Co", "191216100", 28_000_000_000, 400_000_000)])
    assert parse_info_table(xml, "2026-09-30")[0]["value_usd"] == 75_900_000_000


def test_a_foreign_issuer_openfigi_misses_gets_its_ticker_from_the_sec_list_by_exact_name():
    import json
    from workers.investor_filings.main import name_symbols, _name_key

    sec = {"0": {"ticker": "IREN", "title": "IREN Ltd"}, "1": {"ticker": "STX", "title": "Seagate Technology Holdings plc"},
           "2": {"ticker": "DUP1", "title": "Same Name Inc"}, "3": {"ticker": "DUP2", "title": "Same Name Corp"}}
    by_name = name_symbols(lambda url: json.dumps(sec).encode())
    assert by_name[_name_key("IREN LIMITED")] == "IREN" and by_name[_name_key("SEAGATE TECHNOLOGY HOLDINGS PLC")] == "STX"
    assert _name_key("Same Name Inc") not in by_name  # two filers with one name: never guessed
    assert name_symbols(lambda url: (_ for _ in ()).throw(OSError("down"))) == {}


FIX = __import__("pathlib").Path(__file__).parent / "fixtures"


def test_duquesne_whole_filing_is_rescaled_and_its_total_matches_the_filing_cover():
    from workers.investor_filings.parse import aggregate, parse_info_table

    lines = parse_info_table((FIX / "duquesne_13f_2026q3.xml").read_text(), "2026-09-30")
    book = aggregate(lines)
    total = sum(r["value_usd"] for r in book.values())
    assert total == 4_148_873_000  # shares-only total in dollars; the cover's tableValueTotal 4,470,866 (thousands) includes options
    natera = next(r for r in book.values() if r["name"].startswith("Natera"))
    assert round(natera["value_usd"] / total * 100, 1) == 31.5


def test_a_name_sold_down_to_options_is_options_only_not_exit():
    from workers.investor_filings.parse import aggregate, build_positions, parse_info_table

    cur = aggregate(parse_info_table((FIX / "situational_13f_2026q3.xml").read_text(), "2026-09-30"))
    prev = aggregate(parse_info_table((FIX / "situational_13f_2026q2.xml").read_text(), "2026-06-30"))
    out = build_positions(cur, prev)["positions"]
    gone = {p["name"].upper(): p["action"] for p in out if p["shares"] == 0}
    assert gone, "the fixture must contain names that left the shares book"
    sandisk = [a for n, a in gone.items() if n.startswith("SANDISK")]
    bloom = [a for n, a in gone.items() if n.startswith("BLOOM")]
    assert sandisk == ["options_only"] and bloom == ["options_only"]
    assert all(a != "exit" for n, a in gone.items() if n.startswith(("SANDISK", "BLOOM")))


def test_name_key_keeps_holdings_and_group_significant_but_ignores_legal_form_and_the_forms_abbreviations():
    from workers.investor_filings.main import _name_key

    assert _name_key("Acme Holdings Inc") != _name_key("Acme Group Inc")
    assert _name_key("IREN LIMITED") == _name_key("IREN Ltd") == "IREN"
    assert _name_key("Seagate Technology Hldngs Pl") == _name_key("Seagate Technology Holdings plc")
    assert _name_key("NEBIUS GROUP N.V.") == _name_key("Nebius Group N.V.")


def test_stmicroelectronics_a_ny_registered_share_is_its_ticker_via_openfigi():
    # OpenFIGI answers STM for CUSIP 861012102 with securityType "NY Reg Shrs", which was not accepted.
    def post(jobs):
        return [{"data": [{"ticker": "STM", "exchCode": "US", "securityType": "NY Reg Shrs"}]}][: len(jobs)]
    assert figi_symbols(["861012102"], post) == {"861012102": "STM"}


def test_one_issuer_with_several_lines_in_the_sec_list_is_one_company_but_two_companies_stay_dropped():
    import json
    from workers.investor_filings.main import name_symbols, _name_key

    # Real shapes of the SEC list: common + a foreign ordinary / warrant / preferred under one CIK.
    sec = {
        "0": {"cik_str": 932787, "ticker": "STM", "title": "STMicroelectronics N.V."},
        "1": {"cik_str": 1109354, "ticker": "BRKR", "title": "BRUKER CORP"},
        "2": {"cik_str": 1936258, "ticker": "NAMS", "title": "NewAmsterdam Pharma Co N.V."},
        "3": {"cik_str": 932787, "ticker": "STMEF", "title": "STMicroelectronics N.V."},
        "4": {"cik_str": 1109354, "ticker": "BRKRP", "title": "BRUKER CORP"},
        "5": {"cik_str": 1936258, "ticker": "NAMSW", "title": "NewAmsterdam Pharma Co N.V."},
        "6": {"cik_str": 1, "ticker": "DUP1", "title": "Same Name Inc"},
        "7": {"cik_str": 2, "ticker": "DUP2", "title": "Same Name Corp"},
    }
    by_name = name_symbols(lambda url: json.dumps(sec).encode())
    assert by_name[_name_key("STMicroelectronics N V")] == "STM"  # the 13F spells the legal form "N V"
    assert by_name[_name_key("Stmicroelectronics")] == "STM"
    assert by_name[_name_key("NewAmsterdam Pharma Company")] == "NAMS"  # "Company" is the SEC's "Co"
    assert by_name[_name_key("BRUKER CORP")] == "BRKR"  # not BRKRP, the preferred line
    assert _name_key("Same Name Inc") not in by_name  # two different filers with one name: never guessed


def test_a_cusip_that_is_not_the_common_share_keeps_the_issuer_ticker_but_is_marked_with_its_class():
    # 116794207 is not Bruker's common CUSIP (116794108): OpenFIGI knows it only as a bond (checked live).
    from workers.investor_filings.main import describe_class

    bond = {"ticker": "BRKR 6.375 09/01/28", "exchCode": "NASDAQ/NGS", "securityType": "PUBLIC", "name": "BRUKER CORP"}
    classes: dict[str, str] = {}
    assert figi_symbols(["116794207"], lambda jobs: [{"data": [bond]} for _ in jobs], classes) == {}
    assert classes == {"116794207": "a bond or note"}
    assert describe_class({"ticker": "XYZ-P", "securityType": "Preference"}) == "Preference"

    manager = {"id": "scion", "cik": 1649339}
    filing = {"accession": "0000000001-26-000002", "form": "13F-HR", "filing_date": "2026-11-16", "period_end": "2026-09-30"}
    xml = table(line("BRUKER CORP", "116794207", 1_000_000, 10_000), line("APPLE INC", "037833100", 5_000_000, 20_000))
    by_name = {"BRUKER": "BRKR"}

    def post(jobs):
        return [{"data": [bond]} if j["idValue"] == "116794207" else {"data": [{"ticker": "AAPL", "exchCode": "US", "securityType": "Common Stock"}]} for j in jobs]

    row = build_row(manager, filing, xml, None, {}, post, by_name)
    brkr = next(p for p in row["positions"] if p["cusip"] == "116794207")
    assert brkr["symbol"] == "BRKR" and brkr["symbol_via"] == "name" and brkr["share_class"] == "a bond or note"
    assert "share_class" not in next(p for p in row["positions"] if p["cusip"] == "037833100")


def _cover(period, count, cik=1):
    # Match the paths in the original SEC primary document. Count includes options and notes.
    return f"""<edgarSubmission xmlns="http://www.sec.gov/edgar/thirteenffiler">
        <headerData><submissionType>13F-HR</submissionType><filerInfo>
        <liveTestFlag>LIVE</liveTestFlag><filer><credentials><cik>{cik:010d}</cik></credentials></filer>
        <periodOfReport>{period}</periodOfReport></filerInfo></headerData>
        <formData><coverPage><reportCalendarOrQuarter>{period}</reportCalendarOrQuarter>
        <reportType>13F HOLDINGS REPORT</reportType></coverPage>
        <summaryPage><tableEntryTotal>{count}</tableEntryTotal><isConfidentialOmitted>false</isConfidentialOmitted>
        </summaryPage></formData></edgarSubmission>""".encode()


def _import(monkeypatch, *, stored=(), subs=None, current=CURRENT, previous=PREVIOUS,
            current_cover=None, previous_cover=None, seen=None, scanned=None, tickers=None, keep=None, splits=None):
    monkeypatch.setattr("workers.investor_filings.main.roster", lambda: [{"id": "m1", "cik": 1}])

    def get(url):
        if "submissions" in url:
            return json.dumps(subs).encode() if subs else fake_get(url)
        if url.endswith("index.json"):
            return fake_get(url)
        if url.endswith("company_tickers.json"):
            return b"{}"
        newest = "000000000126000002" in url
        if url.endswith("primary_doc.xml"):
            if newest:
                return current_cover or _cover("09-30-2026", 6)
            return previous_cover or _cover("06-30-2026", 3)
        return (current if newest else previous).encode()

    def post(jobs):
        if seen is not None:
            seen.extend(j["idValue"] for j in jobs)
        if tickers == "down":
            raise OSError("down")
        return [{"data": [{"ticker": (tickers or {}).get(j["idValue"], "T"), "securityType": "Common Stock"}]} for j in jobs]

    client = Client(stored)
    return run(client, get, post, scanned=scanned, keep=keep, splits=splits), client.written


SCANNED = {"TXN": "Texas Instruments", "ASML": "ASML Holding"}
SMALL = {"882508104": "TXN", "882491103": "TXI", "N07059210": "ASML"}


def _small_lines(**more):
    """Sixteen large holdings nobody changed, and three under 0.1% of the book each: two bought, one held."""
    def book(bought):
        return table(*[line(f"Holding {i}", f"{i:09}", 10_000 + i, 100) for i in range(1, 17)],
                     line("TEXAS INSTRS INC", "882508104", 5 * bought, bought), line("TEXAS INDS INC", "882491103", 5 * bought, bought),
                     line("ASML HOLDING N V", "N07059210", 100, 5))

    return dict(current=book(20), previous=book(10), current_cover=_cover("09-30-2026", 19), previous_cover=_cover("06-30-2026", 19),
                **{"scanned": SCANNED, "tickers": SMALL, **more})


def test_a_small_purchase_and_an_unchanged_holding_of_a_scanned_company_are_kept(monkeypatch):
    _, rows = _import(monkeypatch, **_small_lines())
    extra = [p for p in rows[0]["positions"] if p.get("comparison_only")]
    # Texas Industries was looked up and is not scanned, so it is gone again.
    assert {p["symbol"]: p["action"] for p in extra} == {"TXN": "increase", "ASML": "hold"}
    assert all(p["comparison_verified"] and p["weight_pct"] < 0.1 for p in extra)
    assert not any("kept_for_scan" in p for p in rows[0]["positions"])
    assert fund_moves(rows, SCANNED) == {"TXN": (1, 1), "ASML": (0, 1)}
    _, before = _import(monkeypatch, **_small_lines(scanned=None))
    assert not any(p.get("comparison_only") for p in before[0]["positions"])


def test_a_row_is_read_again_only_when_the_scan_list_changed_or_a_lookup_failed(monkeypatch):
    _, rows = _import(monkeypatch, **_small_lines())
    assert _import(monkeypatch, stored=rows, **_small_lines())[0]["current"] == 1
    wider = {**SCANNED, "NVDA": "Nvidia"}
    assert _import(monkeypatch, stored=rows, **_small_lines(scanned=wider))[0]["written"] == 1
    _, unanswered = _import(monkeypatch, **_small_lines(tickers="down"))
    assert "scan_list" not in unanswered[0]["positions"][0]
    assert _import(monkeypatch, stored=unanswered, **_small_lines())[0]["written"] == 1


def _txn(rows):
    return next(p for p in rows[0]["positions"] if p["symbol"] == "TXN")


def _after_a_price_fall(shares, splits, **more):
    """Texas Instruments went from 10 shares at $5 to `shares` at $1.25."""
    books = _small_lines(splits=splits, **more)
    old = "<value>100</value><shrsOrPrnAmt><sshPrnamt>20<"
    assert books["current"].count(old) == 2
    books["current"] = books["current"].replace(old, f"<value>{shares * 1.25:.0f}</value><shrsOrPrnAmt><sshPrnamt>{shares}<", 1)
    return books


def test_a_share_split_is_never_read_as_buying(monkeypatch):
    four_for_one = lambda symbol: [("2026-06-30", 3.0), ("2026-08-03", 4.0), ("2026-10-01", 2.0)]  # noqa: E731 - two fall outside the quarter
    for shares, action, net in ((40, "hold", 0), (80, "increase", 1), (20, "reduce", -1)):
        _, rows = _import(monkeypatch, **_after_a_price_fall(shares, four_for_one))
        assert (_txn(rows)["action"], _txn(rows)["prev_shares"]) == (action, 40)
        assert fund_moves(rows, SCANNED)["TXN"] == (net, 1)


def test_a_purchase_after_a_deep_fall_still_counts_when_no_split_happened(monkeypatch):
    _, rows = _import(monkeypatch, **_after_a_price_fall(40, lambda symbol: []))
    assert (_txn(rows)["action"], _txn(rows)["prev_shares"]) == ("increase", 10)
    assert fund_moves(rows, SCANNED)["TXN"] == (1, 1)


def test_an_unread_split_history_leaves_the_change_unchecked_and_is_asked_again(monkeypatch):
    def down(symbol):
        raise ConnectionError("down")

    _, rows = _import(monkeypatch, **_after_a_price_fall(40, down))
    assert not _txn(rows)["comparison_verified"] and "TXN" not in fund_moves(rows, SCANNED)
    assert "scan_list" not in rows[0]["positions"][0]
    assert _import(monkeypatch, stored=rows, **_after_a_price_fall(40, lambda symbol: []))[0]["written"] == 1


def test_less_than_one_share_counts_on_the_cover_and_is_no_holding(monkeypatch):
    xml = PREVIOUS.replace("</informationTable>", line("STATE STR SPDR", "78462F103", 344, 0) + "</informationTable>")
    _, rows = _import(monkeypatch, previous=xml, previous_cover=_cover("06-30-2026", 4))
    assert any(p["comparison_verified"] for p in rows[0]["positions"])
    assert not any(p["cusip"] == "78462F103" for p in rows[0]["positions"])
    option = line("STATE STR SPDR", "78462F103", 344, 0, put_call="Call")
    counts, rows = _import(monkeypatch, previous=PREVIOUS.replace("</informationTable>", option + "</informationTable>"))
    assert counts["failed"] == 1 and not rows


def test_two_lots_that_read_the_same_count_only_when_the_cover_counts_both(monkeypatch):
    lot = line("BROADCOM INC", "11135F101", 900, 5, put_call="Call")
    xml = CURRENT.replace("</informationTable>", lot + lot + "</informationTable>")
    counts, rows = _import(monkeypatch, current=xml, current_cover=_cover("09-30-2026", 8))
    assert counts["written"] == 1 and rows[0]["shares_value_usd"] == 1_304_000
    assert next(o for o in rows[0]["options"] if o["kind"] == "call")["value_usd"] == 1_800
    counts, rows = _import(monkeypatch, current=xml, current_cover=_cover("09-30-2026", 7))
    assert counts["failed"] == 1 and not rows


def test_a_company_registered_abroad_is_looked_up_by_its_cins():
    asked = []

    def post(jobs):
        asked.extend(j["idType"] for j in jobs)
        return [{"data": [{"ticker": "X", "securityType": "NY Reg Shrs"}]} for _ in jobs]

    assert figi_symbols(["882508104", "N07059210"], post) == {"882508104": "X", "N07059210": "X"}
    assert asked == ["ID_CUSIP", "ID_CINS"]


def test_a_run_that_only_looks_writes_nothing(monkeypatch):
    fresh = []
    counts, written = _import(monkeypatch, **_small_lines(keep=fresh.append))
    assert counts["written"] == 1 and written == [] and len(fresh) == 1


def test_an_issuer_is_asked_about_by_its_first_word_and_the_next_letter():
    names = {"TEXAS INSTRS INC", "TEXAS ROADHOUSE INC", "ASML HOLDING N V", "ALPHABET INC", "INTEL CORP", ""}
    assert issuers_to_ask(names, {**SCANNED, "GOOG": "Alphabet Class C"}, {}) == {"TEXAS INSTRS INC", "ASML HOLDING N V", "ALPHABET INC"}
    assert issuers_to_ask({"C3 AI INC", "C3.AI INC", "C3 BANCORP"}, {"AI": "C3.ai"}, {}) == {"C3 AI INC", "C3.AI INC"}


def test_a_failed_lookup_of_a_listed_holding_is_asked_again_too(monkeypatch):
    _, rows = _import(monkeypatch, scanned={"ZZZ": "Nobody Holds This"}, tickers="down")
    assert "scan_list" not in rows[0]["positions"][0]


def test_all_exits_beyond_rank_15_while_display_and_lookups_remain_bounded(monkeypatch):
    prev = [line(f"Company {i}", f"{i:09}", 1000 - i, i) for i in range(1, 101)]
    seen = []
    counts, rows = _import(monkeypatch, previous=table(*prev), previous_cover=_cover("06-30-2026", 100), seen=seen)
    assert counts["written"] == 1
    positions = rows[0]["positions"]
    assert sum(p["action"] == "exit" for p in positions) == 100
    assert sum(not p.get("comparison_only") for p in positions) == 15 + 3
    assert len(seen) <= 15 + 3 + 10
    p = next(p for p in positions if p["cusip"] == "000000020")
    assert p["action"] == "exit" and p["comparison_only"] and p["comparison_verified"]
    assert p["previous_period_end"] == "2026-06-30" and p["previous_accession"] == "0000000001-26-000001"
    assert p["prev_shares"] == 20 and p["weight_pct"] == 0
    assert p["prev_weight_pct"] == round(980 * 100 / sum(range(900, 1000)), 6)


def test_extra_changes_require_material_weight_in_either_full_share_book():
    def make(rows):
        return aggregate(parse_info_table(table(*(line(c, c, v, n) for c, v, n in rows)), "2026-09-30"))

    prev = make([("A", 985, 100), ("B", 10, 10), ("C", 5, 1)])
    cur = make([("A", 980, 100), ("B", 1, 1), ("C", 10, 2), ("D", 5, 1), ("E", 4, 1)])
    positions = build_positions(cur, prev, top=1)["positions"]
    assert [(p["cusip"], p["action"]) for p in positions if p.get("comparison_only")] == [
        ("C", "increase"), ("D", "new"), ("B", "reduce")]
    assert [p["cusip"] for p in build_positions(cur, None, top=1)["positions"]] == ["A"]


def test_empty_books_debt_and_options_cannot_manufacture_exits(monkeypatch):
    for unit, option, action in [("SH", "Call", "options_only"), ("SH", "Put", "options_only"), ("PRN", None, "unknown")]:
        position = line("INTEL", "458140100", 0, 10, unit=unit, put_call=option)
        xml = CURRENT.replace("</informationTable>", position + "</informationTable>")
        _, rows = _import(monkeypatch, current=xml, current_cover=_cover("09-30-2026", 7))
        intel = next(p for p in rows[0]["positions"] if p["cusip"] == "458140100")
        assert intel["action"] == action and not intel["comparison_verified"]
        _, rows = _import(monkeypatch, current=table(position), current_cover=_cover("09-30-2026", 1))
        assert rows[0]["positions"] == []


def test_reject_bad_rows_and_ignore_incomplete_or_mismatched_reports(monkeypatch):
    for bad in (CURRENT.replace("4000", "NaN", 1), CURRENT.replace("67066G104", "", 1),
                CURRENT.replace("Put", "bad"), table(*[line("NVIDIA", "67066G104", 10, 1)] * 2)):
        counts, rows = _import(monkeypatch, current=bad)
        assert counts["failed"] == 1 and not rows
    cover = _cover("09-30-2026", 6)
    for invalid in (_cover("09-30-2026", 7), _cover("09-30-2026", 6, 2), _cover("03-31-2026", 6),
                    cover.replace(b"false", b"true"), cover.replace(b"HOLDINGS", b"COMBINATION"),
                    cover.replace(b"LIVE", b"TEST"), cover.replace(b"13F-HR", b"13F-HR/A")):
        _, rows = _import(monkeypatch, current_cover=invalid)
        assert all(not p["comparison_verified"] and p["action"] == "unknown" for p in rows[0]["positions"])
    _, rows = _import(monkeypatch, previous_cover=_cover("06-30-2026", 4))
    assert all(not p["comparison_verified"] and p["action"] == "unknown" for p in rows[0]["positions"])


def test_upgrade_existing_accession_once_and_recheck_prior_changes_and_gaps(monkeypatch):
    old = {"manager_id": "m1", "period_end": "2026-09-30", "accession": "0000000001-26-000002",
           "positions": [{"cusip": "11135F101"}]}
    _, rows = _import(monkeypatch, stored=[old])
    assert len(rows) == 1
    pos = {p["cusip"]: p for p in rows[0]["positions"]}
    assert pos["11135F101"]["comparison_verified"] and pos["11135F101"]["prev_weight_pct"] == 50
    assert not pos["67066G104"]["comparison_verified"]  # also reports puts
    assert _import(monkeypatch, stored=rows)[0]["current"] == 1
    subs = json.loads(fake_get("submissions"))
    recent = subs["filings"]["recent"]
    recent["accessionNumber"][1] = "0000000001-26-000003"
    _, refreshed = _import(monkeypatch, stored=rows, subs=subs)
    assert refreshed[0]["positions"][0]["previous_accession"] == "0000000001-26-000003"
    recent["reportDate"][1] = "2026-03-31"
    _, gap = _import(monkeypatch, stored=refreshed, subs=subs)
    assert all(p["action"] == "unknown" and not p["comparison_verified"] for p in gap[0]["positions"])


def test_supplement_and_restatement_both_invalidate_cached_comparison(monkeypatch):
    _, rows = _import(monkeypatch)
    subs = json.loads(fake_get("submissions"))
    recent = subs["filings"]["recent"]
    for key, value in zip(("form", "accessionNumber", "filingDate", "reportDate"),
                          ("13F-HR/A", "0000000001-26-000003", "2026-11-20", "2026-06-30")):
        recent[key].append(value)
    for kind in ("RESTATEMENT", "NEW HOLDINGS"):
        doc = f"<amendmentType>{kind}</amendmentType>".encode()
        _, refreshed = _import(monkeypatch, stored=rows, subs=subs, previous_cover=doc)
        assert all(p["action"] == "unknown" and not p["comparison_verified"] for p in refreshed[0]["positions"])


def _amended_current_quarter(*rows):
    subs = json.loads(fake_get("submissions"))
    for row in rows:
        for key, value in zip(("form", "accessionNumber", "filingDate", "reportDate"), row):
            subs["filings"]["recent"][key].append(value)
    return subs


def test_a_later_filing_that_repeats_a_holding_is_named_once_and_never_used(monkeypatch):
    _, before = _import(monkeypatch)
    assert "added_later" not in before[0]["positions"][0]
    subs = _amended_current_quarter(("13F-HR/A", "0000000001-26-000003", "2026-11-20", "2026-09-30"))
    doc = b"<amendmentType>NEW HOLDINGS</amendmentType>"
    _, rows = _import(monkeypatch, stored=before, subs=subs, previous_cover=doc)
    assert rows[0]["accession"] == "0000000001-26-000002"
    assert rows[0]["positions"][0]["added_later"] == [{"accession": "0000000001-26-000003", "filing_date": "2026-11-20", "counted": False}]
    assert sum("added_later" in p for p in rows[0]["positions"]) == 1
    assert {p["cusip"] for p in rows[0]["positions"]} <= {p["cusip"] for p in before[0]["positions"]}
    # Stored once: the same filings the next night write nothing.
    assert _import(monkeypatch, stored=rows, subs=subs, previous_cover=doc)[0]["current"] == 1


def _add_later(monkeypatch, tables, *, stored=(), down=False, current=CURRENT):
    """One import where each later filing (accession ending) of the current quarter has its own table."""
    subs = _amended_current_quarter(*[("13F-HR/A", f"0000000001-26-00000{n}", f"2026-11-2{n}", "2026-09-30") for n in tables])
    monkeypatch.setattr("workers.investor_filings.main.roster", lambda: [{"id": "m1", "cik": 1}])

    def get(url):
        if "submissions" in url:
            return json.dumps(subs).encode()
        n = next((n for n in tables if f"00000000012600000{n}" in url), None)
        if n and url.endswith("primary_doc.xml"):
            return b"<amendmentType>NEW HOLDINGS</amendmentType>"
        if n and not url.endswith("index.json"):
            if down:
                raise OSError("down")
            return tables[n].encode()
        if "000000000126000002" in url and not url.endswith(("index.json", "primary_doc.xml")):
            return current.encode()
        return b"{}" if url.endswith("company_tickers.json") else fake_get(url)

    client = Client(stored)
    return run(client, get, lambda jobs: [{"data": [{"ticker": "T", "securityType": "Common Stock"}]} for _ in jobs]), client.written


INTEL = line("INTEL CORP", "458140100", 696_000, 10_000)


def test_holdings_a_later_filing_adds_join_the_book_with_their_own_day(monkeypatch):
    _, before = _import(monkeypatch)
    _, rows = _add_later(monkeypatch, {3: table(INTEL)}, stored=before)
    row, book = rows[0], {p["cusip"]: p for p in rows[0]["positions"]}
    assert row["accession"] == "0000000001-26-000002" and row["filing_date"] == "2026-11-16"
    assert row["shares_value_usd"] == before[0]["shares_value_usd"] + 696_000 == 2_000_000
    assert book["458140100"]["weight_pct"] == 34.8 and book["11135F101"]["weight_pct"] == 50
    assert book["458140100"]["filed_later"] == "2026-11-23"
    assert book["458140100"]["filed_later_accession"] == "0000000001-26-000003"
    assert [c for c, p in book.items() if "filed_later" in p] == ["458140100"]
    assert row["positions"][0]["added_later"] == [{"accession": "0000000001-26-000003", "filing_date": "2026-11-23", "counted": True}]
    # A book with a part filed later is never called a change on the quarter before.
    assert all(p["action"] == "unknown" and not p["comparison_verified"] for p in row["positions"])
    assert _add_later(monkeypatch, {3: table(INTEL)}, stored=rows)[0]["current"] == 1


@pytest.mark.parametrize("bad", [
    table(INTEL, line("BROADCOM INC", "11135F101", 100_000, 500)), table(INTEL).replace("696000", "NaN"), "<not xml",
], ids=["one security is already in the book", "a line cannot be read", "the table cannot be read"])
def test_a_later_filing_is_added_whole_or_not_at_all(monkeypatch, bad):
    _, before = _import(monkeypatch)
    _, rows = _add_later(monkeypatch, {3: bad})
    assert rows[0]["shares_value_usd"] == before[0]["shares_value_usd"]
    assert "458140100" not in {p["cusip"] for p in rows[0]["positions"]}
    assert rows[0]["positions"][0]["added_later"][0]["counted"] is False


def test_a_later_filing_is_read_in_the_units_of_the_first(monkeypatch):
    # Half a million dollars of a 50 cent share, in dollars like the book: alone it would look like thousands.
    _, rows = _add_later(monkeypatch, {3: table(line("PENNY CO", "111111111", 500_000, 1_000_000))})
    assert {p["cusip"]: p["value_usd"] for p in rows[0]["positions"]}["111111111"] == 500_000
    # A fund that files in thousands, and a US$1,200 share: alone it would look like dollars.
    book = table(line("ONE CO", "222222222", 50_000, 1_000_000), line("TWO CO", "333333333", 30_000, 1_000_000))
    _, rows = _add_later(monkeypatch, {3: table(line("DEAR CO", "444444444", 120_000, 100_000))}, current=book)
    assert {p["cusip"]: p["value_usd"] for p in rows[0]["positions"]} == {"222222222": 50_000_000, "333333333": 30_000_000, "444444444": 120_000_000}
    assert rows[0]["shares_value_usd"] == 200_000_000


def test_the_same_holding_in_two_later_filings_is_counted_once_from_the_first(monkeypatch):
    _, rows = _add_later(monkeypatch, {3: table(INTEL), 4: table(INTEL)})
    assert rows[0]["shares_value_usd"] == 2_000_000
    assert [(f["accession"][-1], f["counted"]) for f in rows[0]["positions"][0]["added_later"]] == [("4", False), ("3", True)]


def test_a_later_filing_that_cannot_be_fetched_leaves_the_stored_row_alone(monkeypatch):
    _, before = _import(monkeypatch)
    counts, rows = _add_later(monkeypatch, {3: table(INTEL)}, stored=before, down=True)
    assert rows == [] and counts["failed"] == 0


def test_a_row_stored_before_later_holdings_were_counted_is_read_once_more(monkeypatch):
    _, rows = _add_later(monkeypatch, {3: table(INTEL)})
    old = json.loads(json.dumps(rows))
    del old[0]["positions"][0]["added_later"][0]["counted"]
    assert _add_later(monkeypatch, {3: table(INTEL)}, stored=old)[0]["written"] == 1


def test_an_addition_to_the_quarter_before_is_not_named_on_this_one(monkeypatch):
    subs = _amended_current_quarter(("13F-HR/A", "0000000001-26-000003", "2026-11-20", "2026-06-30"))
    _, rows = _import(monkeypatch, subs=subs, previous_cover=b"<amendmentType>NEW HOLDINGS</amendmentType>")
    assert "added_later" not in rows[0]["positions"][0]


def test_changed_identifier_or_issuer_has_no_verified_move(monkeypatch):
    xml = CURRENT.replace("TESLA INC", "Intel Corp").replace("BROADCOM INC", "New Holding")
    _, rows = _import(monkeypatch, current=xml)
    assert all(not p["comparison_verified"] for p in rows[0]["positions"])
