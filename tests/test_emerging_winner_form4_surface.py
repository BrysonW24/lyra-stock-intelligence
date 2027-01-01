"""The live score's Form 4 source records reach the reader payload intact."""

import json

from workers.emerging_winner.engine import run_engine
from workers.emerging_winner.form4_source import parse_form4_xml, sponsorship_features


FORM4 = """<ownershipDocument>
<issuer><issuerCik>1234</issuerCik></issuer>
<nonDerivativeTable>
<nonDerivativeTransaction>
<transactionDate><value>2026-12-09</value></transactionDate>
<transactionCoding><transactionCode>P</transactionCode></transactionCoding>
<transactionAmounts>
<transactionShares><value>200</value></transactionShares>
<transactionPricePerShare><value>12.50</value></transactionPricePerShare>
<transactionAcquiredDisposedCode><value>A</value></transactionAcquiredDisposedCode>
</transactionAmounts>
</nonDerivativeTransaction>
</nonDerivativeTable>
</ownershipDocument>"""


def test_open_market_trade_reaches_latest_prediction_payload(tmp_path):
    parsed = parse_form4_xml(FORM4)
    assert parsed["transactions"] == [{
        "date": "2026-12-09", "side": "buy", "shares": 200.0,
        "price_usd": 12.5, "value_usd": 2500.0,
    }]
    parsed["read_at"] = "2026-12-11T00:00:00+00:00"
    parsed["identity"] = {"issuer_cik": 1234, "accession": "0001-26-000001", "document": "form4.xml"}
    cache = tmp_path / "form4"
    cache.mkdir()
    (cache / "000126000001.json").write_text(json.dumps(parsed))
    bundle = {"form4_index": [{"filed": "2026-12-10", "accession": "0001-26-000001", "doc": "xslF345X05/form4.xml"}]}

    sponsorship = sponsorship_features(1234, bundle, str(tmp_path), as_of="2026-12-11")
    filing = sponsorship["recent_filings"][0]
    assert filing["url"] == "https://www.sec.gov/Archives/edgar/data/1234/000126000001/form4.xml"
    assert filing["read_at"] == "2026-12-11T00:00:00+00:00"

    result = run_engine("TEST", {"sponsorship": sponsorship}, generated_at="2026-12-11T01:00:00+00:00")
    assert result.to_dict()["insider_filings"] == [filing]


def test_mismatched_company_cache_is_unavailable(tmp_path):
    parsed = parse_form4_xml(FORM4)
    parsed["identity"] = {"issuer_cik": 1234, "accession": "0001-26-000001", "document": "form4.xml"}
    cache = tmp_path / "form4"
    cache.mkdir()
    (cache / "000126000001.json").write_text(json.dumps(parsed))
    bundle = {"form4_index": [{"filed": "2026-12-10", "accession": "0001-26-000001", "doc": "form4.xml"}]}
    assert sponsorship_features(73124, bundle, str(tmp_path), as_of="2026-12-11", cached_only=True) is None


def test_missing_form4_source_stays_unavailable():
    result = run_engine("TEST", {}, generated_at="2026-12-11T01:00:00+00:00")
    assert result.to_dict()["insider_filings"] is None


def _window(tmp_path, count):
    """`count` cached filings in the 90-day window, one open-market purchase each."""
    cache = tmp_path / "form4"
    cache.mkdir()
    index = []
    for day in range(1, count + 1):
        parsed = {**parse_form4_xml(FORM4), "read_at": "2026-12-11T00:00:00+00:00", "identity": {"issuer_cik": 1234, "accession": f"0001-26-0000{day:02d}", "document": "form4.xml"}}
        (cache / f"0001260000{day:02d}.json").write_text(json.dumps(parsed))
        index.append({"filed": f"2026-12-{day:02d}", "accession": f"0001-26-0000{day:02d}", "doc": "form4.xml"})
    return {"form4_index": index}


def test_a_read_cut_short_keeps_how_many_filings_were_not_read(tmp_path):
    sponsorship = sponsorship_features(1234, _window(tmp_path, 8), str(tmp_path), as_of="2026-12-11")
    payload = run_engine("TEST", {"sponsorship": sponsorship}, generated_at="2026-12-11T01:00:00+00:00").to_dict()
    assert len(payload["insider_filings"]) == 6
    assert payload["insider_filings_not_read"] == 2


