import unittest
from unittest.mock import patch
import httpx
import pymupdf
import analyzer
from main import app
from analyzer import _text_mentions_skill_strictly

class CareerToolsApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.saved = getattr(app.state,'internal_api_key',None)
        app.state.internal_api_key = 'synthetic-test-key'
        self.client=httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url='http://test')
    async def asyncTearDown(self):
        await self.client.aclose()
        app.state.internal_api_key=self.saved
    async def test_key_required(self):
        r=await self.client.post('/quality-text',json={'skills':'Python'})
        self.assertEqual(r.status_code,401)
    async def test_manual_quality_does_not_require_llm(self):
        r=await self.client.post('/quality-text',headers={'X-Internal-Key':'synthetic-test-key'},json={'skills':'Python, Git, SQL','projects':'Developed an application with 20 test cases.'})
        self.assertEqual(r.status_code,200)
        self.assertEqual(r.json()['version'],'cv-content-rubric-v1')
        self.assertNotIn('Developed',r.text)
    async def test_pdf_and_invalid_file(self):
        with pymupdf.open() as doc:
            page=doc.new_page();page.insert_text((40,50),'Skills: Python, Git, SQL\nProjects: Developed an application with 20 tests.')
            pdf=doc.tobytes()
        headers={'X-Internal-Key':'synthetic-test-key'}
        r=await self.client.post('/quality-file',headers=headers,files={'file':('synthetic.pdf',pdf,'application/pdf')})
        self.assertEqual(r.status_code,200)
        self.assertIsNotNone(r.json()['score'])
        r=await self.client.post('/quality-file',headers=headers,files={'file':('bad.pdf',b'bad','application/pdf')})
        self.assertEqual(r.status_code,400)
    def test_scanned_pdf_uses_ocr_fallback(self):
        with pymupdf.open() as image_source:
            image = image_source.new_page().get_pixmap().tobytes("png")
        with pymupdf.open() as document:
            page = document.new_page()
            page.insert_image(page.rect, stream=image)
            scanned_pdf = document.tobytes()

        with patch.object(analyzer, "_ocr_pdf_page", return_value="Skills: Python and SQL") as ocr_page:
            text = analyzer.extract_pdf_text(scanned_pdf)

        self.assertIn("Skills: Python and SQL", text)
        ocr_page.assert_called_once()

    def test_scanned_pdf_ocr_page_limit_is_enforced_before_processing(self):
        with pymupdf.open() as image_source:
            image = image_source.new_page().get_pixmap().tobytes("png")
        with pymupdf.open() as document:
            for _ in range(analyzer.MAX_OCR_PAGES + 1):
                page = document.new_page()
                page.insert_image(page.rect, stream=image)
            scanned_pdf = document.tobytes()

        with patch.object(analyzer, "_ocr_pdf_page") as ocr_page:
            with self.assertRaisesRegex(analyzer.InvalidCVError, "giới hạn OCR"):
                analyzer.extract_pdf_text(scanned_pdf)

        ocr_page.assert_not_called()
    def test_rest_api_plural(self):
        self.assertTrue(_text_mentions_skill_strictly('built rest apis using asp.net core','rest-api','REST API'))

    def test_ocr_missing_language_pack_raises_dependency_error(self):
        import sys
        import types

        class _FakeTesseractNotFound(Exception):
            pass

        class _FakeTesseractError(Exception):
            pass

        class _FakeImageCtx:
            def __enter__(self):
                return object()

            def __exit__(self, *_args):
                return False

        fake_image_mod = types.SimpleNamespace(open=lambda *_args, **_kw: _FakeImageCtx())
        fake_pil_mod = types.SimpleNamespace(Image=fake_image_mod)
        fake_pytesseract = types.SimpleNamespace(
            TesseractNotFoundError=_FakeTesseractNotFound,
            TesseractError=_FakeTesseractError,
            image_to_string=lambda *_args, **_kw: (_ for _ in ()).throw(
                _FakeTesseractError(
                    "Error opening data file /usr/share/tessdata/vie.traineddata"
                )
            ),
        )

        class _Rect:
            width = 595.0
            height = 842.0

        class _Pix:
            def tobytes(self, _fmt):
                return b"fake"

        class _Page:
            rect = _Rect()

            def get_pixmap(self, **_kw):
                return _Pix()

        with patch.dict(
            sys.modules,
            {
                "PIL": fake_pil_mod,
                "PIL.Image": fake_image_mod,
                "pytesseract": fake_pytesseract,
            },
        ):
            with self.assertRaises(analyzer.AnalyzerDependencyError):
                analyzer._ocr_pdf_page(_Page(), pymupdf)
