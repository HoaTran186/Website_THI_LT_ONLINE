import crypto from 'crypto';

// Extract real client IP cleanly behind Render / Cloudflare proxies
export function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return (req.ip || req.socket?.remoteAddress || 'unknown').trim();
}

// Constant-time string comparison to prevent timing attacks on Admin credentials
export function timingSafeCompare(input, expected) {
  const a = Buffer.from(String(input || ''), 'utf8');
  const b = Buffer.from(String(expected || ''), 'utf8');
  if (a.length !== b.length) {
    // Still perform a dummy comparison to keep timing uniform
    crypto.timingSafeEqual(b, b);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

// HTTP Security Headers (Helmet-equivalent, zero external dependency)
// Keeps camera=(self) allowed so PC Webcam and Phone QR camera work seamlessly
export function securityHeadersMiddleware(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');

  // Enable HSTS when served over HTTPS (e.g. Render / Cloudflare)
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
}

// Memory-bounded sliding-window rate limiter (anti-flood / anti-scrape / L7 DoS defense)
const MAX_TRACKED_KEYS = 10000;

export function createRateLimiter({ windowMs = 60_000, max = 120, message = 'Quá nhiều yêu cầu, vui lòng thử lại sau!', skip = null }) {
  const hits = new Map(); // ip -> { count, resetAt }

  // Periodic garbage collection so attackers cannot exhaust RAM with spoofed/rotating IPs
  const gcTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits.entries()) {
      if (v.resetAt <= now) hits.delete(k);
    }
  }, Math.min(windowMs, 60_000));
  if (gcTimer.unref) gcTimer.unref();

  return function rateLimitMiddleware(req, res, next) {
    if (typeof skip === 'function' && skip(req)) {
      return next();
    }
    const ip = getClientIp(req);
    const now = Date.now();
    let entry = hits.get(ip);

    if (!entry || entry.resetAt <= now) {
      // Bound map size to protect RAM under distributed bot attacks
      if (hits.size >= MAX_TRACKED_KEYS) {
        const firstKey = hits.keys().next().value;
        if (firstKey) hits.delete(firstKey);
      }
      entry = { count: 1, resetAt: now + windowMs };
      hits.set(ip, entry);
    } else {
      entry.count += 1;
    }

    const remaining = Math.max(0, max - entry.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (entry.count > max) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        error: `${message} (Thử lại sau ${retrySec} giây)`
      });
    }

    next();
  };
}

// Dedicated Admin Login Brute-Force Guard (only penalizes FAILED login attempts)
export function createLoginBruteForceGuard({ maxFailures = 5, windowMs = 15 * 60 * 1000 } = {}) {
  const failures = new Map(); // ip -> { count, resetAt }

  const gcTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of failures.entries()) {
      if (v.resetAt <= now) failures.delete(k);
    }
  }, 5 * 60 * 1000);
  if (gcTimer.unref) gcTimer.unref();

  return {
    isBlocked(req) {
      const ip = getClientIp(req);
      const entry = failures.get(ip);
      if (!entry) return { blocked: false };
      if (entry.resetAt <= Date.now()) {
        failures.delete(ip);
        return { blocked: false };
      }
      if (entry.count >= maxFailures) {
        const retryMin = Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 60000));
        return { blocked: true, retryMin };
      }
      return { blocked: false };
    },
    recordFailure(req) {
      const ip = getClientIp(req);
      const now = Date.now();
      const entry = failures.get(ip);
      if (!entry || entry.resetAt <= now) {
        if (failures.size >= MAX_TRACKED_KEYS) {
          const firstKey = failures.keys().next().value;
          if (firstKey) failures.delete(firstKey);
        }
        failures.set(ip, { count: 1, resetAt: now + windowMs });
      } else {
        entry.count += 1;
      }
    },
    clear(req) {
      failures.delete(getClientIp(req));
    }
  };
}
