import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  productionBrowserSourceMaps: process.env.BROWSER_COVERAGE === "1",
  devIndicators: false,
  experimental: { inlineCss: true },
  webpack(config, { dev, isServer, webpack }) {
    if (!dev && !isServer) {
      config.plugins.push(
        new webpack.DefinePlugin({ __SENTRY_DEBUG__: false }),
      );
    }
    return config;
  },
};

export default nextConfig;
