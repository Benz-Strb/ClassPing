import importlib.util
import io
import sys
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

spec = importlib.util.spec_from_file_location('leave_ocr_worker', Path(__file__).with_name('main.py'))
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


class Reader:
    def read(self, image, cancelled=None, photo_side=None):
        return 'TEST EVIDENCE\nRest 2 days'


class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(worker.create_app(Reader(), 'x' * 32))
        self.headers = {'X-OCR-Token': 'x' * 32}

    def test_images_and_pdf(self):
        for extension, mime in [('PNG', 'image/png'), ('PDF', 'application/pdf')]:
            with self.subTest(extension=extension):
                data = io.BytesIO()
                Image.new('RGB', (100, 100), 'white').save(data, format=extension)
                response = self.client.post('/leave/ocr', headers=self.headers,
                                            files={'image': ('test.' + extension.lower(), data.getvalue(), mime)})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(len(response.json()['data']['lines']), 2)

    def far_photo(self):
        # กระดาษเอียงเล็ก ๆ กลางโต๊ะ
        photo = Image.new('RGB', (1200, 1600), (125, 95, 70))
        sheet = Image.new('RGBA', (360, 500), 'white').rotate(5, expand=True)
        photo.paste(sheet, (400, 500), sheet)
        data = io.BytesIO()
        photo.save(data, format='JPEG')
        return data.getvalue()

    def test_far_photo_is_trimmed_and_reported(self):
        sizes, sides = [], []

        class SizeReader:
            def read(self, image, cancelled=None, photo_side=None):
                sizes.append(image.shape[:2])
                sides.append(photo_side)
                return 'TEST'

        client = TestClient(worker.create_app(SizeReader(), 'x' * 32))

        def send(path, data):
            response = client.post(path, headers=self.headers, files={'image': ('photo.jpg', data, 'image/jpeg')})
            self.assertEqual(response.status_code, 200)
            return response.json()['data'], sizes.pop()

        for path in ['/leave/ocr', '/schedules/ocr']:
            with self.subTest(path=path):
                data, (height, width) = send(path, self.far_photo())
                self.assertIs(data['far'], True)
                self.assertLess(max(height, width), 650)
                self.assertEqual(sides.pop(), 1600)
        # บัตรเป็นภาพหน้าจอ อ่านทั้งภาพ
        data, size = send('/leave/ocr?kind=card', self.far_photo())
        self.assertIs(data['far'], False)
        self.assertEqual(size, (1600, 1200))
        plain = io.BytesIO()
        Image.new('RGB', (600, 800), 'white').save(plain, format='PNG')
        for path in ['/leave/ocr', '/schedules/ocr']:
            data, size = send(path, plain.getvalue())
            self.assertIs(data['far'], False)
            self.assertEqual(size, (800, 600))

    def test_page_number_is_not_text(self):
        # รูปเบลอ Typhoon ตอบมาแค่เลขหน้า
        for answer, texts in [('<page_number>1</page_number>', []),
                              ('ใบลาป่วย\n<page_number>\n1\n</page_number>\nมีไข้', ['ใบลาป่วย', 'มีไข้'])]:
            with self.subTest(answer=answer):
                reader = type('PageReader', (), {'read': lambda self, image, cancelled=None, photo_side=None: answer})()
                client = TestClient(worker.create_app(reader, 'x' * 32))
                data = io.BytesIO()
                Image.new('RGB', (100, 100), 'white').save(data, format='PNG')
                response = client.post('/leave/ocr', headers=self.headers, files={'image': ('test.png', data.getvalue(), 'image/png')})
                self.assertEqual([line['text'] for line in response.json()['data']['lines']], texts)

    def test_pdf_lock_is_released_during_ocr(self):
        from app.documents import PDF_LOCK

        lock_states = []

        class CheckingReader:
            def read(self, image, cancelled=None, photo_side=None):
                lock_states.append(PDF_LOCK.locked())
                return 'TEST'

        client = TestClient(worker.create_app(CheckingReader(), 'x' * 32))
        data = io.BytesIO()
        page = Image.new('RGB', (100, 100), 'white')
        page.save(data, format='PDF', save_all=True, append_images=[page])
        response = client.post('/leave/ocr', headers=self.headers,
                               files={'image': ('test.pdf', data.getvalue(), 'application/pdf')})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(lock_states, [False, False])

    def test_auth_before_parsing_upload(self):
        self.assertEqual(self.client.post('/leave/ocr', content=b'bad').status_code, 401)

    def test_invalid_file(self):
        response = self.client.post('/leave/ocr', headers=self.headers,
                                    files={'image': ('bad.png', b'bad', 'image/png')})
        self.assertEqual(response.status_code, 400)

    def test_provider_failure(self):
        class Unavailable:
            def read(self, image, cancelled=None, photo_side=None):
                raise RuntimeError('private provider detail')
        client = TestClient(worker.create_app(Unavailable(), 'x' * 32))
        data = io.BytesIO()
        Image.new('RGB', (100, 100), 'white').save(data, format='PNG')
        response = client.post('/leave/ocr', headers=self.headers, files={'image': ('x.png', data.getvalue())})
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('private provider detail', response.text)

    def test_stops_reading_when_caller_leaves(self):
        import asyncio
        import threading
        import time

        import httpx

        started = threading.Event()
        stopped = threading.Event()

        class Slow:
            def read(self, image, cancelled, photo_side=None):
                started.set()
                for _ in range(100):
                    if cancelled():
                        stopped.set()
                        break
                    time.sleep(0.05)
                return 'partial'

        data = io.BytesIO()
        Image.new('RGB', (100, 100), 'white').save(data, format='PNG')
        upload = httpx.Request('POST', 'http://test/leave/ocr', headers=self.headers,
                               files={'image': ('x.png', data.getvalue(), 'image/png')})
        body = upload.read()
        scope = {'type': 'http', 'asgi': {'version': '3.0'}, 'http_version': '1.1', 'method': 'POST',
                 'scheme': 'http', 'path': '/leave/ocr', 'raw_path': b'/leave/ocr', 'query_string': b'',
                 'headers': [(k.lower(), v) for k, v in upload.headers.raw], 'client': None, 'server': None}
        sent = [{'type': 'http.request', 'body': body, 'more_body': False}]

        async def receive():
            if sent:
                return sent.pop()
            while not started.is_set():
                await asyncio.sleep(0.01)
            return {'type': 'http.disconnect'}

        async def send(message):
            pass

        # ผ่านทั้งแอปรวม middleware เหมือนตอนใช้จริง
        asyncio.run(worker.create_app(Slow(), 'x' * 32)(scope, receive, send))
        self.assertTrue(stopped.is_set())

    def test_queued_job_is_skipped_when_caller_already_left(self):
        job = worker.Job(Reader())
        job.cancelled.set()
        with self.assertRaises(worker.Cancelled):
            job.read(None)
        self.assertEqual(job.pages, 0)

    def test_schedules_images_and_scanned_pdf(self):
        for extension, mime in [('PNG', 'image/png'), ('PDF', 'application/pdf')]:
            data = io.BytesIO()
            Image.new('RGB', (100, 100), 'white').save(data, format=extension)
            response = self.client.post('/schedules/ocr', headers=self.headers,
                files={'image': (f'curriculum.{extension.lower()}', data.getvalue(), mime)})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(len(response.json()['data']['lines']), 2)

    def test_schedules_require_auth_and_reject_invalid_images(self):
        self.assertEqual(self.client.post('/schedules/ocr', content=b'bad').status_code, 401)
        response = self.client.post('/schedules/ocr', headers=self.headers, files={'image': ('bad.png', b'bad', 'image/png')})
        self.assertEqual(response.status_code, 400)

    def test_schedule_pdf_page_limit(self):
        import pypdfium2 as pdfium
        data = io.BytesIO()
        document = pdfium.PdfDocument.new()
        for _ in range(101):
            page = document.new_page(100, 100)
            page.close()
        document.save(data)
        document.close()
        response = self.client.post('/schedules/ocr', headers=self.headers, files={'image': ('large.pdf', data.getvalue(), 'application/pdf')})
        self.assertEqual(response.status_code, 400)
        self.assertIn('100', response.json()['error']['message'])

    def test_timetable_engine_failure_is_not_the_users_file(self):
        class Unavailable:
            def read(self, image, cancelled=None, photo_side=None):
                raise RuntimeError('private provider detail')
        client = TestClient(worker.create_app(Unavailable(), 'x' * 32))
        data = io.BytesIO()
        Image.new('RGB', (100, 100), 'white').save(data, format='PNG')
        response = client.post('/schedules/ocr', headers=self.headers, files={'image': ('x.png', data.getvalue())})
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('private provider detail', response.text)

    def test_broken_timetable_pdf_is_the_users_file(self):
        response = self.client.post('/schedules/ocr', headers=self.headers,
                                    files={'image': ('x.pdf', b'%PDF-1.7 broken', 'application/pdf')})
        self.assertEqual(response.status_code, 400)

    def test_health_and_no_face_engine(self):
        self.assertEqual(self.client.get('/health').json()['service'], 'leave-ocr')
        self.assertNotIn('app.engine', sys.modules)
        self.assertNotIn('insightface', sys.modules)

    def test_local_mlx_reader_wins_over_typhoon_api_key(self):
        import types
        from unittest import mock

        made = []
        fake = types.SimpleNamespace(MlxTyphoonReader=lambda path: made.append(path) or Reader())
        env = {'TYPHOON_OCR_MLX_MODEL': ' /models/typhoon ', 'TYPHOON_OCR_API_KEY': 'k', 'LEAVE_OCR_SERVICE_TOKEN': 'x' * 32}
        with mock.patch.dict(sys.modules, {'app.typhoon_mlx': fake}), mock.patch.dict('os.environ', env):
            worker.build_app()
        self.assertEqual(made, ['/models/typhoon'])

    def test_requires_typhoon_settings(self):
        from unittest import mock

        env = {'TYPHOON_OCR_MLX_MODEL': '', 'TYPHOON_OCR_API_KEY': ' ', 'LEAVE_OCR_SERVICE_TOKEN': 'x' * 32}
        with mock.patch.dict('os.environ', env), self.assertRaisesRegex(ValueError, 'TYPHOON_OCR'):
            worker.build_app()

    def test_timetable_upload_auth_images_and_pdf(self):
        self.assertEqual(self.client.post('/schedules/ocr', content=b'bad').status_code, 401)
        for extension, mime in [('PNG', 'image/png'), ('PDF', 'application/pdf')]:
            data = io.BytesIO()
            Image.new('RGB', (100, 100), 'white').save(data, format=extension)
            response = self.client.post('/schedules/ocr', headers=self.headers,
                files={'image': (f'timetable.{extension.lower()}', data.getvalue(), mime)})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(len(response.json()['data']['lines']), 2)


if __name__ == '__main__':
    unittest.main()
