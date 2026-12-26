import fs from 'node:fs';
import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  addCommentRequestSchema,
  invoiceQuerySchema,
  lineNumberParamSchema,
  orderActionRequestSchema,
  ordersListQuerySchema,
  patchOrderItemRequestSchema,
} from '../../../shared/schemas.js';
import { ValidationError } from '../../domain/errors.js';
import { orderService, type OrderService } from '../../service/orderService.js';
import { prepareMutationSession } from '../middleware/sessionContext.js';

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void fn(req, res, next).catch(next);
  };
}

export function createOrdersRouter(service: OrderService = orderService): Router {
  const router = Router();

  // GET /api/v1/orders — список всех заявок организации (с подменой на CoW-копии текущей сессии)
  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const parsedQuery = ordersListQuerySchema.safeParse(req.query);
      if (!parsedQuery.success) {
        throw new ValidationError(
          parsedQuery.error.issues[0]?.message ?? 'Некорректные параметры фильтрации',
          parsedQuery.error.flatten(),
        );
      }

      const data = await service.listOrders({
        organizationId: req.sessionContext.organizationId,
        sessionId: req.sessionContext.sessionId,
        filters: parsedQuery.data,
      });

      res.status(200).json(data);
    }),
  );

  // POST /api/v1/orders/reset-all — сбросить все изменённые заявки текущей сессии
  router.post(
    '/reset-all',
    asyncHandler(async (req, res) => {
      const data = await service.resetAllOrders({
        organizationId: req.sessionContext.organizationId,
        sessionId: req.sessionContext.sessionId,
      });
      res.status(200).json(data);
    }),
  );

  // GET /api/v1/orders/:number — полная карточка заявки
  router.get(
    '/:number',
    asyncHandler(async (req, res) => {
      const order = await service.getOrderDetail({
        organizationId: req.sessionContext.organizationId,
        orderNumber: String(req.params.number),
        sessionId: req.sessionContext.sessionId,
      });

      res.status(200).json({ order });
    }),
  );

  // POST /api/v1/orders/:number/actions — выполнить процессное действие FSM
  router.post(
    '/:number/actions',
    asyncHandler(async (req, res) => {
      const parsedBody = orderActionRequestSchema.safeParse(req.body);
      if (!parsedBody.success) {
        throw new ValidationError(
          parsedBody.error.issues[0]?.message ?? 'Некорректные параметры действия',
          parsedBody.error.flatten(),
        );
      }

      const { sessionId, commitCookieIfNew } = prepareMutationSession(req, res);

      const order = await service.executeAction({
        organizationId: req.sessionContext.organizationId,
        orderNumber: String(req.params.number),
        sessionId,
        payload: parsedBody.data,
      });

      commitCookieIfNew();
      res.status(200).json({ order });
    }),
  );

  // PATCH /api/v1/orders/:number/items/:lineNumber — исключить или вернуть товарную позицию
  router.patch(
    '/:number/items/:lineNumber',
    asyncHandler(async (req, res) => {
      const parsedLine = lineNumberParamSchema.safeParse(req.params.lineNumber);
      if (!parsedLine.success) {
        throw new ValidationError(
          parsedLine.error.issues[0]?.message ?? 'Некорректный номер позиции',
          parsedLine.error.flatten(),
        );
      }

      const parsedBody = patchOrderItemRequestSchema.safeParse(req.body);
      if (!parsedBody.success) {
        throw new ValidationError(
          parsedBody.error.issues[0]?.message ?? 'Некорректные параметры операции с позицией',
          parsedBody.error.flatten(),
        );
      }

      const { sessionId, commitCookieIfNew } = prepareMutationSession(req, res);

      const order = await service.patchItem({
        organizationId: req.sessionContext.organizationId,
        orderNumber: String(req.params.number),
        lineNumber: parsedLine.data,
        sessionId,
        payload: parsedBody.data,
      });

      commitCookieIfNew();
      res.status(200).json({ order });
    }),
  );

  // POST /api/v1/orders/:number/comments — добавить комментарий менеджеру
  router.post(
    '/:number/comments',
    asyncHandler(async (req, res) => {
      const parsedBody = addCommentRequestSchema.safeParse(req.body);
      if (!parsedBody.success) {
        throw new ValidationError(
          parsedBody.error.issues[0]?.message ?? 'Некорректный текст комментария',
          parsedBody.error.flatten(),
        );
      }

      const { sessionId, commitCookieIfNew } = prepareMutationSession(req, res);

      const order = await service.addComment({
        organizationId: req.sessionContext.organizationId,
        orderNumber: String(req.params.number),
        sessionId,
        payload: parsedBody.data,
      });

      commitCookieIfNew();
      res.status(200).json({ order });
    }),
  );

  // POST /api/v1/orders/:number/reset — сбросить конкретную заявку текущей сессии к эталону
  router.post(
    '/:number/reset',
    asyncHandler(async (req, res) => {
      const order = await service.resetOrder({
        organizationId: req.sessionContext.organizationId,
        orderNumber: String(req.params.number),
        sessionId: req.sessionContext.sessionId,
      });

      res.status(200).json({ order });
    }),
  );

  // GET /api/v1/orders/:number/invoice — скачать (attachment) или открыть (inline) PDF-счёт
  router.get(
    '/:number/invoice',
    asyncHandler(async (req, res, next) => {
      const parsedQuery = invoiceQuerySchema.safeParse(req.query);
      if (!parsedQuery.success) {
        throw new ValidationError(
          parsedQuery.error.issues[0]?.message ?? 'Некорректный параметр disposition',
          parsedQuery.error.flatten(),
        );
      }

      const { filePath, safeFilename } = await service.resolveInvoicePdf({
        organizationId: req.sessionContext.organizationId,
        orderNumber: String(req.params.number),
        sessionId: req.sessionContext.sessionId,
      });

      const dispositionType = parsedQuery.data.disposition;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader(
        'Content-Disposition',
        `${dispositionType}; filename="${safeFilename}"`,
      );

      const stream = fs.createReadStream(filePath);
      stream.on('error', next);
      stream.pipe(res);
    }),
  );

  return router;
}

export const ordersRouter = createOrdersRouter();
