import express, { Router } from 'express';
import { createDecideController, type DecideHandler } from '../controllers/decide.controller.js';
import { parseJsonBodyMiddleware } from '../middleware/request.middleware.js';

export function createDecideRouter(handler: DecideHandler): Router {
  const router = Router();
  router.post(
    '/decide',
    express.raw({ type: () => true, limit: '2mb' }),
    parseJsonBodyMiddleware,
    createDecideController(handler),
  );
  return router;
}
