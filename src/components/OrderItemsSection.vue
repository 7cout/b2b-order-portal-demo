<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { formatKopecks } from '../../shared/money';
import type { OrderDetailDto, OrderItemDto } from '../../shared/schemas';
import type { OrderItemStatus } from '../../shared/statuses';
import StatusBadge from './StatusBadge.vue';

const props = defineProps<{
  order: OrderDetailDto;
  isMutating: boolean;
}>();

const emit = defineEmits<{
  toggleItem: [lineNumber: number, operation: 'exclude' | 'restore'];
}>();

const isOrderCancelled = computed(() => props.order.processingStatus === 'cancelled');
const isOrderCompleted = computed(() => props.order.processingStatus === 'completed');
const isOrderClosedWithIssue = computed(() => props.order.processingStatus === 'closed_with_issue');

type ItemTabKey = 'all' | OrderItemStatus;

const selectedTab = ref<ItemTabKey>('all');

watch(
  () => props.order.number,
  () => {
    selectedTab.value = 'all';
  },
);

const statusCounts = computed(() => {
  const counts: Record<OrderItemStatus, number> = {
    matched: 0,
    pending: 0,
    unavailable: 0,
    excluded: 0,
  };
  for (const item of props.order.items) {
    counts[item.status] += 1;
  }
  return counts;
});

const availableTabs = computed(() => {
  const c = statusCounts.value;
  const nonZeroStatuses = (Object.keys(c) as OrderItemStatus[]).filter((k) => c[k] > 0);
  if (nonZeroStatuses.length <= 1) {
    return [];
  }

  const tabs: Array<{ key: ItemTabKey; label: string; count: number }> = [
    { key: 'all', label: 'Все', count: props.order.items.length },
  ];
  if (c.matched > 0) {
    tabs.push({ key: 'matched', label: 'Подобраны', count: c.matched });
  }
  if (c.pending > 0) {
    tabs.push({
      key: 'pending',
      label: isOrderCancelled.value ? 'Подбор прекращён' : 'В подборе',
      count: c.pending,
    });
  }
  if (c.unavailable > 0) {
    tabs.push({ key: 'unavailable', label: 'Нет в наличии', count: c.unavailable });
  }
  if (c.excluded > 0) {
    tabs.push({ key: 'excluded', label: 'Исключены', count: c.excluded });
  }
  return tabs;
});

watch(availableTabs, (tabs) => {
  if (tabs.length === 0) {
    selectedTab.value = 'all';
    return;
  }
  if (!tabs.some((t) => t.key === selectedTab.value)) {
    selectedTab.value = 'all';
  }
});

function isItemVisible(item: OrderItemDto): boolean {
  return selectedTab.value === 'all' || item.status === selectedTab.value;
}

function formatLineNumber(num: number): string {
  return String(num).padStart(2, '0');
}

function getRowAccentClass(item: OrderItemDto): string {
  if (item.status === 'excluded' || isOrderCancelled.value) {
    return 'bg-slate-50/70 text-slate-500';
  }
  if (item.status === 'pending') {
    return 'bg-amber-50/50 border-l-4 border-l-amber-400';
  }
  if (item.status === 'unavailable') {
    return 'bg-rose-50/40 border-l-4 border-l-rose-400';
  }
  return 'bg-white hover:bg-slate-50/60';
}

function getMobileCardClass(item: OrderItemDto): string {
  if (item.status === 'excluded' || isOrderCancelled.value) {
    return 'border-slate-200 bg-slate-50/70 text-slate-500';
  }
  if (item.status === 'pending') {
    return 'border-amber-200 border-l-4 border-l-amber-400 bg-amber-50/40';
  }
  if (item.status === 'unavailable') {
    return 'border-rose-200 border-l-4 border-l-rose-400 bg-rose-50/30';
  }
  return 'border-slate-200 bg-white';
}

const unestimatedActiveCount = computed(
  () => props.order.pendingCount + props.order.unavailableCount,
);
</script>

