<script setup lang="ts">
import { computed, ref } from 'vue';
import { formatKopecks } from '../../shared/money';
import type { OrderDetailDto } from '../../shared/schemas';
import { useToast } from '../composables/useToast';

const props = defineProps<{
  order: OrderDetailDto;
}>();

const toast = useToast();
const isPayerOpenOnMobile = ref(false);

const isCancelled = computed(() => props.order.processingStatus === 'cancelled');

const unestimatedCount = computed(
  () => props.order.pendingCount + props.order.unavailableCount,
);

const totalHeadingLabel = computed(() => {
  const o = props.order;
  if (o.processingStatus === 'cancelled') {
    return `Заявка отменена (${o.totalCount} поз.)`;
  }
  if (o.processedCount === 0) {
    return `Стоимость уточняется (в работе ${o.activeCount} поз.)`;
  }
  if (o.isPreliminaryTotal) {
    return `Предварительный итог (${o.processedCount} из ${o.activeCount} активных позиций)`;
  }
  return `Итоговая сумма заказа (${o.processedCount} поз.)`;
});

const paymentProgressPercent = computed(() => {
  if (props.order.totalKopecks <= 0 || props.order.paidKopecks <= 0) {
    return 0;
  }
  return Math.min(
    100,
    Math.round((props.order.paidKopecks / props.order.totalKopecks) * 100),
  );
});

async function copyPayerDetails(): Promise<void> {
  const p = props.order.payer;
  const text = `${p.name}\nИНН ${p.inn} / КПП ${p.kpp}\nАдрес: ${p.address}\nE-mail: ${p.email}`;
  try {
    await navigator.clipboard.writeText(text);
    toast.success('Реквизиты плательщика скопированы в буфер обмена');
  } catch {
    toast.info(`${p.name}, ИНН ${p.inn}, КПП ${p.kpp}`);
  }
}
</script>

