<script setup lang="ts">
import { useToast, type ToastVariant } from '../composables/useToast';

const { toasts, dismissToast } = useToast();

const variantStyles: Record<ToastVariant, string> = {
  success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  info: 'border-slate-200 bg-white text-slate-800',
  warning: 'border-amber-300 bg-amber-50 text-amber-900',
  error: 'border-rose-300 bg-rose-50 text-rose-900',
};
</script>

<template>
  <div
    class="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2 print:hidden"
    aria-live="polite"
  >
    <div
      v-for="item in toasts"
      :key="item.id"
      :class="[
        'pointer-events-auto flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs sm:text-sm shadow-lg',
        variantStyles[item.variant],
      ]"
      role="status"
    >
      <p class="leading-snug font-medium">{{ item.message }}</p>
      <button
        type="button"
        class="shrink-0 rounded p-0.5 opacity-70 transition hover:opacity-100 cursor-pointer"
        aria-label="Закрыть уведомление"
        @click="dismissToast(item.id)"
      >
        ✕
      </button>
    </div>
  </div>
</template>
