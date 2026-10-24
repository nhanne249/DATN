import type { NextConfig } from "next";

// Where /api/* is proxied to when NEXT_PUBLIC_API_URL is not set (same container in Docker)
const apiProxyTarget = (process.env.API_PROXY_TARGET || 'http://localhost:3000').replace(/\/+$/, '');

const nextConfig: NextConfig = {
  distDir: '.next',
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${apiProxyTarget}/api/:path*`, // Proxy API requests to NestJS backend
      },
    ];
  },
};

export default nextConfig;
