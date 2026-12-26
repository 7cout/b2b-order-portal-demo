<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useOrder } from '../composables/useOrder';

const route = useRoute();
const { demoOrganization, demoOrdersCatalog } = useOrder();

const isListView = computed(() => route.name === 'orders-list');
const ordersCount = computed(() => demoOrdersCatalog.value.length || 9);

const payerName = computed(() => demoOrganization.value?.name ?? 'ООО Учебный покупатель');
const payerInn = computed(() => demoOrganization.value?.inn ?? '0000000000');

function handlePrint(): void {
  window.print();
}
</script>

<template>
  <header class="border-b border-slate-200 bg-white print:border-slate-300">
    <div
      class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8"
    >
      <!-- Левая часть: Бренд поставщика и навигация -->
      <div class="flex flex-wrap items-center gap-3 sm:gap-5">
        <RouterLink
          to="/"
          class="group flex items-center gap-2.5 text-slate-900 focus:outline-none"
        >
          <span
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white shadow-xs transition group-hover:bg-blue-700 print:border print:border-slate-400 print:bg-white print:text-slate-900"
          >
            B2B
          </span>
          <div class="leading-tight">
            <div class="text-sm font-semibold text-slate-900">
              Кабинет покупателя
            </div>
            <div class="text-xs text-slate-500">
              ООО Учебный поставщик (вымышленная организация)
            </div>
          </div>
        </RouterLink>

        <nav class="flex items-center print:hidden" aria-label="Основная навигация">
          <RouterLink
            v-if="!isListView"
            to="/orders"
            class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900"
          >
            <span aria-hidden="true">←</span>
            <span>Все заявки ({{ ordersCount }})</span>
          </RouterLink>
          <RouterLink
            v-else
            to="/"
            class="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 transition hover:bg-blue-100"
          >
            <span aria-hidden="true">←</span>
            <span>К заявке № 853933</span>
          </RouterLink>
        </nav>
      </div>

      <!-- Правая часть: Организация покупателя и кнопка печати -->
      <div class="flex items-center gap-3 text-xs sm:text-sm">
        <div class="text-right leading-snug">
          <div class="font-medium text-slate-800">{{ payerName }}</div>
          <div class="font-mono text-xs text-slate-500">ИНН {{ payerInn }}</div>
        </div>

        <button
          v-if="!isListView"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 print:hidden cursor-pointer"
          title="Распечатать спецификацию заявки"
          @click="handlePrint"
        >
          <svg class="h-4 w-4 text-slate-500" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M6 7V3.5H14V7M6 15H4.5C3.67 15 3 14.33 3 13.5V9.5C3 8.67 3.67 8 4.5 8H15.5C16.33 8 17 8.67 17 9.5V13.5C17 14.33 16.33 15 15.5 15H14M6 12H14V16.5H6V12Z"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span class="hidden sm:inline">Печать</span>
        </button>
      </div>
    </div>
  </header>
</template>
