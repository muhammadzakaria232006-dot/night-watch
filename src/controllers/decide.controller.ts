import type { NextFunction, Response } from 'express';
import type { NightWatchRequest } from '../middleware/request.middleware.js';
import type { DecideResult } from '../types/decisions.js';
import type { NightWatchEvent } from '../types/events.js';
import { stringifyJsonWithBigInt } from '../utils/json.js';
import { validateEventPayload } from '../validators/event.validator.js';

export interface DecideHandler {
  handleEvent(event: NightWatchEvent, rawPayload: unknown): Promise<DecideResult>;
}

export function createDecideController(handler: DecideHandler) {
  return async (req: NightWatchRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      const event = validateEventPayload(req.parsedBody);
      const result = await handler.handleEvent(event, req.parsedBody);
      res
        .status(result.statusCode)
        .type('application/json')
        .send(stringifyJsonWithBigInt(result.body));
    } catch (err) {
      next(err);
    }
  };
}
