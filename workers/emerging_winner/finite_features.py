"""Source-feature availability boundary for Emerging Winner."""
import logging
import math

logger = logging.getLogger(__name__)

def omit_nonfinite_features(features: dict, symbol: str) -> None:
    """An infinite/NaN provider value is unavailable evidence, not a measured feature."""
    omitted: list[str] = []

    def visit(values: dict, prefix: str = "") -> None:
        for key, value in list(values.items()):
            path = f"{prefix}.{key}" if prefix else key
            if isinstance(value, dict):
                visit(value, path)
            elif isinstance(value, float) and not math.isfinite(value):
                del values[key]
                omitted.append(path)

    visit(features)
    if omitted:
        logger.warning("%s: nonfinite source features unavailable: %s", symbol, ", ".join(omitted))
