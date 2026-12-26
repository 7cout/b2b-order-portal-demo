import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatKopecks, parseSafeKopecks } from '../shared/money.js';
import { buildOrderStepper } from '../shared/statuses.js';
import { InvalidTransitionError } from '../server/domain/errors.js';
import {
  applyItemOperation,
  applyOrderAction,
  buildClientCommentEvent,
  getAllowedActions,
  recalculateMatchingStatus,
  type OrderFsmState,
} from '../server/domain/fsm.js';
import {
  calculateOrderTotals,
  type DomainOrderItem,
} from '../server/domain/order.js';

interface RawMaterialOrder {
  number: string;
  paymentStatus: 'unpaid';
  processedCount: number;
  totalCount: number;
  currency: 'RUB';
  totalKopecks: number;
  items: Array<{
    id: number;
    clientName: string;
    supplierName: string | null;
    supplierSku: string | null;
    quantity: number;
    unit: string;
    unitPriceKopecks: number | null;
    lineTotalKopecks: number | null;
    shippingEta: string | null;
    status: 'matched' | 'pending';
  }>;
}

const rawOrderPath = path.resolve(process.cwd(), 'materials/order.json');
const rawOrder = JSON.parse(fs.readFileSync(rawOrderPath, 'utf8')) as RawMaterialOrder;

function buildReference853933Items(): DomainOrderItem[] {
  return rawOrder.items.map((item) => ({
    id: `00000000-0000-4000-8000-${String(item.id).padStart(12, '0')}`,
    lineNumber: item.id,
    clientName: item.clientName,
    supplierName: item.supplierName,
    supplierSku: item.supplierSku,
    quantity: item.quantity,
    unit: item.unit,
    unitPriceKopecks: item.unitPriceKopecks,
    lineTotalKopecks: item.lineTotalKopecks,
    shippingEta: item.shippingEta,
    status: item.status,
    previousStatus: null,
    itemNote: null,
  }));
}

function buildReference853933State(): OrderFsmState {
  return {
    orderNumber: '853933',
    processingStatus: 'partial_quote',
    paymentStatus: 'unpaid',
    paidKopecks: 0,
    items: buildReference853933Items(),
    invoice: {
      invoiceNumber: 'DEMO-853933',
      amountKopecks: 13178600,
    },
  };
}

describe('Денежная точность и эталонная заявка № 853933 (ADR-007, ADR-009)', () => {
  it('точно вычисляет сумму 13 178 600 коп. (131 786,00 ₽), 9/10 позиций, 102+4 шт. и сводку сроков 2–7 раб. дн.', () => {
    const state = buildReference853933State();
    const totals = calculateOrderTotals({
      items: state.items,
      paidKopecks: state.paidKopecks,
      processingStatus: state.processingStatus,
      paymentStatus: state.paymentStatus,
      invoice: state.invoice,
    });

    expect(totals.totalKopecks).toBe(13178600);
    expect(totals.totalKopecks).toBe(rawOrder.totalKopecks);
    expect(totals.processedCount).toBe(9);
    expect(totals.pendingCount).toBe(1);
    expect(totals.totalCount).toBe(10);
    expect(totals.activeCount).toBe(10);
    expect(totals.excludedCount).toBe(0);
    expect(totals.matchedQuantityTotal).toBe(102);
    expect(totals.pendingQuantityTotal).toBe(4);
    expect(totals.isPreliminaryTotal).toBe(true);
    expect(totals.invoiceIsStale).toBe(false);
    expect(totals.shippingSummary).toBe(
      '2–7 раб. дн. после оплаты (по 1 позиции срок уточняется)',
    );

    expect(formatKopecks(totals.totalKopecks)).toBe('131\u00A0786,00\u00A0₽');
    expect(formatKopecks(totals.totalKopecks, { asciiSpaces: true })).toBe('131 786,00 ₽');
    expect(formatKopecks(203800)).toBe('2\u00A0038,00\u00A0₽');
    expect(formatKopecks(0)).toBe('0,00\u00A0₽');
  });

  it('parseSafeKopecks безопасно парсит строки BIGINT из pg и отклоняет дробные/переполненные числа', () => {
    expect(parseSafeKopecks('13178600')).toBe(13178600);
    expect(parseSafeKopecks(1630400)).toBe(1630400);
    expect(() => parseSafeKopecks('131786.50')).toThrow();
    expect(() => parseSafeKopecks('99999999999999999999')).toThrow();
    expect(() => parseSafeKopecks(12.34)).toThrow();
  });
});

