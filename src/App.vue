<script setup lang="ts">
import AppHeader from './components/AppHeader.vue';
import DemoToolbar from './components/DemoToolbar.vue';
import ToastContainer from './components/ToastContainer.vue';
</script>

<template>
  <div class="min-h-screen flex flex-col bg-slate-50 text-slate-900">
    <!-- Верхняя демо-плашка над основной шапкой кабинета (ADR-012) -->
    <DemoToolbar />

    <!-- Основная шапка B2B-кабинета покупателя -->
    <AppHeader />

    <!-- Контент страницы -->
    <div class="flex-1">
      <RouterView />
    </div>

    <!-- Сдержанный подвал учебного стенда -->
    <footer class="mt-8 border-t border-slate-200 bg-white py-4 text-xs text-slate-500 print:border-slate-300">
      <div class="mx-auto flex max-w-7xl flex-col gap-1 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <span>
          B2B-кабинет покупателя · ООО Учебный поставщик (вымышленная организация)
        </span>
        <span>
          Учебные данные и счёт DEMO-853933 не предназначены для реальных платежей
        </span>
      </div>
    </footer>

    <ToastContainer />
  </div>
</template>
