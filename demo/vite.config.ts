import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** The real application source. Nothing here is copied — it is imported. */
const webSrc = here("../web/src");

/**
 * A static build of the HowlX workspace.
 *
 * The components under ../web/src are the ones the running product renders.
 * They are written for Next.js and talk to tRPC, next-auth and the FastAPI
 * service; here those four modules are aliased to fixtures instead, so the
 * same component tree runs with no server behind it. Anything the components
 * gain — a new field on the report, a restyled panel — shows up in this demo
 * on the next build, because there is no second copy of them to update.
 *
 * Alias order matters: Vite matches in order, so the specific module stubs
 * have to come before the `@/` prefix that would otherwise swallow them.
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^@\/trpc\/react$/, replacement: here("./src/stubs/trpc.tsx") },
      { find: /^howl\/trpc\/react$/, replacement: here("./src/stubs/trpc.tsx") },
      { find: /^next-auth\/react$/, replacement: here("./src/stubs/next-auth-react.tsx") },
      { find: /^next\/image$/, replacement: here("./src/stubs/next-image.tsx") },
      { find: /^next\/link$/, replacement: here("./src/stubs/next-link.tsx") },
      { find: /^next\/navigation$/, replacement: here("./src/stubs/next-navigation.tsx") },
      { find: /^html2pdf\.js$/, replacement: here("./src/stubs/html2pdf.ts") },
      { find: /^@\//, replacement: `${webSrc}/` },
      { find: /^howl\//, replacement: `${webSrc}/` },
    ],
  },
  server: {
    // The component source lives outside this project root.
    fs: { allow: [here("."), webSrc] },
  },
  build: {
    // Portfolio budget: the whole demo is served from the showcase page.
    chunkSizeWarningLimit: 900,
  },
});
