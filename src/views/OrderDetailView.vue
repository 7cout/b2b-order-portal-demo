<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { OrderActionRequest } from '../../shared/schemas';
import type { OrderAction } from '../../shared/statuses';
import ActionBanner from '../components/ActionBanner.vue';
import ConfirmModal from '../components/ConfirmModal.vue';
import OrderItemsSection from '../components/OrderItemsSection.vue';
import OrderSkeleton from '../components/OrderSkeleton.vue';
import OrderStepper from '../components/OrderStepper.vue';
import OrderSummaryCards from '../components/OrderSummaryCards.vue';
import OrderTimeline from '../components/OrderTimeline.vue';
import StatusBadge from '../components/StatusBadge.vue';
import { useOrder } from '../composables/useOrder';

const props = withDefaults(
  defineProps<{
    defaultOrderNumber?: string;
  }>(),
  {
    defaultOrderNumber: '853933',
  },
);

const route = useRoute();
const {
  order,
  isLoading,
  loadError,
  isMutating,
  loadOrder,
  performAction,
  toggleOrderItem,
  submitComment,
  resetCurrentOrder,
} = useOrder();

const activeModalAction = ref<OrderAction | null>(null);

const effectiveOrderNumber = computed<string>(() => {
  if (typeof route.params.number === 'string' && route.params.number.trim().length > 0) {
    return route.params.number.trim();
  }
  return props.defaultOrderNumber;
});

watch(
  effectiveOrderNumber,
  (num) => {
    activeModalAction.value = null;
    void loadOrder(num);
  },
  { immediate: true },
);

const processingBadgeSuffix = computed(() => {
  const o = order.value;
  if (!o) return undefined;
  if (
    o.processingStatus === 'partial_quote' ||
    o.processingStatus === 'matching' ||
    o.processingStatus === 'clarification_needed'
  ) {
    return `${o.processedCount}/${o.activeCount}`;
  }
  return undefined;
});

function handleOpenActionModal(action: OrderAction): void {
  activeModalAction.value = action;
}

async function handleConfirmModalAction(
  payload: Omit<OrderActionRequest, 'expectedVersion'>,
  successToast: string,
): Promise<void> {
  const ok = await performAction(payload, successToast);
  if (ok) {
    activeModalAction.value = null;
  }
}

async function handleToggleItem(
  lineNumber: number,
  operation: 'exclude' | 'restore',
): Promise<void> {
  await toggleOrderItem(lineNumber, operation);
}

async function handleCommentSubmit(
  text: string,
  done: (ok: boolean) => void,
): Promise<void> {
  const ok = await submitComment(text);
  done(ok);
}

async function handleResetOrder(): Promise<void> {
  await resetCurrentOrder();
}
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
    <!-- Loading: скелетон -->
    <OrderSkeleton v-if="isLoading && !order" />

    <!-- Error: понятное сообщение с кнопкой повтора и переходом в реестр -->
    <div
      v-else-if="loadError"
      class="rounded-2xl border border-rose-200 bg-white p-6 sm:p-8 text-center shadow-2xs"
    >
      <div class="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-600 font-bold">
        !
      </div>
      <h1 class="mt-3 text-lg font-semibold text-slate-900">
        Не удалось открыть заявку № {{ effectiveOrderNumber }}
      </h1>
      <p class="mt-1 text-sm text-slate-600">
        {{ loadError }}
      </p>
      <div class="mt-5 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700 cursor-pointer"
          @click="loadOrder(effectiveOrderNumber)"
        >
          Повторить загрузку
        </button>
        <RouterLink
          to="/"
          class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
        >
          Открыть эталон № 853933
        </RouterLink>
        <RouterLink
          to="/orders"
          class="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
        >
          Все заявки
        </RouterLink>
      </div>
    </div>

    <!-- Основная карточка заявки -->
    <div v-else-if="order" class="space-y-4 sm:space-y-5">
      <!-- Шапка документа: Номер заявки, метка изменения + сброс и раздельные оси статусов -->
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex flex-wrap items-center gap-2.5">
          <h1 class="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Заявка <span class="font-mono">№&nbsp;{{ order.number }}</span>
          </h1>

          <span
            v-if="order.isReferenceDemo"
            class="inline-flex items-center rounded-md bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-inset ring-blue-200 print:hidden"
          >
            ★ Учебная заявка ТЗ
          </span>

          <div
            v-if="order.isModified"
            class="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs text-amber-900 print:hidden"
          >
            <span class="font-medium">Изменена в сессии</span>
            <span class="text-amber-400" aria-hidden="true">·</span>
            <button
              type="button"
              :disabled="isMutating"
              class="font-semibold text-amber-900 underline decoration-amber-500 underline-offset-2 hover:text-amber-950 disabled:opacity-50 cursor-pointer"
              @click="handleResetOrder"
            >
              Сбросить заявку
            </button>
          </div>
        </div>

        <!-- Две независимые оси статусов: Обработка заявки × Статус оплаты -->
        <div class="flex flex-wrap items-center gap-2" aria-label="Статусы обработки и оплаты">
          <StatusBadge
            kind="processing"
            :status="order.processingStatus"
            :suffix="processingBadgeSuffix"
          />
          <span
            v-if="
              order.hasCancelRequest &&
              order.processingStatus !== 'cancelled' &&
              order.processingStatus !== 'completed' &&
              order.processingStatus !== 'closed_with_issue'
            "
            class="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs sm:text-sm font-medium leading-none text-amber-800 whitespace-nowrap"
          >
            <span class="h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
            <span>Запрошена отмена</span>
          </span>
          <span
            v-if="order.processingStatus === 'cancelled' && order.invoice !== null"
            class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs sm:text-sm font-medium leading-none text-slate-600 whitespace-nowrap"
          >
            <span class="h-2 w-2 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
            <span>Счёт аннулирован</span>
          </span>
          <StatusBadge v-else kind="payment" :status="order.paymentStatus" />
        </div>
      </div>

      <!-- Линейный 6-шаговый прогресс -->
      <OrderStepper :processing-status="order.processingStatus" />

      <!-- Что сейчас происходит и что делать дальше + процессные кнопки -->
      <ActionBanner
        :order="order"
        :is-mutating="isMutating"
        @trigger-action="handleOpenActionModal"
      />

      <!-- Итог и счёт (кнопки PDF) + Плательщик и условия -->
      <OrderSummaryCards :order="order" />

      <!-- Таблица / карточки товарных позиций -->
      <OrderItemsSection
        :order="order"
        :is-mutating="isMutating"
        @toggle-item="handleToggleItem"
      />

      <!-- История событий (МСК) и комментарии менеджеру -->
      <OrderTimeline
        :order="order"
        :is-mutating="isMutating"
        @submit-comment="handleCommentSubmit"
      />

      <!-- Модальное окно процессного действия -->
      <ConfirmModal
        :action="activeModalAction"
        :order="order"
        :is-mutating="isMutating"
        @close="activeModalAction = null"
        @confirm="handleConfirmModalAction"
      />
    </div>
  </main>
</template>
