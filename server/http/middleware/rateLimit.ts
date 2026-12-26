import type { NextFunction, Request, Response } from 'express';
import { RateLimitedError } from '../../domain/errors.js';

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();

function getRateLimitMax(): number {
  const raw = Number(process.env.RATE_LIMIT_MAX ?? 30);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 30;
}

function getRateLimitWindowMs(): number {
  const raw = Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60_000);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 60_000;
}

function pruneExpiredBuckets(now: number): void {
  if (buckets.size < 500) {
    return;
  }
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
}

export function resetRateLimiter(): void {
  buckets.clear();
}

/**
 * In-memory rate-limiter по IP для мутирующих запросов (POST, PATCH) без setInterval (ADR-011).
 */
export function mutationRateLimitMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (req.method !== 'POST' && req.method !== 'PATCH') {
    next();
    return;
  }

  const now = Date.now();
  pruneExpiredBuckets(now);

  const windowMs = getRateLimitWindowMs();
  const maxRequests = getRateLimitMax();
  const clientKey = req.ip || req.socket.remoteAddress || 'unknown';

  const existing = buckets.get(clientKey);
  if (!existing || existing.resetAt <= now) {
    buckets.set(clientKey, {
      count: 1,
      resetAt: now + windowMs,
    });
    next();
    return;
  }

  if (existing.count >= maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    next(new RateLimitedError());
    return;
  }

  existing.count += 1;
  next();
}
