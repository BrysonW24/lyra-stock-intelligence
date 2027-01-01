"""Capped Form 4 reads must not become a full-window bullish net signal."""
from workers.emerging_winner import form4_source
from workers.emerging_winner.timing import _assess_network


def test_seventh_older_sale_reverses_six_recent_buys(monkeypatch, tmp_path):
    index = [
        {"filed": f"2026-08-{20-i:02}", "accession": f"000120000{i:04}", "doc": "f.xml"}
        for i in range(7)
    ]
    amounts = {entry["accession"]: (100_000.0 if i < 6 else -900_000.0)
               for i, entry in enumerate(index)}
    def fake_fetch(_cik, accession, _doc, _cache, **_kwargs):
        return {"net_usd": amounts[accession]}
    monkeypatch.setattr(form4_source, "fetch_form4_parsed", fake_fetch)
    bundle = {"form4_index": index}
    capped = form4_source.sponsorship_features(1200000, bundle, str(tmp_path), as_of="2026-08-21", max_docs=6)
    full = form4_source.sponsorship_features(1200000, bundle, str(tmp_path), as_of="2026-08-21", max_docs=7)
    cached = form4_source.sponsorship_features(1200000, bundle, str(tmp_path), as_of="2026-08-21", cached_only=True)
    assert full["insider_net_buy_usd"] == cached["insider_net_buy_usd"] == -300_000.0
    assert capped["form4_read_truncated_to"] == 6
    assert capped["form4_filings_90d"] == 7
    assert capped.get("insider_net_buy_usd") is None
    assert "buying" not in " ".join(_assess_network({"sponsorship": capped})[2]).lower()


def test_zero_and_missing_are_distinct(tmp_path):
    assert form4_source.sponsorship_features(1200000, {"form4_index": []}, str(tmp_path), as_of="2026-08-21") == {
        "insider_net_buy_usd": 0.0, "form4_filings_90d": 0}
    assert form4_source.sponsorship_features(1200000, {}, str(tmp_path), as_of="2026-08-21") is None


def test_legacy_partial_net_cannot_influence_timing_or_score():
    from workers.emerging_winner.domains import domain_sponsorship

    partial = {"form4_read_truncated_to": 6, "form4_filings_90d": 7}
    for amount in (600_000, -600_000):
        saved = {**partial, "insider_net_buy_usd": amount}
        fields = {"sponsorship": saved}
        domain = domain_sponsorship(fields)
        assert domain.coverage == "unavailable" and domain.score is None
        assert domain.subsignals[0].value is None
        assert _assess_network(fields) == ("not assessed", None, [])

        fund = {"institutional_ownership_change_pct": 4.0}
        mixed = {"sponsorship": {**saved, **fund}}
        assert domain_sponsorship(mixed).coverage == "partial"
        assert domain_sponsorship(mixed).score == domain_sponsorship({"sponsorship": fund}).score
        assert _assess_network(mixed) == _assess_network({"sponsorship": fund})


def test_no_flow_is_neither_buying_nor_selling():
    def assess(net):
        return _assess_network({"sponsorship": {"insider_net_buy_usd": net}})

    assert assess(0)[2] == []
    assert assess(-1)[1] < assess(0)[1] < assess(1)[1]
    assert "sellers" in " ".join(assess(-1)[2])
