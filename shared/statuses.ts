export const PROCESSING_STATUSES = [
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

export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'not_invoiced',
  'unpaid',
  'payment_reported',
  'partially_paid',
  'paid',
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ORDER_ITEM_STATUSES = [
  'pending',
  'matched',
  'unavailable',
  'excluded',
] as const;

export type OrderItemStatus = (typeof ORDER_ITEM_STATUSES)[number];
export type PreviousOrderItemStatus = Exclude<OrderItemStatus, 'excluded'>;

export const ORDER_ACTIONS = [
  'confirm_order',
  'answer_clarification',
  'report_payment',
  'cancel_order',
  'request_cancel',
  'confirm_delivery',
  'report_delivery_issue',
] as const;

export type OrderAction = (typeof ORDER_ACTIONS)[number];

export const DELIVERY_ISSUE_TYPES = [
  'shortage',
  'damage',
  'mismatch',
] as const;

export type DeliveryIssueType = (typeof DELIVERY_ISSUE_TYPES)[number];

export const ACTOR_TYPES = ['system', 'manager', 'client'] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

export const API_ERROR_CODES = [
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'VERSION_CONFLICT',
  'INVALID_TRANSITION',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export type BadgeTone = 'slate' | 'amber' | 'sky' | 'emerald' | 'rose';

export interface StatusMeta {
  label: string;
  shortLabel: string;
  tone: BadgeTone;
  description: string;
  isTerminal?: boolean;
}

export const PROCESSING_STATUS_META: Record<ProcessingStatus, StatusMeta> = {
  received: {
    label: 'Принята в работу',
    shortLabel: 'Принята',
    tone: 'slate',
    description: 'Заявка зарегистрирована в учётной системе и ожидает начала подбора позиций менеджером.',
  },
  matching: {
    label: 'Идёт подбор',
    shortLabel: 'Идёт подбор',
    tone: 'sky',
    description: 'Менеджер подбирает номенклатуру поставщиков, проверяет остатки, цены и сроки отгрузки.',
  },
  clarification_needed: {
    label: 'Требуется уточнение',
    shortLabel: 'Нужно уточнение',
    tone: 'amber',
    description: 'Менеджер задал вопрос по замене или отсутствующей позиции. Ответьте менеджеру или исключите строку.',
  },
  partial_quote: {
    label: 'Частично подобрана',
    shortLabel: 'Частично подобрана',
    tone: 'amber',
    description: 'Часть позиций уже оценена, оставшиеся находятся в дополнительном подборе — итоговая сумма может измениться.',
  },
  quote_ready: {
    label: 'Предложение готово',
    shortLabel: 'Предложение готово',
    tone: 'amber',
    description: 'Все активные позиции подобраны и оценены. Проверьте аналоги и согласуйте заявку.',
  },
  confirmed: {
    label: 'Согласована',
    shortLabel: 'Согласована',
    tone: 'sky',
    description: 'Состав и цены зафиксированы покупателем. Заказ ожидает оплаты или передачи в отгрузку.',
  },
  in_delivery: {
    label: 'В отгрузке',
    shortLabel: 'В отгрузке',
    tone: 'sky',
    description: 'Товар скомплектован и направлен на объект согласно срокам отгрузки по позициям.',
  },
  delivery_issue: {
    label: 'Проблема при приёмке',
    shortLabel: 'Проблема при приёмке',
    tone: 'rose',
    description: 'Зафиксировано обращение по расхождению при приёмке. Менеджер урегулирует вопрос с поставкой.',
  },
  completed: {
    label: 'Выполнена',
    shortLabel: 'Выполнена',
    tone: 'emerald',
    description: 'Поставка полностью принята покупателем, обязательства по заявке выполнены.',
    isTerminal: true,
  },
  closed_with_issue: {
    label: 'Закрыта с расхождением',
    shortLabel: 'Закрыта с расхожд.',
    tone: 'slate',
    description: 'Заявка закрыта в ERP по акту расхождений (ТОРГ-2). Корректировочный УПД и взаиморасчёты проводятся через бухгалтерию.',
    isTerminal: true,
  },
  cancelled: {
    label: 'Отменена',
    shortLabel: 'Отменена',
    tone: 'rose',
    description: 'Заявка отменена до отгрузки и переведена в архив.',
    isTerminal: true,
  },
};

export const PAYMENT_STATUS_META: Record<PaymentStatus, StatusMeta> = {
  not_invoiced: {
    label: 'Счёт не выставлен',
    shortLabel: 'Счёт не выставлен',
    tone: 'slate',
    description: 'Счёт будет сформирован после подбора позиций.',
  },
  unpaid: {
    label: 'Ожидает оплаты',
    shortLabel: 'Ожидает оплаты',
    tone: 'amber',
    description: 'Счёт выставлен и ожидает оплаты покупателем.',
  },
  payment_reported: {
    label: 'Оплата проверяется',
    shortLabel: 'Оплата проверяется',
    tone: 'sky',
    description: 'Покупатель сообщил об оплате, бухгалтерия поставщика сверяет банковскую выписку.',
  },
  partially_paid: {
    label: 'Частично оплачено',
    shortLabel: 'Частично оплачено',
    tone: 'amber',
    description: 'По счёту зачислена часть суммы, ожидается доплата остатка.',
  },
  paid: {
    label: 'Оплачено',
    shortLabel: 'Оплачено',
    tone: 'emerald',
    description: 'Средства по счёту зачислены полностью.',
  },
};

export const ITEM_STATUS_META: Record<OrderItemStatus, StatusMeta> = {
  matched: {
    label: 'Подобрана',
    shortLabel: 'Подобрана',
    tone: 'emerald',
    description: 'Подобран товар поставщика, известны цена и срок отгрузки.',
  },
  pending: {
    label: 'В подборе',
    shortLabel: 'В подборе',
    tone: 'amber',
    description: 'Менеджер подбирает предложение поставщика и уточняет цену.',
  },
  unavailable: {
    label: 'Нет у поставщиков',
    shortLabel: 'Нет в наличии',
    tone: 'rose',
    description: 'Позиция отсутствует у поставщиков, требуется согласование замены или исключение.',
  },
  excluded: {
    label: 'Исключена покупателем',
    shortLabel: 'Исключена',
    tone: 'slate',
    description: 'Строка исключена из заказа покупателем и не входит в итоговую сумму.',
  },
};

export const DELIVERY_ISSUE_LABELS: Record<DeliveryIssueType, string> = {
  shortage: 'Недопоставка по количеству',
  damage: 'Повреждение / заводской брак',
  mismatch: 'Пересорт / несоответствие позиции',
};

export const ACTOR_LABELS: Record<ActorType, string> = {
  system: 'Система',
  manager: 'Менеджер поставщика',
  client: 'Покупатель',
};

export function isTerminalProcessingStatus(status: ProcessingStatus): boolean {
  return Boolean(PROCESSING_STATUS_META[status].isTerminal);
}

export type StepState = 'completed' | 'current' | 'upcoming';

export interface StepperItem {
  index: number;
  key: string;
  label: string;
  sublabel?: string;
  state: StepState;
  tone: BadgeTone;
}

const BASE_STEPS = [
  { index: 1, key: 'received', label: 'Получена' },
  { index: 2, key: 'matching', label: 'Подбор' },
  { index: 3, key: 'quote', label: 'Предложение' },
  { index: 4, key: 'confirmed', label: 'Согласование' },
  { index: 5, key: 'delivery', label: 'Отгрузка' },
  { index: 6, key: 'done', label: 'Выполнена' },
] as const;

/**
 * Строго линейный 6-шаговый степпер (ADR-012):
 * Получена → Подбор → Предложение → Согласование → Отгрузка → Выполнена.
 * Ветвления меняют семантический цвет и подпись активного шага без 2D-развилок.
 */
export function buildOrderStepper(status: ProcessingStatus): {
  steps: StepperItem[];
  currentStepIndex: number;
  totalSteps: number;
} {
  let activeIndex = 1;
  let activeTone: BadgeTone = 'sky';
  let activeLabelOverride: string | undefined;
  let activeSublabel: string | undefined;
  let allDone = false;

  switch (status) {
    case 'received':
      activeIndex = 1;
      activeTone = 'slate';
      activeSublabel = 'Ожидает подбора';
      break;
    case 'matching':
      activeIndex = 2;
      activeTone = 'sky';
      activeSublabel = 'Идёт подбор';
      break;
    case 'clarification_needed':
      activeIndex = 2;
      activeTone = 'amber';
      activeSublabel = 'Нужно уточнение';
      break;
    case 'partial_quote':
      activeIndex = 3;
      activeTone = 'amber';
      activeSublabel = 'Частично подобрана';
      break;
    case 'quote_ready':
      activeIndex = 3;
      activeTone = 'amber';
      activeSublabel = 'Ждёт согласования';
      break;
    case 'confirmed':
      activeIndex = 4;
      activeTone = 'sky';
      activeSublabel = 'Согласована';
      break;
    case 'in_delivery':
      activeIndex = 5;
      activeTone = 'sky';
      activeSublabel = 'В пути на объект';
      break;
    case 'delivery_issue':
      activeIndex = 5;
      activeTone = 'rose';
      activeSublabel = 'Проблема при приёмке';
      break;
    case 'completed':
      activeIndex = 6;
      activeTone = 'emerald';
      activeSublabel = 'Заказ принят';
      allDone = true;
      break;
    case 'closed_with_issue':
      activeIndex = 6;
      activeTone = 'slate';
      activeLabelOverride = 'Закрыта (ТОРГ-2)';
      activeSublabel = 'С расхождением';
      allDone = true;
      break;
    case 'cancelled':
      activeIndex = 6;
      activeTone = 'rose';
      activeLabelOverride = 'Отменена';
      activeSublabel = 'Заявка закрыта';
      break;
  }

  const steps: StepperItem[] = BASE_STEPS.map((step) => {
    if (status === 'cancelled') {
      if (step.index === 1) {
        return {
          index: step.index,
          key: step.key,
          label: step.label,
          state: 'completed',
          tone: 'slate',
        };
      }
      if (step.index === 6) {
        return {
          index: step.index,
          key: step.key,
          label: activeLabelOverride ?? step.label,
          sublabel: activeSublabel,
          state: 'current',
          tone: 'rose',
        };
      }
      return {
        index: step.index,
        key: step.key,
        label: step.label,
        state: 'upcoming',
        tone: 'slate',
      };
    }

    if (allDone) {
      const isFinal = step.index === 6;
      return {
        index: step.index,
        key: step.key,
        label: isFinal && activeLabelOverride ? activeLabelOverride : step.label,
        sublabel: isFinal ? activeSublabel : undefined,
        state: status === 'closed_with_issue' && isFinal ? 'current' : 'completed',
        tone: isFinal ? activeTone : 'emerald',
      };
    }

    if (step.index < activeIndex) {
      return {
        index: step.index,
        key: step.key,
        label: step.label,
        state: 'completed',
        tone: 'emerald',
      };
    }

    if (step.index === activeIndex) {
      return {
        index: step.index,
        key: step.key,
        label: activeLabelOverride ?? step.label,
        sublabel: activeSublabel,
        state: 'current',
        tone: activeTone,
      };
    }

    return {
      index: step.index,
      key: step.key,
      label: step.label,
      state: 'upcoming',
      tone: 'slate',
    };
  });

  return {
    steps,
    currentStepIndex: activeIndex,
    totalSteps: BASE_STEPS.length,
  };
}
