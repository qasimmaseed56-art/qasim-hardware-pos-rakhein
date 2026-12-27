import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Windows installer (windows/) packs only the files the software needs; `npm start` keeps working as before.
  ...(process.env.MEEZAN_STANDALONE === "1" ? {
    output: "standalone",
    outputFileTracingIncludes: { "/**": ["./node_modules/@fontsource/noto-nastaliq-urdu/files/noto-nastaliq-urdu-arabic-*-normal.woff", "./node_modules/pdfkit/js/data/**"] },
  } satisfies NextConfig : {}),
  // Reads its own font files from node_modules, so it must not be bundled.
  serverExternalPackages: ["pdfkit"],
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
