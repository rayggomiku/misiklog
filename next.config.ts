import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  // 공개 문의 채널 주소를 화면(클라이언트)에서도 읽게 (lib/support.ts)
  env: { SUPPORT_CHANNEL_URL: process.env.SUPPORT_CHANNEL_URL ?? "" },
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
