import type {
  OrderItemStatus,
  PaymentStatus,
  PreviousOrderItemStatus,
  ProcessingStatus,
} from '../../shared/statuses.js';

export interface DomainOrderItem {
  id: string;
  lineNumber: number;
  clientName: string;
  supplierName: string | null;
  supplierSku: string | null;
  quantity: number;
  unit: string;
  unitPriceKopecks: number | null;
  lineTotalKopecks: number | null;
  shippingEta: string | null;
  status: OrderItemStatus;
  previousStatus: PreviousOrderItemStatus | null;
  itemNote: string | null;
}

export interface DomainInvoice {
  id: string;
  invoiceNumber: string;
  filename: string;
  assetKey: string;
  amountKopecks: number;
  includedItemsCount: number;
  isTraining: boolean;
  note: string | null;
  issuedAt: string;
}

export interface OrderComputedTotals {
  totalKopecks: number;
  remainingKopecks: number;
  totalCount: number;
  activeCount: number;
  processedCount: number;
  pendingCount: number;
  unavailableCount: number;
  excludedCount: number;
  matchedQuantityTotal: number;
  pendingQuantityTotal: number;
  isPreliminaryTotal: boolean;
  shippingSummary: string;
  invoiceIsStale: boolean;
}

/**
 * Извлекает интервал рабочих дней из строки вида "2-3 рабочих дня после оплаты"
 * или "5–7 рабочих дней после оплаты".
 */
function parseEtaDaysRange(eta: string): { min: number; max: number } | null {
  const rangeMatch = eta.match(/(\d+)\s*[-–]\s*(\d+)/);
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[2]);
    if (Number.isInteger(min) && Number.isInteger(max) && min <= max) {
      return { min, max };
    }
  }
  const singleMatch = eta.match(/(\d+)/);
  if (singleMatch) {
    const val = Number(singleMatch[1]);
    if (Number.isInteger(val)) {
      return { min: val, max: val };
    }
  }
  return null;
}

export function buildShippingSummary(
  items: readonly DomainOrderItem[],
  processingStatus: ProcessingStatus,
): string {
  if (processingStatus === 'cancelled') {
    return 'Заявка отменена';
  }
  if (processingStatus === 'completed') {
    return 'Выполнена (товар получен)';
  }
  if (processingStatus === 'closed_with_issue') {
    return 'Закрыта с расхождением (акт ТОРГ-2)';
  }

  const activeItems = items.filter((item) => item.status !== 'excluded');
  if (activeItems.length === 0) {
    return 'Нет активных позиций';
  }

  let minDays: number | null = null;
  let maxDays: number | null = null;
  let unestimatedCount = 0;
  const distinctEtas = new Set<string>();

  for (const item of activeItems) {
    if (item.status === 'matched' && item.shippingEta) {
      distinctEtas.add(item.shippingEta);
      const range = parseEtaDaysRange(item.shippingEta);
      if (range) {
        minDays = minDays === null ? range.min : Math.min(minDays, range.min);
        maxDays = maxDays === null ? range.max : Math.max(maxDays, range.max);
      }
    } else {
      unestimatedCount += 1;
    }
  }

  if (minDays === null || maxDays === null) {
    if (distinctEtas.size === 1) {
      const onlyEta = Array.from(distinctEtas)[0];
      return unestimatedCount > 0
        ? `${onlyEta} (${formatUnestimatedSuffix(unestimatedCount)})`
        : onlyEta;
    }
    return `Срок уточняется (в подборе: ${unestimatedCount} поз.)`;
  }

  const daysPart =
    minDays === maxDays
      ? `${minDays} раб. дн. после оплаты`
      : `${minDays}–${maxDays} раб. дн. после оплаты`;

  if (unestimatedCount === 0) {
    return daysPart;
  }

  return `${daysPart} (${formatUnestimatedSuffix(unestimatedCount)})`;
}

function formatUnestimatedSuffix(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return `по ${count} позиции срок уточняется`;
  }
  return `по ${count} позициям срок уточняется`;
}

/**
 * Чистый расчёт итоговых сумм в копейках, счётчиков позиций, сводки сроков
 * и актуальности выставленного счёта (invoiceIsStale).
 */
export function calculateOrderTotals(params: {
  items: readonly DomainOrderItem[];
  paidKopecks: number;
  processingStatus: ProcessingStatus;
  paymentStatus: PaymentStatus;
  invoice: Pick<DomainInvoice, 'amountKopecks'> | null;
}): OrderComputedTotals {
  const { items, paidKopecks, processingStatus, invoice } = params;

  if (!Number.isSafeInteger(paidKopecks) || paidKopecks < 0) {
    throw new RangeError(`Некорректное значение paidKopecks: ${String(paidKopecks)}`);
  }

  let totalKopecks = 0;
  let activeCount = 0;
  let processedCount = 0;
  let pendingCount = 0;
  let unavailableCount = 0;
  let excludedCount = 0;
  let matchedQuantityTotal = 0;
  let pendingQuantityTotal = 0;

  for (const item of items) {
    if (item.status === 'excluded') {
      excludedCount += 1;
      continue;
    }

    activeCount += 1;

    if (item.status === 'matched') {
      if (
        item.unitPriceKopecks === null ||
        item.lineTotalKopecks === null ||
        !Number.isSafeInteger(item.unitPriceKopecks) ||
        !Number.isSafeInteger(item.lineTotalKopecks)
      ) {
        throw new Error(`Нарушен ценовой инвариант matched-позиции №${item.lineNumber}`);
      }

      const expectedLineTotal = item.quantity * item.unitPriceKopecks;
      if (item.lineTotalKopecks !== expectedLineTotal) {
        throw new Error(
          `Расхождение суммы строки №${item.lineNumber}: ${item.lineTotalKopecks} !== ${expectedLineTotal}`,
        );
      }

      processedCount += 1;
      matchedQuantityTotal += item.quantity;
      totalKopecks += item.lineTotalKopecks;
    } else if (item.status === 'pending') {
      pendingCount += 1;
      pendingQuantityTotal += item.quantity;
    } else if (item.status === 'unavailable') {
      unavailableCount += 1;
      pendingQuantityTotal += item.quantity;
    }
  }

  if (!Number.isSafeInteger(totalKopecks)) {
    throw new RangeError('Переполнение safe integer при суммировании позиций заявки');
  }

  const remainingKopecks = Math.max(0, totalKopecks - paidKopecks);
  const isPreliminaryTotal =
    processingStatus !== 'cancelled' &&
    processingStatus !== 'confirmed' &&
    processingStatus !== 'in_delivery' &&
    processingStatus !== 'delivery_issue' &&
    processingStatus !== 'completed' &&
    processingStatus !== 'closed_with_issue' &&
    (pendingCount > 0 || unavailableCount > 0 || processedCount === 0);

  const invoiceIsStale = invoice !== null ? invoice.amountKopecks !== totalKopecks : false;
  const shippingSummary = buildShippingSummary(items, processingStatus);

  return {
    totalKopecks,
    remainingKopecks,
    totalCount: items.length,
    activeCount,
    processedCount,
    pendingCount,
    unavailableCount,
    excludedCount,
    matchedQuantityTotal,
    pendingQuantityTotal,
    isPreliminaryTotal,
    shippingSummary,
    invoiceIsStale,
  };
}
