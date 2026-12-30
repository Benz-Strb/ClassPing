"""Leave-evidence OCR worker; never constructs or imports a face engine."""
import asyncio
import hmac
import logging
import os
import re
import sys
import time
from contextlib import closing
from pathlib import Path
from threading import Event, Lock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'face'))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from fastapi import FastAPI, File, Header, Request, UploadFile
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from app.documents import MAX_DOCUMENT_BYTES, document_frames
from app.errors import FaceError
from app.paper import trim

log = logging.getLogger('uvicorn.error')
# Typhoon ใส่เลขหน้ามาให้เอง ไม่ใช่ข้อความในเอกสาร รูปเบลอบางรูปได้มาแค่เลขหน้า
PAGE_NUMBER = re.compile(r'<page_number>.*?</page_number>', re.S)


class Cancelled(Exception):
    pass


class Job:
    """งานอ่านหนึ่งคำขอ หยุดเมื่อผู้เรียกเลิกรอ คิวจะได้ว่างให้งานถัดไป"""

    def __init__(self, reader, trimmed=True):
        self.reader = reader
        self.trimmed = trimmed
        # ถ่ายไกลจนอาจอ่านผิด ให้ API เตือนคนส่ง
        self.far = False
        self.cancelled = Event()
        self.pages = 0
        self.reading = 0.0

    # เรียกตอนถือ lock แล้วเท่านั้น
    def read(self, frame):
        if self.cancelled.is_set():
            raise Cancelled
        started = time.monotonic()
        photo_side = max(frame.shape[:2])
        if self.trimmed:
            frame, far = trim(frame)
            self.far = self.far or far
        try:
            result = self.reader.read(frame, self.cancelled.is_set, photo_side)
        finally:
            self.reading += time.monotonic() - started
        if self.cancelled.is_set():
            raise Cancelled
        self.pages += 1
        return PAGE_NUMBER.sub('', result) if isinstance(result, str) else result


async def run_job(request, route, reader, work, trimmed=True):
    job = Job(reader, trimmed)

    async def watch():
        # อ่านไฟล์จบแล้ว ข้อความถัดไปคือผู้เรียกตัดสาย (is_disconnected ไม่เห็นเมื่อมี middleware คั่น)
        while (await request.receive())['type'] != 'http.disconnect':
            pass
        job.cancelled.set()

    watcher = asyncio.create_task(watch())
    started = time.monotonic()
    outcome = 'ok'
    try:
        return await run_in_threadpool(work, job)
    except Exception as error:
        # ชนิดของ error พอให้หาสาเหตุ ไม่ลงข้อความเพราะอาจมีเนื้อหาเอกสาร
        outcome = 'caller gone' if isinstance(error, Cancelled) else f'failed: {type(error).__name__}'
        raise
    finally:
        watcher.cancel()
        total = time.monotonic() - started
        log.info('OCR %s %s pages=%d read=%.1fs wait=%.1fs',
                 route, outcome, job.pages, job.reading, total - job.reading)


def create_app(reader, token: str) -> FastAPI:
    if len(token) < 32:
        raise ValueError('LEAVE_OCR_SERVICE_TOKEN must contain at least 32 characters')
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    lock = Lock()

    @app.middleware('http')
    async def protect_upload(request, call_next):
        if request.url.path in ('/leave/ocr', '/schedules/ocr'):
            if not hmac.compare_digest(token, request.headers.get('x-ocr-token', '')):
                return JSONResponse(status_code=401, content={'error': {'code': 'UNAUTHORIZED'}})
            length = request.headers.get('content-length', '')
            if length.isdigit() and int(length) > MAX_DOCUMENT_BYTES + 1024 * 1024:
                return JSONResponse(status_code=413, content={'error': {'message': 'ไฟล์หลักฐานต้องไม่เกิน 25 MB'}})
        return await call_next(request)

    @app.get('/health')
    def health():
        return {'service': 'leave-ocr', 'ready': True}

    @app.post('/leave/ocr')
    async def read(request: Request, image: UploadFile = File(...), kind: str = '',
                   x_ocr_token: str = Header(default='')):
        if not hmac.compare_digest(token, x_ocr_token):
            return JSONResponse(status_code=401, content={'error': {'code': 'UNAUTHORIZED'}})
        data = await image.read(MAX_DOCUMENT_BYTES + 1)
        await image.close()
        if len(data) > MAX_DOCUMENT_BYTES:
            return JSONResponse(status_code=413, content={'error': {'message': 'ไฟล์หลักฐานต้องไม่เกิน 25 MB'}})

        def recognize(job):
            lines = []
            with closing(document_frames(data)) as frames:
                for frame in frames:
                    with lock:
                        result = job.read(frame)
                    if isinstance(result, str):
                        lines.extend({'text': text.strip(), 'score': None} for text in result.splitlines() if text.strip())
                    else:
                        lines.extend({'text': text, 'score': score} for text, score in result if text.strip())
            return {'data': {'lines': lines, 'far': job.far}}

        try:
            # บัตรเป็นภาพหน้าจอ ตัดแล้วข้อมูลนอกตัวบัตรอาจหาย
            return await run_job(request, '/leave/ocr', reader, recognize, trimmed=kind != 'card')
        except FaceError as error:
            return JSONResponse(status_code=error.status, content={'error': {'code': error.code, 'message': error.message}})
        except Exception:
            return JSONResponse(status_code=503, content={'error': {'code': 'OCR_UNAVAILABLE', 'message': 'บริการอ่านข้อความหลักฐานยังไม่พร้อม'}})

    @app.post('/schedules/ocr')
    async def schedule_read(request: Request, image: UploadFile = File(...), x_ocr_token: str = Header(default='')):
        if not hmac.compare_digest(token, x_ocr_token):
            return JSONResponse(status_code=401, content={'error': {'code': 'UNAUTHORIZED'}})
        data = await image.read(10 * 1024 * 1024 + 1)
        await image.close()
        if len(data) > 10 * 1024 * 1024:
            return JSONResponse(status_code=413, content={'error': {'message': 'ไฟล์ต้องไม่เกิน 10 MB'}})

        def recognize_schedule(job):
            from timetable import read_timetable_lines
            lines = read_timetable_lines(data, job, lock)
            return {'data': {'lines': lines, 'far': job.far}}
        try:
            return await run_job(request, '/schedules/ocr', reader, recognize_schedule)
        except FaceError as error:
            return JSONResponse(status_code=error.status, content={'error': {'code': error.code, 'message': error.message}})
        except Exception:
            return JSONResponse(status_code=503, content={'error': {'code': 'OCR_UNAVAILABLE', 'message': 'บริการอ่านตารางเรียนยังไม่พร้อม'}})

    return app


def make_reader():
    # รันในเครื่องก่อน เอกสารจะได้ไม่ออกไปเซิร์ฟเวอร์ Typhoon แม้ตั้ง API key ไว้
    if os.getenv('TYPHOON_OCR_MLX_MODEL', '').strip():
        from app.typhoon_mlx import MlxTyphoonReader
        return MlxTyphoonReader(os.path.expanduser(os.environ['TYPHOON_OCR_MLX_MODEL'].strip()))
    if os.getenv('TYPHOON_OCR_API_KEY', '').strip():
        from app.typhoon_ocr import TyphoonTextReader
        return TyphoonTextReader()
    raise ValueError('ต้องตั้ง TYPHOON_OCR_MLX_MODEL หรือ TYPHOON_OCR_API_KEY')


def build_app():
    return create_app(make_reader(), os.getenv('LEAVE_OCR_SERVICE_TOKEN', ''))
