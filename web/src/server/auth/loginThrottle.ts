/**
 * Throttling for password sign-in, and for account creation.
 *
 * Both ways to try a password — the browser's next-auth credentials provider
 * and the iOS client's `/api/app/auth/login` — go through {@link loginGate},
 * so attempts on either count against the same limits:
 *
 * - **per account**, keyed by the email address as submitted (whether or not
 *   an account exists, so the limit says nothing about which addresses do);
 * - **per client address**, which catches one source spraying many accounts.
 *
 * Under the limit nothing changes. At the limit the key is refused for a
 * while, and each further failure doubles the wait, up to a ceiling. A
 * refused attempt is answered before the password is checked, so it costs no
 * bcrypt work and reveals nothing about the password.
 *
 * The state is in this process's memory. That fits this app, which runs as
 * one Next.js server; several instances behind a load balancer would each
 * keep their own counts and need a shared store (Redis or the database)
 * instead.
 */

export interface ThrottleRule {
  /** Failures tolerated before the first lockout. */
  maxFailures: number;
  /** A key with no failure and no lockout for this long starts over. */
  idleResetMs: number;
  /** The first lockout. Each failure after it doubles the wait. */
  baseLockMs: number;
  /** The longest a single lockout lasts. */
  maxLockMs: number;
}

interface Entry {
  failures: number;
  lastFailureAt: number;
  lockedUntil: number;
}

/** Failure counts with exponential backoff, for any kind of key. */
export class FailureThrottle {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly rule: ThrottleRule,
    private readonly now: () => number = Date.now,
    /** Bounds memory under a flood of distinct keys. */
    private readonly maxEntries = 10_000,
  ) {}

  /** Milliseconds until *key* may try again; 0 means now. */
  retryAfterMs(key: string): number {
    const entry = this.live(key);
    return entry ? Math.max(0, entry.lockedUntil - this.now()) : 0;
  }

  recordFailure(key: string): void {
    const now = this.now();
    const entry = this.live(key) ?? {
      failures: 0,
      lastFailureAt: now,
      lockedUntil: 0,
    };

    entry.failures += 1;
    entry.lastFailureAt = now;
    if (entry.failures >= this.rule.maxFailures) {
      const doublings = entry.failures - this.rule.maxFailures;
      const lockMs = Math.min(
        this.rule.baseLockMs * 2 ** Math.min(doublings, 30),
        this.rule.maxLockMs,
      );
      entry.lockedUntil = now + lockMs;
    }

    // Re-inserted so Map order tracks recency, which eviction relies on.
    this.entries.delete(key);
    this.entries.set(key, entry);
    this.evictIfFull();
  }

  reset(key: string): void {
    this.entries.delete(key);
  }

  /** The entry for *key*, dropping it first if it has gone idle. */
  private live(key: string): Entry | undefined {
    const entry = this.entries.get(key);
    if (entry && this.isIdle(entry)) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  private isIdle(entry: Entry): boolean {
    const lastActivity = Math.max(entry.lastFailureAt, entry.lockedUntil);
    return this.now() - lastActivity > this.rule.idleResetMs;
  }

  /**
   * Over the cap, idle entries go first, then the least recently failed key
   * that is not locked out. A locked key is evicted only when every entry is
   * locked, so flooding the table with throwaway addresses cannot cheaply
   * clear the lockout on a real one.
   */
  private evictIfFull(): void {
    if (this.entries.size <= this.maxEntries) return;

    for (const [key, entry] of this.entries) {
      if (this.isIdle(entry)) this.entries.delete(key);
    }

    const now = this.now();
    for (const [key, entry] of this.entries) {
      if (this.entries.size <= this.maxEntries) return;
      if (entry.lockedUntil <= now) this.entries.delete(key);
    }
    for (const key of this.entries.keys()) {
      if (this.entries.size <= this.maxEntries) return;
      this.entries.delete(key);
    }
  }
}

const MINUTE = 60_000;

