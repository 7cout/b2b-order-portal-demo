<script setup lang="ts">
import { ref } from 'vue';
import type { OrderDetailDto } from '../../shared/schemas';
import { ACTOR_LABELS, type ActorType } from '../../shared/statuses';

defineProps<{
  order: OrderDetailDto;
  isMutating: boolean;
}>();

const emit = defineEmits<{
  submitComment: [text: string, done: (ok: boolean) => void];
}>();

const commentText = ref('');
const validationMessage = ref<string | null>(null);

const mskFormatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function formatMoscowDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return `${mskFormatter.format(date)} МСК`;
}

const actorBadgeClasses: Record<ActorType, string> = {
  client: 'bg-blue-50 text-blue-700 ring-blue-200',
  manager: 'bg-amber-50 text-amber-800 ring-amber-200',
  system: 'bg-slate-100 text-slate-600 ring-slate-200',
};

function handleFormSubmit(): void {
  const trimmed = commentText.value.trim();
  if (trimmed.length === 0) {
    validationMessage.value = 'Введите текст сообщения менеджеру';
    return;
  }
  if (trimmed.length > 1000) {
    validationMessage.value = 'Комментарий не должен превышать 1000 символов';
    return;
  }
  validationMessage.value = null;

  emit('submitComment', trimmed, (ok) => {
    if (ok) {
      commentText.value = '';
    }
  });
}
</script>

<template>
  <section
    class="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 print-section-flat"
    aria-label="История обработки и комментарии менеджеру"
  >
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h2 class="text-base font-semibold text-slate-900">
        История событий и связь с менеджером
      </h2>
      <span class="text-xs text-slate-500">Время событий: Москва (МСК)</span>
    </div>

    <!-- Форма отправки комментария по активной заявке (скрыта при печати) -->
    <form
      v-if="order.canComment"
      class="mt-3.5 space-y-2 print:hidden"
      @submit.prevent="handleFormSubmit"
    >
      <label for="order-comment-input" class="sr-only">
        Комментарий или вопрос менеджеру
      </label>
      <textarea
        id="order-comment-input"
        v-model="commentText"
        rows="2"
        maxlength="1000"
        :disabled="isMutating"
        placeholder="Написать комментарий или уточнение менеджеру (например: контакт прораба на объекте, режим приёмки, вопрос по срокам)…"
        class="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-50"
      />

      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="text-xs">
          <span v-if="validationMessage" class="font-medium text-rose-600">
            {{ validationMessage }}
          </span>
          <span v-else class="text-slate-400 tabular-nums">
            {{ commentText.trim().length }} / 1000 симв.
          </span>
        </div>

        <button
          type="submit"
          :disabled="isMutating || commentText.trim().length === 0"
          class="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          Отправить комментарий
        </button>
      </div>
    </form>

    <div
      v-else
      class="mt-3 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500 print:hidden"
    >
      Заявка завершена и переведена в архив — добавление новых комментариев закрыто.
    </div>

    <!-- Хронологический список событий (от новых к старым, строго без v-html) -->
    <ol class="mt-5 relative border-l border-slate-200 ml-2.5 space-y-4">
      <li
        v-for="ev in order.events"
        :key="ev.id"
        class="ml-5 print-row-avoid"
      >
        <span
          :class="[
            'absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white',
            ev.actorType === 'client'
              ? 'bg-blue-600'
              : ev.actorType === 'manager'
                ? 'bg-amber-500'
                : 'bg-slate-400',
          ]"
          aria-hidden="true"
        />

        <div class="flex flex-wrap items-center gap-2 text-xs">
          <span
            :class="[
              'inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset',
              actorBadgeClasses[ev.actorType],
            ]"
          >
            {{ ACTOR_LABELS[ev.actorType] }}
          </span>
          <time :datetime="ev.createdAt" class="text-slate-400 tabular-nums">
            {{ formatMoscowDateTime(ev.createdAt) }}
          </time>
        </div>

        <div class="mt-1 text-sm font-medium text-slate-900">
          {{ ev.title }}
        </div>
        <p v-if="ev.description" class="mt-0.5 text-xs sm:text-sm leading-relaxed text-slate-600 whitespace-pre-line">
          {{ ev.description }}
        </p>
      </li>
    </ol>
  </section>
</template>
