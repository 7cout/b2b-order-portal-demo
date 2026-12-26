<script setup lang="ts">
import { computed } from 'vue';
import { formatKopecks } from '../../shared/money';
import type { OrderDetailDto } from '../../shared/schemas';
import type { OrderAction } from '../../shared/statuses';

const props = defineProps<{
  order: OrderDetailDto;
  isMutating: boolean;
}>();

const emit = defineEmits<{
  triggerAction: [action: OrderAction];
}>();

function hasAction(action: OrderAction): boolean {
  return props.order.allowedActions.includes(action);
}

const unestimatedActiveItems = computed(() =>
  props.order.items.filter((i) => i.status === 'pending' || i.status === 'unavailable'),
);

const hasPendingCancelRequest = computed(
  () =>
    props.order.processingStatus !== 'cancelled' &&
    props.order.processingStatus !== 'completed' &&
    props.order.processingStatus !== 'closed_with_issue' &&
    props.order.events.some((ev) => ev.eventType === 'cancel_requested'),
);

const bannerStyle = computed(() => {
  switch (props.order.processingStatus) {
    case 'clarification_needed':
      return 'border-amber-300 bg-amber-50/70';
    case 'partial_quote':
    case 'quote_ready':
      return 'border-blue-200 bg-blue-50/40';
    case 'delivery_issue':
      return 'border-rose-200 bg-rose-50/50';
    case 'completed':
      return 'border-emerald-200 bg-emerald-50/40';
    case 'cancelled':
      return 'border-rose-200 bg-slate-50';
    default:
      return 'border-slate-200 bg-white';
  }
});

const statusHeadline = computed(() => {
  const o = props.order;
  switch (o.processingStatus) {
    case 'received':
      return 'Заявка принята и ожидает начала подбора';
    case 'matching':
      return 'Менеджер подбирает товары поставщиков и уточняет цены';
    case 'clarification_needed':
      return 'Требуется ваше решение по проблемной позиции';
    case 'partial_quote':
      return `Подобраны ${o.processedCount} из ${o.activeCount} активных позиций — требуется ваше решение или ожидание полного подбора`;
    case 'quote_ready':
      return 'Предложение полностью сформировано и готово к согласованию';
    case 'confirmed':
      return o.paymentStatus === 'paid'
        ? 'Заявка согласована и оплачена — готовится к отгрузке'
        : o.paymentStatus === 'partially_paid'
          ? 'Заявка согласована, зачислена частичная оплата — ожидается доплата остатка'
          : o.paymentStatus === 'payment_reported'
            ? 'Заявка согласована — бухгалтерия проверяет поступление оплаты'
            : 'Заявка согласована — состав заказа зафиксирован';
    case 'in_delivery':
      return 'Заказ отгружен и следует на объект — подтвердите приёмку после выгрузки';
    case 'delivery_issue':
      return 'Зафиксировано расхождение при приёмке — менеджер урегулирует поставку';
    case 'completed':
      return 'Заявка успешно выполнена — товар принят покупателем';
    case 'closed_with_issue':
      return 'Заявка закрыта с расхождением по акту ТОРГ-2 (в контуре ERP и бухгалтерии)';
    case 'cancelled':
    default:
      return 'Заявка отменена и находится в архиве';
  }
});

