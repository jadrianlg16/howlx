import { expect, describe, it } from "@jest/globals";
import { contentSecurityPolicy, createNonce } from "@/server/csp";

/** The policy as `{ directive: values }`. */
function parse(policy: string): Record<string, string[]> {
  return Object.fromEntries(
    policy.split(";").map((part) => {
      const [name, ...values] = part.trim().split(/\s+/);
      return [name!, values];
    }),
  );
}

describe("contentSecurityPolicy", () => {
  const policy = parse(contentSecurityPolicy("abc123"));

  it("runs only scripts that carry this response's nonce", () => {
    expect(policy["script-src"]).toContain("'nonce-abc123'");
    expect(policy["script-src"]).toContain("'strict-dynamic'");
    expect(policy["script-src"]).not.toContain("'unsafe-inline'");
    expect(policy["script-src"]).not.toContain("'unsafe-eval'");
  });

  it("refuses to be framed, plugins and a moved base URL", () => {
    expect(policy["frame-ancestors"]).toEqual(["'none'"]);
    expect(policy["object-src"]).toEqual(["'none'"]);
    expect(policy["base-uri"]).toEqual(["'self'"]);
    expect(policy["form-action"]).toEqual(["'self'"]);
  });

  it("talks to this origin only", () => {
    expect(policy["default-src"]).toEqual(["'self'"]);
    expect(policy["connect-src"]).toEqual(["'self'"]);
  });

  it("allows the blob: URLs the recorder plays back", () => {
    expect(policy["media-src"]).toContain("blob:");
  });

  it("allows eval in development only", () => {
    const dev = parse(contentSecurityPolicy("n", { development: true }));
    expect(dev["script-src"]).toContain("'unsafe-eval'");
  });
});

describe("createNonce", () => {
  it("is 128 bits of base64 and never repeats", () => {
    const nonces = new Set(Array.from({ length: 100 }, () => createNonce()));
    expect(nonces.size).toBe(100);
    for (const nonce of nonces) {
      expect(Buffer.from(nonce, "base64")).toHaveLength(16);
    }
  });
});
