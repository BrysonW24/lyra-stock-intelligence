"""Offline ranking contracts. No estimator, data load or scoring run."""

from itertools import permutations

import pytest

from workers.emerging_winner.train import average_precision, precision_at_k, precision_at_k_by_cohort


def test_partial_tie_and_full_threshold_are_independent_of_row_order():
    # One certain hit, then one place shared by a hit and a miss.
    for rows in permutations([(1, .9), (1, .8), (0, .8), (0, .1)]):
        y, scores = map(list, zip(*rows))
        assert precision_at_k(y, scores, .5) == (.75, 2)
        assert average_precision(y, scores) == pytest.approx(1/2 + (2/3)/2)


def test_tied_cohorts_and_volatility_scores():
    for rows in permutations([(1, 'A'), (0, 'A'), (0, 'B'), (1, 'B')]):
        y, cohorts = map(list, zip(*rows))
        scores = [1.25] * 4
        assert precision_at_k(y, scores) == (.5, 1)
        assert average_precision(y, scores) == .5
        block = precision_at_k_by_cohort(y, scores, cohorts)
        assert block['worst'] == block['mean'] == block['median'] == .5
        assert [c['k'] for c in block['per_cohort']] == [1, 1]


def test_absent_observations_are_distinct_from_observed_misses():
    assert precision_at_k([], []) == (None, 0)
    assert average_precision([], []) is None
    assert precision_at_k_by_cohort([], [], []) == {'n_cohorts': 0, 'per_cohort': []}
    assert precision_at_k([0], [0.]) == (0., 1)
    assert average_precision([0], [0.]) == 0.
    assert precision_at_k([1, 0, 1], [.9, .8, .1], 1.) == (2/3, 3)
    assert average_precision([1, 0, 1], [.9, .8, .1]) == pytest.approx(5/6)


@pytest.mark.parametrize('y,scores', [
    ([1], []), ([], [.1]), ([None], [.2]), ([True], [.2]), ([2], [.2]),
    ([1], [float('inf')]), ([1], [float('nan')]), ([0], [True]), ([1], [None]),
])
def test_no_silent_missing_or_invalid_rows(y, scores):
    for metric in (precision_at_k, average_precision):
        with pytest.raises(ValueError):
            metric(y, scores)
    with pytest.raises(ValueError):
        precision_at_k_by_cohort(y, scores, ['a'] * len(y))


@pytest.mark.parametrize('bad', [0, -1, 1.1, True, None, float('nan')])
def test_cutoff_and_cohorts_must_be_valid(bad):
    with pytest.raises(ValueError):
        precision_at_k([1], [.7], bad)
    with pytest.raises(ValueError):
        precision_at_k_by_cohort([1], [.7], [])
