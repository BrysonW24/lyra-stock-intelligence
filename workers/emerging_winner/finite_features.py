"""Leave invalid measurements out before scoring and strict JSON persistence."""

import logging
import math

logger = logging.getLogger(__name__)


def _invalid(value: object) -> bool:
    if isinstance(value, dict):
        return any(_invalid(item) for item in value.values())
    if isinstance(value, (list, tuple)):
        return any(_invalid(item) for item in value)
    return isinstance(value, float) and not math.isfinite(value)


def finite_features(features: dict, symbol: str) -> dict:
    """Keep valid fields without editing shared source data or shortening a list of filings."""
    omitted: list[str] = []

    def clean(values: dict, prefix: str = "") -> dict:
        kept = {}
        for key, value in values.items():
            path = f"{prefix}.{key}" if prefix else key
            if isinstance(value, dict):
                kept[key] = clean(value, path)
            elif _invalid(value):
                # A list missing a transaction would look complete. Omit that whole field.
                omitted.append(path)
            else:
                kept[key] = value
        return kept

    result = clean(features)
    if omitted:
        logger.warning("%s: nonfinite source features unavailable: %s", symbol, ", ".join(omitted))
    return result
