import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.CLASSPING_WEB_E2E === "1" ? ".next/e2e" : ".next",
  // ใช้ตอนสร้าง Docker image เก็บเฉพาะไฟล์ที่ต้องใช้รัน
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  experimental: {
    agentUpgrade: "security",
  },
  // ปุ่มของ Next ตอนพัฒนา ไม่ให้ทับปุ่มบัญชีที่มุมซ้ายล่าง
  devIndicators: { position: "bottom-right" },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