<template>
  <div class="grid grid-cols-1 gap-4 lg:grid-cols-2 print:grid-cols-2 print:gap-3">
    <!-- Карточка 1: Итог и счёт (единственное место кнопок PDF — ADR-012) -->
    <section
      class="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 sm:p-5 print-card-flat"
      aria-label="Итоговая сумма и счёт на оплату"
    >
      <div>
        <div class="text-xs font-semibold tracking-wide text-slate-500 uppercase">
          Итог и счёт
        </div>

        <div class="mt-2 text-xs font-medium text-slate-600">
          {{ totalHeadingLabel }}
        </div>

        <!-- Главная сумма (для cancelled без ложного «Ожидает оценки», для 0 matched без «0,00 ₽») -->
        <div class="mt-1 flex flex-wrap items-baseline gap-2.5">
          <template v-if="isCancelled">
            <span
              v-if="order.processedCount > 0"
              class="text-2xl font-bold tracking-tight text-slate-400 line-through tabular-nums sm:text-3xl"
            >
              {{ formatKopecks(order.totalKopecks) }}
            </span>
            <span
              v-else
              class="text-xl font-semibold text-slate-500 sm:text-2xl"
            >
              — · Заявка отменена
            </span>
            <span
              class="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-200"
            >
              Не подлежит оплате
            </span>
          </template>

          <template v-else>
            <span
              v-if="order.processedCount > 0"
              class="text-2xl font-bold tracking-tight text-slate-900 tabular-nums sm:text-3xl"
            >
              {{ formatKopecks(order.totalKopecks) }}
            </span>
            <span
              v-else
              class="text-xl font-semibold text-slate-500 sm:text-2xl"
            >
              — · Ожидает оценки
            </span>

            <span
              v-if="order.isPreliminaryTotal && order.processedCount > 0"
              class="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200"
            >
              Предварительный расчёт
            </span>
          </template>
        </div>

        <!-- Примечание по НДС и неоценённым позициям -->
        <p v-if="isCancelled" class="mt-2 text-xs leading-relaxed text-slate-500">
          Расчёт стоимости и подбор позиций закрыты в связи с отменой заявки.
        </p>
        <p v-else class="mt-2 text-xs leading-relaxed text-slate-600">
          {{ order.vatNote }}
          <template v-if="unestimatedCount > 0">
            <span class="font-medium text-amber-800">
              Не включено в итог: {{ unestimatedCount }} поз. ({{ order.pendingQuantityTotal }} шт./ед.) в подборе — сумма изменится после оценки.
            </span>
          </template>
        </p>

        <!-- Прогресс частичной или полной оплаты -->
        <div
          v-if="order.paidKopecks > 0 && order.totalKopecks > 0"
          class="mt-3.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-600">Зачислено по выписке:</span>
            <span class="font-semibold text-slate-900 tabular-nums">
              {{ formatKopecks(order.paidKopecks) }}
            </span>
          </div>
          <div
            v-if="order.remainingKopecks > 0"
            class="mt-1 flex items-center justify-between gap-2"
          >
            <span class="text-slate-600">Остаток к доплате:</span>
            <span class="font-semibold text-amber-800 tabular-nums">
              {{ formatKopecks(order.remainingKopecks) }}
            </span>
          </div>
          <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              class="h-full rounded-full bg-emerald-500 transition-all"
              :style="{ width: `${paymentProgressPercent}%` }"
            />
          </div>
        </div>
      </div>

      <!-- Блок PDF-счёта -->
      <div class="mt-4 border-t border-slate-100 pt-4">
        <template v-if="isCancelled">
          <div class="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600">
            <template v-if="order.invoice">
              Счёт <span class="font-mono font-semibold text-slate-700">{{ order.invoice.number }}</span>
              аннулирован в связи с отменой заявки и не подлежит оплате.
            </template>
            <template v-else>
              Заявка отменена — счёт на оплату не выставлялся и не требуется.
            </template>
          </div>
        </template>

        <template v-else-if="order.invoice">
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div class="text-slate-700">
              Счёт
              <span class="font-mono font-semibold text-slate-900">{{ order.invoice.number }}</span>
              <span class="text-slate-500">
                · на {{ order.invoice.includedItemsCount }} подобр. поз.
                ({{ formatKopecks(order.invoice.amountKopecks) }})
              </span>
            </div>
            <span
              v-if="order.invoice.isStale"
              class="inline-flex items-center rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900"
            >
              Требует перевыставления
            </span>
          </div>

          <p
            v-if="order.invoice.isStale"
            class="mt-1.5 text-xs leading-relaxed text-amber-800"
          >
            Предварительный счёт сформирован на {{ formatKopecks(order.invoice.amountKopecks) }},
            а текущий состав заявки составляет {{ formatKopecks(order.totalKopecks) }}.
          </p>

          <div class="mt-3 flex flex-wrap items-center gap-2.5 print:hidden">
            <a
              :href="order.invoice.downloadUrl"
              :download="order.invoice.filename"
              class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-2xs transition hover:border-slate-400 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            >
              <svg class="h-4 w-4 text-blue-600" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path
                  d="M10 3.5V12.5M10 12.5L6.5 9M10 12.5L13.5 9M4 15.5H16"
                  stroke="currentColor"
                  stroke-width="1.7"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <span>Скачать счёт PDF</span>
            </a>

            <a
              :href="order.invoice.inlineUrl"
              target="_blank"
              rel="noopener"
              class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            >
              <span>Открыть PDF</span>
              <span aria-hidden="true">↗</span>
            </a>
          </div>

          <p v-if="order.invoice.note" class="mt-2.5 text-[11px] leading-snug text-slate-500">
            ℹ {{ order.invoice.note }}
          </p>
        </template>

        <template v-else>
          <div class="rounded-lg bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
            Счёт на оплату ещё не выставлен — документ появится здесь после оценки позиций менеджером.
          </div>
        </template>
      </div>
    </section>

    <!-- Карточка 2: Плательщик и условия -->
    <section
      class="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 sm:p-5 print-card-flat"
      aria-label="Реквизиты плательщика и условия поставки"
    >
      <div>
        <div class="flex items-center justify-between gap-2">
          <div class="text-xs font-semibold tracking-wide text-slate-500 uppercase">
            Плательщик и условия
          </div>

          <div class="flex items-center gap-2 print:hidden">
            <button
              type="button"
              class="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
              @click="copyPayerDetails"
            >
              Копировать
            </button>
            <button
              type="button"
              class="rounded border border-slate-200 px-2 py-0.5 text-xs text-slate-600 sm:hidden cursor-pointer"
              :aria-expanded="isPayerOpenOnMobile"
              @click="isPayerOpenOnMobile = !isPayerOpenOnMobile"
            >
              {{ isPayerOpenOnMobile ? 'Свернуть' : 'Реквизиты' }}
            </button>
          </div>
        </div>

        <!-- Ключевая информация видна сразу на всех экранах -->
        <div class="mt-2">
          <div class="text-base font-semibold text-slate-900">
            {{ order.payer.name }}
          </div>
          <div class="mt-0.5 font-mono text-xs text-slate-600">
            ИНН {{ order.payer.inn }} · КПП {{ order.payer.kpp }}
          </div>
        </div>

        <!-- Срок отгрузки всегда виден и на мобильном, и на десктопе -->
        <dl class="mt-3 space-y-2 text-xs">
          <div class="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
            <dt class="text-slate-500">Срок отгрузки:</dt>
            <dd class="font-medium text-slate-900 sm:text-right">
              {{ order.shippingSummary }}
            </dd>
          </div>

          <div
            :class="[
              'space-y-2 pt-1 border-t border-slate-100',
              isPayerOpenOnMobile ? 'block' : 'hidden sm:block print:block',
            ]"
          >
            <div class="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
              <dt class="text-slate-500">Адрес и e-mail:</dt>
              <dd class="text-slate-700 sm:text-right">
                {{ order.payer.address }} · {{ order.payer.email }}
              </dd>
            </div>
            <div class="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
              <dt class="text-slate-500">Поставщик:</dt>
              <dd class="text-slate-700 sm:text-right">
                {{ order.supplierName }}
              </dd>
            </div>
          </div>
        </dl>
      </div>

      <p
        v-if="order.payer.note"
        class="mt-4 border-t border-slate-100 pt-3 text-[11px] leading-snug text-slate-500"
      >
        ℹ {{ order.payer.note }}
      </p>
    </section>
  </div>
</template>
