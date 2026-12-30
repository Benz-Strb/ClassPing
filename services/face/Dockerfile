# สร้างจากโฟลเดอร์ ClassPing: docker build -f services/face/Dockerfile .
# โมเดลใช้ได้เพื่อการศึกษา/วิจัยเท่านั้น ห้ามเอา image ที่ใส่โมเดลแล้วไปไว้ในที่สาธารณะ
# ไม่ใส่ = ต้องต่อโฟลเดอร์โมเดลเข้ามาตอนรัน
# ใส่ในตัว (Cloudflare ไม่มีดิสก์ถาวร): --build-context models=$HOME/.insightface/models
FROM scratch AS models

FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /usr/local/bin/
# OpenCV เรียกไลบรารีพวกนี้ตั้งแต่ตอน import แม้ไม่ได้เปิดหน้าต่าง
RUN apt-get update \
  && apt-get install -y --no-install-recommends libgl1 libglib2.0-0t64 libxcb1 \
  && rm -rf /var/lib/apt/lists/*
RUN useradd --create-home --uid 1000 face
WORKDIR /app
COPY services/face/pyproject.toml services/face/uv.lock ./
RUN uv sync --locked --no-dev --no-cache --python-preference only-system
COPY services/face/app app
# โฟลเดอร์โมเดลมีไฟล์ zip ต้นฉบับอยู่ด้วย เอาเฉพาะที่ใช้
RUN --mount=from=models,target=/models \
  mkdir -p /home/face/.insightface/models \
  && for name in buffalo_l liveness; do \
    if [ -d "/models/$name" ]; then cp -r "/models/$name" /home/face/.insightface/models/; fi; \
  done \
  && chown -R face:face /home/face/.insightface
ENV FACE_PROVIDER=cpu PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
USER face
EXPOSE 8001
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s CMD ["/app/.venv/bin/python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8001/health', timeout=4)"]
CMD [".venv/bin/uvicorn", "app.main:build_app", "--factory", "--host", "0.0.0.0", "--port", "8001"]
