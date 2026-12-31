import type { NextConfig } from "next";
import path from "node:path";
import { apiEndpoint } from "@lufa/api-client/config.ts";

const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  transpilePackages: ["@lufa/api-client", "@lufa/contracts", "@lufa/institutional-web"],
  turbopack: {
    resolveAlias: {
      "@vercel/flags-definitions": "./src/lib/vercelFlagsDefinitions.ts",
    },
  },
  webpack(config) {
    config.resolve.alias["@vercel/flags-definitions"] = path.resolve(
      process.cwd(),
      "src/lib/vercelFlagsDefinitions.ts",
    );
    return config;
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        // Every browser call goes through this proxy, so the whole site reads
        // tackle data without touching the shared screens. Next merges the
        // original query string with this one.
        destination: `${apiEndpoint(":path*")}?modality=tackle`,
      },
    ];
  },
};

export default nextConfig;