def test_a_whole_read_and_an_empty_window_leave_nothing_unread(tmp_path):
    whole = sponsorship_features(1234, _window(tmp_path, 6), str(tmp_path), as_of="2026-12-11")
    empty = sponsorship_features(1234, {"form4_index": []}, str(tmp_path), as_of="2026-12-11")
    for sponsorship, kept in ((whole, 6), (empty, 0)):
        payload = run_engine("TEST", {"sponsorship": sponsorship}, generated_at="2026-12-11T01:00:00+00:00").to_dict()
        assert len(payload["insider_filings"]) == kept
        assert payload["insider_filings_not_read"] == 0


def test_with_no_filing_details_the_count_is_unknown_not_zero():
    payload = run_engine("TEST", {}, generated_at="2026-12-11T01:00:00+00:00").to_dict()
    assert payload["insider_filings_not_read"] is None


def _with_owner(relationship: str, owners: int = 1) -> str:
    owner = f"<reportingOwner><reportingOwnerId><rptOwnerCik>1</rptOwnerCik></reportingOwnerId>{relationship}</reportingOwner>"
    return FORM4.replace("<nonDerivativeTable>", owner * owners + "<nonDerivativeTable>", 1)


def test_the_form_says_who_traded_and_an_officer_keeps_the_title_as_written():
    officer = "<reportingOwnerRelationship><isDirector>1</isDirector><isOfficer>true</isOfficer><officerTitle>  Chief  Executive Officer </officerTitle></reportingOwnerRelationship>"
    assert parse_form4_xml(_with_owner(officer))["role"] == {"kind": "officer", "title": "Chief Executive Officer"}
    untitled = "<reportingOwnerRelationship><isOfficer>1</isOfficer></reportingOwnerRelationship>"
    assert parse_form4_xml(_with_owner(untitled))["role"] == {"kind": "officer"}
    director = "<reportingOwnerRelationship><isDirector>1</isDirector><isOfficer>0</isOfficer></reportingOwnerRelationship>"
    assert parse_form4_xml(_with_owner(director))["role"] == {"kind": "director"}
    owner = "<reportingOwnerRelationship><isDirector>false</isDirector><isTenPercentOwner>1</isTenPercentOwner></reportingOwnerRelationship>"
    assert parse_form4_xml(_with_owner(owner))["role"] == {"kind": "large owner"}


def test_no_role_is_kept_when_the_form_ticks_none_or_only_other():
    assert "role" not in parse_form4_xml(FORM4)
    other = "<reportingOwnerRelationship><isOther>1</isOther><otherText>Former officer</otherText></reportingOwnerRelationship>"
    assert "role" not in parse_form4_xml(_with_owner(other))
    # The trades are kept either way.
    assert len(parse_form4_xml(_with_owner(other))["transactions"]) == 1


def test_a_joint_filing_takes_the_first_owner():
    first = "<reportingOwnerRelationship><isDirector>1</isDirector></reportingOwnerRelationship>"
    second = "<reportingOwnerRelationship><isTenPercentOwner>1</isTenPercentOwner></reportingOwnerRelationship>"
    owners = "".join(f"<reportingOwner>{relation}</reportingOwner>" for relation in (first, second))
    assert "role" not in parse_form4_xml(FORM4.replace("<nonDerivativeTable>", owners + "<nonDerivativeTable>", 1))


def test_the_role_reaches_the_reader_payload_and_an_older_cached_filing_has_none(tmp_path):
    cache = tmp_path / "form4"
    cache.mkdir()
    director = "<reportingOwnerRelationship><isDirector>1</isDirector></reportingOwnerRelationship>"
    for key, text in (("000126000001", _with_owner(director)), ("000126000002", FORM4)):
        parsed = parse_form4_xml(text)
        parsed["read_at"] = "2026-12-11T00:00:00+00:00"
        parsed["identity"] = {"issuer_cik": 1234, "accession": f"0001-26-{key[-6:]}", "document": "form4.xml"}
        (cache / f"{key}.json").write_text(json.dumps(parsed))
    bundle = {"form4_index": [
        {"filed": "2026-12-10", "accession": "0001-26-000001", "doc": "form4.xml"},
        {"filed": "2026-12-09", "accession": "0001-26-000002", "doc": "form4.xml"},
    ]}
    filings = sponsorship_features(1234, bundle, str(tmp_path), as_of="2026-12-11")["recent_filings"]
    assert [filing.get("role") for filing in filings] == [{"kind": "director"}, None]
    result = run_engine("TEST", {"sponsorship": {"recent_filings": filings, "insider_net_buy_usd": 5000.0, "form4_filings_90d": 2}}, generated_at="2026-12-11T01:00:00+00:00")
    assert result.to_dict()["insider_filings"] == filings


