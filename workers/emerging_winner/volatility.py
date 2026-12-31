"""How much a share price has been swinging: the simplest ranking the model has to beat.

A share that swings a lot doubles more often than a calm one with no insight involved, so beating a random pick is not
enough. The backtest and the nightly job both work it out here, so the two comparisons are the same one.
"""
from __future__ import annotations

import math
from typing import Optional, Sequence

WINDOW_BARS = 63  # fixed 2026-08-02: the last three months of trading, as a yearly figure
MIN_BARS = 40


def trailing_volatility(closes: Sequence[Optional[float]]) -> Optional[float]:
    """The yearly volatility of the last three months of closes, oldest first. None when there are too few to say."""
    window = closes[-(WINDOW_BARS + 1):]
    moves = [math.log(b / a) for a, b in zip(window, window[1:]) if a and b and a > 0 and b > 0]
    if len(moves) < MIN_BARS:
        return None
    average = sum(moves) / len(moves)
    return math.sqrt(sum((x - average) ** 2 for x in moves) / max(1, len(moves) - 1)) * math.sqrt(252.0)
