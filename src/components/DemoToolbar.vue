<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useOrder } from '../composables/useOrder';

const route = useRoute();
const router = useRouter();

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

  if (selectedNumber === '853933') {
    void router.push('/');
  } else {
    void router.push(`/orders/${encodeURIComponent(selectedNumber)}`);
  }
}

async function handleResetSession(): Promise<void> {
  await resetAllSessionChanges();
}
</script>

<template>
  <div class="bg-slate-900 text-slate-100 border-b border-slate-800 print:hidden">
    <div
      class="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-2.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8"
    >
      <!-- Маркировка учебного демо-стенда -->
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <span
          class="inline-flex items-center gap-1.5 rounded bg-amber-400/15 px-2 py-0.5 font-semibold tracking-wide text-amber-300 ring-1 ring-inset ring-amber-400/30 uppercase"
        >
          Учебный демо-стенд
        </span>
        <span class="text-slate-300">
          Вымышленные реквизиты и документы · Не для реальных платежей
        </span>
      </div>

      <!-- Переключатель всех 9 демо-сценариев + ссылка в реестр + сброс сессии -->
      <div class="flex flex-wrap items-center gap-2.5 text-xs">
        <label for="demo-scenario-switcher" class="text-slate-300 font-medium shrink-0">
          Проверить состояние:
        </label>

        <select
          id="demo-scenario-switcher"
          :value="activeOrderNumber"
          :disabled="isMutating || demoOrdersCatalog.length === 0"
          class="min-w-0 max-w-full flex-1 sm:flex-initial rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-100 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:opacity-60"
          @change="handleScenarioChange"
        >
          <option v-if="activeOrderNumber === ''" value="" disabled>
            Выберите демо-заявку ({{ totalOrdersCount }})…
          </option>
          <option
            v-for="item in demoOrdersCatalog"
            :key="item.number"
            :value="item.number"
          >
            № {{ item.number }} — {{ item.scenarioTitle }}{{ item.isModified ? ' ● изменена' : '' }}
          </option>
        </select>

        <RouterLink
          to="/orders"
          class="inline-flex items-center rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 font-medium text-slate-200 transition hover:bg-slate-700 hover:text-white"
        >
          Все заявки ({{ totalOrdersCount }})
        </RouterLink>

        <button
          v-if="hasModifiedSessionOrders"
          type="button"
          :disabled="isMutating"
          class="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 font-medium text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50 cursor-pointer"
          @click="handleResetSession"
        >
          Сбросить изменения
        </button>
      </div>
    </div>
  </div>
</template>
