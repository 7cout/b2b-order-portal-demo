import type { OrganizationDto } from '../../shared/schemas.js';
import type {
  ActorType,
  PaymentStatus,
  ProcessingStatus,
} from '../../shared/statuses.js';
import type { DomainEventDraft } from '../domain/fsm.js';
import type { DomainInvoice, DomainOrderItem } from '../domain/order.js';

export interface StoredOrderEvent {
  id: string;
  actorType: ActorType;
  eventType: string;
  title: string;
  description: string | null;
  createdAt: string;
}

export interface StoredOrderAggregate {
  id: string;
  orderNumber: string;
  organizationId: string;
  sessionId: string | null;
  supplierName: string;
  scenarioTitle: string;
  processingStatus: ProcessingStatus;
  paymentStatus: PaymentStatus;
  currency: 'RUB';
  paidKopecks: number;
  processingNote: string | null;
  clarificationQuestion: string | null;
  resolutionNote: string | null;
  vatNote: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  payer: OrganizationDto;
  items: DomainOrderItem[];
  invoice: DomainInvoice | null;
  events: StoredOrderEvent[];
}

export interface StoredOrderListEntry {
  id: string;
  orderNumber: string;
  organizationId: string;
  sessionId: string | null;
  supplierName: string;
  scenarioTitle: string;
  processingStatus: ProcessingStatus;
  paymentStatus: PaymentStatus;
  currency: 'RUB';
  paidKopecks: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  items: DomainOrderItem[];
  invoice: DomainInvoice | null;
  hasCancelRequest: boolean;
}

export interface OrderMutationPlan {
  processingStatus: ProcessingStatus;
  paymentStatus: PaymentStatus;
  updatedItems: DomainOrderItem[];
  event: DomainEventDraft;
}

export interface OrderRepository {
  getOrganization(organizationId: string): Promise<OrganizationDto | null>;

  listEffectiveOrders(
    organizationId: string,
    sessionId: string | null,
  ): Promise<StoredOrderListEntry[]>;

  getEffectiveOrder(
    organizationId: string,
    orderNumber: string,
    sessionId: string | null,
  ): Promise<StoredOrderAggregate | null>;

  mutateOrderWithCow(params: {
    organizationId: string;
    orderNumber: string;
    sessionId: string;
    expectedVersion: number;
    planFn: (current: StoredOrderAggregate) => OrderMutationPlan;
  }): Promise<StoredOrderAggregate>;

  resetSessionOrder(
    organizationId: string,
    orderNumber: string,
    sessionId: string | null,
  ): Promise<StoredOrderAggregate | null>;

  resetAllSessionOrders(
    organizationId: string,
    sessionId: string | null,
  ): Promise<number>;
}
