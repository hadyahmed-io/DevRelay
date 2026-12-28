import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors';
import { logger, redactObject, redactString } from '../utils/logger';

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof ZodError) {
    const fieldErrors = err.issues.map((issue) => ({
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

  // Errors raised while reading the request body or serving a file carry their own status.
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    const message =
      status === 413
        ? 'The request is too large.'
        : status === 404
          ? 'Not found.'
          : 'The request body is not valid JSON.';
    res.status(status).json({ error: { code: status === 404 ? 'NOT_FOUND' : 'INVALID_INPUT', message } });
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
