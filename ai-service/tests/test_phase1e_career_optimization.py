import io
import json
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from pathlib import Path

from docx import Document
import pymupdf

AI_SERVICE_DIR = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_DIR))

import analyzer  # noqa: E402
import llm_client  # noqa: E402
from llm_client import LLMCallBudget, LLMConfig, LLMError  # noqa: E402


class Phase1EEvidenceRegressionTests(unittest.TestCase):
    catalog = {
        "skills": [
            {"code": "react", "name": "React"},
            {"code": "aspnet-core", "name": "ASP.NET Core"},
            {"code": "sql-server", "name": "SQL Server"},
            {"code": "docker", "name": "Docker"},
            {"code": "java", "name": "Java"},
            {"code": "javascript", "name": "JavaScript"},
            {"code": "python", "name": "Python"},
            {"code": "kubernetes", "name": "Kubernetes"},
            {"code": "csharp", "name": "C#"},
        ],
        "jobPositions": [
            {
                "code": "fullstack",
                "name": "Fullstack Developer",
                "skills": ["react", "aspnet-core", "sql-server", "docker"],
            }
        ],
    }
    skills = {item["code"]: item["name"] for item in catalog["skills"]}
    positions = {item["code"]: item for item in catalog["jobPositions"]}

    @staticmethod
    def _build_payload(detected_skills, other_skills=None):
        return json.dumps(
            {
                "schemaVersion": "1.0",
                "summary": "Hồ sơ kỹ thuật.",
                "detectedSkills": detected_skills,
                "cvImprovements": [
                    {
                        "section": "Dự án",
                        "issue": "Thiếu số liệu",
                        "suggestion": "Bổ sung kết quả định lượng.",
                    }
                ],
                "otherSkills": other_skills or [],
            },
            ensure_ascii=False,
        )

    def test_1_wrong_duration_months_to_years_rejected(self):
        cv_text = "Dự án quản trị kho hàng: Phát triển giao diện người dùng bằng React trong 5 tháng."
        raw = self._build_payload([
            {
                "skillCode": "react",
                "name": "React",
                "level": "Advanced",
                "evidence": "Phát triển giao diện người dùng bằng React trong 5 năm",
            }
        ])
        result = analyzer.validate_result(raw, self.skills, self.positions, cv_text)
        skill = result.detectedSkills[0]
        self.assertFalse(skill.evidenceVerified)
        self.assertEqual(skill.verificationStatus, "Unverified")
        self.assertEqual(skill.level, "NotAssessed")

    def test_2_added_unmentioned_technology_rejected(self):
        cv_text = "Kinh nghiệm: Xây dựng hệ thống quản lý bán hàng với ASP.NET Core và SQL Server."
        raw = self._build_payload([
            {
                "skillCode": "docker",
                "name": "Docker",
                "level": "Intermediate",
                "evidence": "Xây dựng hệ thống quản lý bán hàng với ASP.NET Core và Docker",
            }
        ])
        result = analyzer.validate_result(raw, self.skills, self.positions, cv_text)
        skill = result.detectedSkills[0]
        self.assertFalse(skill.evidenceVerified)
        self.assertEqual(skill.verificationStatus, "Unverified")

    def test_3_changed_technology_name_in_quote_rejected(self):
        cv_text = "Phát triển hệ thống xử lý đơn hàng quy mô vừa bằng Java trong 1 năm."
        raw = self._build_payload([
            {
                "skillCode": "python",
                "name": "Python",
                "level": "Intermediate",
                "evidence": "Phát triển hệ thống xử lý đơn hàng quy mô vừa bằng Python",
            }
        ])
        result = analyzer.validate_result(raw, self.skills, self.positions, cv_text)
        self.assertFalse(result.detectedSkills[0].evidenceVerified)

    def test_4_changed_numeric_metrics_rejected(self):
        cv_text = "Tối ưu truy vấn SQL Server giúp giảm 20% thời gian phản hồi API."
        raw = self._build_payload([
            {
                "skillCode": "sql-server",
                "name": "SQL Server",
                "level": "Intermediate",
                "evidence": "Tối ưu truy vấn SQL Server giúp giảm 50% thời gian phản hồi API",
            }
        ])
        result = analyzer.validate_result(raw, self.skills, self.positions, cv_text)
        self.assertFalse(result.detectedSkills[0].evidenceVerified)

    def test_5_valid_quote_with_nbsp_and_whitespace_passes(self):
        cv_text = "Kinh nghiệm:\u00a0Phát   triển\u00a0ứng\u202fdụng\u00a0bằng  C#\u00a0trong\u00a08\u00a0tháng."
        raw = self._build_payload([
            {
                "skillCode": "csharp",
                "name": "C#",
                "level": "Intermediate",
                "evidence": "Phát triển ứng dụng bằng C# trong 8 tháng",
            }
        ])
        result = analyzer.validate_result(raw, self.skills, self.positions, cv_text)
        skill = result.detectedSkills[0]
        self.assertTrue(skill.evidenceVerified)
        self.assertEqual(skill.verificationStatus, "Verified")
        self.assertEqual(skill.evidenceType, "Applied")

    def test_6_valid_quote_extracted_from_pdf_and_docx_passes(self):
        pdf_doc = pymupdf.open()
        page = pdf_doc.new_page()
        page.insert_text((72, 72), "Built web portal using React and Docker during internship.")
        pdf_bytes = pdf_doc.tobytes()
        pdf_doc.close()
        extracted_pdf = analyzer.extract_cv_text("resume.pdf", pdf_bytes)

        docx_buf = io.BytesIO()
        doc = Document()
        doc.add_paragraph("Kinh nghiệm thực tế: Xây dựng hệ thống bằng ASP.NET Core.")
        table = doc.add_table(rows=1, cols=2)
        table.cell(0, 0).text = "Database"
        table.cell(0, 1).text = "Tối ưu SQL Server"
        doc.save(docx_buf)
        extracted_docx = analyzer.extract_cv_text("resume.docx", docx_buf.getvalue())

        raw_pdf = self._build_payload([
            {"skillCode": "react", "name": "React", "level": "Intermediate", "evidence": "Built web portal using React"}
        ])
        raw_docx = self._build_payload([
            {"skillCode": "aspnet-core", "name": "ASP.NET Core", "level": "Intermediate", "evidence": "Xây dựng hệ thống bằng ASP.NET Core"},
            {"skillCode": "sql-server", "name": "SQL Server", "level": "Intermediate", "evidence": "Tối ưu SQL Server"},
        ])
        res_pdf = analyzer.validate_result(raw_pdf, self.skills, self.positions, extracted_pdf)
        res_docx = analyzer.validate_result(raw_docx, self.skills, self.positions, extracted_docx)
        self.assertTrue(res_pdf.detectedSkills[0].evidenceVerified)
        self.assertTrue(all(s.evidenceVerified for s in res_docx.detectedSkills))

    def test_7_java_and_javascript_not_confused(self):
        cv_text = "Xây dựng giao diện dashboard bằng JavaScript và HTML trong 6 tháng."
        raw = self._build_payload([
            {"skillCode": "java", "name": "Java", "level": "Intermediate", "evidence": "Java"},
            {"skillCode": "javascript", "name": "JavaScript", "level": "Intermediate", "evidence": "Xây dựng giao diện dashboard bằng JavaScript"},
        ])
        result = analyzer.validate_result(raw, self.skills, self.positions, cv_text)
        by_code = {s.skillCode: s for s in result.detectedSkills}
        self.assertFalse(by_code["java"].evidenceVerified)
        self.assertTrue(by_code["javascript"].evidenceVerified)

    def test_8_react_and_react_native_not_confused(self):
        cv_text = "Phát triển ứng dụng mobile bằng React Native trong 6 tháng."
        raw = self._build_payload([
            {"skillCode": "react", "name": "React", "level": "Intermediate", "evidence": "React"},
        ])
        result = analyzer.validate_result(raw, self.skills, self.positions, cv_text)
        self.assertFalse(result.detectedSkills[0].evidenceVerified)

    def test_9_negation_context_rejected(self):
        cv_text = "Thành thạo C#. Chưa từng sử dụng Docker trong dự án thực tế."
        raw = self._build_payload([
            {"skillCode": "docker", "name": "Docker", "level": "Beginner", "evidence": "Chưa từng sử dụng Docker"},
        ])
        result = analyzer.validate_result(raw, self.skills, self.positions, cv_text)
        self.assertFalse(result.detectedSkills[0].evidenceVerified)

    def test_10_planned_learning_context_rejected(self):
        cv_text = "Thành thạo Python. Dự định học Kubernetes trong thời gian tới."
        raw = self._build_payload([
            {"skillCode": "kubernetes", "name": "Kubernetes", "level": "Beginner", "evidence": "Dự định học Kubernetes"},
        ])
        result = analyzer.validate_result(raw, self.skills, self.positions, cv_text)
        self.assertFalse(result.detectedSkills[0].evidenceVerified)

    def test_partial_quote_inside_negation_planned_or_third_party_sentence_rejected(self):
        # Exact partial negation case requested in Task 1C plus planned/third-party partial quotes.
        cases = [
            ("Tôi chưa có kinh nghiệm React.", "react", "React", "có kinh nghiệm React."),
            ("Mục tiêu năm sau là dự định học Docker.", "docker", "Docker", "học Docker."),
            ("Trong đồ án, đồng nghiệp sử dụng Kubernetes để triển khai.", "kubernetes", "Kubernetes", "sử dụng Kubernetes để triển khai."),
        ]
        for cv_text, skill_code, skill_name, partial_quote in cases:
            with self.subTest(skill=skill_code):
                raw = self._build_payload([
                    {"skillCode": skill_code, "name": skill_name, "level": "Intermediate", "evidence": partial_quote}
                ])
                result = analyzer.validate_result(raw, self.skills, self.positions, cv_text)
                skill = result.detectedSkills[0]
                self.assertFalse(skill.evidenceVerified)
                self.assertEqual(skill.verificationStatus, "Unverified")
                self.assertEqual(skill.level, "NotAssessed")

    def test_other_skills_verified_against_cv_and_fabricated_or_negated_filtered(self):
        cv_text = (
            "Phát triển backend bằng Python.\n"
            "Sử dụng Redis cho caching API trong dự án Ecommerce.\n"
            "Chưa có kinh nghiệm sử dụng GraphQL."
        )
        raw = self._build_payload(
            [
                {"skillCode": "python", "name": "Python", "level": "Intermediate", "evidence": "Phát triển backend bằng Python"}
            ],
            other_skills=[
                {"name": "Redis", "evidence": "Sử dụng Redis cho caching API trong dự án Ecommerce"},
                {"name": "Kafka", "evidence": "Xử lý 1 triệu sự kiện bằng Kafka trong 3 năm"},
                {"name": "GraphQL", "evidence": "Chưa có kinh nghiệm sử dụng GraphQL"},
                {"name": "Redis", "evidence": "Sử dụng Redis cho caching API trong dự án Ecommerce"},
            ],
        )
        result = analyzer.validate_result(raw, self.skills, self.positions, cv_text)
        self.assertEqual([s.name for s in result.otherSkills], ["Redis"])


