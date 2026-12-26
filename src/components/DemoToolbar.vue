<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useOrder } from '../composables/useOrder';

const route = useRoute();
const router = useRouter();
const isMobileMenuOpen = ref(false);

const {
  demoOrdersCatalog,
  hasModifiedSessionOrders,
  isMutating,
  refreshDemoCatalog,
  resetAllSessionChanges,
} = useOrder();

onMounted(() => {
  if (demoOrdersCatalog.value.length === 0) {
    void refreshDemoCatalog();
  }
});

const activeOrderNumber = computed<string>(() => {
  if (route.name === 'home-reference-order') {
    return '853933';
  }
  if (route.name === 'order-detail' && typeof route.params.number === 'string') {
    return route.params.number;
  }
  return '';
});

const totalOrdersCount = computed(() => demoOrdersCatalog.value.length || 9);

function handleScenarioChange(event: Event): void {
  const select = event.target as HTMLSelectElement;
  const selectedNumber = select.value;
  if (!selectedNumber) return;

  isMobileMenuOpen.value = false;
  if (selectedNumber === '853933') {
    void router.push('/');
  } else {
    void router.push(`/orders/${encodeURIComponent(selectedNumber)}`);
  }
}

async function handleResetSession(): Promise<void> {
  await resetAllSessionChanges();
  isMobileMenuOpen.value = false;
}
</script>

<template>
  <div class="bg-slate-900 text-slate-100 border-b border-slate-800 print:hidden">
    <div class="mx-auto max-w-7xl px-4 py-2 sm:px-6 lg:px-8">
      <!-- Десктоп / планшет (sm+): одна компактная строка -->
      <div class="hidden sm:flex sm:items-center sm:justify-between sm:gap-4 text-xs">
        <div class="flex items-center gap-2 min-w-0">
          <span
            class="inline-flex shrink-0 items-center rounded bg-amber-400/15 px-2 py-0.5 font-semibold text-amber-300 ring-1 ring-inset ring-amber-400/30"
          >
            Учебный демо-стенд
          </span>
          <span class="truncate text-slate-300">
            Вымышленные реквизиты · Не для реальных платежей
          </span>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <label for="demo-scenario-switcher" class="text-slate-300 font-medium">
            Демо:
          </label>
          <select
            id="demo-scenario-switcher"
            :value="activeOrderNumber"
            :disabled="isMutating || demoOrdersCatalog.length === 0"
            class="max-w-xs rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-100 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:opacity-60"
            @change="handleScenarioChange"
          >
            <option v-if="activeOrderNumber === ''" value="" disabled>
              Выбрать состояние ({{ totalOrdersCount }})…
            </option>
            <option
              v-for="item in demoOrdersCatalog"
              :key="item.number"
              :value="item.number"
            >
              № {{ item.number }} — {{ item.scenarioTitle }}{{ item.isModified ? ' ●' : '' }}
            </option>
          </select>

          <button
            v-if="hasModifiedSessionOrders"
            type="button"
            :disabled="isMutating"
            class="inline-flex items-center rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-medium text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50 cursor-pointer"
            @click="handleResetSession"
          >
            Сбросить
          </button>
        </div>
      </div>

      <!-- Мобильный (375px, < sm): одна компактная строка, переключатель по кнопке «Демо ▾» -->
      <div class="sm:hidden text-xs">
        <div class="flex items-center justify-between gap-2">
          <span class="font-medium text-amber-300">
            Учебный стенд · Не для платежей
          </span>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 font-medium text-slate-100 cursor-pointer"
            :aria-expanded="isMobileMenuOpen"
            @click="isMobileMenuOpen = !isMobileMenuOpen"
          >
            <span>Демо</span>
            <span v-if="hasModifiedSessionOrders" class="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
            <span aria-hidden="true">{{ isMobileMenuOpen ? '▴' : '▾' }}</span>
          </button>
        </div>

        <div v-if="isMobileMenuOpen" class="mt-2 flex flex-col gap-2 border-t border-slate-800 pt-2">
          <select
            aria-label="Выбрать демо-состояние"
            :value="activeOrderNumber"
            :disabled="isMutating || demoOrdersCatalog.length === 0"
            class="w-full rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-100 focus:border-blue-400 focus:outline-none"
            @change="handleScenarioChange"
          >
            <option v-if="activeOrderNumber === ''" value="" disabled>
              Выбрать состояние ({{ totalOrdersCount }})…
            </option>
            <option
              v-for="item in demoOrdersCatalog"
              :key="item.number"
              :value="item.number"
            >
              № {{ item.number }} — {{ item.scenarioTitle }}{{ item.isModified ? ' ●' : '' }}
            </option>
          </select>

          <button
            v-if="hasModifiedSessionOrders"
            type="button"
            :disabled="isMutating"
            class="w-full rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 font-medium text-amber-200 cursor-pointer"
            @click="handleResetSession"
          >
            Сбросить изменения
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
