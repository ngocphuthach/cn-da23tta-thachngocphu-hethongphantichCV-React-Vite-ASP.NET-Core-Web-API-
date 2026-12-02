import unittest
from cv_quality import evaluate_quality, split_sections

class CvQualityTests(unittest.TestCase):
    def test_complete_manual(self):
        sections = {'education':'Đại học công nghệ thông tin', 'skills':'C#, SQL Server, Git', 'projects':'Xây dựng hệ thống kiểm thử tự động với 20 ca kiểm thử.', 'objective':'Mong muốn phát triển theo hướng kỹ sư phần mềm.'}
        result = evaluate_quality(' '.join(sections.values()), sections)
        self.assertEqual(result['score'], 100)
        self.assertEqual(sum(x['weight'] for x in result['criteria']), 100)
    def test_insufficient(self):
        self.assertIsNone(evaluate_quality('CV')['score'])
    def test_no_fabricated_metric(self):
        data = {'projects':'Developed a web app for a university project in 2025.'}
        result = evaluate_quality(data['projects'], data)
        self.assertFalse(next(c for c in result['criteria'] if c['code']=='specificity')['passed'])
    def test_vietnamese_english_headers(self):
        s = split_sections('Kỹ năng: Python, Git\nWork Experience\nDeveloped API endpoints\nHọc vấn\nĐại học CNTT')
        self.assertIn('Python',s['skills']); self.assertIn('API',s['experience']); self.assertIn('CNTT',s['education'])
    def test_private_text_not_returned(self):
        text = 'Skills: Python and SQL Server\nContact: private@example.test\nProjects: Developed REST APIs for 25 users.'
        self.assertNotIn('private@example.test', str(evaluate_quality(text)))

    def test_numbered_roman_uppercase_and_dated_headings(self):
        text = (
            '1. Kỹ năng\nC#, SQL Server, Git\n'
            '2) Kinh nghiệm\nPhát triển hệ thống nội bộ bằng C#\n'
            'II. Kinh nghiệm làm việc\nWork Experience (2024–2026)\n'
            'Built backend APIs serving 500 users\n'
            'KỸ NĂNG\nDocker, Linux\n'
            'Kỹ năng & Công cụ\nPostgreSQL, Redis\n'
            'Technical Skills: ASP.NET Core, EF Core\n'
            'Professional Experience\nImplemented REST APIs and tests.\n'
            'Education\nBachelor of Information Technology\n'
            'Projects\nCareer Compass portal'
        )
        sections = split_sections(text)
        self.assertIn('C#', sections['skills'])
        self.assertIn('Docker', sections['skills'])
        self.assertIn('PostgreSQL', sections['skills'])
        self.assertIn('ASP.NET Core', sections['skills'])
        self.assertIn('500 users', sections['experience'])
        self.assertIn('Implemented REST APIs', sections['experience'])
        self.assertIn('Bachelor', sections['education'])
        self.assertIn('Career Compass', sections['projects'])

    def test_negative_prose_not_treated_as_heading_and_empty_headings_earn_zero(self):
        prose_only = (
            'Tôi có nhiều kinh nghiệm làm việc trong nhóm phần mềm nhưng chưa chia mục rõ ràng.\n'
            'Mục tiêu phát triển bản thân với các kỹ năng và dự án lớn hơn trong tương lai.'
        )
        prose_sections = split_sections(prose_only)
        self.assertEqual(prose_sections['experience'], '')
        self.assertEqual(prose_sections['skills'], '')

        empty_headings = (
            '1. Kỹ năng\n'
            'II. Kinh nghiệm làm việc\n'
            'Education\n'
            'Projects\n'
            'Mục tiêu\n'
            '                                        '
        )
        result = evaluate_quality(empty_headings)
        self.assertEqual(result['score'], 0)
        self.assertTrue(all(not item['passed'] for item in result['criteria']))