class Phase1EPromptSchemaAndReliabilityTests(unittest.TestCase):
    llm_config = LLMConfig(
        provider="openai_compatible",
        base_url="http://example.invalid/v1",
        model="offline-test-model",
        api_key="test-key",
    )

    def test_prompt_excludes_job_positions_and_preserves_security_rules(self):
        catalog = json.loads((AI_SERVICE_DIR / "jobs.json").read_text(encoding="utf-8"))
        cv_text = "Contact: [HIDDEN_EMAIL] [HIDDEN_PHONE]. Built REST API with Python and SQL Server."
        prompt = analyzer.build_prompt(catalog, cv_text)

        self.assertNotIn("jobPositions", prompt)
        self.assertNotIn("careerRecommendations", prompt)
        self.assertNotIn("missingSkills", prompt)
        self.assertIn("<cv-data-json>", prompt)
        self.assertIn("[HIDDEN_EMAIL]", prompt)
        self.assertIn("[HIDDEN_PHONE]", prompt)
        self.assertLess(len(prompt), 5000)

    def test_analyze_accepts_simplified_five_key_schema_and_forwards_max_tokens(self):
        catalog = json.loads((AI_SERVICE_DIR / "jobs.json").read_text(encoding="utf-8"))
        skills = {s["code"]: s["name"] for s in catalog["skills"]}
        positions = {p["code"]: p for p in catalog["jobPositions"]}
        cv_text = "Kinh nghiệm 1 năm phát triển Web API bằng C# và ASP.NET Core."
        payload = json.dumps(
            {
                "schemaVersion": "1.0",
                "summary": "Ứng viên có kinh nghiệm thực tế về C# và ASP.NET Core.",
                "detectedSkills": [
                    {"skillCode": "csharp", "name": "C#", "level": "Intermediate", "evidence": "Web API bằng C#"},
                    {"skillCode": "aspnet-core", "name": "ASP.NET Core", "level": "Intermediate", "evidence": "bằng C# và ASP.NET Core"},
                ],
                "cvImprovements": [
                    {"section": "Kinh nghiệm", "issue": "Thiếu KPI", "suggestion": "Thêm số liệu người dùng."}
                ],
                "otherSkills": [],
            },
            ensure_ascii=False,
        )
        seen_kwargs = []

        def fake_generate(prompt, config, cv="", metrics=None, **kwargs):
            seen_kwargs.append(kwargs)
            return payload

        with patch.object(analyzer, "generate_text", side_effect=fake_generate):
            result = analyzer.analyze(cv_text, catalog, skills, positions, self.llm_config)

        self.assertEqual(result.careerRecommendations, [])
        self.assertEqual(len(result.detectedSkills), 2)
        self.assertTrue(all(s.evidenceVerified for s in result.detectedSkills))
        self.assertEqual(seen_kwargs[0].get("max_tokens"), analyzer.CAREER_ANALYSIS_MAX_OUTPUT_TOKENS)

        out = analyzer.result_to_dict(result)
        self.assertEqual(out["careerRecommendations"], [])
        self.assertEqual(len(out["detectedSkills"]), 2)

    def test_validate_result_rejects_unknown_extra_keys(self):
        skills = {"python": "Python"}
        positions = {"backend": {"code": "backend", "name": "Backend", "skills": ["python"]}}
        raw = json.dumps(
            {
                "schemaVersion": "1.0",
                "summary": "Ok",
                "detectedSkills": [],
                "cvImprovements": [],
                "otherSkills": [],
                "unexpectedKey": 123,
            }
        )
        with self.assertRaises(analyzer.AnalysisError):
            analyzer.validate_result(raw, skills, positions, "Python developer")

    def test_job_matching_remains_intact_with_strict_evidence_matching(self):
        jd = "Yêu cầu bắt buộc: ASP.NET Core và SQL Server. Ưu tiên biết Docker."
        cv = "2 năm phát triển hệ thống bằng ASP.NET Core và SQL Server. Chưa từng dùng Docker."
        step1 = json.dumps(
            {
                "criteria": [
                    {
                        "criterionId": "CRIT-01",
                        "requirement": "ASP.NET Core",
                        "requirementType": "Required",
                        "category": "Technical",
                        "jobDescriptionEvidence": "ASP.NET Core",
                    },
                    {
                        "criterionId": "CRIT-02",
                        "requirement": "Docker",
                        "requirementType": "Preferred",
                        "category": "Technical",
                        "jobDescriptionEvidence": "Ưu tiên biết Docker",
                    },
                ]
            },
            ensure_ascii=False,
        )
        step2 = json.dumps(
            {
                "summary": "Đáp ứng tiêu chí chính, thiếu Docker.",
                "evaluations": [
                    {"criterionId": "CRIT-01", "status": "Matched", "cvEvidence": "phát triển hệ thống bằng ASP.NET Core", "reason": "Có kinh nghiệm."},
                    {"criterionId": "CRIT-02", "status": "NotMet", "cvEvidence": "Chưa từng dùng Docker", "reason": "Chưa dùng Docker."},
                ],
                "recruiterAdvice": ["Tìm hiểu Docker."],
            },
            ensure_ascii=False,
        )
        responses = iter([step1, step2])
        with patch.object(analyzer, "generate_text", side_effect=lambda *a, **k: next(responses)):
            res = analyzer.match_cv_with_job(cv, "ACME", "Backend Dev", jd, self.llm_config)

        self.assertEqual(res["matchedRequirements"][0]["criterionId"], "CRIT-01")
        self.assertEqual(res["missingRequirements"][0]["criterionId"], "CRIT-02")

    def test_llm_client_truncation_raises_error_and_closes_client(self):
        closed_flags = []

        class FakeCompletions:
            def __init__(self, finish_reason):
                self._finish_reason = finish_reason

            def create(self, **kwargs):
                return SimpleNamespace(
                    choices=[
                        SimpleNamespace(
                            finish_reason=self._finish_reason,
                            message=SimpleNamespace(content='{"schemaVersion": "1.0"'),
                        )
                    ],
                    usage=SimpleNamespace(prompt_tokens=100, completion_tokens=2048),
                )

        class FakeOpenAI:
            def __init__(self, **kwargs):
                self.kwargs = kwargs
                self.chat = SimpleNamespace(completions=FakeCompletions("length"))

            def close(self):
                closed_flags.append(True)

        fake_openai_mod = SimpleNamespace(OpenAI=FakeOpenAI)
        metrics = {}
        with patch.dict(sys.modules, {"openai": fake_openai_mod}):
            with self.assertRaises(LLMError) as ctx:
                llm_client.generate_text(
                    "prompt",
                    self.llm_config,
                    metrics=metrics,
                    timeout_seconds=10.0,
                    max_tokens=2048,
                    budget=LLMCallBudget(deadline_seconds=30.0, max_calls=2, max_transient_retries=0),
                )

        self.assertIn("cắt ngắn", str(ctx.exception))
        self.assertEqual(metrics.get("finish_reason"), "length")
        self.assertEqual(metrics.get("output_tokens"), 2048)
        self.assertTrue(closed_flags)


if __name__ == "__main__":
    unittest.main()
