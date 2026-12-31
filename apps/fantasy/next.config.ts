import type { NextConfig } from "next";
import { apiEndpoint } from "@lufa/api-client/config.ts";

const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  transpilePackages: ["@lufa/api-client", "@lufa/institutional-web"],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async rewrites() {
    return [{ source: "/api/fantasy/:path*", destination: apiEndpoint("fantasy/:path*", "http://127.0.0.1:3001") }];
  },
};

export default nextConfig;
