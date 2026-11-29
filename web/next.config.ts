import type { NextConfig } from "next";

const FRAME = "frame-ancestors https://app.bytearena.fun";

const config: NextConfig = {
  transpilePackages: ["@riviera/chain"],
  serverExternalPackages: ["@upstash/redis"],
  async rewrites() {
    return [
      { source: "/", destination: "/riviera/index.html" },
      { source: "/watch/:game/:run", destination: "/riviera/index.html" },
    ];
  },
  async headers() {
    return [
      { source: "/watch/:path*", headers: [{ key: "Content-Security-Policy", value: FRAME }, { key: "Content-Type", value: "text/html; charset=utf-8" }, { key: "Cache-Control", value: "no-store" }] },
      { source: "/riviera/:path*", headers: [{ key: "Content-Security-Policy", value: FRAME }] },
    ];
  },
};

export default config;
