import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { orderService, type OrderService } from '../service/orderService.js';
import { errorHandlerMiddleware, sendApiError } from './middleware/errorHandler.js';
import { mutationRateLimitMiddleware } from './middleware/rateLimit.js';
import { sessionContextMiddleware } from './middleware/sessionContext.js';
import { healthRouter } from './routes/health.js';
import { createOrdersRouter } from './routes/orders.js';

export interface CreateAppOptions {
  service?: OrderService;
}

export function createApp(options?: CreateAppOptions): Express {
  const app = express();

  // Доверяем первому reverse-proxy (Caddy на VPS) для корректного req.ip и HTTPS-схемы (ADR-011)
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          upgradeInsecureRequests: null,
        },
      },
    }),
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(sessionContextMiddleware);
  app.use('/api', mutationRateLimitMiddleware);

  app.use('/api/v1/health', healthRouter);
  app.use('/api/v1/orders', createOrdersRouter(options?.service ?? orderService));

  // Все неизвестные маршруты /api/* возвращают единый JSON-конверт 404 NOT_FOUND
  app.all('/api/*', (_req, res) => {
    sendApiError(res, 404, {
      code: 'NOT_FOUND',
      message: 'Запрошенный API-маршрут не найден',
    });
  });

  // Раздача собранной статики Vue 3 и SPA fallback (Single Deployment Unit)
  const distDir = path.resolve(process.cwd(), 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');

  if (fs.existsSync(indexHtmlPath)) {
    app.use(express.static(distDir));

    app.get('*', (_req, res) => {
      res.sendFile(indexHtmlPath);
    });
  }

  app.use(errorHandlerMiddleware);

  return app;
}
