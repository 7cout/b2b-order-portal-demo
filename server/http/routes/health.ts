import { Router } from 'express';
import { checkDbConnection } from '../../db/pool.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res, next) => {
  void checkDbConnection()
    .then((dbConnected) => {
      if (dbConnected) {
        res.status(200).json({
          status: 'ok',
          db: 'connected',
        });
      } else {
        res.status(503).json({
          status: 'degraded',
          db: 'disconnected',
        });
      }
    })
    .catch(next);
});
