import crypto from 'node:crypto';

/**
 * Hashes a password with a random 16-byte salt using scrypt.
 * Format: "<saltHex>:<hashHex>"
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Verifies a plaintext password against a stored "<saltHex>:<hashHex>" hash using timingSafeEqual.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

/**
 * Hashes a session token with SHA-256 so raw tokens are never stored in memory maps.
 */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Hashes an IP address using HMAC-SHA256 with the server secret so raw IPs are never stored or leaked.
 */
export function hashIp(ip: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(ip).digest('hex');
}

/**
 * Sanitizes and validates a player display name (2..24 chars, no HTML/control characters).
 */
export function sanitizePlayerName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // Strip control chars and angle brackets, collapse whitespace
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 2 || cleaned.length > 24) return null;
  return cleaned;
}

interface RateLimitEntry {
  failures: number;
  blockedUntil: number;
  lastAttempt: number;
}

/**
 * In-memory per-key rate limiter for room password attempts (5 failures => 5 min lockout).
 */
export class PasswordRateLimiter {
  private readonly entries = new Map<string, RateLimitEntry>();
  private readonly maxFailures: number;
  private readonly blockDurationMs: number;
  private readonly windowMs: number;

  constructor(maxFailures = 5, blockDurationMs = 5 * 60 * 1000, windowMs = 10 * 60 * 1000) {
    this.maxFailures = maxFailures;
    this.blockDurationMs = blockDurationMs;
    this.windowMs = windowMs;
  }

  check(key: string, now = Date.now()): { allowed: boolean; retryAfterSeconds?: number } {
    const entry = this.entries.get(key);
    if (!entry) return { allowed: true };

    if (entry.blockedUntil > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((entry.blockedUntil - now) / 1000),
      };
    }

    if (now - entry.lastAttempt > this.windowMs) {
      this.entries.delete(key);
    }

    return { allowed: true };
  }

  recordFailure(key: string, now = Date.now()): { blocked: boolean; retryAfterSeconds?: number } {
    const existing = this.entries.get(key);
    const failures = existing && now - existing.lastAttempt <= this.windowMs ? existing.failures + 1 : 1;

    if (failures >= this.maxFailures) {
      const blockedUntil = now + this.blockDurationMs;
      this.entries.set(key, { failures, blockedUntil, lastAttempt: now });
      return { blocked: true, retryAfterSeconds: Math.ceil(this.blockDurationMs / 1000) };
    }

    this.entries.set(key, { failures, blockedUntil: 0, lastAttempt: now });
    return { blocked: false };
  }

  reset(key: string): void {
    this.entries.delete(key);
  }

  cleanup(now = Date.now()): void {
    for (const [key, entry] of this.entries.entries()) {
      if (entry.blockedUntil <= now && now - entry.lastAttempt > this.windowMs) {
        this.entries.delete(key);
      }
    }
  }
}
