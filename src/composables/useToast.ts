import { readonly, ref } from 'vue';

export type ToastVariant = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: number;
  variant: ToastVariant;
  message: string;
}

const toasts = ref<ToastItem[]>([]);
let nextToastId = 1;
const activeTimers = new Map<number, ReturnType<typeof setTimeout>>();

export function useToast() {
  function dismissToast(id: number): void {
    const timer = activeTimers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      activeTimers.delete(id);
    }
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }

  function pushToast(message: string, variant: ToastVariant = 'info', durationMs = 4800): number {
    const id = nextToastId++;
    toasts.value = [...toasts.value.slice(-3), { id, variant, message }];

    if (durationMs > 0) {
      const timer = setTimeout(() => {
        activeTimers.delete(id);
        toasts.value = toasts.value.filter((t) => t.id !== id);
      }, durationMs);
      activeTimers.set(id, timer);
    }

    return id;
  }

  return {
    toasts: readonly(toasts),
    pushToast,
    dismissToast,
    success: (msg: string) => pushToast(msg, 'success'),
    info: (msg: string) => pushToast(msg, 'info'),
    warning: (msg: string) => pushToast(msg, 'warning', 6500),
    error: (msg: string) => pushToast(msg, 'error', 6500),
  };
}
