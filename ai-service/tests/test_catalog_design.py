import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]

class CatalogDesignTests(unittest.TestCase):
    def test_unique_codes_and_valid_links(self):
        base=json.loads((ROOT/'ai-service/jobs.json').read_text(encoding='utf-8'))
        add=json.loads((ROOT/'docs/catalog/career-catalog.json').read_text(encoding='utf-8'))
        skill_codes=[s['code'] for s in base['skills']+add['skills']]
        job_codes=[j['code'] for j in base['jobPositions']+add['positions']]
        self.assertEqual(len(skill_codes),len(set(skill_codes)))
        self.assertEqual(len(job_codes),len(set(job_codes)))
        linked=set()
        for job in add['positions']:
            self.assertTrue(any(s['isRequired'] for s in job['skills']))
            codes=[s['skillCode'] for s in job['skills']]
            self.assertEqual(len(codes),len(set(codes)))
            for s in job['skills']:
                self.assertIn(s['skillCode'],skill_codes)
                self.assertIn(s['importance'],range(1,6))
                self.assertIsInstance(s['isRequired'],bool)
                linked.add(s['skillCode'])
        self.assertTrue({s['code'] for s in add['skills']}<=linked)
    def test_sql_safe_default_and_revision(self):
        script=(ROOT/'docs/catalog/career-catalog-import.sql').read_text(encoding='utf-8')
        self.assertIn('DECLARE @Apply bit = 0',script)
        self.assertIn('IF @Apply=0',script)
        self.assertIn('Version=Version+1',script)
        self.assertIn('JOIN @InsertedJobs',script)
        self.assertNotIn('DELETE FROM DBO.',script.upper())
