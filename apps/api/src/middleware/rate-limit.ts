import { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';

interface RateBucket {
  timestamps: number[];
}

export function createRateLimiter(options: { windowMs: number; maxRequests: number }) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (process.env.NODE_ENV === 'test' && req.headers['x-enforce-rate-limit'] !== 'true') {
      next();
      return;
    }

    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { timestamps: [] };
      buckets.set(key, bucket);
    }

    bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

    if (bucket.timestamps.length >= options.maxRequests) {
      next(
        new AppError(
          429,
          'RATE_LIMITED',
          'Too many requests. Please wait before trying again.'
        )
      );
      return;
    }

    bucket.timestamps.push(now);
    next();
  };
}
