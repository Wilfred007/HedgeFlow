import type { NextConfig } from "next";

// Accessing the dev server over the machine's LAN IP (phone on the same
// network, another laptop) is a cross-origin request as far as Next is
// concerned, so it refuses the HMR websocket upgrade and the browser console
// fills with "WebSocket connection to ws://<lan-ip>:3000/_next/hmr failed".
// The page itself still works — only hot reload breaks. Listing the origins
// here restores it. Dev-only setting; it has no effect on `next build`.
const nextConfig: NextConfig = {
  allowedDevOrigins: ["192.168.18.2"],
};

export default nextConfig;
