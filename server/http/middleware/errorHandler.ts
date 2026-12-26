import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { ApiErrorEnvelope } from '../../../shared/schemas.js';
import { DomainError } from '../../domain/errors.js';

export function sendApiError(
  res: Response,
  statusCode: number,
  envelope: ApiErrorEnvelope['error'],
): void {
  const body: ApiErrorEnvelope = {
    error:
      envelope.details !== undefined
        ? {
            code: envelope.code,
            message: envelope.message,
            details: envelope.details,
          }
        : {
            code: envelope.code,
            message: envelope.message,
          },
  };
  res.status(statusCode).json(body);
}

export function errorHandlerMiddleware(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof DomainError) {
    sendApiError(res, err.statusCode, {
      code: err.code,
      message: err.message,
      details: err.details,
    });
    return;
  }

  if (err instanceof ZodError) {
    const firstMessage = err.issues[0]?.message ?? 'Некорректные параметры запроса';
    sendApiError(res, 400, {
      code: 'VALIDATION_ERROR',
      message: firstMessage,
      details: err.flatten(),
    });
    return;
  }

  if (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    sendApiError(res, 400, {
      code: 'VALIDATION_ERROR',
      message: 'Некорректный формат JSON в теле запроса',
    });
    return;
  }

  // Внутренняя ошибка: логируем только на сервере, клиенту стектрейс и текст SQL не отдаём
  console.error('[server] Необработанная внутренняя ошибка:', err);
  sendApiError(res, 500, {
    code: 'INTERNAL_ERROR',
    message: 'Внутренняя ошибка сервера. Пожалуйста, повторите попытку позже.',
  });
}