describe('4-веточный пересчёт статуса при exclude / restore и запрет последней позиции (UC-03, ADR-009)', () => {
  it('ветка 1 и 2: наличие unavailable удерживает clarification_needed, исключение unavailable переводит в quote_ready', () => {
    const items: DomainOrderItem[] = [
      ...buildReference853933Items().slice(0, 2),
      {
        id: '00000000-0000-4000-8000-000000000099',
        lineNumber: 3,
        clientName: 'Ревизия чугунная DN110',
        supplierName: null,
        supplierSku: null,
        quantity: 2,
        unit: 'шт.',
        unitPriceKopecks: null,
        lineTotalKopecks: null,
        shippingEta: null,
        status: 'unavailable',
        previousStatus: null,
        itemNote: 'Снята с производства',
      },
    ];

    expect(recalculateMatchingStatus(items)).toBe('clarification_needed');

    const excludedRes = applyItemOperation(
      {
        orderNumber: '853940',
        processingStatus: 'clarification_needed',
        paymentStatus: 'not_invoiced',
        paidKopecks: 0,
        items,
        invoice: null,
      },
      3,
      'exclude',
    );

    expect(excludedRes.processingStatus).toBe('quote_ready');
    expect(excludedRes.updatedItem.status).toBe('excluded');
    expect(excludedRes.updatedItem.previousStatus).toBe('unavailable');

    const restoredRes = applyItemOperation(
      {
        orderNumber: '853940',
        processingStatus: excludedRes.processingStatus,
        paymentStatus: 'not_invoiced',
        paidKopecks: 0,
        items: excludedRes.items,
        invoice: null,
      },
      3,
      'restore',
    );
    expect(restoredRes.processingStatus).toBe('clarification_needed');
    expect(restoredRes.updatedItem.status).toBe('unavailable');
    expect(restoredRes.updatedItem.previousStatus).toBeNull();
  });

  it('ветки 2 и 3: исключение pending №10 переводит 853933 в quote_ready (счёт не устаревает), возврат — обратно в partial_quote', () => {
    const state = buildReference853933State();
    const afterExclude = applyItemOperation(state, 10, 'exclude');

    expect(afterExclude.processingStatus).toBe('quote_ready');
    expect(afterExclude.updatedItem.status).toBe('excluded');
    expect(afterExclude.updatedItem.previousStatus).toBe('pending');

    const totals = calculateOrderTotals({
      items: afterExclude.items,
      paidKopecks: 0,
      processingStatus: afterExclude.processingStatus,
      paymentStatus: 'unpaid',
      invoice: state.invoice,
    });
    expect(totals.totalKopecks).toBe(13178600);
    expect(totals.invoiceIsStale).toBe(false);
    expect(totals.shippingSummary).toBe('2–7 раб. дн. после оплаты');

    const afterRestore = applyItemOperation(
      { ...state, processingStatus: afterExclude.processingStatus, items: afterExclude.items },
      10,
      'restore',
    );
    expect(afterRestore.processingStatus).toBe('partial_quote');
    expect(afterRestore.updatedItem.status).toBe('pending');
    expect(afterRestore.updatedItem.previousStatus).toBeNull();
  });

  it('ветка 4: исключение единственной matched-позиции при оставшейся pending переводит заказ в matching и позволяет restore', () => {
    const twoItems = [
      buildReference853933Items()[0], // matched
      buildReference853933Items()[9], // pending (line 10)
    ];

    const state: OrderFsmState = {
      orderNumber: '853933',
      processingStatus: 'partial_quote',
      paymentStatus: 'unpaid',
      paidKopecks: 0,
      items: twoItems,
      invoice: { invoiceNumber: 'DEMO-853933', amountKopecks: 13178600 },
    };

    const res = applyItemOperation(state, 1, 'exclude');
    expect(res.processingStatus).toBe('matching');

    // Попытка исключить последнюю оставшуюся позицию №10 блокируется (422)
    expect(() =>
      applyItemOperation(
        { ...state, processingStatus: 'partial_quote', items: res.items },
        10,
        'exclude',
      ),
    ).toThrow(InvalidTransitionError);

    // Но возврат ранее исключённой позиции №1 из статуса matching разрешён
    const restored = applyItemOperation(
      { ...state, processingStatus: res.processingStatus, items: res.items },
      1,
      'restore',
    );
    expect(restored.processingStatus).toBe('partial_quote');
  });
});

