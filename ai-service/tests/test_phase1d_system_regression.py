import http.server
import io
import json
import threading
import time
import unittest
import zipfile
from unittest.mock import patch

import httpx
import pymupdf
from docx import Document

import analyzer
import llm_client
import main
from llm_client import LLMCallBudget, LLMConfig, LLMError


def _pdf_bytes(text: str, pages: int = 1) -> bytes:
    doc = pymupdf.open()
    for idx in range(pages):
        page = doc.new_page()
        page.insert_text((72, 72), text if idx == 0 else f"Trang {idx + 1}")
    data = doc.tobytes()
    doc.close()
    return data


def _docx_bytes(lines: list[str]) -> bytes:
    doc = Document()
    for line in lines:
        doc.add_paragraph(line)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


class Phase1DSystemRegressionTests(unittest.IsolatedAsyncioTestCase):
    llm_config = LLMConfig(
        provider="openai_compatible",
        base_url="http://example.invalid/v1",
        model="phase1d-test-model",
        api_key="sk-test-phase1d-key",
    )

    catalog = {
        "skills": [
            {"code": "aspnet-core", "name": "ASP.NET Core"},
            {"code": "sql-server", "name": "SQL Server"},
            {"code": "docker", "name": "Docker"},
            {"code": "java", "name": "Java"},
            {"code": "react", "name": "React"},
        ],
        "jobPositions": [
            {
                "code": "backend-dotnet",
                "name": "Backend .NET Developer",
                "skills": ["aspnet-core", "sql-server", "docker"],
            }
        ],
    }
    skills_by_code = {s["code"]: s["name"] for s in catalog["skills"]}
    positions_by_code = {p["code"]: p for p in catalog["jobPositions"]}

    @staticmethod
    def _wrap_career_payload(detected: list[dict], missing: list[dict], strengths: list[str]) -> str:
        return json.dumps(
            {
                "schemaVersion": "1.0",
                "summary": "Đánh giá hồ sơ theo dữ liệu CV giả lập.",
                "detectedSkills": detected,
                "careerRecommendations": [
                    {
                        "jobPositionCode": "backend-dotnet",
                        "jobPositionName": "Backend .NET Developer",
                        "fitScore": 50.0,
                        "strengths": strengths,
                        "missingSkills": missing,
                        "nextSteps": ["Tiếp tục bổ sung dự án thực tế."],
                    }
                ],
                "cvImprovements": [
                    {
                        "section": "Dự án",
                        "issue": "Cần thêm thông số đo lường.",
                        "suggestion": "Nêu rõ số request/giây hoặc quy mô DB.",
                    }
                ],
                "otherSkills": [],
            },
            ensure_ascii=False,
        )

    def test_task2_all_9_career_scoring_cv_scenarios(self):
        # Scenario 1 & 2: Full applied skills vs Missing skills
        cv_full = (
            "Dự án Ecommerce: xây dựng REST API bằng ASP.NET Core, tối ưu SQL Server, "
            "triển khai container với Docker."
        )
        payload_full = self._wrap_career_payload(
            [
                {"skillCode": "aspnet-core", "name": "ASP.NET Core", "level": "Intermediate", "evidence": "xây dựng REST API bằng ASP.NET Core"},
                {"skillCode": "sql-server", "name": "SQL Server", "level": "Intermediate", "evidence": "tối ưu SQL Server"},
                {"skillCode": "docker", "name": "Docker", "level": "Beginner", "evidence": "triển khai container với Docker"},
            ],
            [],
            ["ASP.NET Core", "SQL Server", "Docker"],
        )
        with patch.object(analyzer, "generate_text", return_value=payload_full):
            res1 = analyzer.analyze(cv_full, self.catalog, self.skills_by_code, self.positions_by_code, self.llm_config)
        self.assertTrue(all(s.evidenceVerified and s.evidenceType == "Applied" for s in res1.detectedSkills))

        # Scenario 2: Missing skills (only ASP.NET Core present, SQL Server & Docker missing)
        cv_partial = "Dự án nội bộ: xây dựng API với ASP.NET Core."
        payload_partial = self._wrap_career_payload(
            [{"skillCode": "aspnet-core", "name": "ASP.NET Core", "level": "Intermediate", "evidence": "xây dựng API với ASP.NET Core"}],
            [
                {"skillCode": "sql-server", "name": "SQL Server", "importance": 4, "reason": "Thiếu SQL Server"},
                {"skillCode": "docker", "name": "Docker", "importance": 2, "reason": "Thiếu Docker"},
            ],
            ["ASP.NET Core"],
        )
        with patch.object(analyzer, "generate_text", return_value=payload_partial):
            res2 = analyzer.analyze(cv_partial, self.catalog, self.skills_by_code, self.positions_by_code, self.llm_config)
        self.assertEqual([m.skillCode for m in res2.careerRecommendations[0].missingSkills], ["sql-server", "docker"])

        # Scenario 3: Keyword listing only -> Mentioned & level downgraded to NotAssessed
        cv_listed = "Kỹ năng: ASP.NET Core, SQL Server."
        payload_listed = self._wrap_career_payload(
            [{"skillCode": "sql-server", "name": "SQL Server", "level": "Advanced", "evidence": "Kỹ năng: ASP.NET Core, SQL Server"}],
            [{"skillCode": "docker", "name": "Docker", "importance": 2, "reason": "Thiếu Docker"}],
            [],
        )
        with patch.object(analyzer, "generate_text", return_value=payload_listed):
            res3 = analyzer.analyze(cv_listed, self.catalog, self.skills_by_code, self.positions_by_code, self.llm_config)
        self.assertEqual(res3.detectedSkills[0].evidenceType, "Mentioned")
        self.assertEqual(res3.detectedSkills[0].level, "NotAssessed")

        # Scenario 4, 5, 6: Negation, Planned learning, Third-party skill -> Unverified & NotAssessed
        for trap_cv, skill_code, skill_name, ev in [
            ("Chưa có kinh nghiệm sử dụng Docker trong công việc.", "docker", "Docker", "Chưa có kinh nghiệm sử dụng Docker"),
            ("Mục tiêu năm tới sẽ tự học Docker để phục vụ deploy.", "docker", "Docker", "tự học Docker"),
            ("Mentor phụ trách cấu hình Docker cho dự án nhóm.", "docker", "Docker", "Mentor phụ trách cấu hình Docker"),
        ]:
            payload_trap = self._wrap_career_payload(
                [{"skillCode": skill_code, "name": skill_name, "level": "Intermediate", "evidence": ev}],
                [{"skillCode": "aspnet-core", "name": "ASP.NET Core", "importance": 5, "reason": "Thiếu"}],
                [],
            )
            with patch.object(analyzer, "generate_text", return_value=payload_trap):
                res_trap = analyzer.analyze(trap_cv, self.catalog, self.skills_by_code, self.positions_by_code, self.llm_config)
            self.assertFalse(res_trap.detectedSkills[0].evidenceVerified)
            self.assertEqual(res_trap.detectedSkills[0].verificationStatus, "Unverified")
            self.assertEqual(res_trap.detectedSkills[0].level, "NotAssessed")

        # Scenario 7 & 8: JavaScript != Java and React Native != React
        for lookalike_cv, code, name, ev in [
            ("Xây dựng giao diện web bằng JavaScript thuần.", "java", "Java", "JavaScript thuần"),
            ("Phát triển app di động với React Native 1 năm.", "react", "React", "React Native 1 năm"),
        ]:
            payload_lookalike = self._wrap_career_payload(
                [{"skillCode": code, "name": name, "level": "Intermediate", "evidence": ev}],
                [{"skillCode": "aspnet-core", "name": "ASP.NET Core", "importance": 5, "reason": "Thiếu"}],
                [],
            )
            with patch.object(analyzer, "generate_text", return_value=payload_lookalike):
                res_look = analyzer.analyze(lookalike_cv, self.catalog, self.skills_by_code, self.positions_by_code, self.llm_config)
            self.assertFalse(res_look.detectedSkills[0].evidenceVerified)

        # Scenario 9: No matching catalog skills -> detectedSkills empty
        cv_none = "Kinh nghiệm kế toán tổng hợp và lập báo cáo thuế 2 năm."
        payload_none = self._wrap_career_payload([], [{"skillCode": "aspnet-core", "name": "ASP.NET Core", "importance": 5, "reason": "Thiếu"}], [])
        with patch.object(analyzer, "generate_text", return_value=payload_none):
            res9 = analyzer.analyze(cv_none, self.catalog, self.skills_by_code, self.positions_by_code, self.llm_config)
        self.assertEqual(res9.detectedSkills, [])

    def test_task3_job_matching_regression_4_cases_and_jd_edge_cases(self):
        standard_jd = (
            "Yêu cầu bắt buộc:\n"
            "- Có ít nhất 2 năm kinh nghiệm ASP.NET Core.\n"
            "- Biết sử dụng SQL Server.\n"
            "Ưu tiên:\n"
            "- Biết sử dụng Docker."
        )
        fixed_criteria_json = json.dumps(
            {
                "criteria": [
                    {"criterionId": "CRIT-01", "requirement": "Có ít nhất 2 năm kinh nghiệm ASP.NET Core", "requirementType": "Required", "category": "Experience", "jobDescriptionEvidence": "Có ít nhất 2 năm kinh nghiệm ASP.NET Core"},
                    {"criterionId": "CRIT-02", "requirement": "Biết sử dụng SQL Server", "requirementType": "Required", "category": "Technical", "jobDescriptionEvidence": "Biết sử dụng SQL Server"},
                    {"criterionId": "CRIT-03", "requirement": "Biết sử dụng Docker", "requirementType": "Preferred", "category": "Technical", "jobDescriptionEvidence": "Biết sử dụng Docker"},
                ]
            },
            ensure_ascii=False,
        )

        # Case A (all 3 matched), Case B (6 months total ASP.NET Core -> NotMet, SQL Server -> Matched, Docker -> NotFound),
        # Case C (ASP.NET Core & SQL Server NotFound, Docker -> Matched), Case D (none matched)
        cases = [
            (
                "Case A",
                "Tổng cộng 3 năm kinh nghiệm ASP.NET Core xây dựng API. Thành thạo SQL Server trong dự án. Sử dụng Docker deploy.",
                [
                    {"criterionId": "CRIT-01", "status": "Matched", "cvEvidence": "3 năm kinh nghiệm ASP.NET Core", "reason": "Đủ 3 năm > 2 năm."},
                    {"criterionId": "CRIT-02", "status": "Matched", "cvEvidence": "Thành thạo SQL Server trong dự án", "reason": "Có SQL Server."},
                    {"criterionId": "CRIT-03", "status": "Matched", "cvEvidence": "Sử dụng Docker deploy", "reason": "Có Docker."},
                ],
                ("Matched", "Matched", "Matched"),
            ),
            (
                "Case B",
                "Tổng cộng 6 tháng kinh nghiệm làm việc với ASP.NET Core. Biết sử dụng SQL Server trong bài tập lớn. Chưa dùng Docker.",
                [
                    {"criterionId": "CRIT-01", "status": "Matched", "cvEvidence": "Tổng cộng 6 tháng kinh nghiệm làm việc với ASP.NET Core", "reason": "Có ASP.NET Core."},
                    {"criterionId": "CRIT-02", "status": "Matched", "cvEvidence": "Biết sử dụng SQL Server", "reason": "Có SQL Server."},
                    {"criterionId": "CRIT-03", "status": "NotFound", "cvEvidence": "", "reason": "Chưa có Docker."},
                ],
                ("NotMet", "Matched", "NotFound"),
            ),
            (
                "Case C",
                "Lập trình PHP Laravel và đóng gói dịch vụ bằng Docker.",
                [
                    {"criterionId": "CRIT-01", "status": "NotFound", "cvEvidence": "", "reason": "Không thấy ASP.NET Core."},
                    {"criterionId": "CRIT-02", "status": "NotFound", "cvEvidence": "", "reason": "Không thấy SQL Server."},
                    {"criterionId": "CRIT-03", "status": "Matched", "cvEvidence": "đóng gói dịch vụ bằng Docker", "reason": "Có Docker."},
                ],
                ("NotFound", "NotFound", "Matched"),
            ),
            (
                "Case D",
                "Kinh nghiệm kế toán doanh nghiệp và nhập liệu Excel.",
                [
                    {"criterionId": "CRIT-01", "status": "NotFound", "cvEvidence": "", "reason": "Chưa thấy."},
                    {"criterionId": "CRIT-02", "status": "NotFound", "cvEvidence": "", "reason": "Chưa thấy."},
                    {"criterionId": "CRIT-03", "status": "NotFound", "cvEvidence": "", "reason": "Chưa thấy."},
                ],
                ("NotFound", "NotFound", "NotFound"),
            ),
        ]

        for label, cv_text, evals, expected_statuses in cases:
            step2_json = json.dumps(
                {"summary": label, "evaluations": evals, "recruiterAdvice": []},
                ensure_ascii=False,
            )
            seq = iter([fixed_criteria_json, step2_json])
            with patch.object(analyzer, "generate_text", side_effect=lambda *a, **k: next(seq)):
                out = analyzer.match_cv_with_job(cv_text, "Co", "Backend", standard_jd, self.llm_config)
            actual = tuple(e["status"] for e in out["evaluations"])
            self.assertEqual(actual, expected_statuses, msg=f"{label} status mismatch")

    def test_task5_controlled_slow_http_upstream_triggers_timeout_and_respects_budget(self):
        class SlowHandler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                time.sleep(0.5)
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"choices":[{"message":{"content":"ok"}}]}')

            def log_message(self, format, *args):
                return

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), SlowHandler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            port = server.server_address[1]
            slow_cfg = LLMConfig(
                provider="openai_compatible",
                base_url=f"http://127.0.0.1:{port}/v1",
                model="slow-test-model",
                api_key="sk-local-test",
            )
            budget = LLMCallBudget(deadline_seconds=0.8, max_calls=2, max_transient_retries=1)
            started = time.perf_counter()
            with self.assertRaises(LLMError) as ctx:
                llm_client.generate_text(
                    "ping",
                    slow_cfg,
                    timeout_seconds=0.15,
                    max_sdk_retries=0,
                    budget=budget,
                )
            elapsed = time.perf_counter() - started
            self.assertTrue(ctx.exception.is_timeout)
            self.assertLessEqual(budget.calls_used, 2)
            self.assertLess(elapsed, 2.0)
        finally:
            server.shutdown()
            server.server_close()

    async def test_task8_multipart_request_limit_and_zip_too_many_entries_and_near_5mb(self):
        # 1. ZIP with > 2000 entries
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("word/document.xml", "<w:document/>")
            for idx in range(analyzer.MAX_DOCX_ARCHIVE_ENTRIES + 5):
                zf.writestr(f"extra/f{idx}.txt", "a")
        with self.assertRaises(analyzer.InvalidCVError):
            analyzer.extract_cv_text("many-entries.docx", buf.getvalue())

        # 2. HTTP endpoint near 5 MB passes validation & over limit returns 400
        near_5mb_pdf = _pdf_bytes("2 năm ASP.NET Core. " * 20)
        # Pad valid PDF comment at tail so size is ~4.85 MB while remaining valid PDF
        pad_size = (4 * 1024 * 1024 + 850 * 1024) - len(near_5mb_pdf)
        if pad_size > 0:
            near_5mb_pdf = near_5mb_pdf + b"\n%" + (b"a" * (pad_size - 2))

        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            main.app.state.internal_api_key = "test-internal"
            main.app.state.llm_config = self.llm_config

            fake_crit = json.dumps(
                {
                    "criteria": [
                        {
                            "criterionId": "CRIT-01",
                            "requirement": "ASP.NET Core",
                            "requirementType": "Required",
                            "category": "Technical",
                            "jobDescriptionEvidence": "ASP.NET Core",
                        }
                    ]
                }
            )
            fake_eval = json.dumps(
                {
                    "summary": "OK",
                    "evaluations": [
                        {
                            "criterionId": "CRIT-01",
                            "status": "Matched",
                            "cvEvidence": "2 năm ASP.NET Core",
                            "reason": "Đạt.",
                        }
                    ],
                    "recruiterAdvice": [],
                }
            )
            seq = iter([fake_crit, fake_eval])
            with patch.object(analyzer, "generate_text", side_effect=lambda *a, **k: next(seq)):
                resp_ok = await client.post(
                    "/match-job",
                    headers={"X-Internal-Key": "test-internal"},
                    files={"file": ("near5mb.pdf", near_5mb_pdf, "application/pdf")},
                    data={"companyName": "Co", "positionTitle": "Dev", "requirements": "ASP.NET Core"},
                )
            self.assertEqual(resp_ok.status_code, 200)

            over_limit_bytes = b"%PDF-" + (b"x" * (analyzer.MAX_CV_BYTES + 1024 * 1024))
            resp_too_large = await client.post(
                "/match-job",
                headers={"X-Internal-Key": "test-internal"},
                files={"file": ("over5mb.pdf", over_limit_bytes, "application/pdf")},
                data={"companyName": "Co", "positionTitle": "Dev", "requirements": "ASP.NET Core"},
            )
            self.assertEqual(resp_too_large.status_code, 400)

    def test_phase1d_nbsp_and_dotted_tech_names_preserved_across_pdf_and_docx(self):
        docx_with_nbsp = _docx_bytes([
            "Kinh\u00a0nghiệm:\u00a03\u00a0năm\u00a0xây\u00a0dựng\u00a0API\u00a0bằng\u00a0ASP.NET\u00a0Core\u00a0và\u00a0React.js."
        ])
        extracted = analyzer.extract_cv_text("nbsp.docx", docx_with_nbsp)
        self.assertNotIn("\u00a0", extracted)
        self.assertIn("ASP.NET Core", extracted)

        payload = self._wrap_career_payload(
            [
                {
                    "skillCode": "aspnet-core",
                    "name": "ASP.NET Core",
                    "level": "Intermediate",
                    "evidence": "3 năm xây dựng API bằng ASP.NET Core",
                }
            ],
            [{"skillCode": "sql-server", "name": "SQL Server", "importance": 4, "reason": "Thiếu"}],
            ["ASP.NET Core"],
        )
        with patch.object(analyzer, "generate_text", return_value=payload):
            res = analyzer.analyze(extracted, self.catalog, self.skills_by_code, self.positions_by_code, self.llm_config)
        self.assertTrue(res.detectedSkills[0].evidenceVerified)
        self.assertEqual(res.detectedSkills[0].evidenceType, "Applied")
