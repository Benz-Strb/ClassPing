# สร้างจากโฟลเดอร์ ClassPing: docker build -f apps/web/Dockerfile --build-arg ... .
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/
RUN npm ci --workspace @classping/web --ignore-scripts --no-audit --no-fund
COPY apps/mobile/src/lib apps/mobile/src/lib
COPY apps/web apps/web
# ค่าเหล่านี้ถูกฝังในเว็บตั้งแต่ตอน build เปลี่ยนที่อยู่ API ต้อง build ใหม่ ใส่ได้เฉพาะค่าที่เปิดเผยได้
ARG NEXT_PUBLIC_API_URL NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
RUN : "${NEXT_PUBLIC_API_URL:?ยังไม่ได้ตั้ง}" "${NEXT_PUBLIC_SUPABASE_URL:?ยังไม่ได้ตั้ง}" "${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:?ยังไม่ได้ตั้ง}"
RUN NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1 npm run build --workspace @classping/web

FROM node:24-alpine
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s CMD wget -qO /dev/null http://127.0.0.1:3000/login
CMD ["node", "apps/web/server.js"]
