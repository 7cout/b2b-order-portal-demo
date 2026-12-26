import type { ApiErrorCode } from '../../shared/statuses.js';

export class DomainError extends Error {
  public readonly code: ApiErrorCode;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(code: ApiErrorCode, statusCode: number, message: string, details?: unknown) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, details?: unknown) {
    super('VALIDATION_ERROR', 400, message, details);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends DomainError {
  constructor(message = 'Запрашиваемый ресурс не найден') {
    super('NOT_FOUND', 404, message);
    this.name = 'NotFoundError';
  }
}

export class VersionConflictError extends DomainError {
  constructor(
    message = 'Заявка была обновлена в другой вкладке или параллельном запросе. Данные обновлены.',
  ) {
    super('VERSION_CONFLICT', 409, message);
    this.name = 'VersionConflictError';
  }
}

export class InvalidTransitionError extends DomainError {
  constructor(message: string, details?: unknown) {
    super('INVALID_TRANSITION', 422, message, details);
    this.name = 'InvalidTransitionError';
  }
}

export class RateLimitedError extends DomainError {
  constructor(
    message = 'Превышен лимит запросов на изменение данных. Пожалуйста, подождите минуту.',
  ) {
    super('RATE_LIMITED', 429, message);
    this.name = 'RateLimitedError';
  }
}
