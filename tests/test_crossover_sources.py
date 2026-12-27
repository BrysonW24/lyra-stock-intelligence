"""Row 526: a source is stored only when the story can show it, with a link that opens and the time it was read."""
from datetime import date

import pytest

from workers.crossover.main import insider_reading

TODAY = date(2026, 12, 11)


def purchase(owner, **over):
    return {"owner_cik": owner, "filed_on": "2026-12-09", "planned": False, "source_url": f"https://www.sec.gov/{owner}", "read_at": "2026-12-10T00:00:00Z", **over}


@pytest.mark.parametrize("gap", [{"read_at": None}, {"read_at": ""}, {"source_url": None}, {"source_url": "http://www.sec.gov/2"}])
def test_an_item_with_no_link_or_no_read_time_is_counted_but_never_listed(gap):
    reading = insider_reading("NVDA", [purchase("1"), purchase("2", **gap)], TODAY)
    assert reading.text.startswith("2 insiders")
    assert [source.url for source in reading.sources] == ["https://www.sec.gov/1"]


def test_a_family_with_nothing_to_open_is_not_a_source():
    reading = insider_reading("NVDA", [purchase("1", read_at=None), purchase("2", read_at=None)], TODAY)
    assert not reading.unusual
