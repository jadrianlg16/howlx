import { fileURLToPath, URL } from "node:url";
import { defineConfig, type Plugin } from "vite";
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
/**
 * `<style jsx global>` is styled-jsx, which only the Next compiler
 * understands. Anywhere else it is a plain <style> carrying two stray boolean
 * attributes that React warns about. The CSS inside is global already, so the
 * attributes are dropped and the stylesheet is left exactly as written. The
 * landing page's particle keyframes are the one user of it.
 */
const styledJsxGlobal: Plugin = {
  name: "howlx-demo:styled-jsx-global",
  enforce: "pre",
  transform(code, id) {
    if (!/\.[jt]sx$/.test(id.split("?")[0]!) || !code.includes("<style jsx")) return null;
    return { code: code.replace(/<style jsx global>/g, "<style>"), map: null };
  },
};

/**
 * The app writes its public files as root-absolute paths (`/images/owl.mp4`),
 * which is right when it owns the origin and wrong when this build is served
 * from a sub-path: the browser would ask the host site for them. Vite rewrites
 * such paths in HTML and CSS but not inside a JSX attribute, so the ones the
 * demo ships (`public/images/`) are pointed at the build's base here.
 */
const publicImagesUnderBase: Plugin = {
  name: "howlx-demo:public-images-under-base",
  enforce: "pre",
  transform(code, id) {
    if (!/\.[jt]sx$/.test(id.split("?")[0]!) || !code.includes('src="/images/')) return null;
    return {
      code: code.replace(
        /\bsrc="\/images\/([^"]+)"/g,
        (_match, file: string) => `src={import.meta.env.BASE_URL + "images/${file}"}`,
      ),
      map: null,
    };
  },
};

export default defineConfig({
  plugins: [styledJsxGlobal, publicImagesUnderBase, react()],
  resolve: {
    alias: [
      { find: /^@\/trpc\/react$/, replacement: here("./src/stubs/trpc.tsx") },
      { find: /^next-auth\/react$/, replacement: here("./src/stubs/next-auth-react.tsx") },
      { find: /^next\/image$/, replacement: here("./src/stubs/next-image.tsx") },
      { find: /^next\/link$/, replacement: here("./src/stubs/next-link.tsx") },
      { find: /^next\/navigation$/, replacement: here("./src/stubs/next-navigation.tsx") },
      { find: /^html2pdf\.js$/, replacement: here("./src/stubs/html2pdf.ts") },
      { find: /^@\//, replacement: `${webSrc}/` },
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
