import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors';
import { logger, redactObject, redactString } from '../utils/logger';

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ZodError) {
    const fieldErrors = err.errors.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));

    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: fieldErrors[0]?.message || 'Request validation failed.',
        details: { issues: fieldErrors },
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: redactString(err.message),
        ...(err.details ? { details: redactObject(err.details) } : {}),
      },
    });
    return;
  }

  const rawMessage = err instanceof Error ? err.message : 'Unexpected server error';
  logger.error(`Unhandled error on ${req.method} ${req.originalUrl}: ${rawMessage}`, {
    method: req.method,
    url: req.originalUrl,
  });

  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred.',
    },
  });
}
