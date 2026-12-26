import fs from 'node:fs';
import path from 'node:path';
import type {
  AddCommentRequest,
  OrderActionRequest,
  OrderDetailDto,
  OrdersListQuery,
  OrdersListResponse,
  OrderSummaryDto,
  PatchOrderItemRequest,
  ResetAllResponse,
} from '../../shared/schemas.js';
import { NotFoundError } from '../domain/errors.js';
import {
  applyItemOperation,
  applyOrderAction,
  buildClientCommentEvent,
  canAddComment,
  canEditOrderItems,
  canExcludeOrderItem,
  canRestoreOrderItem,
  getAllowedActions,
  type OrderFsmState,
} from '../domain/fsm.js';
import { calculateOrderTotals } from '../domain/order.js';
import { postgresOrderRepository } from '../repository/postgres.js';
import type {
  OrderRepository,
  StoredOrderAggregate,
  StoredOrderListEntry,
} from '../repository/types.js';

/**
 * Белый список PDF-ассетов счетов (ADR-011):
 * имя файла из БД никогда не склеивается с файловой системой — исключён Path Traversal.
 */
export const ALLOWED_INVOICE_ASSETS: Readonly<Record<string, string>> = Object.freeze({
  'demo-invoice-pdf': path.resolve(process.cwd(), 'materials/invoice-demo.pdf'),
});

const REFERENCE_DEMO_ORDER_NUMBER = '853933';

function toFsmState(order: StoredOrderAggregate): OrderFsmState {
  return {
    orderNumber: order.orderNumber,
    processingStatus: order.processingStatus,
    paymentStatus: order.paymentStatus,
    paidKopecks: order.paidKopecks,
    items: order.items,
    invoice: order.invoice
      ? {
          invoiceNumber: order.invoice.invoiceNumber,
          amountKopecks: order.invoice.amountKopecks,
        }
      : null,
    hasCancelRequest: order.events.some((ev) => ev.eventType === 'cancel_requested'),
  };
}

function mapAggregateToDetailDto(order: StoredOrderAggregate): OrderDetailDto {
  const fsmState = toFsmState(order);
  const totals = calculateOrderTotals({
    items: order.items,
    paidKopecks: order.paidKopecks,
    processingStatus: order.processingStatus,
    paymentStatus: order.paymentStatus,
    invoice: order.invoice,
  });

  const allowedActions = getAllowedActions(fsmState);
  const canEditItems = canEditOrderItems(order.processingStatus, order.paymentStatus);
  const canComment = canAddComment(order.processingStatus);

  const encodedNum = encodeURIComponent(order.orderNumber);

  return {
    id: order.id,
    number: order.orderNumber,
    isModified: order.sessionId !== null,
    isReferenceDemo: order.orderNumber === REFERENCE_DEMO_ORDER_NUMBER,
    scenarioTitle: order.scenarioTitle,
    supplierName: order.supplierName,
    payer: order.payer,
    processingStatus: order.processingStatus,
    paymentStatus: order.paymentStatus,
    currency: order.currency,
    totalKopecks: totals.totalKopecks,
    paidKopecks: order.paidKopecks,
    remainingKopecks: totals.remainingKopecks,
    totalCount: totals.totalCount,
    activeCount: totals.activeCount,
    processedCount: totals.processedCount,
    pendingCount: totals.pendingCount,
    unavailableCount: totals.unavailableCount,
    excludedCount: totals.excludedCount,
    matchedQuantityTotal: totals.matchedQuantityTotal,
    pendingQuantityTotal: totals.pendingQuantityTotal,
    shippingSummary: totals.shippingSummary,
    isPreliminaryTotal: totals.isPreliminaryTotal,
    processingNote: order.processingNote,
    clarificationQuestion: order.clarificationQuestion,
    resolutionNote: order.resolutionNote,
    vatNote: order.vatNote,
    version: order.version,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    invoice: order.invoice
      ? {
          id: order.invoice.id,
          number: order.invoice.invoiceNumber,
          filename: order.invoice.filename,
          downloadUrl: `/api/v1/orders/${encodedNum}/invoice`,
          inlineUrl: `/api/v1/orders/${encodedNum}/invoice?disposition=inline`,
          amountKopecks: order.invoice.amountKopecks,
          includedItemsCount: order.invoice.includedItemsCount,
          isTraining: order.invoice.isTraining,
          note: order.invoice.note,
          issuedAt: order.invoice.issuedAt,
          isStale: totals.invoiceIsStale,
        }
      : null,
    items: order.items.map((item) => ({
      id: item.id,
      lineNumber: item.lineNumber,
      clientName: item.clientName,
      supplierName: item.supplierName,
      supplierSku: item.supplierSku,
      quantity: item.quantity,
      unit: item.unit,
      unitPriceKopecks: item.unitPriceKopecks,
      lineTotalKopecks: item.lineTotalKopecks,
      shippingEta: item.shippingEta,
      status: item.status,
      previousStatus: item.previousStatus,
      itemNote: item.itemNote,
      canExclude: canExcludeOrderItem(fsmState, item),
      canRestore: canRestoreOrderItem(fsmState, item),
    })),
    events: order.events.map((ev) => ({
      id: ev.id,
      actorType: ev.actorType,
      eventType: ev.eventType,
      title: ev.title,
      description: ev.description,
      createdAt: ev.createdAt,
    })),
    allowedActions,
    canEditItems,
    canComment,
    hasCancelRequest: Boolean(fsmState.hasCancelRequest),
  };
}

