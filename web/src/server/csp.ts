/**
 * The Content-Security-Policy every page is served with.
 *
 * Scripts are the part that matters, and they are held to a per-request
 * nonce with 'strict-dynamic': Next.js puts the nonce on its own inline and
 * chunk scripts (it reads it from the request's CSP header, which the
 * middleware sets), and scripts those load inherit the trust. An injected
 * <script> or inline event handler carries no nonce and does not run.
 *
 * Styles allow 'unsafe-inline' deliberately. React `style` attributes,
 * Recharts' SVG, react-hot-toast and styled-jsx all write inline styles, and
 * html2pdf re-renders the report with them; nonces cannot cover attributes.
 * Inline CSS can restyle a page but cannot run code.
 *
 * blob: and data: are allowed only where the app produces them: the recorded
 * audio and video (media-src), html2pdf's rendering of the report and
 * inline images (img-src).
 */
export function contentSecurityPolicy(
  nonce: string,
  { development = false }: { development?: boolean } = {},
): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      // React's development build evaluates source maps; production never
      // needs eval.
      ...(development ? ["'unsafe-eval'"] : []),
    ],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'", "data:"],
    "media-src": ["'self'", "blob:"],
    "connect-src": ["'self'"],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };

  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

/** A fresh nonce: 128 random bits, base64. */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}
