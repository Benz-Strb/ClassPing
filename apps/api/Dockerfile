# สร้างจากโฟลเดอร์ ClassPing: docker build -f apps/api/Dockerfile --target api .
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/
RUN npm ci --workspace @classping/api --omit=dev --ignore-scripts --no-audit --no-fund

FROM deps AS build
RUN npm ci --workspace @classping/api --ignore-scripts --no-audit --no-fund
COPY apps/api apps/api
RUN npm run build --workspace @classping/api

FROM node:24-alpine AS api
ENV NODE_ENV=production PORT=3001
COPY --from=deps /app /app
COPY --from=build /app/apps/api/dist /app/apps/api/dist
WORKDIR /app/apps/api
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s CMD wget -qO /dev/null http://127.0.0.1:3001/health
CMD ["node", "dist/main"]

# สำหรับ Cloudflare: container ต่อ Redis ข้าม container ไม่ได้ จึงต้องรวมไว้ด้วยกัน
# คิวภาพอยู่ในหน่วยความจำอย่างเดียวเหมือนใน compose.yaml
FROM redis:7.4-alpine AS redis
FROM api AS api-redis
COPY --from=redis /usr/local/bin/redis-server /usr/local/bin/
ENV REDIS_HOST=127.0.0.1 REDIS_PORT=6379
CMD ["sh", "-c", "redis-server --bind 127.0.0.1 --save '' --appendonly no & exec node dist/main"]
