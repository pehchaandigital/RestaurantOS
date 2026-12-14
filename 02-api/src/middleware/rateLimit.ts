import type { RequestHandler } from 'express';
import rateLimitPkg, { type Options as RateLimitOptions } from 'express-rate-limit';
import { env } from '../config/env.js';

const createRateLimit = (
  typeof rateLimitPkg === 'function'
    ? rateLimitPkg
    : (rateLimitPkg as unknown as { default: (opts?: Partial<RateLimitOptions>) => RequestHandler })
        .default
) as (opts?: Partial<RateLimitOptions>) => RequestHandler;

const skipInTest = () => env.nodeEnv === 'test';

export const authRateLimiter = createRateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many authentication attempts. Please try again later.',
    },
  },
});

export const publicOrderRateLimiter = createRateLimit({
  windowMs: 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests. Please wait a moment before submitting again.',
    },
  },
});

export const apiRateLimiter = createRateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Rate limit exceeded. Please slow down.',
    },
  },
});
