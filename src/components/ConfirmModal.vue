<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { formatKopecks } from '../../shared/money';
import type { OrderActionRequest, OrderDetailDto } from '../../shared/schemas';
import {
  DELIVERY_ISSUE_LABELS,
  DELIVERY_ISSUE_TYPES,
  type DeliveryIssueType,
  type OrderAction,
} from '../../shared/statuses';

const props = defineProps<{
  action: OrderAction | null;
  order: OrderDetailDto;
  isMutating: boolean;
}>();

const emit = defineEmits<{
  close: [];
  confirm: [payload: Omit<OrderActionRequest, 'expectedVersion'>, successToast: string];
}>();

const comment = ref('');
const paymentRef = ref('');
const issueType = ref<DeliveryIssueType>('damage');
const localError = ref<string | null>(null);

watch(
  () => props.action,
  () => {
    comment.value = '';
    paymentRef.value = '';
    issueType.value = 'damage';
    localError.value = null;
  },
);

function handleKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && props.action !== null && !props.isMutating) {
    emit('close');
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown);
});

const unestimatedItemsToAutoExclude = computed(() =>
  props.order.items.filter((i) => i.status === 'pending' || i.status === 'unavailable'),
);

const modalConfig = computed(() => {
  const o = props.order;
  const sum = formatKopecks(o.totalKopecks);

  switch (props.action) {
    case 'confirm_order':
      if (o.processingStatus === 'partial_quote') {
        const excludedText =
          unestimatedItemsToAutoExclude.value.length === 1 && unestimatedItemsToAutoExclude.value[0]
            ? `«${unestimatedItemsToAutoExclude.value[0].clientName}» (${unestimatedItemsToAutoExclude.value[0].quantity}\u00A0${unestimatedItemsToAutoExclude.value[0].unit}) не войдёт в этот заказ.`
            : `Необработанные позиции (${unestimatedItemsToAutoExclude.value.length} шт.) не войдут в этот заказ.`;
        return {
          title: `Согласовать ${o.processedCount} готовых позиций?`,
          description: `${excludedText} Сумма заказа зафиксируется на ${sum}.`,
          submitLabel: `Согласовать ${o.processedCount} поз. на ${sum}`,
          isDanger: false,
          successToast: `Согласовано ${o.processedCount} поз. Необработанные позиции исключены из заказа.`,
        };
      }
      return {
        title: 'Подтвердить заказ?',
        description: `Состав из ${o.processedCount} позиций на сумму ${sum} будет зафиксирован. После подтверждения изменить список позиций будет нельзя.`,
        submitLabel: 'Подтвердить заказ',
        isDanger: false,
        successToast: 'Предложение согласовано',
      };

    case 'answer_clarification':
      return {
        title: 'Ответ на уточнение менеджера',
        description:
          'Опишите ваше решение по предложенному аналогу или параметрам позиции — заявка вернётся в подбор менеджеру.',
        submitLabel: 'Отправить ответ в подбор',
        isDanger: false,
        successToast: 'Ответ отправлен менеджеру, заявка возвращена в подбор',
      };

    case 'report_payment':
      return {
        title:
          o.paymentStatus === 'partially_paid'
            ? 'Уведомить о доплате остатка по счёту'
            : `Сообщить об оплате счёта ${o.invoice?.number ?? ''}`,
        description:
          'Укажите номер платёжного поручения (необязательно), чтобы бухгалтерия быстрее идентифицировала перевод.',
        submitLabel: 'Отправить уведомление об оплате',
        isDanger: false,
        successToast: 'Уведомление об оплате передано в бухгалтерию поставщика',
      };

    case 'cancel_order':
      return {
        title: `Отменить заявку № ${o.number}?`,
        description:
          'Заявка перейдёт в архивный статус «Отменена», и дальнейшие действия по ней будут закрыты.',
        submitLabel: 'Да, отменить заявку',
        isDanger: true,
        successToast: `Заявка № ${o.number} отменена`,
      };

    case 'request_cancel':
      return {
        title: 'Запросить отмену заказа у менеджера',
        description:
          'По заявке уже отправлено уведомление об оплате, зачислены средства или начата отгрузка, поэтому прямая отмена заблокирована. Менеджер проверит статус платежа и свяжется с вами для остановки комплектации.',
        submitLabel: 'Отправить запрос менеджеру',
        isDanger: false,
        successToast: 'Запрос на отмену зафиксирован и отправлен менеджеру',
      };

    case 'confirm_delivery':
      return {
        title:
          o.processingStatus === 'delivery_issue'
            ? 'Подтвердить урегулирование проблемы и приёмку?'
            : 'Подтвердить получение товара на объекте?',
        description:
          o.processingStatus === 'delivery_issue'
            ? 'Заявка будет переведена в статус «Выполнена» с отметкой об устранении расхождений.'
            : 'Подтвердите, что поставка принята без замечаний по количеству и качеству.',
        submitLabel: 'Подтвердить получение',
        isDanger: false,
        successToast: 'Приёмка заказа подтверждена — заявка выполнена',
      };

    case 'report_delivery_issue':
      return {
        title: 'Сообщить о расхождении при приёмке',
        description:
          'Опишите проблему, чтобы менеджер оперативно связался с вами и помог с заменой, довозом или оформлением акта.',
        submitLabel: 'Зафиксировать проблему',
        isDanger: true,
        successToast: 'Обращение по приёмке зафиксировано и передано менеджеру',
      };

    default:
      return null;
  }
});