function mapEntryToSummaryDto(entry: StoredOrderListEntry): OrderSummaryDto {
  const totals = calculateOrderTotals({
    items: entry.items,
    paidKopecks: entry.paidKopecks,
    processingStatus: entry.processingStatus,
    paymentStatus: entry.paymentStatus,
    invoice: entry.invoice,
  });

  return {
    id: entry.id,
    number: entry.orderNumber,
    isModified: entry.sessionId !== null,
    isReferenceDemo: entry.orderNumber === REFERENCE_DEMO_ORDER_NUMBER,
    scenarioTitle: entry.scenarioTitle,
    supplierName: entry.supplierName,
    processingStatus: entry.processingStatus,
    paymentStatus: entry.paymentStatus,
    currency: entry.currency,
    totalKopecks: totals.totalKopecks,
    paidKopecks: entry.paidKopecks,
    totalCount: totals.totalCount,
    activeCount: totals.activeCount,
    processedCount: totals.processedCount,
    pendingCount: totals.pendingCount,
    unavailableCount: totals.unavailableCount,
    excludedCount: totals.excludedCount,
    isPreliminaryTotal: totals.isPreliminaryTotal,
    hasInvoice: entry.invoice !== null,
    invoiceIsStale: totals.invoiceIsStale,
    hasCancelRequest: entry.hasCancelRequest,
    updatedAt: entry.updatedAt,
    createdAt: entry.createdAt,
  };
}

function matchesOrderSearch(entry: StoredOrderListEntry, rawSearch: string): boolean {
  const needle = rawSearch.trim().toLowerCase();
  if (!needle) {
    return true;
  }

  if (
    entry.orderNumber.toLowerCase().includes(needle) ||
    entry.scenarioTitle.toLowerCase().includes(needle)
  ) {
    return true;
  }

  return entry.items.some(
    (item) =>
      item.clientName.toLowerCase().includes(needle) ||
      (item.supplierName !== null && item.supplierName.toLowerCase().includes(needle)) ||
      (item.supplierSku !== null && item.supplierSku.toLowerCase().includes(needle)),
  );
}

export interface ResolvedInvoiceAsset {
  filePath: string;
  safeFilename: string;
}

export class OrderService {
  private readonly repo: OrderRepository;

  constructor(repo: OrderRepository = postgresOrderRepository) {
    this.repo = repo;
  }

  public async listOrders(params: {
    organizationId: string;
    sessionId: string | null;
    filters: OrdersListQuery;
  }): Promise<OrdersListResponse> {
    const { organizationId, sessionId, filters } = params;

    const [organization, allEntries] = await Promise.all([
      this.repo.getOrganization(organizationId),
      this.repo.listEffectiveOrders(organizationId, sessionId),
    ]);

    if (!organization) {
      throw new NotFoundError('Организация покупателя не найдена');
    }

    const hasModifiedOrders = allEntries.some((entry) => entry.sessionId !== null);

    const filteredEntries = allEntries.filter((entry) => {
      if (filters.processingStatus && entry.processingStatus !== filters.processingStatus) {
        return false;
      }
      if (filters.paymentStatus && entry.paymentStatus !== filters.paymentStatus) {
        return false;
      }
      if (filters.search && !matchesOrderSearch(entry, filters.search)) {
        return false;
      }
      return true;
    });

    return {
      organization,
      orders: filteredEntries.map(mapEntryToSummaryDto),
      hasModifiedOrders,
    };
  }

  public async getOrderDetail(params: {
    organizationId: string;
    orderNumber: string;
    sessionId: string | null;
  }): Promise<OrderDetailDto> {
    const aggregate = await this.repo.getEffectiveOrder(
      params.organizationId,
      params.orderNumber,
      params.sessionId,
    );
    if (!aggregate) {
      throw new NotFoundError(`Заявка № ${params.orderNumber} не найдена`);
    }
    return mapAggregateToDetailDto(aggregate);
  }

