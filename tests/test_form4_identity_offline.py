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
