import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/errors.js';
import { stringifyJsonWithBigInt } from '../utils/json.js';
import { logger } from '../utils/logger.js';
import type { NightWatchRequest } from './request.middleware.js';

export function errorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const nwReq = req as NightWatchRequest;

  if (err instanceof ApiError) {
    res
      .status(err.statusCode)
      .type('application/json')
      .send(stringifyJsonWithBigInt({ error: err.errorCode }));
    return;
  }

  if (err instanceof SyntaxError || (typeof err === 'object' && err !== null && 'type' in err && (err as { type?: unknown }).type === 'entity.parse.failed')) {
    res
      .status(400)
      .type('application/json')
      .send(JSON.stringify({ error: 'MALFORMED_JSON' }));
    return;
  }

  logger.error({
    event: 'unhandled_error',
    requestId: nwReq.requestId,
    error: err instanceof Error ? err.message : String(err),
  });

  if (!res.headersSent) {
    res
      .status(500)
      .type('application/json')
      .send(JSON.stringify({ error: 'INTERNAL_ERROR' }));
  }
}