<template>
  <section
    class="rounded-xl border border-slate-200 bg-white overflow-hidden print-section-flat"
    aria-label="Товарные позиции заявки"
  >
    <!-- Заголовок секции и лаконичные табы по статусам строк (без CSV и чипов сроков — ADR-012) -->
    <div
      class="flex flex-col gap-3 border-b border-slate-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
    >
      <div>
        <h2 class="text-base font-semibold text-slate-900">
          Товарные позиции
          <span class="font-normal text-slate-500 tabular-nums">({{ order.totalCount }})</span>
        </h2>
        <p class="mt-0.5 text-xs text-slate-500">
          Сопоставление позиций вашей заявки с предложенной номенклатурой поставщика
        </p>
      </div>

      <div
        v-if="availableTabs.length > 0"
        class="flex flex-wrap items-center gap-1.5 print:hidden"
        role="tablist"
        aria-label="Фильтр позиций по статусу"
      >
        <button
          v-for="tab in availableTabs"
          :key="tab.key"
          type="button"
          role="tab"
          :aria-selected="selectedTab === tab.key"
          :class="[
            'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer',
            selectedTab === tab.key
              ? 'bg-blue-600 text-white shadow-2xs'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
          ]"
          @click="selectedTab = tab.key"
        >
          <span>{{ tab.label }}</span>
          <span
            :class="[
              'rounded px-1.5 py-0.5 text-[11px] tabular-nums leading-none',
              selectedTab === tab.key ? 'bg-blue-500 text-white' : 'bg-white text-slate-600',
            ]"
          >
            {{ tab.count }}
          </span>
        </button>
      </div>
    </div>

    <!-- Десктопная таблица (md+ и печать): широкая якорная колонка 45% без обрезки параметров -->
    <div class="hidden md:block print:block overflow-x-auto">
      <table class="w-full border-collapse text-left text-sm">
        <thead>
          <tr class="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
            <th scope="col" class="w-12 py-3 pl-5 pr-2 font-mono">№</th>
            <th scope="col" class="w-[45%] py-3 px-3">
              Ваша заявка → Подобрано поставщиком
            </th>
            <th scope="col" class="py-3 px-3 text-right">Кол-во</th>
            <th scope="col" class="py-3 px-3 text-right">Цена</th>
            <th scope="col" class="py-3 px-3 text-right">Сумма</th>
            <th scope="col" class="py-3 pl-3 pr-5 text-right">Отгрузка и статус</th>
          </tr>
        </thead>

        <tbody class="divide-y divide-slate-200">
          <tr
            v-for="item in order.items"
            v-show="isItemVisible(item)"
            :key="item.id"
            :class="['align-top transition-colors print:!table-row print-row-avoid', getRowAccentClass(item)]"
          >
            <td class="py-3.5 pl-5 pr-2 font-mono text-xs text-slate-500 tabular-nums">
              {{ formatLineNumber(item.lineNumber) }}
            </td>

            <!-- Широкая колонка сопоставления: сверху заявка клиента, снизу предложение + SKU -->
            <td class="py-3.5 px-3">
              <div class="text-xs text-slate-500">
                <span class="font-medium text-slate-400">Заявка:</span>
                <span :class="['ml-1 break-words', item.status === 'excluded' ? 'line-through' : 'text-slate-600']">
                  {{ item.clientName }}
                </span>
              </div>

              <div v-if="item.supplierName" class="mt-1 flex flex-wrap items-baseline gap-2">
                <span
                  :class="[
                    'font-medium break-words',
                    item.status === 'excluded' ? 'text-slate-500 line-through' : 'text-slate-900',
                  ]"
                >
                  <span class="text-blue-600 mr-1" aria-hidden="true">→</span>{{ item.supplierName }}
                </span>
                <span
                  v-if="item.supplierSku"
                  class="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700 ring-1 ring-inset ring-slate-200"
                >
                  {{ item.supplierSku }}
                </span>
              </div>

              <div
                v-else-if="item.status === 'excluded'"
                class="mt-1 text-xs text-slate-400"
              >
                Исключена из заказа (не входит в расчёт и поставку)
              </div>

              <div
                v-else-if="isOrderCancelled"
                class="mt-1 text-xs text-slate-500"
              >
                Подбор прекращён (заявка отменена)
              </div>

              <div
                v-else-if="item.status === 'pending'"
                class="mt-1 text-xs font-medium text-amber-800"
              >
                Менеджер подбирает товар поставщика и уточняет стоимость
              </div>

              <div
                v-else
                class="mt-1 text-xs font-medium text-rose-700"
              >
                {{ item.itemNote ?? 'Позиция отсутствует у поставщиков — требуется согласование аналога' }}
              </div>

              <div
                v-if="item.itemNote && item.supplierName"
                class="mt-1 text-xs text-slate-500"
              >
                Примечание: {{ item.itemNote }}
              </div>
            </td>

            <!-- Количество -->
            <td class="py-3.5 px-3 text-right whitespace-nowrap tabular-nums text-slate-800">
              {{ item.quantity }}&nbsp;{{ item.unit }}
            </td>

            <!-- Цена (никогда не показывает 0,00 ₽ для null) -->
            <td class="py-3.5 px-3 text-right whitespace-nowrap tabular-nums">
              <template v-if="item.unitPriceKopecks !== null">
                <span :class="item.status === 'excluded' || isOrderCancelled ? 'line-through text-slate-400' : 'text-slate-800'">
                  {{ formatKopecks(item.unitPriceKopecks) }}
                </span>
              </template>
              <template v-else>
                <div class="text-slate-400 font-medium">—</div>
                <div v-if="item.status !== 'excluded' && !isOrderCancelled" class="text-[11px] text-amber-700">
                  Уточняется
                </div>
              </template>
            </td>

            <!-- Сумма по строке -->
            <td class="py-3.5 px-3 text-right whitespace-nowrap tabular-nums">
              <template v-if="item.lineTotalKopecks !== null">
                <span
                  :class="[
                    'font-semibold',
                    item.status === 'excluded' || isOrderCancelled ? 'line-through text-slate-400' : 'text-slate-900',
                  ]"
                >
                  {{ formatKopecks(item.lineTotalKopecks) }}
                </span>
              </template>
              <template v-else>
                <div class="text-slate-400 font-medium">—</div>
                <div v-if="item.status !== 'excluded' && !isOrderCancelled" class="text-[11px] text-amber-700">
                  Уточняется
                </div>
              </template>
            </td>

            <!-- Срок отгрузки, статус строки и действие исключения/возврата -->
            <td class="py-3.5 pl-3 pr-5 text-right">
              <div class="text-xs text-slate-500">
                <template v-if="item.status === 'excluded' || isOrderCancelled">
                  Не поставляется
                </template>
                <template v-else-if="isOrderCompleted && item.status === 'matched'">
                  Доставлена
                </template>
                <template v-else-if="isOrderClosedWithIssue && item.status === 'matched'">
                  Поставка закрыта
                </template>
                <template v-else>
                  {{ item.shippingEta ?? 'Уточняется' }}
                </template>
              </div>

              <div class="mt-1.5 flex flex-col items-end gap-1.5">
                <span
                  v-if="isOrderCancelled && (item.status === 'pending' || item.status === 'unavailable')"
                  class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium leading-none text-slate-600 whitespace-nowrap"
                >
                  <span class="h-2 w-2 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
                  <span>Подбор прекращён</span>
                </span>
                <span
                  v-else-if="isOrderCompleted && item.status === 'matched'"
                  class="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium leading-none text-emerald-700 whitespace-nowrap"
                >
                  <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M3.5 8.5L6.5 11.5L12.5 4.5"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                  <span>Получена</span>
                </span>
                <StatusBadge v-else kind="item" :status="item.status" compact />

                <button
                  v-if="item.canExclude"
                  type="button"
                  :disabled="isMutating"
                  class="text-xs font-medium text-slate-500 underline decoration-slate-300 underline-offset-2 transition hover:text-rose-700 hover:decoration-rose-300 disabled:opacity-50 print:hidden cursor-pointer"
                  @click="emit('toggleItem', item.lineNumber, 'exclude')"
                >
                  Исключить
                </button>

                <button
                  v-else-if="item.canRestore"
                  type="button"
                  :disabled="isMutating"
                  class="text-xs font-semibold text-blue-600 underline decoration-blue-300 underline-offset-2 transition hover:text-blue-800 disabled:opacity-50 print:hidden cursor-pointer"
                  @click="emit('toggleItem', item.lineNumber, 'restore')"
                >
                  Вернуть в заявку
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Мобильные вертикальные карточки (375px, < md) без горизонтального скролла и обрезки -->
    <div class="divide-y divide-slate-200 p-3 space-y-3 md:hidden print:hidden">
      <article
        v-for="item in order.items"
        v-show="isItemVisible(item)"
        :key="item.id"
        :class="['rounded-xl border p-3.5 shadow-2xs', getMobileCardClass(item)]"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="font-mono text-xs font-semibold text-slate-500 tabular-nums">
              №{{ formatLineNumber(item.lineNumber) }}
            </span>
            <span
              v-if="item.supplierSku"
              class="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700 ring-1 ring-inset ring-slate-200"
            >
              {{ item.supplierSku }}
            </span>
          </div>

          <span
            v-if="isOrderCancelled && (item.status === 'pending' || item.status === 'unavailable')"
            class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium leading-none text-slate-600 whitespace-nowrap"
          >
            <span class="h-2 w-2 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
            <span>Подбор прекращён</span>
          </span>
          <span
            v-else-if="isOrderCompleted && item.status === 'matched'"
            class="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium leading-none text-emerald-700 whitespace-nowrap"
          >
            <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M3.5 8.5L6.5 11.5L12.5 4.5"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span>Получена</span>
          </span>
          <StatusBadge v-else kind="item" :status="item.status" compact />
        </div>

        <div class="mt-2.5 space-y-1.5 text-xs">
          <div class="text-slate-600 break-words">
            <span class="font-medium text-slate-400">Заявка:</span>
            <span :class="['ml-1', item.status === 'excluded' ? 'line-through' : '']">
              {{ item.clientName }}
            </span>
          </div>

          <div v-if="item.supplierName" class="text-sm font-semibold text-slate-900 break-words">
            <span class="text-blue-600 mr-1" aria-hidden="true">→</span>
            <span :class="item.status === 'excluded' || isOrderCancelled ? 'line-through text-slate-500 font-normal' : ''">
              {{ item.supplierName }}
            </span>
          </div>

          <div v-else-if="item.status === 'excluded'" class="text-slate-400">
            Исключена из заказа (не входит в расчёт и поставку)
          </div>

          <div v-else-if="isOrderCancelled" class="text-slate-500">
            Подбор прекращён (заявка отменена)
          </div>

          <div
            v-else-if="item.status === 'pending'"
            class="font-medium text-amber-800"
          >
            Менеджер подбирает товар поставщика и уточняет цену
          </div>

          <div v-else class="font-medium text-rose-700">
            {{ item.itemNote ?? 'Позиция отсутствует у поставщиков' }}
          </div>
        </div>

        <dl class="mt-3 grid grid-cols-2 gap-2 border-t border-slate-200/70 pt-2.5 text-xs">
          <div>
            <dt class="text-slate-400">Количество</dt>
            <dd class="font-medium text-slate-800 tabular-nums">
              {{ item.quantity }}&nbsp;{{ item.unit }}
            </dd>
          </div>
          <div class="text-right">
            <dt class="text-slate-400">Цена за ед.</dt>
            <dd class="font-medium text-slate-800 tabular-nums">
              <template v-if="item.unitPriceKopecks !== null">
                <span :class="item.status === 'excluded' || isOrderCancelled ? 'line-through text-slate-400' : ''">
                  {{ formatKopecks(item.unitPriceKopecks) }}
                </span>
              </template>
              <span v-else-if="item.status === 'excluded' || isOrderCancelled" class="text-slate-400">—</span>
              <span v-else class="text-amber-700">— (уточняется)</span>
            </dd>
          </div>
          <div>
            <dt class="text-slate-400">Отгрузка</dt>
            <dd class="text-slate-700">
              <template v-if="item.status === 'excluded' || isOrderCancelled">Не поставляется</template>
              <template v-else-if="isOrderCompleted && item.status === 'matched'">Доставлена</template>
              <template v-else-if="isOrderClosedWithIssue && item.status === 'matched'">Поставка закрыта</template>
              <template v-else>{{ item.shippingEta ?? 'Уточняется' }}</template>
            </dd>
          </div>
          <div class="text-right">
            <dt class="text-slate-400">Сумма</dt>
            <dd class="font-semibold text-slate-900 tabular-nums">
              <template v-if="item.lineTotalKopecks !== null">
                <span :class="item.status === 'excluded' || isOrderCancelled ? 'line-through text-slate-400 font-normal' : ''">
                  {{ formatKopecks(item.lineTotalKopecks) }}
                </span>
              </template>
              <span v-else-if="item.status === 'excluded' || isOrderCancelled" class="font-normal text-slate-400">—</span>
              <span v-else class="font-medium text-amber-700">— (уточняется)</span>
            </dd>
          </div>
        </dl>

        <div v-if="item.canExclude || item.canRestore" class="mt-3 border-t border-slate-200/70 pt-2.5">
          <button
            v-if="item.canExclude"
            type="button"
            :disabled="isMutating"
            class="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 disabled:opacity-50 cursor-pointer"
            @click="emit('toggleItem', item.lineNumber, 'exclude')"
          >
            Исключить позицию из заявки
          </button>
          <button
            v-else-if="item.canRestore"
            type="button"
            :disabled="isMutating"
            class="w-full rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
            @click="emit('toggleItem', item.lineNumber, 'restore')"
          >
            Вернуть позицию в заявку
          </button>
        </div>
      </article>
    </div>

    <!-- Подвал итогов по спецификации -->
    <div class="border-t border-slate-200 bg-slate-50 px-4 py-3.5 sm:px-5 print-row-avoid">
      <template v-if="isOrderCancelled">
        <div class="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <div class="text-xs sm:text-sm text-slate-600">
            Заявка отменена — подбор позиций и расчёт стоимости прекращены.
          </div>
          <div class="text-sm font-semibold text-slate-500 text-right">
            Не подлежит оплате
          </div>
        </div>
        <p v-if="order.processedCount > 0" class="mt-1 text-xs text-slate-500">
          Ранее оценённые позиции ({{ order.processedCount }} поз.) не участвуют в поставке.
        </p>
      </template>

      <template v-else>
        <div class="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <div class="text-xs sm:text-sm text-slate-700">
            <template v-if="order.processedCount > 0">
              Итого по <strong class="tabular-nums">{{ order.processedCount }}</strong> подобранным
              позициям (<span class="tabular-nums">{{ order.matchedQuantityTotal }}</span> ед.):
            </template>
            <template v-else>
              Подобранных позиций с зафиксированной ценой пока нет:
            </template>
          </div>

          <div class="text-base sm:text-lg font-bold text-slate-900 tabular-nums text-right">
            <template v-if="order.processedCount > 0">
              {{ formatKopecks(order.totalKopecks) }}
            </template>
            <span v-else class="text-sm font-semibold text-slate-500">— · Ожидает оценки</span>
          </div>
        </div>

        <p
          v-if="unestimatedActiveCount > 0"
          class="mt-1 text-xs text-amber-800"
        >
          + {{ unestimatedActiveCount }} поз. ({{ order.pendingQuantityTotal }} шт./ед.) ожидает
          оценки поставщика — итоговая сумма обновится после завершения подбора.
        </p>
        <p v-if="order.excludedCount > 0" class="mt-0.5 text-xs text-slate-500">
          Исключено покупателем из расчёта: {{ order.excludedCount }} поз.
        </p>
      </template>
    </div>
  </section>
</template>