/**
 * Five wrong passwords for one account, then 1, 2, 4, 8 and at most 15
 * minutes between tries — about four guesses an hour once it has ramped up.
 */
export const ACCOUNT_RULE: ThrottleRule = {
  maxFailures: 5,
  idleResetMs: 15 * MINUTE,
  baseLockMs: 1 * MINUTE,
  maxLockMs: 15 * MINUTE,
};

/**
 * Looser, because one address can be a whole office behind NAT, and with
 * Docker's port publishing every browser can arrive from the same gateway.
 */
export const ADDRESS_RULE: ThrottleRule = {
  maxFailures: 20,
  idleResetMs: 15 * MINUTE,
  baseLockMs: 1 * MINUTE,
  maxLockMs: 15 * MINUTE,
};

/**
 * The client address a request came from, as the nearest trusted hop saw it.
 *
 * Next.js fills `X-Forwarded-For` from the socket only when the request does
 * not already carry one, and a reverse proxy appends the address it saw. So
 * the entry to trust is the one written by the outermost hop under our
 * control: the last one by default, or further left when
 * `TRUSTED_PROXY_HOPS` says there are several proxies appending to it. With
 * no proxy in front, a client that sends its own header chooses this value,
 * so the per-address limit is best effort there; the per-account limit does
 * not depend on it.
 */
export function clientAddress(
  headers: Headers,
  trustedHops = Number(process.env.TRUSTED_PROXY_HOPS) || 1,
): string {
  const chain = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const hops = Math.max(1, Math.floor(trustedHops));
  return chain[Math.max(0, chain.length - hops)] ?? "unknown";
}

/** The key for an email address: case and surrounding space do not matter. */
function accountKey(email: string): string {
  return email.trim().toLowerCase();
}

export type GateResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

/** The limits both sign-in paths share. */
export class LoginGate {
  constructor(
    readonly accounts = new FailureThrottle(ACCOUNT_RULE),
    readonly addresses = new FailureThrottle(ADDRESS_RULE),
  ) {}

  /** Whether this attempt may check a password at all. */
  check(email: string, address: string): GateResult {
    const waitMs = Math.max(
      this.accounts.retryAfterMs(accountKey(email)),
      this.addresses.retryAfterMs(address),
    );
    return waitMs > 0
      ? { allowed: false, retryAfterSeconds: Math.ceil(waitMs / 1000) }
      : { allowed: true };
  }

  recordFailure(email: string, address: string): void {
    this.accounts.recordFailure(accountKey(email));
    this.addresses.recordFailure(address);
  }

  /**
   * Clears the account's count only. Clearing the address too would let
   * someone who owns one account reset their spraying budget by signing in
   * to it between guesses at others.
   */
  recordSuccess(email: string): void {
    this.accounts.reset(accountKey(email));
  }
}

/**
 * Sign-ups per client address. Every attempt counts, successful or not: the
 * form is public, each attempt costs a bcrypt hash, and a flood of them is
 * either account spam or a slow way to probe addresses. Ten an hour is far
 * above what one person or office needs.
 */
export const SIGNUP_RULE: ThrottleRule = {
  maxFailures: 10,
  idleResetMs: 60 * MINUTE,
  baseLockMs: 10 * MINUTE,
  maxLockMs: 60 * MINUTE,
};

declare global {
  // eslint-disable-next-line no-var
  var _loginGate: LoginGate | undefined;
  // eslint-disable-next-line no-var
  var _signupThrottle: FailureThrottle | undefined;
}

/**
 * The process's one gate. Kept on globalThis, like the pg pool in
 * lib/database.ts, so both sign-in routes and dev-mode reloads share it.
 */
export function loginGate(): LoginGate {
  return (globalThis._loginGate ??= new LoginGate());
}

/** The process's sign-up counts per client address, kept like the gate. */
export function signupThrottle(): FailureThrottle {
  return (globalThis._signupThrottle ??= new FailureThrottle(SIGNUP_RULE));
}