describe('Частичное согласование по Варианту Б, контроль isStale счёта, отмена и цикл приёмки (UC-04..UC-08)', () => {
  it('Вариант Б (UC-05): confirm_order из partial_quote атомарно исключает pending-позицию №10 и переводит заказ в confirmed', () => {
    const state = buildReference853933State();
    const res = applyOrderAction(state, { action: 'confirm_order' });

    expect(res.processingStatus).toBe('confirmed');
    expect(res.autoExcludedLineNumbers).toEqual([10]);

    const item10 = res.items.find((i) => i.lineNumber === 10);
    expect(item10?.status).toBe('excluded');
    expect(item10?.previousStatus).toBe('pending');
    expect(res.items.filter((i) => i.status === 'pending')).toHaveLength(0);
  });

  it('контроль актуальности счёта (UC-06): исключение matched-позиции делает invoiceIsStale=true и блокирует report_payment', () => {
    const state = buildReference853933State();
    const afterExcludeMatched = applyItemOperation(state, 1, 'exclude');

    const nextState: OrderFsmState = {
      ...state,
      processingStatus: afterExcludeMatched.processingStatus,
      items: afterExcludeMatched.items,
    };

    const totals = calculateOrderTotals({
      items: nextState.items,
      paidKopecks: 0,
      processingStatus: nextState.processingStatus,
      paymentStatus: nextState.paymentStatus,
      invoice: nextState.invoice,
    });

    expect(totals.totalKopecks).toBe(13178600 - 1630400);
    expect(totals.invoiceIsStale).toBe(true);
    expect(getAllowedActions(nextState)).not.toContain('report_payment');

    expect(() => applyOrderAction(nextState, { action: 'report_payment' })).toThrow(
      InvalidTransitionError,
    );
  });

  it('разделение отмены (UC-07): до оплаты доступен cancel_order, при partially_paid/paid/in_delivery — только request_cancel', () => {
    const unpaidState = buildReference853933State();
    expect(getAllowedActions(unpaidState)).toContain('cancel_order');
    expect(getAllowedActions(unpaidState)).not.toContain('request_cancel');

    const cancelled = applyOrderAction(unpaidState, {
      action: 'cancel_order',
      comment: 'Объект заморожен',
    });
    expect(cancelled.processingStatus).toBe('cancelled');
    expect(cancelled.paymentStatus).toBe('not_invoiced');

    const paymentReportedState: OrderFsmState = {
      ...unpaidState,
      processingStatus: 'confirmed',
      paymentStatus: 'payment_reported',
    };
    expect(getAllowedActions(paymentReportedState)).not.toContain('cancel_order');
    expect(getAllowedActions(paymentReportedState)).toContain('request_cancel');
    expect(() =>
      applyOrderAction(paymentReportedState, { action: 'cancel_order' }),
    ).toThrow(InvalidTransitionError);

    const partiallyPaidState: OrderFsmState = {
      ...unpaidState,
      processingStatus: 'confirmed',
      paymentStatus: 'partially_paid',
      paidKopecks: 5000000,
    };
    expect(getAllowedActions(partiallyPaidState)).not.toContain('cancel_order');
    expect(getAllowedActions(partiallyPaidState)).toContain('request_cancel');

    expect(() =>
      applyOrderAction(partiallyPaidState, { action: 'cancel_order' }),
    ).toThrow(InvalidTransitionError);

    const cancelReq = applyOrderAction(partiallyPaidState, {
      action: 'request_cancel',
      comment: 'Просим оформить возврат аванса',
    });
    expect(cancelReq.processingStatus).toBe('confirmed');
    expect(cancelReq.event.eventType).toBe('cancel_requested');
  });

  it('цикл приёмки (UC-08) и терминальность completed / closed_with_issue / cancelled', () => {
    const inDeliveryState: OrderFsmState = {
      ...buildReference853933State(),
      processingStatus: 'in_delivery',
      paymentStatus: 'paid',
      paidKopecks: 13178600,
    };

    const issueRes = applyOrderAction(inDeliveryState, {
      action: 'report_delivery_issue',
      issueType: 'damage',
      comment: 'Трещина на раструбе 2 труб DN160',
    });
    expect(issueRes.processingStatus).toBe('delivery_issue');

    const resolvedRes = applyOrderAction(
      { ...inDeliveryState, processingStatus: issueRes.processingStatus },
      { action: 'confirm_delivery' },
    );
    expect(resolvedRes.processingStatus).toBe('completed');

    const completedState: OrderFsmState = {
      ...inDeliveryState,
      processingStatus: 'completed',
    };
    expect(getAllowedActions(completedState)).toEqual([]);
    expect(() => buildClientCommentEvent('completed', 'Комментарий')).toThrow(
      InvalidTransitionError,
    );
    expect(() => buildClientCommentEvent('closed_with_issue', 'Комментарий')).toThrow(
      InvalidTransitionError,
    );
  });

  it('линейный степпер всегда возвращает ровно 6 этапов для любого из 11 статусов', () => {
    const statuses = [
      'received',
      'matching',
      'clarification_needed',
      'partial_quote',
      'quote_ready',
      'confirmed',
      'in_delivery',
      'delivery_issue',
      'completed',
      'closed_with_issue',
      'cancelled',
    ] as const;

    for (const st of statuses) {
      const stepper = buildOrderStepper(st);
      expect(stepper.steps).toHaveLength(6);
      expect(stepper.totalSteps).toBe(6);
    }
  });
});
