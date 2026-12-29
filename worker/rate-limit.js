// Slows down a single account that floods the site. The counts live in memory, so
// each server instance has its own; the host should also limit requests per address.

const WINDOW_MS = 60_000;
const MAX_KEYS = 10_000;

let windowStart = 0;
let counts = new Map();

/** Counts one request for `key` and returns whether it exceeds `limit` in this minute. */
export function isRateLimited(key, limit) {
  const now = Date.now();
  if (now - windowStart >= WINDOW_MS || now < windowStart || counts.size >= MAX_KEYS) {
    windowStart = now;
    counts = new Map();
  }
  const count = (counts.get(key) ?? 0) + 1;
  counts.set(key, count);
  return count > limit;
}

export function resetRateLimits() {
  counts = new Map();
}
