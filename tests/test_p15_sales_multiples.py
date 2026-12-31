"""Synthetic P/S flag controls. Keep other multiples absent unless testing a conflict."""
from workers.fundamentals_worker.fundamentals_provider import fundamentals_from_finnhub
from workers.fundamentals_worker.valuation_engine import compute_valuation


def _metrics(ps, **other):
    row = fundamentals_from_finnhub("S0", {}, {"grossMarginTTM": 40, "psTTM": ps, **other})
    assert row is not None
    return compute_valuation(row)


def test_nonpositive_sales_multiple_cannot_create_a_cheap_flag():
    for value in (0, -0.001, -2):
        assert _metrics(value).valuation_flag == _metrics(None).valuation_flag, value


def test_negative_sales_multiple_cannot_cancel_a_rich_earnings_flag():
    earnings = dict(peTTM=30, epsGrowthTTMYoy=10)
    assert _metrics(None, **earnings).valuation_flag == "rich"
    assert _metrics(-2, **earnings).valuation_flag == "rich"


def test_valid_sales_multiples_keep_their_scale_and_thresholds():
    for value, flag in ((0.0499, "cheap"), (2, "fair"), (10, "fair"), (28.4, "rich")):
        result = _metrics(value)
        assert result.price_to_sales == value
        assert result.valuation_flag == flag
