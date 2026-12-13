import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
