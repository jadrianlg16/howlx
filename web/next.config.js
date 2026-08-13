/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
import "./src/env.js";

/** @type {import("next").NextConfig} */
const config = {
  // Emit a self-contained server bundle so the Docker runtime stage doesn't
  // need node_modules.
  output: "standalone",

  /**
   * The FastAPI service is not published to the host — the browser reaches it
   * through this origin at /backend/*.
   * (Not /ai/* — the app already has a page at /ai.) Keeping it same-origin avoids CORS entirely
   * (api/app/main.py sets allow_origins=["*"] with allow_credentials=True,
   * a combination browsers reject outright).
   */
  async rewrites() {
    const apiUrl = process.env.HOWLX_API_URL ?? "http://localhost:8000";
    return [{ source: "/backend/:path*", destination: `${apiUrl}/:path*` }];
  },
};

export default config;
