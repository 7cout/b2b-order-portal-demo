<script setup lang="ts">
import { computed } from 'vue';
import {
  ITEM_STATUS_META,
  PAYMENT_STATUS_META,
  PROCESSING_STATUS_META,
  type BadgeTone,
  type OrderItemStatus,
  type PaymentStatus,
  type ProcessingStatus,
} from '../../shared/statuses';

const props = withDefaults(
  defineProps<{
    kind: 'processing' | 'payment' | 'item';
    status: ProcessingStatus | PaymentStatus | OrderItemStatus;
    suffix?: string;
    compact?: boolean;
  }>(),
  {
    suffix: undefined,
    compact: false,
  },
);

const meta = computed(() => {
  if (props.kind === 'processing') {
    return PROCESSING_STATUS_META[props.status as ProcessingStatus];
  }
  if (props.kind === 'payment') {
    return PAYMENT_STATUS_META[props.status as PaymentStatus];
  }
  return ITEM_STATUS_META[props.status as OrderItemStatus];
});

const toneClasses: Record<BadgeTone, string> = {
  slate: 'bg-slate-100 text-slate-700 border-slate-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  sky: 'bg-sky-50 text-sky-700 border-sky-200',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  rose: 'bg-rose-50 text-rose-700 border-rose-200',
};

const dotClasses: Record<BadgeTone, string> = {
  slate: 'bg-slate-400',
  amber: 'bg-amber-500',
  sky: 'bg-sky-500',
  emerald: 'bg-emerald-500',
  rose: 'bg-rose-500',
};

const displayLabel = computed(() =>
  props.compact ? meta.value.shortLabel : meta.value.label,
);
</script>

<template>
  <span
    :class="[
      'inline-flex items-center gap-1.5 rounded-full border font-medium leading-none whitespace-nowrap',
      compact ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-xs sm:text-sm',
      toneClasses[meta.tone],
    ]"
    :title="meta.description"
  >
    <!-- Иконка-галочка для успешных финалов, крестик для отмены/недоступности, восклицание для инцидента, точка для рабочих состояний -->
    <svg
      v-if="status === 'completed' || status === 'paid' || status === 'matched'"
      class="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3.5 8.5L6.5 11.5L12.5 4.5"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
    <svg
      v-else-if="status === 'cancelled' || status === 'unavailable'"
      class="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
      />
    </svg>
    <svg
      v-else-if="status === 'delivery_issue' || status === 'clarification_needed'"
      class="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.6" />
      <path d="M8 5V8.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      <circle cx="8" cy="11.2" r="0.9" fill="currentColor" />
    </svg>
    <span
      v-else
      :class="['h-2 w-2 shrink-0 rounded-full', dotClasses[meta.tone]]"
      aria-hidden="true"
    />
    <span>{{ displayLabel }}</span>
    <span v-if="suffix" class="tabular-nums opacity-85">({{ suffix }})</span>
  </span>
</template>
