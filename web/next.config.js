/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
import { fileURLToPath } from "node:url";

import "./src/env.js";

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
  async rewrites() {
    const apiUrl = process.env.HOWLX_API_URL ?? "http://localhost:8000";
    return [{ source: "/backend/:path*", destination: `${apiUrl}/:path*` }];
  },
};

export default config;
