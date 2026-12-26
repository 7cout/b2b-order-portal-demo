<script setup lang="ts">
import { computed } from 'vue';
import {
  buildOrderStepper,
  type BadgeTone,
  type ProcessingStatus,
  type StepperItem,
} from '../../shared/statuses';

const props = defineProps<{
  processingStatus: ProcessingStatus;
}>();

const stepper = computed(() => buildOrderStepper(props.processingStatus));

const currentStep = computed<StepperItem>(() => {
  return (
    stepper.value.steps.find((s) => s.state === 'current') ??
    stepper.value.steps[stepper.value.steps.length - 1]
  );
});

const showWarningMark = computed(
  () =>
    props.processingStatus === 'clarification_needed' ||
    props.processingStatus === 'delivery_issue' ||
    props.processingStatus === 'cancelled',
);

const isCancelledStepper = computed(() => props.processingStatus === 'cancelled');

const progressPercent = computed(() => {
  if (props.processingStatus === 'completed' || props.processingStatus === 'closed_with_issue') {
    return 100;
  }
  if (props.processingStatus === 'cancelled') {
    return 100;
  }
  return Math.round((stepper.value.currentStepIndex / stepper.value.totalSteps) * 100);
});

const circleClasses: Record<BadgeTone, string> = {
  slate: 'border-slate-400 bg-slate-100 text-slate-700',
  amber: 'border-amber-500 bg-amber-50 text-amber-800 ring-4 ring-amber-500/15',
  sky: 'border-sky-500 bg-sky-50 text-sky-700 ring-4 ring-sky-500/15',
  emerald: 'border-emerald-500 bg-emerald-500 text-white',
  rose: 'border-rose-500 bg-rose-50 text-rose-700 ring-4 ring-rose-500/15',
};

const barToneClasses: Record<BadgeTone, string> = {
  slate: 'bg-slate-500',
  amber: 'bg-amber-500',
  sky: 'bg-sky-500',
  emerald: 'bg-emerald-500',
  rose: 'bg-rose-500',
};
</script>

<template>
  <div class="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 print-card-flat">
    <!-- Компактный мобильный степпер (375px, < md) -->
    <div class="md:hidden print:hidden">
      <div class="flex items-center justify-between gap-2 text-xs">
        <span class="font-semibold text-slate-800">
          Шаг {{ stepper.currentStepIndex }} из {{ stepper.totalSteps }} · {{ currentStep.label }}
        </span>
        <span v-if="currentStep.sublabel" class="text-slate-500">
          {{ currentStep.sublabel }}
        </span>
      </div>
      <div class="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          :class="['h-full rounded-full transition-all duration-300', barToneClasses[currentStep.tone]]"
          :style="{ width: `${progressPercent}%` }"
        />
      </div>
    </div>

    <!-- Строго линейный 6-шаговый степпер для десктопа (md+) и печати -->
    <ol class="hidden md:grid md:grid-cols-6 md:gap-2 print:grid print:grid-cols-6 print:gap-2" aria-label="Этапы обработки заявки">
      <li
        v-for="(step, idx) in stepper.steps"
        :key="step.key"
        :class="[
          'relative flex flex-col items-start',
          isCancelledStepper && step.state === 'upcoming' ? 'opacity-45' : '',
        ]"
      >
        <div class="flex w-full items-center">
          <!-- Круг индикатора шага -->
          <span
            v-if="step.state === 'completed'"
            :class="[
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold',
              step.tone === 'slate'
                ? 'border-slate-400 bg-slate-500 text-white print:bg-white print:text-slate-700 print:border-slate-500'
                : 'border-emerald-500 bg-emerald-500 text-white print:bg-emerald-50 print:text-emerald-700 print:border-emerald-600',
            ]"
          >
            <svg class="h-4 w-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M3.5 8.5L6.5 11.5L12.5 4.5"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </span>

          <span
            v-else-if="step.state === 'current'"
            :class="[
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold tabular-nums',
              circleClasses[step.tone],
            ]"
          >
            <template v-if="showWarningMark">!</template>
            <template v-else>{{ step.index }}</template>
          </span>

          <span
            v-else
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-xs font-medium text-slate-400 tabular-nums"
          >
            {{ step.index }}
          </span>

          <!-- Соединительная линия (border-t печатается даже при отключённых фонах браузера) -->
          <div
            v-if="idx < stepper.steps.length - 1"
            :class="[
              'mx-2 flex-1 border-t-2',
              step.state === 'completed' ? 'border-emerald-400' : 'border-slate-200',
            ]"
            aria-hidden="true"
          />
        </div>

        <div class="mt-2 pr-2">
          <div
            :class="[
              'text-xs font-semibold leading-snug',
              step.state === 'upcoming' ? 'text-slate-400' : 'text-slate-900',
            ]"
          >
            {{ step.label }}
          </div>
          <div
            v-if="step.sublabel"
            :class="[
              'mt-0.5 text-[11px] leading-tight',
              step.tone === 'rose'
                ? 'font-medium text-rose-700'
                : step.tone === 'amber'
                  ? 'font-medium text-amber-700'
                  : 'text-slate-500',
            ]"
          >
            {{ step.sublabel }}
          </div>
        </div>
      </li>
    </ol>
  </div>
</template>
