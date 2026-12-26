<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { formatKopecks } from '../../shared/money';
import type { OrganizationDto, OrderSummaryDto } from '../../shared/schemas';
import {
  PAYMENT_STATUS_META,
  PAYMENT_STATUSES,
  PROCESSING_STATUS_META,
  PROCESSING_STATUSES,
  type PaymentStatus,
  type ProcessingStatus,
} from '../../shared/statuses';
import { apiClient, ApiClientError } from '../api/client';
import StatusBadge from '../components/StatusBadge.vue';
import { useOrder } from '../composables/useOrder';

const { isMutating, sessionResetCounter, refreshDemoCatalog, resetAllSessionChanges } = useOrder();

const orders = ref<OrderSummaryDto[]>([]);
const organization = ref<OrganizationDto | null>(null);
const hasModifiedOrders = ref(false);
const isLoading = ref(true);
const loadError = ref<string | null>(null);

const searchQuery = ref('');
const selectedProcessing = ref<ProcessingStatus | ''>('');
const selectedPayment = ref<PaymentStatus | ''>('');

const hasActiveFilters = computed(
  () =>
    searchQuery.value.trim().length > 0 ||
    selectedProcessing.value !== '' ||
    selectedPayment.value !== '',
);

async function fetchOrders(): Promise<void> {
  isLoading.value = true;
  loadError.value = null;
  try {
    const res = await apiClient.listOrders({
      search: searchQuery.value.trim() || undefined,
      processingStatus: selectedProcessing.value || undefined,
      paymentStatus: selectedPayment.value || undefined,
    });
    orders.value = res.orders;
    organization.value = res.organization;
    hasModifiedOrders.value = res.hasModifiedOrders;
  } catch (err) {
    loadError.value =
      err instanceof ApiClientError
        ? err.message
        : 'Не удалось загрузить список заявок. Проверьте соединение.';
  } finally {
    isLoading.value = false;
  }
}

onMounted(() => {
  void fetchOrders();
});

watch(sessionResetCounter, () => {
  void fetchOrders();
});

function clearFilters(): void {
  searchQuery.value = '';
  selectedProcessing.value = '';
  selectedPayment.value = '';
  void fetchOrders();
}

async function handleResetAll(): Promise<void> {
  const ok = await resetAllSessionChanges();
  if (ok) {
    await refreshDemoCatalog();
    await fetchOrders();
  }
}

function getOrderLink(orderNumber: string): string {
  return orderNumber === '853933' ? '/' : `/orders/${encodeURIComponent(orderNumber)}`;
}

function getPositionsLabel(item: OrderSummaryDto): string {
  if (item.pendingCount > 0 || item.unavailableCount > 0) {
    return `${item.processedCount} из ${item.activeCount} подобрано`;
  }
  return `${item.processedCount} из ${item.activeCount} поз.`;
}

const mskDateFormatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