def _coded(code: str, shares: str = "1,000", direction: str = "A", day: str = "2026-12-09") -> str:
    return (FORM4.replace(">P<", f">{code}<").replace("<value>200<", f"<value>{shares}<")
            .replace("<value>A<", f"<value>{direction}<").replace("2026-12-09", day))


def test_a_grant_is_kept_apart_and_is_never_a_trade():
    for code in "ACDEFGHIJKLMOUVWXZ":
        parsed = parse_form4_xml(_coded(code))
        assert (parsed["transactions"], parsed["n_transactions"], parsed["net_usd"]) == ([], 0, 0.0)
        assert parsed["other"] == [{"date": "2026-12-09", "code": code, "direction": "in", "shares": 1000.0}]
    assert parse_form4_xml(FORM4)["other"] == []
    # A purchase or sale that cannot be used is not turned into something else.
    assert parse_form4_xml(_coded("P", direction="D"))["other"] == []
    assert parse_form4_xml(_coded("F", shares="", direction=""))["other"] == [{"date": "2026-12-09", "code": "F", "direction": None, "shares": None}]


def test_grants_reach_the_payload_and_change_no_score(tmp_path):
    bundle = _window(tmp_path, 3)
    texts = {"01": FORM4, "02": _coded("A"), "03": _coded("F", "300", "D", "2026-12-20")}
    for day, text in texts.items():
        path = tmp_path / "form4" / f"0001260000{day}.json"
        path.write_text(json.dumps({**json.loads(path.read_text()), **parse_form4_xml(text)}))
    sponsorship = sponsorship_features(1234, bundle, str(tmp_path), as_of="2026-12-11")
    at = "2026-12-11T01:00:00+00:00"
    payload = run_engine("TEST", {"sponsorship": sponsorship}, generated_at=at).to_dict()
    url = "https://www.sec.gov/Archives/edgar/data/1234/0001260000{}/form4.xml"
    # The day after its own filing cannot be right, so it is left empty. The line is still what the form says.
    assert payload.pop("insider_other") == [
        {"date": None, "code": "F", "direction": "out", "shares": 300.0, "filed": "2026-12-03", "url": url.format("03")},
        {"date": None, "code": "A", "direction": "in", "shares": 1000.0, "filed": "2026-12-02", "url": url.format("02")},
    ]
    assert payload.pop("insider_other_not_kept") == 0
    assert len(payload["insider_filings"]) == 1 and sponsorship["insider_net_buy_usd"] == 2500.0

    without = {key: value for key, value in sponsorship.items() if key not in ("recent_other", "other_not_kept")}
    plain = run_engine("TEST", {"sponsorship": without}, generated_at=at).to_dict()
    assert (plain.pop("insider_other"), plain.pop("insider_other_not_kept")) == (None, None)
    assert plain == payload


def test_a_filing_cached_before_grants_were_kept_is_counted_as_not_known(tmp_path):
    bundle = _window(tmp_path, 2)
    path = tmp_path / "form4" / "000126000001.json"
    older = json.loads(path.read_text())
    del older["other"]
    path.write_text(json.dumps(older))
    sponsorship = sponsorship_features(1234, bundle, str(tmp_path), as_of="2026-12-11")
    payload = run_engine("TEST", {"sponsorship": sponsorship}, generated_at="2026-12-11T01:00:00+00:00").to_dict()
    assert (payload["insider_other"], payload["insider_other_not_kept"]) == ([], 1)
    assert len(payload["insider_filings"]) == 2  # its trades are still read
    empty = sponsorship_features(1234, {"form4_index": []}, str(tmp_path), as_of="2026-12-11")
    payload = run_engine("TEST", {"sponsorship": empty}, generated_at="2026-12-11T01:00:00+00:00").to_dict()
    assert (payload["insider_other"], payload["insider_other_not_kept"]) == ([], 0)


def test_the_company_on_file_reaches_the_payload_and_changes_no_score():
    company = {"name": "NORTHWIND ROBOTICS CORP", "sic": 3674, "industry": "Semiconductors & Related Devices", "exchange": "Nasdaq"}
    features = {"market_cap": 540_000_000, "liquidity": {"avg_dollar_volume": 7_380_000}}
    at = "2026-12-11T01:00:00+00:00"
    named = run_engine("TEST", {**features, "company": company}, generated_at=at).to_dict()
    unnamed = run_engine("TEST", features, generated_at=at).to_dict()
    assert named.pop("company") == company
    assert unnamed.pop("company") is None
    assert named == unnamed
