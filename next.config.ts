import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // native modules stay outside the bundle and are loaded from node_modules at run time
  serverExternalPackages: ["better-sqlite3", "sharp"],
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