const statusGuidance = computed(() => {
  const o = props.order;
  const sumText = formatKopecks(o.totalKopecks);

  switch (o.processingStatus) {
    case 'received':
      return 'Действий от вас сейчас не требуется. Как только инженер отдела комплектации сформирует предложение, здесь появятся подобранные аналоги и счёт.';
    case 'matching':
      return `В работе ${o.activeCount} поз. Счёт будет сформирован после расчёта цен и сроков поставки. При необходимости вы можете отправить уточнение менеджеру в блоке комментариев ниже.`;
    case 'clarification_needed':
      return 'Ответьте на вопрос менеджера по замене позиции либо исключите недоступную строку в таблице позиций ниже, чтобы продолжить оформление заказа.';
    case 'partial_quote': {
      const firstPending = unestimatedActiveItems.value[0];
      const pendingDesc =
        unestimatedActiveItems.value.length === 1 && firstPending
          ? `Позиция №${firstPending.lineNumber} «${firstPending.clientName}» (${firstPending.quantity}\u00A0${firstPending.unit}) ожидает подбора`
          : `Ожидают оценки позиций: ${unestimatedActiveItems.value.length}`;
      return `Предварительная сумма по ${o.processedCount} подобранным позициям составляет ${sumText}. ${pendingDesc} — итоговая сумма изменится после её оценки. Вы можете согласовать ${o.processedCount} готовых позиций уже сейчас (необработанные будут исключены из заказа), сообщить об оплате предварительного счёта или дождаться завершения подбора.`;
    }
    case 'quote_ready':
      return `Все активные позиции (${o.processedCount}\u00A0поз.) оценены на сумму ${sumText}. Проверьте сопоставленные товары и сроки отгрузки в спецификации и подтвердите согласие с предложением.`;
    case 'confirmed':
      if (o.paymentStatus === 'partially_paid') {
        return `Состав спецификации заморожен. Зачислено ${formatKopecks(o.paidKopecks)} из ${sumText} (остаток к доплате: ${formatKopecks(o.remainingKopecks)}). После перечисления остатка нажмите «Сообщить о доплате». Прямая отмена заблокирована из-за зачисленных средств — при необходимости отправьте запрос менеджеру.`;
      }
      if (o.paymentStatus === 'unpaid') {
        return `Состав спецификации зафиксирован на сумму ${sumText}. Скачайте счёт в карточке «Итог и счёт» ниже и уведомите нас после отправки платёжного поручения.`;
      }
      if (o.paymentStatus === 'payment_reported') {
        return 'Мы получили ваше уведомление об оплате. После подтверждения поступления оплаты заказ автоматически перейдёт в комплектацию и отгрузку.';
      }
      return 'Состав заказа зафиксирован и оплачен. Склад комплектует партию к отгрузке.';
    case 'in_delivery':
      return 'После приёмки партии на объекте нажмите «Подтвердить получение». Если при выгрузке обнаружены бой, пересорт или недопоставка, зафиксируйте обращение кнопкой «Сообщить о проблеме с поставкой».';
    case 'delivery_issue':
      return 'Претензионный отдел и персональный менеджер уже получили ваше обращение. Если поставщик оперативно довёз или заменил товар на объекте, вы можете подтвердить завершение приёмки. Оформление акта ТОРГ-2, корректировочного УПД и возврат средств выполняются в контуре ERP и бухгалтерии.';
    case 'completed':
      return 'Все позиции поставлены и приняты без замечаний. Карточка заявки и PDF-счёт доступны в архиве для просмотра и печати.';
    case 'closed_with_issue':
      return (
        o.resolutionNote ??
        'Заявка закрыта в учётной системе поставщика на основании акта расхождений ТОРГ-2. Юридическое урегулирование (корректировочный УПД в ЭДО и возврат переплаты на расчётный счёт) проводится бухгалтерией вне клиентского портала.'
      );
    case 'cancelled':
    default:
      return o.resolutionNote ?? 'Заявка закрыта до оплаты и отгрузки. Изменение данных недоступно.';
  }
});

interface ActionButtonConfig {
  action: OrderAction;
  label: string;
  variant: 'primary' | 'secondary' | 'danger';
}

