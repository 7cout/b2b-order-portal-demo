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
      return 'Заявка получена. Действий не требуется';
    case 'matching':
      return 'Идёт подбор позиций. Действий не требуется';
    case 'clarification_needed':
      return 'Нужен ваш ответ по замене позиции';
    case 'partial_quote':
      return o.paymentStatus === 'payment_reported'
        ? `Подобрали ${o.processedCount} из ${o.activeCount} позиций, оплата проверяется`
        : `Подобрали ${o.processedCount} из ${o.activeCount} позиций. Действий не требуется`;
    case 'quote_ready':
      return 'Предложение готово — подтвердите заказ';
    case 'confirmed':
      if (o.invoice?.isStale) {
        return 'Заказ согласован — ждём обновлённый счёт';
      }
      if (o.paymentStatus === 'paid') {
        return 'Заказ согласован и оплачен';
      }
      if (o.paymentStatus === 'partially_paid') {
        return 'Зачислен аванс — ожидается доплата остатка';
      }
      if (o.paymentStatus === 'payment_reported') {
        return 'Заказ согласован — проверяем оплату';
      }
      return 'Заказ согласован — можно оплачивать счёт';
    case 'in_delivery':
      return 'Заказ в доставке — подтвердите получение';
    case 'delivery_issue':
      return 'Обращение по приёмке в работе у менеджера';
    case 'completed':
      return 'Заказ выполнен и принят';
    case 'closed_with_issue':
      return 'Заказ закрыт с расхождением';
    case 'cancelled':
    default:
      return 'Заявка отменена';
  }
});

const statusGuidance = computed(() => {
  const o = props.order;
  const sumText = formatKopecks(o.totalKopecks);

  switch (o.processingStatus) {
    case 'received':
      return 'Менеджер скоро начнёт подбор позиций и подготовит предложение.';
    case 'matching':
      return `Подбираем товары поставщиков по ${o.activeCount} позициям. Сообщим, когда появятся цены и счёт.`;
    case 'clarification_needed':
      return 'Ответьте на вопрос менеджера ниже или исключите недоступную позицию из таблицы.';
    case 'partial_quote': {
      const firstPending = unestimatedActiveItems.value[0];
      const pendingName =
        unestimatedActiveItems.value.length === 1 && firstPending
          ? `${firstPending.clientName} (${firstPending.quantity}\u00A0${firstPending.unit})`
          : `ещё ${unestimatedActiveItems.value.length} поз.`;

      if (o.paymentStatus === 'payment_reported') {
        return `Уведомление об оплате получено. ${pendingName} ещё ищем — когда найдём, обновим заявку. От вас пока ничего не нужно.`;
      }
      if (o.invoice?.isStale) {
        return `${pendingName} ещё ищем, а состав подобранных позиций изменился (${sumText}). Менеджер обновит расчёт и перевыставит счёт.`;
      }
      return `${pendingName} ещё ищем, поэтому итог ${sumText} может вырасти. Сообщим, когда предложение будет полным — либо вы можете сразу оформить ${o.processedCount} готовых позиций.`;
    }
    case 'quote_ready':
      if (o.invoice?.isStale) {
        return `Подобраны ${o.processedCount} поз. на ${sumText}. Проверьте товары и согласуйте заказ — после этого менеджер перевыставит счёт на новую сумму.`;
      }
      return `Все ${o.processedCount} позиций оценены на ${sumText}. Проверьте аналоги и сроки отгрузки в таблице и подтвердите заказ.`;
    case 'confirmed':
      if (o.invoice?.isStale) {
        return `Состав заказа изменился, новая сумма — ${sumText}. Менеджер перевыставит счёт на эту сумму, и он появится в блоке «Итог и счёт» ниже.`;
      }
      if (o.paymentStatus === 'partially_paid') {
        return `Зачислено ${formatKopecks(o.paidKopecks)} из ${sumText}, остаток к доплате — ${formatKopecks(o.remainingKopecks)}. После перевода остатка нажмите «Сообщить о доплате».`;
      }
      if (o.paymentStatus === 'unpaid') {
        return `Состав и сумма ${sumText} зафиксированы. Скачайте счёт ниже и сообщите об оплате после отправки платежа.`;
      }
      if (o.paymentStatus === 'payment_reported') {
        return 'Мы получили ваше уведомление об оплате. После подтверждения поступления средств передадим заказ в отгрузку.';
      }
      return 'Оплата получена полностью. Склад готовит заказ к отгрузке.';
    case 'in_delivery':
      return 'После выгрузки на объекте подтвердите получение. Если заметите брак, пересорт или недопоставку — зафиксируйте проблему кнопкой ниже.';
    case 'delivery_issue':
      return 'Менеджер уже решает вопрос по поставке. Если товар довезли или заменили — подтвердите получение; оформление акта и возврата выполняется отдельно с менеджером.';
    case 'completed':
      return 'Поставка принята без замечаний. Документы доступны для просмотра и печати.';
    case 'closed_with_issue':
      return (
        o.resolutionNote ??
        'Заказ закрыт с расхождением при приёмке. Документы и возврат разницы оформляются через менеджера.'
      );
    case 'cancelled':
    default:
      return o.resolutionNote ?? 'Заявка закрыта и переведена в архив.';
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
      label: 'Ответить менеджеру',
      variant: makeVariant('primary'),
    });
  }

  if (hasAction('confirm_order')) {
    // В partial_quote согласование исключает 10-ю позицию, поэтому это вторичная кнопка, а не рекомендуемый Primary CTA
    const isPartial = o.processingStatus === 'partial_quote';
    list.push({
      action: 'confirm_order',
      label: isPartial ? `Согласовать ${o.processedCount} поз. без ожидания` : 'Согласовать предложение',
      variant: isPartial ? 'secondary' : makeVariant('primary'),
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
    const isOptionalPrepay = o.processingStatus === 'partial_quote';
    const label =
      o.paymentStatus === 'partially_paid' ? 'Сообщить о доплате' : 'Сообщить об оплате';
    list.push({
      action: 'report_payment',
      label,
      variant: isOptionalPrepay ? 'secondary' : makeVariant('primary'),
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
    <h2 class="text-base font-semibold text-slate-900 sm:text-lg">
      {{ statusHeadline }}
    </h2>

    <p class="mt-1.5 text-sm leading-relaxed text-slate-700">
      {{ statusGuidance }}
    </p>

    <!-- Выделенный блок вопроса менеджера в статусе clarification_needed -->
    <div
      v-if="order.processingStatus === 'clarification_needed' && order.clarificationQuestion"
      class="mt-3 rounded-lg border border-amber-300 bg-white p-3.5 text-sm text-slate-800"
    >
      <div class="text-xs font-semibold text-amber-800">
        Вопрос менеджера:
      </div>
      <p class="mt-1 leading-relaxed">
        {{ order.clarificationQuestion }}
      </p>
    </div>

    <!-- Уведомление об уже отправленном запросе на отмену -->
    <div
      v-if="hasPendingCancelRequest"
      class="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900"
    >
      <strong>Запрос на отмену отправлен менеджеру.</strong> Менеджер проверит статус оплаты или
      отгрузки и свяжется с вами. Если вы передумали отменять заказ, напишите в комментарии ниже
      «Прошу отозвать запрос на отмену».
    </div>

    <!-- Процессные кнопки покупателя (кнопки PDF живут только в карточке «Итог и счёт») -->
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
          'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer',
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