function formatDateMsk(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : mskDateFormatter.format(d);
}
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-6 lg:px-8 space-y-5">
    <!-- Заголовок реестра заявок и кнопка «Сбросить все» -->
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 class="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          Все заявки организации
        </h1>
        <p class="mt-0.5 text-xs sm:text-sm text-slate-600">
          {{ organization?.name ?? 'ООО Учебный покупатель' }} · демонстрационные сценарии всех этапов жизненного цикла
        </p>
      </div>

      <button
        v-if="hasModifiedOrders"
        type="button"
        :disabled="isMutating"
        class="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
        @click="handleResetAll"
      >
        Сбросить все изменения к эталону
      </button>
    </div>

    <!-- Панель поиска и фильтрации -->
    <section
      class="rounded-xl border border-slate-200 bg-white p-4"
      aria-label="Поиск и фильтрация заявок"
    >
      <form
        class="grid grid-cols-1 gap-3 md:grid-cols-12"
        @submit.prevent="fetchOrders"
      >
        <div class="md:col-span-5">
          <label for="orders-search" class="block text-xs font-medium text-slate-600">
            Поиск по номеру заявки, товару или артикулу
          </label>
          <input
            id="orders-search"
            v-model="searchQuery"
            type="search"
            placeholder="Например: 853933, Sinikon, DEMO-001, ТОРГ-2…"
            class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            @input="fetchOrders"
          />
        </div>

        <div class="md:col-span-3">
          <label for="filter-processing" class="block text-xs font-medium text-slate-600">
            Статус обработки
          </label>
          <select
            id="filter-processing"
            v-model="selectedProcessing"
            class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            @change="fetchOrders"
          >
            <option value="">Все этапы обработки</option>
            <option v-for="st in PROCESSING_STATUSES" :key="st" :value="st">
              {{ PROCESSING_STATUS_META[st].label }}
            </option>
          </select>
        </div>

        <div class="md:col-span-3">
          <label for="filter-payment" class="block text-xs font-medium text-slate-600">
            Статус оплаты
          </label>
          <select
            id="filter-payment"
            v-model="selectedPayment"
            class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            @change="fetchOrders"
          >
            <option value="">Любой статус оплаты</option>
            <option v-for="pst in PAYMENT_STATUSES" :key="pst" :value="pst">
              {{ PAYMENT_STATUS_META[pst].label }}
            </option>
          </select>
        </div>

        <div class="flex items-end md:col-span-1">
          <button
            v-if="hasActiveFilters"
            type="button"
            class="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 cursor-pointer"
            @click="clearFilters"
          >
            Сброс
          </button>
        </div>
      </form>
    </section>

    <!-- Состояние Loading -->
    <div v-if="isLoading" class="animate-pulse space-y-3" aria-busy="true">
      <div
        v-for="n in 5"
        :key="n"
        class="h-20 rounded-xl border border-slate-200 bg-white"
      />
    </div>

    <!-- Состояние Error -->
    <div
      v-else-if="loadError"
      class="rounded-xl border border-rose-200 bg-white p-6 text-center"
    >
      <p class="text-sm font-medium text-rose-700">{{ loadError }}</p>
      <button
        type="button"
        class="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
        @click="fetchOrders"
      >
        Повторить попытку
      </button>
    </div>

    <!-- Состояние Empty (ничего не найдено по фильтрам) -->
    <div
      v-else-if="orders.length === 0"
      class="rounded-xl border border-slate-200 bg-white p-8 text-center"
    >
      <div class="text-base font-semibold text-slate-900">
        По выбранным фильтрам заявки не найдены
      </div>
      <p class="mt-1 text-sm text-slate-500">
        Попробуйте изменить поисковый запрос или сбросить условия фильтрации.
      </p>
      <button
        type="button"
        class="mt-4 inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700 cursor-pointer"
        @click="clearFilters"
      >
        Сбросить фильтры
      </button>
    </div>

    <!-- Список заявок: десктопная таблица (md+) и мобильные карточки (< md) -->
    <template v-else>
      <div class="hidden md:block overflow-hidden rounded-xl border border-slate-200 bg-white">
        <table class="w-full border-collapse text-left text-sm">
          <thead>
            <tr class="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th scope="col" class="py-3 pl-5 pr-3">Заявка и сценарий</th>
              <th scope="col" class="py-3 px-3">Статус обработки</th>
              <th scope="col" class="py-3 px-3">Статус оплаты</th>
              <th scope="col" class="py-3 px-3 text-right">Позиции</th>
              <th scope="col" class="py-3 pl-3 pr-5 text-right">Сумма</th>
            </tr>
          </thead>

          <tbody class="divide-y divide-slate-200">
            <tr
              v-for="item in orders"
              :key="item.id"
              class="transition hover:bg-slate-50/80"
            >
              <td class="py-3.5 pl-5 pr-3">
                <div class="flex flex-wrap items-center gap-2">
                  <RouterLink
                    :to="getOrderLink(item.number)"
                    class="font-mono text-sm font-bold text-blue-600 hover:text-blue-800 hover:underline"
                  >
                    №&nbsp;{{ item.number }}
                  </RouterLink>
                  <span
                    v-if="item.isReferenceDemo"
                    class="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-700 ring-1 ring-inset ring-blue-200"
                  >
                    ★ Учебная (ТЗ)
                  </span>
                  <span
                    v-if="item.isModified"
                    class="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200"
                  >
                    Изменена
                  </span>
                </div>
                <div class="mt-0.5 text-xs text-slate-600">
                  {{ item.scenarioTitle }} · от {{ formatDateMsk(item.createdAt) }}
                </div>
              </td>

              <td class="py-3.5 px-3">
                <div class="flex flex-wrap items-center gap-1.5">
                  <StatusBadge
                    kind="processing"
                    :status="item.processingStatus"
                    :suffix="item.processingStatus !== 'cancelled' && item.pendingCount > 0 ? `${item.processedCount}/${item.activeCount}` : undefined"
                    compact
                  />
                  <span
                    v-if="
                      item.hasCancelRequest &&
                      item.processingStatus !== 'cancelled' &&
                      item.processingStatus !== 'completed' &&
                      item.processingStatus !== 'closed_with_issue'
                    "
                    class="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium leading-none text-amber-800 whitespace-nowrap"
                  >
                    <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                    <span>Запрошена отмена</span>
                  </span>
                </div>
              </td>

              <td class="py-3.5 px-3">
                <span
                  v-if="item.processingStatus === 'cancelled' && item.hasInvoice"
                  class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium leading-none text-slate-600 whitespace-nowrap"
                >
                  <span class="h-2 w-2 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
                  <span>Счёт аннулирован</span>
                </span>
                <StatusBadge v-else kind="payment" :status="item.paymentStatus" compact />
              </td>

              <td class="py-3.5 px-3 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap">
                <template v-if="item.processingStatus === 'cancelled'">
                  <div class="text-slate-500">{{ item.totalCount }} поз.</div>
                </template>
                <template v-else>
                  <div>{{ getPositionsLabel(item) }}</div>
                  <div v-if="item.pendingCount > 0" class="text-amber-700">
                    {{ item.pendingCount }} в подборе
                  </div>
                  <div v-else-if="item.unavailableCount > 0" class="text-rose-700">
                    {{ item.unavailableCount }} нет в наличии
                  </div>
                </template>
              </td>

              <td class="py-3.5 pl-3 pr-5 text-right tabular-nums whitespace-nowrap">
                <template v-if="item.processingStatus === 'cancelled'">
                  <div class="text-xs font-medium text-slate-400">—</div>
                  <div class="text-[11px] text-slate-400">Отменена</div>
                </template>
                <template v-else>
                  <div v-if="item.processedCount > 0" class="font-semibold text-slate-900">
                    {{ formatKopecks(item.totalKopecks) }}
                  </div>
                  <div v-else class="text-xs font-medium text-slate-400">
                    Ожидает оценки
                  </div>
                  <div v-if="item.isPreliminaryTotal && item.processedCount > 0" class="text-[11px] text-amber-700">
                    предварительно
                  </div>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Мобильные карточки списка заявок (375px) -->
      <div class="space-y-3 md:hidden">
        <RouterLink
          v-for="item in orders"
          :key="item.id"
          :to="getOrderLink(item.number)"
          class="block rounded-xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-blue-300"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="font-mono text-base font-bold text-blue-600">
                №&nbsp;{{ item.number }}
              </span>
              <span
                v-if="item.isReferenceDemo"
                class="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-700 ring-1 ring-inset ring-blue-200"
              >
                ★ Учебная
              </span>
              <span
                v-if="item.isModified"
                class="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200"
              >
                Изменена
              </span>
            </div>

            <span class="text-xs text-slate-400 tabular-nums">
              {{ formatDateMsk(item.createdAt) }}
            </span>
          </div>

          <div class="mt-1 text-xs font-medium text-slate-700">
            {{ item.scenarioTitle }}
          </div>

          <div class="mt-2.5 flex flex-wrap gap-1.5">
            <StatusBadge
              kind="processing"
              :status="item.processingStatus"
              :suffix="item.processingStatus !== 'cancelled' && item.pendingCount > 0 ? `${item.processedCount}/${item.activeCount}` : undefined"
              compact
            />
            <span
              v-if="
                item.hasCancelRequest &&
                item.processingStatus !== 'cancelled' &&
                item.processingStatus !== 'completed' &&
                item.processingStatus !== 'closed_with_issue'
              "
              class="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium leading-none text-amber-800 whitespace-nowrap"
            >
              <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
              <span>Запрошена отмена</span>
            </span>
            <span
              v-if="item.processingStatus === 'cancelled' && item.hasInvoice"
              class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium leading-none text-slate-600 whitespace-nowrap"
            >
              <span class="h-2 w-2 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
              <span>Счёт аннулирован</span>
            </span>
            <StatusBadge v-else kind="payment" :status="item.paymentStatus" compact />
          </div>

          <div class="mt-3 flex items-baseline justify-between border-t border-slate-100 pt-2.5 text-xs">
            <span class="text-slate-500 tabular-nums">
              {{ item.processingStatus === 'cancelled' ? `${item.totalCount} поз.` : getPositionsLabel(item) }}
            </span>
            <span v-if="item.processingStatus === 'cancelled'" class="font-medium text-slate-400">
              Отменена
            </span>
            <span v-else-if="item.processedCount > 0" class="text-sm font-bold text-slate-900 tabular-nums">
              {{ formatKopecks(item.totalKopecks) }}
            </span>
            <span v-else class="font-medium text-slate-400">
              Ожидает оценки
            </span>
          </div>
        </RouterLink>
      </div>
    </template>
  </main>
</template>
