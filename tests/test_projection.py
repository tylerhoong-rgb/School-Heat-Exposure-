from pathlib import Path
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from project_heat import replay


def test_replay_shifts_each_month_before_counting_hot_days_and_runs():
    observed = {2015: (np.array([[33., 33., 32., 31.]]), np.array([8, 8, 9, 9]))}
    delta = np.zeros((1, 12))
    delta[0, 8] = 1
    mean, counts, longest = replay(observed, [2015], delta)
    np.testing.assert_allclose(mean, [32.75])
    np.testing.assert_array_equal(counts, [[3, 0, 0]])
    np.testing.assert_array_equal(longest, [[3, 0, 0]])
