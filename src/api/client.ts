import type {
  AddCommentRequest,
  ApiErrorEnvelope,
  OrderActionRequest,
  OrderDetailDto,
  OrderDetailResponse,
  OrdersListQuery,
  OrdersListResponse,
  PatchOrderItemRequest,
  ResetAllResponse,
} from '../../shared/schemas';
import type { ApiErrorCode } from '../../shared/statuses';

export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code: ApiErrorCode;
  public readonly details?: unknown;

  constructor(statusCode: number, code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: 'same-origin',
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiClientError(
      0,
      'INTERNAL_ERROR',
      'Не удалось связаться с сервером. Проверьте подключение к сети.',
    );
  }

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');

  if (!response.ok) {
    if (isJson) {
      const errBody = (await response.json()) as Partial<ApiErrorEnvelope>;
      if (errBody.error && errBody.error.code && errBody.error.message) {
        throw new ApiClientError(
          response.status,
          errBody.error.code,
          errBody.error.message,
          errBody.error.details,
        );
      }
    }
    throw new ApiClientError(
      response.status,
      'INTERNAL_ERROR',
      `Ошибка запроса к серверу (HTTP ${response.status})`,
    );
  }

  return (await response.json()) as T;
}

export const apiClient = {
  async listOrders(filters?: OrdersListQuery): Promise<OrdersListResponse> {
    const params = new URLSearchParams();
    if (filters?.processingStatus) {
      params.set('processingStatus', filters.processingStatus);
    }
    if (filters?.paymentStatus) {
      params.set('paymentStatus', filters.paymentStatus);
    }
    if (filters?.search && filters.search.trim().length > 0) {
      params.set('search', filters.search.trim());
    }
    const qs = params.toString();
    const url = qs ? `/api/v1/orders?${qs}` : '/api/v1/orders';
    return requestJson<OrdersListResponse>(url);
  },

  async getOrder(orderNumber: string): Promise<OrderDetailDto> {
    const data = await requestJson<OrderDetailResponse>(
      `/api/v1/orders/${encodeURIComponent(orderNumber)}`,
    );
    return data.order;
  },

  async executeAction(orderNumber: string, payload: OrderActionRequest): Promise<OrderDetailDto> {
    const data = await requestJson<OrderDetailResponse>(
      `/api/v1/orders/${encodeURIComponent(orderNumber)}/actions`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return data.order;
  },

  async patchItem(
    orderNumber: string,
    lineNumber: number,
    payload: PatchOrderItemRequest,
  ): Promise<OrderDetailDto> {
    const data = await requestJson<OrderDetailResponse>(
      `/api/v1/orders/${encodeURIComponent(orderNumber)}/items/${lineNumber}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
    return data.order;
  },

  async addComment(orderNumber: string, payload: AddCommentRequest): Promise<OrderDetailDto> {
    const data = await requestJson<OrderDetailResponse>(
      `/api/v1/orders/${encodeURIComponent(orderNumber)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return data.order;
  },

  async resetOrder(orderNumber: string): Promise<OrderDetailDto> {
    const data = await requestJson<OrderDetailResponse>(
      `/api/v1/orders/${encodeURIComponent(orderNumber)}/reset`,
      {
        method: 'POST',
      },
    );
    return data.order;
  },

  async resetAllOrders(): Promise<ResetAllResponse> {
    return requestJson<ResetAllResponse>('/api/v1/orders/reset-all', {
      method: 'POST',
    });
  },
};
