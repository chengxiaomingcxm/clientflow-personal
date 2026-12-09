import type { NextConfig } from "next";

/**
 * ClientFlow Next.js configuration.
 *
 * - 开发环境允许本机回环 origin 以兼容 Codespaces 等端口转发；生产环境完全关闭。
 * - 全环境启用基础安全响应头（防点击劫持、MIME 嗅探与来源泄露）。
 */
const developmentServerActionOrigins = ["localhost:3000", "127.0.0.1:3000"];

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["imapflow"],
  ...(process.env.NODE_ENV === "development"
    ? {
        experimental: {
          serverActions: {
            allowedOrigins: developmentServerActionOrigins,
          },
        },
      }
    : {}),
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
