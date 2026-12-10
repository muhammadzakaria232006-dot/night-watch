import express, { type Express } from 'express';
import type { DecideHandler } from './controllers/decide.controller.js';
import { errorMiddleware } from './middleware/error.middleware.js';
import { requestContextMiddleware } from './middleware/request.middleware.js';
import { createDecideRouter } from './routes/decide.routes.js';
import { createHealthRouter } from './routes/health.routes.js';

export function createApp(decideHandler: DecideHandler): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(requestContextMiddleware);
  app.use(createHealthRouter());
  app.use(createDecideRouter(decideHandler));

  app.use((_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND' });
  });

  app.use(errorMiddleware);
  return app;
}
