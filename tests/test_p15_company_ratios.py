"""The stored company ratios: one P/E, no gap counted as a nought, and no loss called cheap. Figures are made up."""
import pytest

from workers.fundamentals_worker.fundamentals_provider import Fundamentals, fundamentals_from_finnhub
from workers.fundamentals_worker.valuation_engine import compute_valuation


def _from_finnhub(**metric):
    row = fundamentals_from_finnhub("S0", {}, {"grossMarginTTM": 40, **metric})
    assert row is not None
    return row


def _figures(**change) -> Fundamentals:
    figures = dict(
        symbol="S0", company_name="Example Co", sector="Technology", industry="Software", market_cap=None, enterprise_value=None,
        revenue=200.0, revenue_growth_yoy=30.0, gross_margin=50.0, operating_margin=None, net_income=None, free_cash_flow=20.0,
        ebitda=None, cash=None, debt=None, pe=None, forward_pe=None, price_to_sales=None, ev_to_ebitda=None, ev_to_revenue=None,
        eps_growth=None,
    )
    return Fundamentals(**{**figures, **change})


@pytest.mark.parametrize("main, stored", [(0, 0.0), (-12.5, -12.5), (None, None), ("n/a", None)])
def test_another_pe_never_stands_in_for_the_main_one(main, stored) -> None:
    assert _from_finnhub(peTTM=main, peBasicExclExtraTTM=25.0).pe == stored


@pytest.mark.parametrize("pe", [0, -0.5, -40])
def test_a_loss_or_a_nought_is_never_cheap(pe) -> None:
    assert compute_valuation(_from_finnhub(peTTM=pe, epsGrowthTTMYoy=20)).valuation_flag == "fair"
    # It cannot cancel what the sales multiple says either.
    assert compute_valuation(_from_finnhub(peTTM=pe, epsGrowthTTMYoy=20, psTTM=28)).valuation_flag == "rich"


def test_a_low_pe_is_still_cheap() -> None:
    assert compute_valuation(_from_finnhub(peTTM=10, epsGrowthTTMYoy=20)).valuation_flag == "cheap"


@pytest.mark.parametrize("missing", ["revenue_growth_yoy", "free_cash_flow", "revenue"])
def test_no_rule_of_40_when_a_part_is_missing(missing) -> None:
    metrics = compute_valuation(_figures(**{missing: None}))
    assert metrics.rule_of_40 is None and metrics.growth_durability_flag is None


def test_the_live_source_gives_no_free_cash_flow_so_no_rule_of_40() -> None:
    """Sales growth alone was stored under this name for every company."""
    metrics = compute_valuation(_from_finnhub(revenueGrowthTTMYoy=55))
    assert metrics.rule_of_40 is None and metrics.growth_durability_flag is None


def test_a_measured_nought_still_counts() -> None:
    assert compute_valuation(_figures(revenue_growth_yoy=0.0)).rule_of_40 == pytest.approx(10.0)
    assert compute_valuation(_figures(free_cash_flow=0.0)).rule_of_40 == pytest.approx(30.0)
