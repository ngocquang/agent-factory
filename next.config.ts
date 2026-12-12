import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  serverExternalPackages: ["typeorm", "mysql2", "reflect-metadata"],
};

export default nextConfig;