const orderedButtons = computed<ActionButtonConfig[]>(() => {
  const o = props.order;
  const list: ActionButtonConfig[] = [];
  let hasPrimary = false;

  const makeVariant = (preferred: 'primary' | 'secondary' | 'danger') => {
    if (preferred === 'primary') {
      if (!hasPrimary) {
        hasPrimary = true;
        return 'primary' as const;
      }
      return 'secondary' as const;
    }
    return preferred;
  };

  if (hasAction('answer_clarification')) {
    list.push({
      action: 'answer_clarification',
      label: 'Ответить на вопрос менеджера',
      variant: makeVariant('primary'),
    });
  }

  if (hasAction('confirm_order')) {
    const label =
      o.processingStatus === 'partial_quote'
        ? `Согласовать ${o.processedCount} поз.`
        : 'Согласовать предложение';
    list.push({
      action: 'confirm_order',
      label,
      variant: makeVariant('primary'),
    });
  }

  if (hasAction('confirm_delivery')) {
    const label =
      o.processingStatus === 'delivery_issue'
        ? 'Проблема решена — подтвердить получение'
        : 'Подтвердить получение';
    list.push({
      action: 'confirm_delivery',
      label,
      variant: makeVariant('primary'),
    });
  }

  if (hasAction('report_payment')) {
    const label =
      o.paymentStatus === 'partially_paid' ? 'Сообщить о доплате' : 'Сообщить об оплате';
    list.push({
      action: 'report_payment',
      label,
      variant: makeVariant('primary'),
    });
  }

  if (hasAction('report_delivery_issue')) {
    list.push({
      action: 'report_delivery_issue',
      label: 'Сообщить о проблеме с поставкой',
      variant: 'danger',
    });
  }

  if (hasAction('request_cancel')) {
    list.push({
      action: 'request_cancel',
      label: 'Запросить отмену у менеджера',
      variant: 'secondary',
    });
  }

  if (hasAction('cancel_order')) {
    list.push({
      action: 'cancel_order',
      label: 'Отменить заявку',
      variant: 'danger',
    });
  }

  return list;
});
</script>

<template>
  <section
    :class="['rounded-xl border p-4 sm:p-5 transition-colors print-card-flat', bannerStyle]"
    aria-label="Текущее состояние и действия по заявке"
  >
    <div class="text-xs font-semibold tracking-wide text-slate-500 uppercase">
      Что сейчас происходит и что делать дальше
    </div>

    <h2 class="mt-1 text-base font-semibold text-slate-900 sm:text-lg">
      {{ statusHeadline }}
    </h2>

    <p class="mt-1.5 text-sm leading-relaxed text-slate-700">
      {{ statusGuidance }}
    </p>

    <!-- Выделенный блок вопроса менеджера в статусе clarification_needed -->
    <div
      v-if="order.processingStatus === 'clarification_needed' && order.clarificationQuestion"
      class="mt-3.5 rounded-lg border border-amber-300 bg-white p-3.5 text-sm text-slate-800"
    >
      <div class="text-xs font-semibold text-amber-800">
        Вопрос менеджера отдела комплектации:
      </div>
      <p class="mt-1 leading-relaxed">
        {{ order.clarificationQuestion }}
      </p>
    </div>

    <!-- Предупреждение о блокировке уведомления об оплате при устаревшем счёте -->
    <div
      v-if="order.invoice?.isStale && (order.paymentStatus === 'unpaid' || order.paymentStatus === 'partially_paid')"
      class="mt-3.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900"
    >
      <strong>Обратите внимание:</strong> состав заявки изменён после выставления счёта
      <span class="font-mono">{{ order.invoice.number }}</span>. Действие «Сообщить об оплате»
      временно недоступно до перевыставления счёта менеджером (или возврата исключённых подобранных позиций).
    </div>

    <!-- Уведомление об уже отправленном запросе на отмену -->
    <div
      v-if="hasPendingCancelRequest"
      class="mt-3.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900"
    >
      <strong>Запрос на отмену отправлен менеджеру.</strong> Менеджер получил ваше обращение,
      проверит статус оплаты или отгрузки и свяжется с вами. Если вы передумали отменять заказ,
      просто напишите в комментарии ниже «Прошу отозвать запрос на отмену».
    </div>

    <!-- Процессные кнопки покупателя (строго без дублирования кнопок PDF — ADR-012) -->
    <div
      v-if="orderedButtons.length > 0"
      class="mt-4 flex flex-wrap items-center gap-2.5 print:hidden"
    >
      <button
        v-for="btn in orderedButtons"
        :key="btn.action"
        type="button"
        :disabled="isMutating"
        :class="[
          'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer',
          btn.variant === 'primary'
            ? 'bg-blue-600 text-white shadow-xs hover:bg-blue-700 focus:ring-blue-500'
            : btn.variant === 'danger'
              ? 'border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 focus:ring-rose-400'
              : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 focus:ring-slate-400',
        ]"
        @click="emit('triggerAction', btn.action)"
      >
        <span v-if="btn.variant === 'primary'" aria-hidden="true">✓</span>
        <span>{{ btn.label }}</span>
      </button>
    </div>
  </section>
</template>
