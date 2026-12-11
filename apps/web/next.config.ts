import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.CLASSPING_WEB_E2E === "1" ? ".next/e2e" : ".next",
  experimental: {
    agentUpgrade: "security",
  },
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
