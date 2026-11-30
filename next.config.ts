import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      // The app shell is never cached, so Back/Forward can't resurrect a signed-out page.
      { source: "/", headers: [{ key: "Cache-Control", value: "no-store, max-age=0" }] },
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
