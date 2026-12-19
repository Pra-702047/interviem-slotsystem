import type { Request, Response, NextFunction } from "express";
import { TooManyRequestsError } from "../lib/errors.js";

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  maxAttempts: number;
}

export function createLoginRateLimiter(options: RateLimiterOptions) {
  const buckets = new Map<string, Bucket>();

  function getKeys(req: Request): string[] {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const rawEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    return rawEmail ? [`${ip}:${rawEmail}`] : [`ip:${ip}`];
  }

  function middleware(req: Request, res: Response, next: NextFunction): void {
    const now = Date.now();
    const keys = getKeys(req);

    for (const key of keys) {
      const existing = buckets.get(key);
      if (existing && existing.resetAt > now) {
        if (existing.count >= options.maxAttempts) {
          const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
          res.setHeader("Retry-After", String(retryAfterSeconds));
          next(
            new TooManyRequestsError(
              `Too many login attempts. Try again in ${retryAfterSeconds} seconds.`,
              "LOGIN_RATE_LIMITED",
              { retryAfterSeconds }
            )
          );
          return;
        }
        existing.count += 1;
      } else {
        buckets.set(key, {
          count: 1,
          resetAt: now + options.windowMs,
        });
      }
    }

    next();
  }

  return {
    middleware,
    resetAll: () => buckets.clear(),
    resetFor: (ip: string, email?: string) => {
      if (email) {
        buckets.delete(`${ip}:${email.trim().toLowerCase()}`);
      }
      buckets.delete(`ip:${ip}`);
    },
  };
}
