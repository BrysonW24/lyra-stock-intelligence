"""The price a score is worked out from.

The source sends the same close with different far decimals from one read to the next (197.14 and 197.1400006), and a
rule that asks "did it rise?" gave ten points for that (PTC, 1 Jan 2027).

The app does the same sums in src/lib/market/settled-price.ts. contracts/level-close-vectors.json holds both to the same
answers, so change the two together.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

# Two equal closes leave RSI level, but the arithmetic can leave about 0.00000000000002 between the two.
LEVEL = 1e-9


def settled_price(prices: pd.Series) -> pd.Series:
    """Three decimals from 100, four below it: finer than any price these names trade at, coarser than the noise."""
    scale = np.where(prices >= 100, 1_000.0, 10_000.0)
    return np.floor(prices * scale + 0.5) / scale


def settled_change(changes: pd.Series) -> pd.Series:
    """A change in an indicator, or exactly 0 when it did not move. A missing one stays missing."""
    return changes.mask(changes.abs() < LEVEL, 0.0)
