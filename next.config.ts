import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // sharp is external by default; mysql2 is not
  serverExternalPackages: ["mysql2"],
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
