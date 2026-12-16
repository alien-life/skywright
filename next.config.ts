import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Docker image wants the self-contained server; the npm package runs Next from node_modules instead.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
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
