"""The valuation reader: which report a figure is taken from, and what it prints. No network."""
from workers.valuation import read_accounts as reader

AS_OF = "2026-12-24"


def row(value, filed, form="10-K", start="2025-01-01", end="2025-12-31", accn="a"):
    return {"val": value, "filed": filed, "form": form, "start": start, "end": end, "accn": accn}


def values(rows):
    return [found["val"] for found in reader.newest_reports(rows, AS_OF)]


def test_the_newest_report_of_a_period_wins_and_nothing_filed_later_is_used():
    assert values([row(10, "2026-02-17"), row(11, "2026-10-28", "10-Q"), row(12, "2027-02-17")]) == [11]


def test_a_proxy_statement_never_replaces_the_annual_report():
    # Arista's pay table gives 2025 net profit as 3511, in millions, two months after its annual report gave 3,511,400,000.
    assert values([row(3_511_400_000, "2026-02-17"), row(3511, "2026-04-16", "DEF 14A")]) == [3_511_400_000]


def test_a_figure_that_is_not_a_number_is_not_a_figure():
    assert values([row(None, "2026-02-17"), row(True, "2026-02-18"), row("5", "2026-02-19")]) == []


def test_a_balance_and_a_year_are_different_periods():
    found = reader.newest_reports([row(5, "2026-02-17", start=None), row(6, "2026-02-17")], AS_OF)
    assert [(one.get("start"), one["val"]) for one in found] == [(None, 5), ("2025-01-01", 6)]


def test_beta_is_the_slope_and_needs_a_year_of_weeks():
    days = [f"2025-{number:03}" for number in range(101)]
    market, company = [100.0], [50.0]
    for number in range(100):
        move = 0.02 if number % 3 else -0.03
        market.append(market[-1] * (1 + move))
        company.append(company[-1] * (1 + 1.8 * move))
    found = reader.beta(list(zip(days, company)), list(zip(days, market)))
    assert found["beta"] == 1.8 and found["weeks"] == 100 and found["standardError"] == 0
    assert reader.beta(list(zip(days, company))[:40], list(zip(days, market))) is None
