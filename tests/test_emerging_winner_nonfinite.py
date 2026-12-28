"""Offline feature-boundary regression for nonfinite provider readings."""
import math

from workers.emerging_winner.finite_features import omit_nonfinite_features


def test_nonfinite_readings_are_explicitly_unavailable(caplog):
    features = {
        "market_cap": math.inf,
        "volume_ratio": math.nan,
        "fundamentals": {"revenue_growth_yoy": -math.inf, "cash": 12.0},
        "rsi": 42.0,
    }
    with caplog.at_level("WARNING"):
        omit_nonfinite_features(features, "TEST")
    assert features == {"fundamentals": {"cash": 12.0}, "rsi": 42.0}
    assert "market_cap" in caplog.text
    assert "volume_ratio" in caplog.text
    assert "fundamentals.revenue_growth_yoy" in caplog.text