  public async executeAction(params: {
    organizationId: string;
    orderNumber: string;
    sessionId: string;
    payload: OrderActionRequest;
  }): Promise<OrderDetailDto> {
    const { organizationId, orderNumber, sessionId, payload } = params;

    const updated = await this.repo.mutateOrderWithCow({
      organizationId,
      orderNumber,
      sessionId,
      expectedVersion: payload.expectedVersion,
      planFn: (current) => {
        const result = applyOrderAction(toFsmState(current), {
          action: payload.action,
          comment: payload.comment,
          paymentRef: payload.paymentRef,
          issueType: payload.issueType,
        });

        return {
          processingStatus: result.processingStatus,
          paymentStatus: result.paymentStatus,
          updatedItems: result.items,
          event: result.event,
        };
      },
    });

    return mapAggregateToDetailDto(updated);
  }

  public async patchItem(params: {
    organizationId: string;
    orderNumber: string;
    lineNumber: number;
    sessionId: string;
    payload: PatchOrderItemRequest;
  }): Promise<OrderDetailDto> {
    const { organizationId, orderNumber, lineNumber, sessionId, payload } = params;

    const updated = await this.repo.mutateOrderWithCow({
      organizationId,
      orderNumber,
      sessionId,
      expectedVersion: payload.expectedVersion,
      planFn: (current) => {
        const result = applyItemOperation(toFsmState(current), lineNumber, payload.operation);
        return {
          processingStatus: result.processingStatus,
          paymentStatus: current.paymentStatus,
          updatedItems: result.items,
          event: result.event,
        };
      },
    });

    return mapAggregateToDetailDto(updated);
  }

  public async addComment(params: {
    organizationId: string;
    orderNumber: string;
    sessionId: string;
    payload: AddCommentRequest;
  }): Promise<OrderDetailDto> {
    const { organizationId, orderNumber, sessionId, payload } = params;

    const updated = await this.repo.mutateOrderWithCow({
      organizationId,
      orderNumber,
      sessionId,
      expectedVersion: payload.expectedVersion,
      planFn: (current) => {
        const event = buildClientCommentEvent(current.processingStatus, payload.text);
        return {
          processingStatus: current.processingStatus,
          paymentStatus: current.paymentStatus,
          updatedItems: current.items,
          event,
        };
      },
    });

    return mapAggregateToDetailDto(updated);
  }

  public async resetOrder(params: {
    organizationId: string;
    orderNumber: string;
    sessionId: string | null;
  }): Promise<OrderDetailDto> {
    const resetAggregate = await this.repo.resetSessionOrder(
      params.organizationId,
      params.orderNumber,
      params.sessionId,
    );
    if (!resetAggregate) {
      throw new NotFoundError(`Заявка № ${params.orderNumber} не найдена`);
    }
    return mapAggregateToDetailDto(resetAggregate);
  }

  public async resetAllOrders(params: {
    organizationId: string;
    sessionId: string | null;
  }): Promise<ResetAllResponse> {
    const resetCount = await this.repo.resetAllSessionOrders(
      params.organizationId,
      params.sessionId,
    );
    const entries = await this.repo.listEffectiveOrders(params.organizationId, null);
    return {
      resetCount,
      orders: entries.map(mapEntryToSummaryDto),
    };
  }

  public async resolveInvoicePdf(params: {
    organizationId: string;
    orderNumber: string;
    sessionId: string | null;
  }): Promise<ResolvedInvoiceAsset> {
    const aggregate = await this.repo.getEffectiveOrder(
      params.organizationId,
      params.orderNumber,
      params.sessionId,
    );
    if (!aggregate || !aggregate.invoice) {
      throw new NotFoundError('Счёт для указанной заявки не найден');
    }
    if (aggregate.processingStatus === 'cancelled') {
      throw new NotFoundError('Заявка отменена — счёт аннулирован и недоступен для скачивания');
    }

    const filePath = ALLOWED_INVOICE_ASSETS[aggregate.invoice.assetKey];
    if (!filePath || !fs.existsSync(filePath)) {
      throw new NotFoundError('Файл счёта недоступен');
    }

    const rawName = path.basename(aggregate.invoice.filename).replace(/[^a-zA-Z0-9._-]/g, '_');
    const safeFilename = rawName.endsWith('.pdf') ? rawName : 'invoice-demo.pdf';

    return {
      filePath,
      safeFilename,
    };
  }
}

export const orderService = new OrderService();
