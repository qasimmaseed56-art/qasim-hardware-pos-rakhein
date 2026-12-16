import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The old store software's backup file (Backup → "Purane software ka data daalein") is sent to the server as text.
  experimental: { serverActions: { bodySizeLimit: "10mb" } },
  // This is an internal shop app: every page reads live data from SQLite,
  // so we keep rendering fully dynamic instead of using Cache Components.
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
