import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/errors.js';
import { parseJsonWithBigInt } from '../utils/json.js';
import { logger } from '../utils/logger.js';

export interface NightWatchRequest extends Request {
  requestId?: string;
  parsedBody?: unknown;
  startTimeMs?: number;
}

export function requestContextMiddleware(
  req: NightWatchRequest,
  res: Response,
  next: NextFunction,
): void {
  const requestId = crypto.randomUUID();
  req.requestId = requestId;
  req.startTimeMs = Date.now();

  res.on('finish', () => {
    const durationMs = req.startTimeMs ? Date.now() - req.startTimeMs : 0;
    const body = req.parsedBody as Record<string, unknown> | undefined;
    logger.info({
      event: 'http_request',
      requestId,
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      durationMs,
      sessionId: typeof body?.session_id === 'string' ? body.session_id : undefined,
      seq: typeof body?.seq === 'number' ? body.seq : undefined,
      eventType: typeof body?.type === 'string' ? body.type : undefined,
    });
  });

  next();
}

export function parseJsonBodyMiddleware(
  req: NightWatchRequest,
  _res: Response,
  next: NextFunction,
): void {
  const raw = req.body;
  let text: string;
  if (Buffer.isBuffer(raw)) {
    text = raw.toString('utf8');
  } else if (typeof raw === 'string') {
    text = raw;
  } else {
    next(new ApiError(400, 'MALFORMED_JSON'));
    return;
  }

  if (text.trim().length === 0) {
    next(new ApiError(400, 'MALFORMED_JSON'));
    return;
  }

  let parsed: unknown;
  try {
    parsed = parseJsonWithBigInt(text);
  } catch {
    next(new ApiError(400, 'MALFORMED_JSON'));
    return;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    next(new ApiError(400, 'MALFORMED_JSON'));
    return;
  }

  req.parsedBody = parsed;
  next();
}