function handleSubmit(): void {
  if (!props.action || !modalConfig.value) return;
  const trimmedComment = comment.value.trim();
  const trimmedRef = paymentRef.value.trim();

  if (props.action === 'answer_clarification' && trimmedComment.length === 0) {
    localError.value = 'Пожалуйста, введите ответ на вопрос менеджера';
    return;
  }

  if (props.action === 'report_delivery_issue' && trimmedComment.length === 0) {
    localError.value = 'Пожалуйста, опишите обнаруженный дефект или расхождение';
    return;
  }

  localError.value = null;

  emit(
    'confirm',
    {
      action: props.action,
      ...(trimmedComment ? { comment: trimmedComment } : {}),
      ...(props.action === 'report_payment' && trimmedRef ? { paymentRef: trimmedRef } : {}),
      ...(props.action === 'report_delivery_issue' ? { issueType: issueType.value } : {}),
    },
    modalConfig.value.successToast,
  );
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="action !== null && modalConfig !== null"
      class="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px] print:hidden"
      role="dialog"
      aria-modal="true"
      @click.self="!isMutating && emit('close')"
    >
      <div class="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xl">
        <div class="flex items-start justify-between gap-3">
          <h3 class="text-base sm:text-lg font-semibold text-slate-900">
            {{ modalConfig.title }}
          </h3>
          <button
            type="button"
            :disabled="isMutating"
            class="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
            aria-label="Закрыть окно"
            @click="emit('close')"
          >
            ✕
          </button>
        </div>

        <p class="mt-2 text-sm leading-relaxed text-slate-600">
          {{ modalConfig.description }}
        </p>

        <!-- Список позиций, которые не войдут в заказ при частичном согласовании -->
        <ul
          v-if="action === 'confirm_order' && order.processingStatus === 'partial_quote' && unestimatedItemsToAutoExclude.length > 0"
          class="mt-3 space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
        >
          <li
            v-for="item in unestimatedItemsToAutoExclude"
            :key="item.id"
            class="flex items-baseline justify-between gap-2"
          >
            <span class="font-medium">
              Поз. №{{ item.lineNumber }} · {{ item.clientName }}
            </span>
            <span class="shrink-0 tabular-nums">{{ item.quantity }}&nbsp;{{ item.unit }} → исключить</span>
          </li>
        </ul>

        <!-- Вопрос менеджера внутри модалки ответа -->
        <div
          v-if="action === 'answer_clarification' && order.clarificationQuestion"
          class="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-slate-800"
        >
          <div class="font-semibold text-amber-900">Вопрос менеджера:</div>
          <p class="mt-0.5">{{ order.clarificationQuestion }}</p>
        </div>

        <form class="mt-4 space-y-3" @submit.prevent="handleSubmit">
          <!-- Тип проблемы при приёмке -->
          <div v-if="action === 'report_delivery_issue'">
            <label for="modal-issue-type" class="block text-xs font-semibold text-slate-700">
              Тип расхождения
            </label>
            <select
              id="modal-issue-type"
              v-model="issueType"
              :disabled="isMutating"
              class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option
                v-for="t in DELIVERY_ISSUE_TYPES"
                :key="t"
                :value="t"
              >
                {{ DELIVERY_ISSUE_LABELS[t] }}
              </option>
            </select>
          </div>

          <!-- Номер платёжного поручения -->
          <div v-if="action === 'report_payment'">
            <label for="modal-payment-ref" class="block text-xs font-semibold text-slate-700">
              Номер и дата платёжного поручения (необязательно)
            </label>
            <input
              id="modal-payment-ref"
              v-model="paymentRef"
              type="text"
              maxlength="200"
              :disabled="isMutating"
              placeholder="Например: ПП № 412 от 26.12.2026"
              class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <!-- Комментарий / ответ / причина -->
          <div>
            <label for="modal-comment" class="block text-xs font-semibold text-slate-700">
              <template v-if="action === 'answer_clarification'">
                Ваш ответ менеджеру <span class="text-rose-600">*</span>
              </template>
              <template v-else-if="action === 'report_delivery_issue'">
                Описание проблемы (номера позиций, количество, характер дефекта)
                <span class="text-rose-600">*</span>
              </template>
              <template v-else-if="action === 'cancel_order' || action === 'request_cancel'">
                Причина отмены (необязательно)
              </template>
              <template v-else>
                Комментарий к действию (необязательно)
              </template>
            </label>
            <textarea
              id="modal-comment"
              v-model="comment"
              rows="3"
              maxlength="1000"
              :disabled="isMutating"
              class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              :placeholder="
                action === 'answer_clarification'
                  ? 'Например: Согласны на замену на двухслойную ревизию ПП SN8 DN160'
                  : action === 'report_delivery_issue'
                    ? 'Например: При выгрузке обнаружена трещина на раструбе 2 труб DN160'
                    : 'Дополнительное примечание для менеджера…'
              "
            />
          </div>

          <p v-if="localError" class="text-xs font-medium text-rose-600">
            {{ localError }}
          </p>

          <div class="mt-5 flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              :disabled="isMutating"
              class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              @click="emit('close')"
            >
              Отмена
            </button>

            <button
              type="submit"
              :disabled="isMutating"
              :class="[
                'inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-xs transition focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:opacity-50 cursor-pointer',
                modalConfig.isDanger
                  ? 'bg-rose-600 hover:bg-rose-700 focus:ring-rose-500'
                  : 'bg-blue-600 hover:bg-blue-700 focus:ring-blue-500',
              ]"
            >
              {{ isMutating ? 'Выполняется…' : modalConfig.submitLabel }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
