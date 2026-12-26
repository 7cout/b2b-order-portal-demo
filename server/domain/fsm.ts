import { formatKopecks } from '../../shared/money.js';
import {
  DELIVERY_ISSUE_LABELS,
  isTerminalProcessingStatus,
  type ActorType,
  type DeliveryIssueType,
  type OrderAction,
  type PaymentStatus,
  type ProcessingStatus,
} from '../../shared/statuses.js';
import { InvalidTransitionError, NotFoundError, ValidationError } from './errors.js';
import {
  calculateOrderTotals,
  type DomainInvoice,
  type DomainOrderItem,
} from './order.js';

export interface DomainEventDraft {
  actorType: ActorType;
  eventType: string;
  title: string;
  description: string | null;
}

export interface OrderFsmState {
  orderNumber: string;
  processingStatus: ProcessingStatus;
  paymentStatus: PaymentStatus;
  paidKopecks: number;
  items: readonly DomainOrderItem[];
  invoice: Pick<DomainInvoice, 'invoiceNumber' | 'amountKopecks'> | null;
  hasCancelRequest?: boolean;
}

const EXCLUDE_ALLOWED_PROCESSING: ReadonlySet<ProcessingStatus> = new Set([
  'partial_quote',
  'quote_ready',
  'clarification_needed',
]);

const RESTORE_ALLOWED_PROCESSING: ReadonlySet<ProcessingStatus> = new Set([
  'partial_quote',
  'quote_ready',
  'clarification_needed',
  'matching',
]);

const ITEM_EDIT_ALLOWED_PAYMENT: ReadonlySet<PaymentStatus> = new Set([
  'not_invoiced',
  'unpaid',
]);

const DIRECT_CANCEL_ALLOWED_PROCESSING: ReadonlySet<ProcessingStatus> = new Set([
  'received',
  'matching',
  'clarification_needed',
  'partial_quote',
  'quote_ready',
  'confirmed',
]);

const DIRECT_CANCEL_ALLOWED_PAYMENT: ReadonlySet<PaymentStatus> = new Set([
  'not_invoiced',
  'unpaid',
]);

/**
 * Детерминированный 4-веточный пересчёт статуса подбора по активным позициям (ADR-009):
 * 1) Есть хотя бы одна активная unavailable → clarification_needed
 * 2) Все активные позиции matched → quote_ready
 * 3) Одновременно есть matched и pending → partial_quote
 * 4) Все активные позиции pending (0 matched) → matching
 */
export function recalculateMatchingStatus(items: readonly DomainOrderItem[]): ProcessingStatus {
  const activeItems = items.filter((item) => item.status !== 'excluded');
  if (activeItems.length === 0) {
    throw new InvalidTransitionError(
      'В заявке должна оставаться хотя бы одна активная позиция. Для отказа от заказа используйте отмену заявки.',
    );
  }

  const hasUnavailable = activeItems.some((item) => item.status === 'unavailable');
  if (hasUnavailable) {
    return 'clarification_needed';
  }

  const allMatched = activeItems.every((item) => item.status === 'matched');
  if (allMatched) {
    return 'quote_ready';
  }

  const hasMatched = activeItems.some((item) => item.status === 'matched');
  const hasPending = activeItems.some((item) => item.status === 'pending');
  if (hasMatched && hasPending) {
    return 'partial_quote';
  }

  return 'matching';
}

export function canEditOrderItems(
  processingStatus: ProcessingStatus,
  paymentStatus: PaymentStatus,
): boolean {
  return (
    RESTORE_ALLOWED_PROCESSING.has(processingStatus) &&
    ITEM_EDIT_ALLOWED_PAYMENT.has(paymentStatus)
  );
}

export function canExcludeOrderItem(
  state: Pick<OrderFsmState, 'processingStatus' | 'paymentStatus' | 'items'>,
  item: DomainOrderItem,
): boolean {
  if (item.status === 'excluded') {
    return false;
  }
  if (
    !EXCLUDE_ALLOWED_PROCESSING.has(state.processingStatus) ||
    !ITEM_EDIT_ALLOWED_PAYMENT.has(state.paymentStatus)
  ) {
    return false;
  }
  const activeCount = state.items.filter((i) => i.status !== 'excluded').length;
  return activeCount > 1;
}

