import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["better-sqlite3"],
  // /app.js ships from public/ — revalidate on every request so a fix
  // reaches the browser immediately instead of after max-age expires
  async headers() {
    return [
      {
        source: "/app.js",
        headers: [
          { key: "Cache-Control", value: "no-cache" },
        ],
      },
    ];
  },
};

export default nextConfig;