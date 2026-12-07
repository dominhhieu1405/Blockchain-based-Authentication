import type { NextConfig } from "next";


const nextConfig: NextConfig = {
  async rewrites() {
    const routes = ["/", "/authorize", "/login"].map(source => ({ source, destination: "/blockauth-index.html" }));
    if (process.env.BLOCKAUTH_API_ORIGIN) {
      routes.push({ source: "/api/:path*", destination: process.env.BLOCKAUTH_API_ORIGIN + "/api/:path*" });
    }
    return { beforeFiles: routes, afterFiles: [], fallback: [] };
  },
  reactStrictMode: true,
  devIndicators: false,
  typescript: {
    ignoreBuildErrors: process.env.NEXT_PUBLIC_IGNORE_BUILD_ERROR === "true"
  }
};

const isIpfs = process.env.NEXT_PUBLIC_IPFS_BUILD === "true";

if (isIpfs) {
  nextConfig.output = "export";
  nextConfig.trailingSlash = true;
  nextConfig.images = {
    unoptimized: true,
  };
}



module.exports = nextConfig;