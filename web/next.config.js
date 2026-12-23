/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
import { fileURLToPath } from "node:url";

import "./src/env.js";

/**
 * Sent with every response. The Content-Security-Policy is not here: it needs
 * a fresh nonce per page, so the middleware sets it (src/middleware.ts,
 * src/server/csp.ts). Its `frame-ancestors 'none'` and the X-Frame-Options
 * below say the same thing to new and old browsers.
 */
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    // The recorder needs the microphone and screen capture, from this
    // origin only; nothing needs the camera or location.
    key: "Permissions-Policy",
    value:
      "microphone=(self), display-capture=(self), camera=(), geolocation=(), payment=(), usb=()",
  },
];

/** @type {import("next").NextConfig} */
const config = {
  // Emit a self-contained server bundle so the Docker runtime stage doesn't
  // need node_modules.
  output: "standalone",

  // Trace from this directory. Left to infer it, Next picks the directory of
  // any package-lock.json it finds further up the tree, which moves where the
  // standalone server lands.
  outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)),

  /**
   * The FastAPI service is not published to the host; the browser reaches it
   * through this origin at /backend/* (not /ai/*, which is a page). Being
   * same-origin, those requests need no CORS, and the API allows no
   * cross-origin requests at all: its CORS middleware lists no origins
   * (api/app/main.py).
   */
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },

  // Next gives a proxied request 30 seconds. A model answering through
  // /backend/chat may take longer, a local one above all; the API sets the
  // real deadline for each provider, and this only has to outlast it.
  experimental: { proxyTimeout: 330_000 },

  async rewrites() {
    const apiUrl = process.env.HOWLX_API_URL ?? "http://localhost:8000";
    return [{ source: "/backend/:path*", destination: `${apiUrl}/:path*` }];
  },
};

export default config;
