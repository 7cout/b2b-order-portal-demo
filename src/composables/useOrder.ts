import { ref } from 'vue';
import type {
  OrderActionRequest,
  OrderDetailDto,
  OrganizationDto,
  OrderSummaryDto,
} from '../../shared/schemas';
import { apiClient, ApiClientError } from '../api/client';
import { useToast } from './useToast';

/**
 * Общий реактивный реестр 9 демо-сценариев для DemoToolbar и AppHeader,
 * чтобы переключение и индикатор изменений синхронизировались мгновенно.
 */
const demoOrdersCatalog = ref<OrderSummaryDto[]>([]);
const demoOrganization = ref<OrganizationDto | null>(null);
const hasModifiedSessionOrders = ref(false);
const isMutatingGlobal = ref(false);
const currentOrder = ref<OrderDetailDto | null>(null);
const isLoadingOrder = ref(false);
const orderLoadError = ref<string | null>(null);
const sessionResetCounter = ref(0);

export function useOrder() {
  const toast = useToast();

  const order = currentOrder;
  const isLoading = isLoadingOrder;
  const loadError = orderLoadError;

  async function refreshDemoCatalog(): Promise<void> {
    try {
      const listRes = await apiClient.listOrders();
      demoOrdersCatalog.value = listRes.orders;
      demoOrganization.value = listRes.organization;
      hasModifiedSessionOrders.value = listRes.hasModifiedOrders;
    } catch {
      // Ошибка фонового обновления верхнего тулбара не должна ломать основной экран
    }
  }

  function syncOrderIntoCatalog(updated: OrderDetailDto): void {
    demoOrganization.value = updated.payer;
    if (demoOrdersCatalog.value.length === 0) {
      void refreshDemoCatalog();
      return;
    }

    demoOrdersCatalog.value = demoOrdersCatalog.value.map((entry) =>
      entry.number === updated.number
        ? {
            ...entry,
            isModified: updated.isModified,
            processingStatus: updated.processingStatus,
            paymentStatus: updated.paymentStatus,
            totalKopecks: updated.totalKopecks,
            paidKopecks: updated.paidKopecks,
            totalCount: updated.totalCount,
            activeCount: updated.activeCount,
            processedCount: updated.processedCount,
            pendingCount: updated.pendingCount,
            unavailableCount: updated.unavailableCount,
            excludedCount: updated.excludedCount,
            isPreliminaryTotal: updated.isPreliminaryTotal,
            hasInvoice: updated.invoice !== null,
            invoiceIsStale: updated.invoice?.isStale ?? false,
            hasCancelRequest: updated.hasCancelRequest,
            updatedAt: updated.updatedAt,
          }
        : entry,
    );
    hasModifiedSessionOrders.value = demoOrdersCatalog.value.some((entry) => entry.isModified);
  }

  async function loadOrder(orderNumber: string): Promise<void> {
    isLoading.value = true;
    loadError.value = null;
    try {
      const [loadedOrder] = await Promise.all([
        apiClient.getOrder(orderNumber),
        demoOrdersCatalog.value.length === 0 ? refreshDemoCatalog() : Promise.resolve(),
      ]);
      order.value = loadedOrder;
      syncOrderIntoCatalog(loadedOrder);
    } catch (err) {
      order.value = null;
      loadError.value =
        err instanceof ApiClientError
          ? err.message
          : 'Не удалось загрузить данные заявки. Повторите попытку.';
    } finally {
      isLoading.value = false;
    }
  }

  async function runGuardedMutation(
    orderNumber: string,
    mutateFn: () => Promise<OrderDetailDto>,
    successMessage: string,
  ): Promise<boolean> {
    if (isMutatingGlobal.value) {
      return false;
    }

    isMutatingGlobal.value = true;
    try {
      const updated = await mutateFn();
      order.value = updated;
      syncOrderIntoCatalog(updated);
      toast.success(successMessage);
      return true;
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'VERSION_CONFLICT') {
        toast.warning(
          'Заявка была изменена параллельно. Загружена актуальная версия данных.',
        );
        try {
          const fresh = await apiClient.getOrder(orderNumber);
          order.value = fresh;
          syncOrderIntoCatalog(fresh);
        } catch {
          // игнорируем вторичную ошибку
        }
        return false;
      }

      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Не удалось выполнить операцию. Попробуйте ещё раз.';
      toast.error(message);
      return false;
    } finally {
      isMutatingGlobal.value = false;
    }
  }

  async function performAction(
    payload: Omit<OrderActionRequest, 'expectedVersion'>,
    successMessage: string,
  ): Promise<boolean> {
    if (!order.value) return false;
    const current = order.value;
    return runGuardedMutation(
      current.number,
      () =>
        apiClient.executeAction(current.number, {
          ...payload,
          expectedVersion: current.version,
        }),
      successMessage,
    );
  }

  async function toggleOrderItem(
    lineNumber: number,
    operation: 'exclude' | 'restore',
  ): Promise<boolean> {
    if (!order.value) return false;
    const current = order.value;
    const successMsg =
      operation === 'exclude'
        ? `Позиция №${lineNumber} исключена из расчёта заявки`
        : `Позиция №${lineNumber} возвращена в заявку`;

    return runGuardedMutation(
      current.number,
      () =>
        apiClient.patchItem(current.number, lineNumber, {
          operation,
          expectedVersion: current.version,
        }),
      successMsg,
    );
  }

  async function submitComment(text: string): Promise<boolean> {
    if (!order.value) return false;
    const current = order.value;
    return runGuardedMutation(
      current.number,
      () =>
        apiClient.addComment(current.number, {
          text,
          expectedVersion: current.version,
        }),
      'Комментарий отправлен менеджеру',
    );
  }

  async function resetCurrentOrder(): Promise<boolean> {
    if (!order.value) return false;
    const current = order.value;
    return runGuardedMutation(
      current.number,
      () => apiClient.resetOrder(current.number),
      `Заявка № ${current.number} возвращена к исходному эталону`,
    );
  }

  async function resetAllSessionChanges(): Promise<boolean> {
    if (isMutatingGlobal.value) return false;
    isMutatingGlobal.value = true;
    try {
      const res = await apiClient.resetAllOrders();
      demoOrdersCatalog.value = res.orders;
      hasModifiedSessionOrders.value = false;
      sessionResetCounter.value += 1;
      if (order.value) {
        const fresh = await apiClient.getOrder(order.value.number);
        order.value = fresh;
      }
      toast.info('Все демо-заявки текущей сессии сброшены к исходному состоянию');
      return true;
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : 'Не удалось сбросить изменения сессии',
      );
      return false;
    } finally {
      isMutatingGlobal.value = false;
    }
  }

  return {
    order,
    isLoading,
    loadError,
    isMutating: isMutatingGlobal,
    demoOrdersCatalog,
    demoOrganization,
    hasModifiedSessionOrders,
    sessionResetCounter,
    refreshDemoCatalog,
    loadOrder,
    performAction,
    toggleOrderItem,
    submitComment,
    resetCurrentOrder,
    resetAllSessionChanges,
  };
}
