import os from "node:os";
import type { NextConfig } from "next";

function getDynamicLanIPs(): string[] {
  const ips = new Set<string>();
  const envIps = process.env.NEXT_DYNAMIC_LAN_IPS;
  if (envIps) {
    for (const ip of envIps.split(",")) {
      const trimmed = ip.trim();
      if (trimmed) ips.add(trimmed);
    }
  }
  for (const addrs of Object.values(os.networkInterfaces())) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if ((addr.family === "IPv4" || (addr.family as unknown) === 4) && !addr.internal) {
        ips.add(addr.address);
      }
    }
  }
  return Array.from(ips);
}

const nextConfig: NextConfig = {
  /* Allow dynamically detected LAN IPs + private subnets in next dev */
  allowedDevOrigins: [
    ...getDynamicLanIPs(),
    "10.*.*.*",
    "192.168.*.*",
    "172.*.*.*",
    "*.local",
    "127.0.0.1",
  ],
  cacheComponents: true,
  partialPrefetching: true,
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
