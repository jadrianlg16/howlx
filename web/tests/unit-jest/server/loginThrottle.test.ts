import { expect, describe, it } from "@jest/globals";
import {
  ACCOUNT_RULE,
  ADDRESS_RULE,
  FailureThrottle,
  LoginGate,
  clientAddress,
  type ThrottleRule,
} from "@/server/auth/loginThrottle";
import {
  lockoutCode,
  lockoutMessage,
  parseLockoutCode,
} from "@/app/utils/loginLockout";

const MINUTE = 60_000;

/** A clock the test moves by hand. */
function clock(start = 1_000_000) {
  let now = start;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

const RULE: ThrottleRule = {
  maxFailures: 3,
  idleResetMs: 10 * MINUTE,
  baseLockMs: 1 * MINUTE,
  maxLockMs: 5 * MINUTE,
};

describe("FailureThrottle", () => {
  it("lets failures under the limit through", () => {
    const t = clock();
    const throttle = new FailureThrottle(RULE, t.now);
    throttle.recordFailure("k");
    throttle.recordFailure("k");
    expect(throttle.retryAfterMs("k")).toBe(0);
  });

  it("locks at the limit and doubles the wait with each failure after it", () => {
    const t = clock();
    const throttle = new FailureThrottle(RULE, t.now);
    for (let i = 0; i < 3; i++) throttle.recordFailure("k");
    expect(throttle.retryAfterMs("k")).toBe(1 * MINUTE);

    t.advance(1 * MINUTE);
    expect(throttle.retryAfterMs("k")).toBe(0);
    throttle.recordFailure("k");
    expect(throttle.retryAfterMs("k")).toBe(2 * MINUTE);

    t.advance(2 * MINUTE);
    throttle.recordFailure("k");
    expect(throttle.retryAfterMs("k")).toBe(4 * MINUTE);

    t.advance(4 * MINUTE);
    throttle.recordFailure("k");
    // 8 minutes, capped at the rule's ceiling.
    expect(throttle.retryAfterMs("k")).toBe(5 * MINUTE);
  });

  it("does not forget a lockout the moment it ends", () => {
    // Idleness is measured from the end of the lockout, so waiting one out
    // does not buy a fresh set of attempts.
    const t = clock();
    const throttle = new FailureThrottle(RULE, t.now);
    for (let i = 0; i < 3; i++) throttle.recordFailure("k");
    t.advance(1 * MINUTE + 1);
    throttle.recordFailure("k");
    expect(throttle.retryAfterMs("k")).toBe(2 * MINUTE);
  });

  it("starts over after a quiet period", () => {
    const t = clock();
    const throttle = new FailureThrottle(RULE, t.now);
    for (let i = 0; i < 3; i++) throttle.recordFailure("k");
    t.advance(1 * MINUTE + 10 * MINUTE + 1);
    throttle.recordFailure("k");
    expect(throttle.retryAfterMs("k")).toBe(0);
  });

  it("keeps keys apart", () => {
    const throttle = new FailureThrottle(RULE, clock().now);
    for (let i = 0; i < 3; i++) throttle.recordFailure("a");
    expect(throttle.retryAfterMs("a")).toBeGreaterThan(0);
    expect(throttle.retryAfterMs("b")).toBe(0);
  });

  it("evicts unlocked keys before locked ones when full", () => {
    const t = clock();
    const throttle = new FailureThrottle(RULE, t.now, 3);
    for (let i = 0; i < 3; i++) throttle.recordFailure("victim");
    // A flood of throwaway keys must not push the locked one out.
    for (let i = 0; i < 50; i++) throttle.recordFailure(`junk-${i}`);
    expect(throttle.retryAfterMs("victim")).toBe(1 * MINUTE);
  });
});

describe("LoginGate", () => {
  const gate = () => {
    const t = clock();
    return {
      t,
      gate: new LoginGate(
        new FailureThrottle(ACCOUNT_RULE, t.now),
        new FailureThrottle(ADDRESS_RULE, t.now),
      ),
    };
  };

  it("locks an account after five wrong passwords, from any address", () => {
    const { gate: g } = gate();
    for (let i = 0; i < 5; i++) {
      expect(g.check("ana@example.com", `10.0.0.${i}`).allowed).toBe(true);
      g.recordFailure("ana@example.com", `10.0.0.${i}`);
    }
    expect(g.check("ana@example.com", "10.0.0.99")).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });
  });

  it("treats the address case-insensitively", () => {
    const { gate: g } = gate();
    for (let i = 0; i < 5; i++) g.recordFailure("Ana@Example.com ", "1.1.1.1");
    expect(g.check("ana@example.com", "2.2.2.2").allowed).toBe(false);
  });

  it("locks an address spraying many accounts", () => {
    const { gate: g } = gate();
    for (let i = 0; i < 20; i++)
      g.recordFailure(`user${i}@example.com`, "6.6.6.6");
    expect(g.check("fresh@example.com", "6.6.6.6").allowed).toBe(false);
    expect(g.check("fresh@example.com", "7.7.7.7").allowed).toBe(true);
  });

  it("clears an account's count on success, but not its address's", () => {
    const { gate: g } = gate();
    for (let i = 0; i < 4; i++) g.recordFailure("ana@example.com", "1.1.1.1");
    g.recordSuccess("ana@example.com");
    for (let i = 0; i < 4; i++) g.recordFailure("ana@example.com", "1.1.1.1");
    expect(g.check("ana@example.com", "1.1.1.1").allowed).toBe(true);

    // Eight failures from 1.1.1.1 still count against the address.
    for (let i = 0; i < 12; i++)
      g.recordFailure(`x${i}@example.com`, "1.1.1.1");
    expect(g.check("ana@example.com", "1.1.1.1").allowed).toBe(false);
  });
});

describe("clientAddress", () => {
  const headers = (xff?: string) =>
    new Headers(xff ? { "x-forwarded-for": xff } : {});

  it("reads the entry the nearest hop wrote", () => {
    expect(clientAddress(headers("203.0.113.9"))).toBe("203.0.113.9");
    // A client-supplied value first, the proxy's observation last.
    expect(clientAddress(headers("1.2.3.4, 203.0.113.9"))).toBe("203.0.113.9");
  });

  it("counts back past several trusted proxies", () => {
    expect(clientAddress(headers("1.2.3.4, 198.51.100.7, 10.0.0.2"), 2)).toBe(
      "198.51.100.7",
    );
    expect(clientAddress(headers("198.51.100.7"), 5)).toBe("198.51.100.7");
  });

  it("has a stable key when there is no header", () => {
    expect(clientAddress(headers())).toBe("unknown");
  });
});

describe("lockout codes", () => {
  it("round-trip the wait through next-auth's error code", () => {
    expect(parseLockoutCode(lockoutCode(61))).toBe(61);
    expect(parseLockoutCode("credentials")).toBeNull();
    expect(parseLockoutCode(undefined)).toBeNull();
  });

  it("say how long to wait", () => {
    expect(lockoutMessage(30)).toContain("30 s");
    expect(lockoutMessage(61)).toContain("2 min");
  });
});
