"""The scanner's half of contracts/level-close-vectors.json: one close, sent with different far decimals, is one score.

The app is held to the same answers by src/lib/__tests__/level-close.test.ts.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import pytest

from workers.stock_scanner.indicators import calculate_indicators
from workers.stock_scanner.models import Candle
from workers.stock_scanner.settled_price import settled_change, settled_price
from workers.stock_scanner.signal_engine import calculate_score

VECTORS = json.loads((Path(__file__).resolve().parents[1] / "contracts" / "level-close-vectors.json").read_text())


def _candles(last_close: float) -> list[Candle]:
    bars = [*VECTORS["bars"][:-1], [*VECTORS["bars"][-1][:3], last_close, VECTORS["bars"][-1][4]]]
    return [
        Candle(VECTORS["symbol"], "1h", datetime.fromtimestamp(stamp, timezone.utc), opened, high, low, close, close, volume, "fixture")
        for stamp, (opened, high, low, close, volume) in zip(VECTORS["stamps"], bars, strict=True)
    ]


def test_prices_settle_to_the_shared_answers() -> None:
    sent, settled = zip(*VECTORS["prices"])
    assert settled_price(pd.Series(sent)).tolist() == list(settled)


@pytest.mark.parametrize("last_close", VECTORS["last_closes"])
def test_a_level_close_is_not_a_rise(last_close: float) -> None:
    *_, previous, latest = calculate_indicators(_candles(last_close))
    score = calculate_score(latest, previous)
    assert latest.rsi_delta_1 == 0
    assert (score.final_score, score.rsi_score) == (VECTORS["expect"]["score"], VECTORS["expect"]["rsi_score"])


def test_one_cent_is_still_a_rise() -> None:
    *_, previous, latest = calculate_indicators(_candles(197.15))
    assert latest.rsi_delta_1 > 0
    assert calculate_score(latest, previous).rsi_score == VECTORS["expect"]["rsi_score"] + 10


def test_a_missing_change_stays_missing() -> None:
    assert settled_change(pd.Series([None, 1e-14, -1e-14, 0.5], dtype=float)).fillna(-9).tolist() == [-9, 0, 0, 0.5]
