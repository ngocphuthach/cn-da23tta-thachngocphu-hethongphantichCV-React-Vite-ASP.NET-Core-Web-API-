import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from evaluate import keyword_predictions, metrics  # noqa: E402


class EvaluationTests(unittest.TestCase):
    def test_metrics(self):
        cases = [{'id': 'x', 'expectedVerifiedSkills': ['a', 'b']}, {'id': 'y', 'expectedVerifiedSkills': []}]
        result = metrics(cases, {'x': ['a', 'c'], 'y': []})
        self.assertEqual((result['tp'], result['fp'], result['fn']), (1, 1, 1))
        self.assertEqual(result['microF1'], 0.5)

    def test_keyword_is_baseline_not_evidence(self):
        case = {'cv': 'No experience with React Native.', 'candidateTerms': {'react-native': ['React Native']}}
        self.assertEqual(keyword_predictions(case), ['react-native'])