export function canRestoreOrderItem(
  state: Pick<OrderFsmState, 'processingStatus' | 'paymentStatus'>,
  item: DomainOrderItem,
): boolean {
  if (item.status !== 'excluded' || item.previousStatus === null) {
    return false;
  }
  return (
    RESTORE_ALLOWED_PROCESSING.has(state.processingStatus) &&
    ITEM_EDIT_ALLOWED_PAYMENT.has(state.paymentStatus)
  );
}

export function canAddComment(processingStatus: ProcessingStatus): boolean {
  return !isTerminalProcessingStatus(processingStatus);
}

/**
 * Вычисляет список допустимых процессных действий покупателя для текущего состояния заявки.
 */
export function getAllowedActions(state: OrderFsmState): OrderAction[] {
  const { processingStatus, paymentStatus, items, invoice, paidKopecks } = state;

  if (isTerminalProcessingStatus(processingStatus)) {
    return [];
  }

  const totals = calculateOrderTotals({
    items,
    paidKopecks,
    processingStatus,
    paymentStatus,
    invoice,
  });

  const actions: OrderAction[] = [];

  if (processingStatus === 'clarification_needed') {
    actions.push('answer_clarification');
  }

  if (
    (processingStatus === 'quote_ready' && totals.processedCount >= 1) ||
    (processingStatus === 'partial_quote' && totals.processedCount >= 1)
  ) {
    actions.push('confirm_order');
  }

  if (
    (paymentStatus === 'unpaid' || paymentStatus === 'partially_paid') &&
    invoice !== null &&
    !totals.invoiceIsStale
  ) {
    actions.push('report_payment');
  }

  if (processingStatus === 'in_delivery' || processingStatus === 'delivery_issue') {
    actions.push('confirm_delivery');
  }

  if (processingStatus === 'in_delivery') {
    actions.push('report_delivery_issue');
  }

  if (
    DIRECT_CANCEL_ALLOWED_PROCESSING.has(processingStatus) &&
    DIRECT_CANCEL_ALLOWED_PAYMENT.has(paymentStatus)
  ) {
    actions.push('cancel_order');
  } else if (
    !state.hasCancelRequest &&
    (paymentStatus === 'payment_reported' ||
      (processingStatus === 'confirmed' &&
        (paymentStatus === 'partially_paid' || paymentStatus === 'paid')) ||
      processingStatus === 'in_delivery' ||
      processingStatus === 'delivery_issue')
  ) {
    actions.push('request_cancel');
  }

  return actions;
}

export interface ItemPatchResult {
  processingStatus: ProcessingStatus;
  updatedItem: DomainOrderItem;
  items: DomainOrderItem[];
  event: DomainEventDraft;
}

/**
 * Чистое выполнение exclude / restore позиции с проверкой всех бизнес-инвариантов.
 */
