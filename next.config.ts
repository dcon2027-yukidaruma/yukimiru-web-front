import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  productionBrowserSourceMaps: process.env.BROWSER_COVERAGE === "1",
  devIndicators: false,
};

export default nextConfig;
