"""From statement to price ratio, on thirty real company years. The printed figures are the answer key in
`src/lib/sec/__tests__/fixtures/company-periods.printed.json`, checked against the reports by lanes that built no reader.
`tests/fixtures/company-ratio.facts.json` is a cut of SEC's public company facts, read on 31 Dec 2026, with the row the
nightly job would keep on the day each yearly report was filed. This holds the row to the rules and to the print;
`src/lib/sec/__tests__/company-ratio.test.ts` holds the ratio the app makes of it."""
import json
from pathlib import Path
from typing import Any

import pytest

from workers.company_value import rules

ROOT = Path(__file__).resolve().parents[1]
COMPANIES = {company["symbol"]: company for company in json.loads((ROOT / "tests/fixtures/company-ratio.facts.json").read_text(encoding="utf-8"))["companies"]}
PRINTED = json.loads((ROOT / "src/lib/sec/__tests__/fixtures/company-periods.printed.json").read_text(encoding="utf-8"))
YEARS = [pytest.param(printed, id=f"{printed['symbol']} {printed['periodEnd']}") for printed in PRINTED]
MILLION = 1_000_000

# AMD's yearly reports also give the last quarter's own average, in millions, and the rule takes the newest.
LAST_QUARTER = {("AMD", "2017-12-30"): 1037, ("AMD", "2018-12-29"): 1079, ("AMD", "2019-12-28"): 1188}
# Two loss years where the count and the loss a share do not make the loss, so no count is given.
NO_COUNT = {("WDC", "2024-06-28"), ("UBER", "2021-12-31")}


def known_on(company: dict[str, Any], day: str) -> dict[str, Any]:
    """The company's facts as they stood that day, in the shape SEC sends."""
    filings = company["filings"]

    def row(start: str, end: str, value: float, filing: int) -> dict[str, Any]:
        accession, filed, form = filings[filing]
        return {"start": start, "end": end, "val": value, "accn": accession, "filed": filed, "form": form}

    concepts = {
        tag: {"units": {unit: [row(*kept) for kept in rows if filings[kept[3]][1] <= day] for unit, rows in units.items()}}
        for tag, units in company["tags"].items()
    }
    return {"facts": {"us-gaap": concepts}}


def half(printed: dict[str, Any]) -> float:
    """Half of the last digit printed, in US$ millions: Snowflake prints thousands, the others millions."""
    return 0.5 if isinstance(printed["revenue"], int) else 0.0005


@pytest.mark.parametrize("printed", YEARS)
def test_the_year_kept_is_the_year_the_company_printed(printed: dict[str, Any]) -> None:
    company, end = COMPANIES[printed["symbol"]], printed["periodEnd"]
    kept, filed = company["rows"][end], company["filed"][end]
    facts = known_on(company, filed)

    year = rules.years_profit(facts, filed)
    assert (year["profit"], year["from"], year["to"]) == (kept["profit_usd"], kept["profit_from"], kept["profit_to"])
    assert year["to"] == end
    # Four quarters, each rounded by the company, can be a million away from the year it prints.
    assert abs(year["profit"] / MILLION - printed["netIncome"]) <= 1

    count = rules.diluted_average(facts, [], filed)
    assert (count and count[0]) == kept["diluted_shares"]
    if (printed["symbol"], end) in NO_COUNT:
        assert count is None
        assert printed["netIncome"] < 0
    else:
        assert count is not None
        assert abs(count[0] / MILLION - LAST_QUARTER.get((printed["symbol"], end), printed["dilutedShares"])) <= half(printed)