export function applyItemOperation(
  state: OrderFsmState,
  lineNumber: number,
  operation: 'exclude' | 'restore',
): ItemPatchResult {
  const targetIndex = state.items.findIndex((item) => item.lineNumber === lineNumber);
  if (targetIndex === -1) {
    throw new NotFoundError(`Позиция №${lineNumber} не найдена в заявке №${state.orderNumber}`);
  }

  const target = state.items[targetIndex];

  if (!ITEM_EDIT_ALLOWED_PAYMENT.has(state.paymentStatus)) {
    throw new InvalidTransitionError(
      'Изменение состава позиций запрещено после уведомления об оплате или зачисления средств.',
    );
  }

  if (operation === 'exclude') {
    if (!EXCLUDE_ALLOWED_PROCESSING.has(state.processingStatus)) {
      throw new InvalidTransitionError(
        'Исключение позиций доступно только на этапе предложения или уточнения до согласования заявки.',
      );
    }
    if (target.status === 'excluded') {
      throw new InvalidTransitionError(`Позиция №${lineNumber} уже исключена из заявки.`);
    }

    const activeCount = state.items.filter((item) => item.status !== 'excluded').length;
    if (activeCount <= 1) {
      throw new InvalidTransitionError(
        'Нельзя исключить единственную оставшуюся активную позицию. Используйте отмену всей заявки.',
      );
    }

    const updatedItem: DomainOrderItem = {
      ...target,
      previousStatus: target.status,
      status: 'excluded',
    };
    const nextItems = state.items.map((item, idx) => (idx === targetIndex ? updatedItem : item));
    const nextStatus = recalculateMatchingStatus(nextItems);

    return {
      processingStatus: nextStatus,
      updatedItem,
      items: nextItems,
      event: {
        actorType: 'client',
        eventType: 'item_excluded',
        title: `Исключена позиция №${target.lineNumber} «${target.clientName}»`,
        description:
          nextStatus !== state.processingStatus
            ? `Покупатель исключил строку (${target.quantity} ${target.unit}). Статус заявки пересчитан автоматически.`
            : `Покупатель исключил строку (${target.quantity} ${target.unit}) из расчёта.`,
      },
    };
  }

  // operation === 'restore'
  if (!RESTORE_ALLOWED_PROCESSING.has(state.processingStatus)) {
    throw new InvalidTransitionError(
      'Возврат исключённых позиций недоступен после согласования или закрытия заявки.',
    );
  }
  if (target.status !== 'excluded' || target.previousStatus === null) {
    throw new InvalidTransitionError(`Позиция №${lineNumber} не находится в списке исключённых.`);
  }

  const updatedItem: DomainOrderItem = {
    ...target,
    status: target.previousStatus,
    previousStatus: null,
  };
  const nextItems = state.items.map((item, idx) => (idx === targetIndex ? updatedItem : item));
  const nextStatus = recalculateMatchingStatus(nextItems);

  return {
    processingStatus: nextStatus,
    updatedItem,
    items: nextItems,
    event: {
      actorType: 'client',
      eventType: 'item_restored',
      title: `Возвращена позиция №${target.lineNumber} «${target.clientName}»`,
      description: `Позиция (${target.quantity} ${target.unit}) возвращена в заявку со статусом до исключения.`,
    },
  };
}

export interface ExecuteActionInput {
  action: OrderAction;
  comment?: string;
  paymentRef?: string;
  issueType?: DeliveryIssueType;
}

export interface ExecuteActionResult {
  processingStatus: ProcessingStatus;
  paymentStatus: PaymentStatus;
  items: DomainOrderItem[];
  autoExcludedLineNumbers: number[];
  event: DomainEventDraft;
}

/**
 * Чистое выполнение процессного действия FSM (POST /api/v1/orders/:number/actions).
 */
