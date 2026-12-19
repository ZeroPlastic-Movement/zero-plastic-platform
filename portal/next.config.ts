import type { NextConfig } from "next";

// The portal is a static single-page app (Azure Static Web Apps free tier).
// All data comes from the API at NEXT_PUBLIC_API_URL; there is no Next.js server.
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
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
