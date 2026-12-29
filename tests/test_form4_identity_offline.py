import json

from workers.emerging_winner.form4_source import fetch_form4_parsed, form4_issuer_matches
from workers.insider_buys.main import purchases_for

ACC = '0000000077-26-000001'
DOC = 'form4.xml'
XML = '<ownershipDocument><issuer><issuerCik>77</issuerCik></issuer></ownershipDocument>'


def test_issuer_is_not_reporting_person():
    assert form4_issuer_matches(XML, 77)
    assert not form4_issuer_matches(XML, 78)
    assert not form4_issuer_matches('<ownershipDocument><reportingOwner><reportingOwnerId><rptOwnerCik>77</rptOwnerCik></reportingOwnerId></reportingOwner></ownershipDocument>', 77)


def test_cache_requires_bound_issuer_accession_and_document(tmp_path):
    folder = tmp_path / 'form4'
    folder.mkdir()
    path = folder / '000000007726000001.json'
    base = {'net_usd': 12, 'transactions': []}
    for identity in (None, {'issuer_cik': 78, 'accession': ACC, 'document': DOC},
                     {'issuer_cik': 77, 'accession': ACC, 'document': 'other.xml'}):
        path.write_text(json.dumps({**base, **({'identity': identity} if identity else {})}))
        assert fetch_form4_parsed(77, ACC, DOC, str(tmp_path), cached_only=True) is None
    path.write_text(json.dumps({**base, 'identity': {'issuer_cik': 77, 'accession': ACC, 'document': DOC}}))
    assert fetch_form4_parsed(77, ACC, DOC, str(tmp_path), cached_only=True)['net_usd'] == 12


def test_insider_writer_rejects_wrong_issuer_without_purchase(tmp_path):
    bundle = {'filings': {'recent': {'form': ['4/A'], 'filingDate': ['2026-12-01'], 'accessionNumber': [ACC], 'primaryDocument': [DOC]}}}
    rows, failed = purchases_for('EX', 77, '2026-11-01', lambda _: bundle,
                                 lambda _: XML.replace('<issuerCik>77', '<issuerCik>78'), lambda: None)
    assert rows == [] and failed == 1


def test_repeated_malformed_and_boolean_issuer_refused():
    assert not form4_issuer_matches('<ownershipDocument><issuer><issuerCik>77</issuerCik><issuerCik>77</issuerCik></issuer></ownershipDocument>', 77)
    assert not form4_issuer_matches('<ownershipDocument><issuer><issuerCik>bad</issuerCik></issuer></ownershipDocument>', 77)
    assert not form4_issuer_matches(XML, True)


def test_mocked_fetch_writes_identity_then_reads_offline(tmp_path, monkeypatch):
    from workers.emerging_winner import form4_source
    from io import BytesIO

    class Reply:
        def geturl(self): return 'https://www.sec.gov/Archives/edgar/data/77/000000007726000001/form4.xml'
        def __enter__(self): return self
        def read(self): return XML.encode()
        def __exit__(self, *_): return False

    monkeypatch.setattr(form4_source.urllib.request, 'urlopen', lambda *_a, **_k: Reply())
    parsed = fetch_form4_parsed(77, ACC, DOC, str(tmp_path))
    assert parsed['identity'] == {'issuer_cik': 77, 'accession': ACC, 'document': DOC}
    assert fetch_form4_parsed(77, ACC, DOC, str(tmp_path), cached_only=True) == parsed
    assert fetch_form4_parsed(77, ACC, 'other.xml', str(tmp_path), cached_only=True) is None
    assert fetch_form4_parsed(78, ACC, DOC, str(tmp_path), cached_only=True) is None


def test_redirect_to_another_document_is_unavailable(tmp_path, monkeypatch):
    from workers.emerging_winner import form4_source

    class Redirect:
        def __enter__(self): return self
        def __exit__(self, *_): return False
        def geturl(self): return 'https://www.sec.gov/Archives/edgar/data/77/000000007726000002/form4.xml'
        def read(self): raise AssertionError('redirected document must not be parsed')

    monkeypatch.setattr(form4_source.urllib.request, 'urlopen', lambda *_a, **_k: Redirect())
    assert fetch_form4_parsed(77, ACC, DOC, str(tmp_path)) is None
    assert not (tmp_path / 'form4' / '000000007726000001.json').exists()


def test_mixed_valid_and_legacy_window_withholds_partial_net(tmp_path):
    from workers.emerging_winner.form4_source import sponsorship_features
    folder = tmp_path / 'form4'
    folder.mkdir()
    first = {'net_usd': 100, 'transactions': [], 'identity': {'issuer_cik': 77, 'accession': ACC, 'document': DOC}}
    (folder / '000000007726000001.json').write_text(json.dumps(first))
    old = {'net_usd': -500, 'transactions': []}
    (folder / '000000007726000002.json').write_text(json.dumps(old))
    bundle = {'form4_index': [
        {'filed': '2026-12-01', 'accession': ACC, 'doc': DOC},
        {'filed': '2026-12-02', 'accession': '0000000077-26-000002', 'doc': DOC},
    ]}
    assert sponsorship_features(77, bundle, str(tmp_path), as_of='2026-12-10', cached_only=True) is None
    # Online path is also unavailable, without trying to refresh legacy entries.
    assert sponsorship_features(77, bundle, str(tmp_path), as_of='2026-12-10') is None