export function applyOrderAction(
  state: OrderFsmState,
  input: ExecuteActionInput,
): ExecuteActionResult {
  const { processingStatus, paymentStatus, items, invoice, paidKopecks } = state;

  if (isTerminalProcessingStatus(processingStatus)) {
    throw new InvalidTransitionError(
      'Заявка находится в завершённом состоянии — изменения больше недоступны.',
    );
  }

  const totals = calculateOrderTotals({
    items,
    paidKopecks,
    processingStatus,
    paymentStatus,
    invoice,
  });

  const comment = input.comment?.trim() || undefined;
  const paymentRef = input.paymentRef?.trim() || undefined;

  switch (input.action) {
    case 'answer_clarification': {
      if (processingStatus !== 'clarification_needed') {
        throw new InvalidTransitionError(
          'Ответ на уточнение доступен только когда заявка ожидает ответа покупателя.',
        );
      }
      if (!comment) {
        throw new ValidationError('Текст ответа менеджеру не может быть пустым.');
      }

      return {
        processingStatus: 'matching',
        paymentStatus,
        items: [...items],
        autoExcludedLineNumbers: [],
        event: {
          actorType: 'client',
          eventType: 'clarification_answered',
          title: 'Покупатель ответил на уточнение менеджера',
          description: comment,
        },
      };
    }

    case 'confirm_order': {
      if (processingStatus !== 'quote_ready' && processingStatus !== 'partial_quote') {
        throw new InvalidTransitionError(
          'Согласование доступно только для готового или частично сформированного предложения.',
        );
      }
      if (totals.processedCount < 1) {
        throw new InvalidTransitionError(
          'Невозможно согласовать заявку без хотя бы одной подобранной позиции.',
        );
      }

      const autoExcludedLineNumbers: number[] = [];
      const nextItems = items.map((item) => {
        if (item.status === 'pending' || item.status === 'unavailable') {
          autoExcludedLineNumbers.push(item.lineNumber);
          return {
            ...item,
            previousStatus: item.status,
            status: 'excluded' as const,
          };
        }
        return item;
      });

      const confirmedAmountText = formatKopecks(totals.totalKopecks, { asciiSpaces: true });

      if (autoExcludedLineNumbers.length > 0) {
        const excludedList = autoExcludedLineNumbers.map((n) => `№${n}`).join(', ');
        return {
          processingStatus: 'confirmed',
          paymentStatus,
          items: nextItems,
          autoExcludedLineNumbers,
          event: {
            actorType: 'client',
            eventType: 'order_confirmed_partial',
            title: `Согласовано предложение по ${totals.processedCount} поз. на сумму ${confirmedAmountText}`,
            description: `Необработанные позиции (${excludedList}) автоматически исключены из заказа по выбору покупателя. Состав заказа зафиксирован.`,
          },
        };
      }

      return {
        processingStatus: 'confirmed',
        paymentStatus,
        items: nextItems,
        autoExcludedLineNumbers: [],
        event: {
          actorType: 'client',
          eventType: 'order_confirmed',
          title: `Предложение согласовано покупателем (${totals.processedCount} поз. на ${confirmedAmountText})`,
          description: comment ?? 'Состав и стоимость заказа подтверждены покупателем.',
        },
      };
    }

    case 'report_payment': {
      if (paymentStatus !== 'unpaid' && paymentStatus !== 'partially_paid') {
        throw new InvalidTransitionError(
          'Уведомление об оплате доступно только для счетов, ожидающих оплаты или доплаты.',
        );
      }
      if (invoice === null) {
        throw new InvalidTransitionError(
          'По заявке ещё не выставлен счёт — сообщить об оплате нельзя.',
        );
      }
      if (totals.invoiceIsStale) {
        throw new InvalidTransitionError(
          'Сумма заказа изменилась после выставления счёта. Дождитесь перевыставления обновлённого счёта менеджером или верните прежний состав позиций.',
        );
      }

      const isTopUp = paymentStatus === 'partially_paid';
      const detailsParts: string[] = [];
      if (paymentRef) {
        detailsParts.push(`Платёжный документ: ${paymentRef}`);
      }
      if (comment) {
        detailsParts.push(comment);
      }

      return {
        processingStatus,
        paymentStatus: 'payment_reported',
        items: [...items],
        autoExcludedLineNumbers: [],
        event: {
          actorType: 'client',
          eventType: 'payment_reported',
          title: isTopUp
            ? `Покупатель сообщил о доплате по счёту ${invoice.invoiceNumber}`
            : `Покупатель сообщил об оплате счёта ${invoice.invoiceNumber}`,
          description:
            detailsParts.length > 0
              ? detailsParts.join(' · ')
              : 'Уведомление передано в бухгалтерию поставщика для сверки банковской выписки.',
        },
      };
    }

    case 'cancel_order': {
      if (
        !DIRECT_CANCEL_ALLOWED_PROCESSING.has(processingStatus) ||
        !DIRECT_CANCEL_ALLOWED_PAYMENT.has(paymentStatus)
      ) {
        throw new InvalidTransitionError(
          'Прямая отмена недоступна после уведомления об оплате, зачисления средств или передачи заказа в отгрузку. Отправьте запрос на отмену менеджеру.',
        );
      }

      const invoiceVoidSuffix =
        invoice !== null
          ? ` Выставленный счёт ${invoice.invoiceNumber} аннулирован и не подлежит оплате.`
          : '';

      return {
        processingStatus: 'cancelled',
        paymentStatus: 'not_invoiced',
        items: [...items],
        autoExcludedLineNumbers: [],
        event: {
          actorType: 'client',
          eventType: 'order_cancelled',
          title: 'Заявка отменена покупателем',
          description: comment
            ? `Причина отмены: ${comment}.${invoiceVoidSuffix}`
            : `Отменена покупателем до оплаты и отгрузки.${invoiceVoidSuffix}`,
        },
      };
    }

    case 'request_cancel': {
      if (state.hasCancelRequest) {
        throw new InvalidTransitionError(
          'Запрос на отмену этой заявки уже отправлен менеджеру. Дополнительные детали можно указать в комментарии ниже.',
        );
      }

      const canRequestCancel =
        paymentStatus === 'payment_reported' ||
        (processingStatus === 'confirmed' &&
          (paymentStatus === 'partially_paid' || paymentStatus === 'paid')) ||
        processingStatus === 'in_delivery' ||
        processingStatus === 'delivery_issue';

      if (!canRequestCancel) {
        throw new InvalidTransitionError(
          'Запрос отмены через менеджера используется после уведомления об оплате, при зачисленной оплате или на этапе отгрузки.',
        );
      }

      return {
        processingStatus,
        paymentStatus,
        items: [...items],
        autoExcludedLineNumbers: [],
        event: {
          actorType: 'client',
          eventType: 'cancel_requested',
          title: 'Запрос отмены менеджеру',
          description:
            comment ??
            'Покупатель запросил остановку исполнения заказа и сверку взаиморасчётов через менеджера.',
        },
      };
    }

    case 'confirm_delivery': {
      if (processingStatus !== 'in_delivery' && processingStatus !== 'delivery_issue') {
        throw new InvalidTransitionError(
          'Подтвердить получение можно только для заказа в отгрузке или на урегулировании приёмки.',
        );
      }

      const fromIssue = processingStatus === 'delivery_issue';
      const baseDescription =
        comment ??
        (fromIssue
          ? 'Покупатель подтвердил устранение расхождений и полную приёмку поставки.'
          : 'Товар принят на объекте покупателя в полном объёме без замечаний.');
      const cancelNote = state.hasCancelRequest
        ? ' Ранее отправленный запрос на отмену аннулирован в связи с подтверждением получения.'
        : '';

      return {
        processingStatus: 'completed',
        paymentStatus,
        items: [...items],
        autoExcludedLineNumbers: [],
        event: {
          actorType: 'client',
          eventType: 'delivery_confirmed',
          title: fromIssue
            ? 'Проблема урегулирована, получение подтверждено'
            : 'Получение товара подтверждено покупателем',
          description: `${baseDescription}${cancelNote}`,
        },
      };
    }

    case 'report_delivery_issue': {
      if (processingStatus !== 'in_delivery') {
        throw new InvalidTransitionError(
          'Сообщить о расхождении при приёмке можно только для заказа в статусе «В отгрузке».',
        );
      }
      if (!input.issueType || !comment) {
        throw new ValidationError('Укажите тип расхождения и описание проблемы при приёмке.');
      }

      const issueLabel = DELIVERY_ISSUE_LABELS[input.issueType];

      return {
        processingStatus: 'delivery_issue',
        paymentStatus,
        items: [...items],
        autoExcludedLineNumbers: [],
        event: {
          actorType: 'client',
          eventType: 'delivery_issue_reported',
          title: `Проблема при приёмке: ${issueLabel}`,
          description: comment,
        },
      };
    }
  }
}

export function buildClientCommentEvent(
  processingStatus: ProcessingStatus,
  text: string,
): DomainEventDraft {
  if (!canAddComment(processingStatus)) {
    throw new InvalidTransitionError(
      'Добавление комментариев к завершённой или отменённой заявке недоступно.',
    );
  }
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > 1000) {
    throw new ValidationError('Комментарий должен содержать от 1 до 1000 символов.');
  }

  return {
    actorType: 'client',
    eventType: 'client_comment',
    title: 'Комментарий покупателя',
    description: trimmed,
  };
}
