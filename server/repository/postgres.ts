import crypto from 'node:crypto';
import type pg from 'pg';
import { parseSafeKopecks } from '../../shared/money.js';
import type { OrganizationDto } from '../../shared/schemas.js';
import type {
  ActorType,
  OrderItemStatus,
  PaymentStatus,
  PreviousOrderItemStatus,
  ProcessingStatus,
} from '../../shared/statuses.js';
import { pool } from '../db/pool.js';
import { txManager, type DbClient } from '../db/tx.js';
import { NotFoundError, VersionConflictError } from '../domain/errors.js';
import type { DomainInvoice, DomainOrderItem } from '../domain/order.js';
import type {
  OrderMutationPlan,
  OrderRepository,
  StoredOrderAggregate,
  StoredOrderEvent,
  StoredOrderListEntry,
} from './types.js';

export { parseSafeKopecks };

interface OrganizationRow {
  id: string;
  name: string;
  inn: string;
  kpp: string;
  address: string;
  email: string;
  is_fictional: boolean;
  note: string | null;
}

interface OrderRow {
  id: string;
  order_number: string;
  organization_id: string;
  session_id: string | null;
  supplier_name: string;
  scenario_title: string;
  processing_status: ProcessingStatus;
  payment_status: PaymentStatus;
  currency: 'RUB';
  paid_kopecks: string | number;
  processing_note: string | null;
  clarification_question: string | null;
  resolution_note: string | null;
  vat_note: string;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface OrderItemRow {
  id: string;
  order_id: string;
  line_number: number;
  client_name: string;
  supplier_name: string | null;
  supplier_sku: string | null;
  quantity: number;
  unit: string;
  unit_price_kopecks: string | number | null;
  line_total_kopecks: string | number | null;
  shipping_eta: string | null;
  status: OrderItemStatus;
  previous_status: PreviousOrderItemStatus | null;
  item_note: string | null;
}

interface InvoiceRow {
  id: string;
  order_id: string;
  invoice_number: string;
  filename: string;
  asset_key: string;
  amount_kopecks: string | number;
  included_items_count: number;
  is_training: boolean;
  note: string | null;
  issued_at: Date | string;
}

interface OrderEventRow {
  id: string;
  order_id: string;
  actor_type: ActorType;
  event_type: string;
  title: string;
  description: string | null;
  created_at: Date | string;
}

function toIsoString(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function mapOrganizationRow(row: OrganizationRow): OrganizationDto {
  return {
    id: row.id,
    name: row.name,
    inn: row.inn,
    kpp: row.kpp,
    address: row.address,
    email: row.email,
    isFictional: row.is_fictional,
    note: row.note,
  };
}

function mapOrderItemRow(row: OrderItemRow): DomainOrderItem {
  return {
    id: row.id,
    lineNumber: row.line_number,
    clientName: row.client_name,
    supplierName: row.supplier_name,
    supplierSku: row.supplier_sku,
    quantity: row.quantity,
    unit: row.unit,
    unitPriceKopecks:
      row.unit_price_kopecks === null ? null : parseSafeKopecks(row.unit_price_kopecks),
    lineTotalKopecks:
      row.line_total_kopecks === null ? null : parseSafeKopecks(row.line_total_kopecks),
    shippingEta: row.shipping_eta,
    status: row.status,
    previousStatus: row.previous_status,
    itemNote: row.item_note,
  };
}

function mapInvoiceRow(row: InvoiceRow): DomainInvoice {
  return {
    id: row.id,
    invoiceNumber: row.invoice_number,
    filename: row.filename,
    assetKey: row.asset_key,
    amountKopecks: parseSafeKopecks(row.amount_kopecks),
    includedItemsCount: row.included_items_count,
    isTraining: row.is_training,
    note: row.note,
    issuedAt: toIsoString(row.issued_at),
  };
}

function mapOrderEventRow(row: OrderEventRow): StoredOrderEvent {
  return {
    id: row.id,
    actorType: row.actor_type,
    eventType: row.event_type,
    title: row.title,
    description: row.description,
    createdAt: toIsoString(row.created_at),
  };
}

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === '23505'
  );
}

const CANONICAL_DEMO_ORDER: readonly string[] = [
  '853933',
  '853945',
  '853940',
  '853918',
  '853890',
  '853874',
  '853812',
  '853780',
  '853799',
];

function sortOrdersCanonically<T extends { orderNumber: string }>(orders: T[]): T[] {
  return [...orders].sort((a, b) => {
    const idxA = CANONICAL_DEMO_ORDER.indexOf(a.orderNumber);
    const idxB = CANONICAL_DEMO_ORDER.indexOf(b.orderNumber);
    if (idxA !== -1 && idxB !== -1) {
      return idxA - idxB;
    }
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return b.orderNumber.localeCompare(a.orderNumber);
  });
}

export class PostgresOrderRepository implements OrderRepository {
  public async getOrganization(organizationId: string): Promise<OrganizationDto | null> {
    const res = await pool.query<OrganizationRow>(
      `SELECT id, name, inn, kpp, address, email, is_fictional, note
       FROM organizations
       WHERE id = $1`,
      [organizationId],
    );
    return res.rows[0] ? mapOrganizationRow(res.rows[0]) : null;
  }

  public async listEffectiveOrders(
    organizationId: string,
    sessionId: string | null,
  ): Promise<StoredOrderListEntry[]> {
    const ordersRes =
      sessionId === null
        ? await pool.query<OrderRow>(
            `SELECT *
             FROM orders
             WHERE organization_id = $1 AND session_id IS NULL`,
            [organizationId],
          )
        : await pool.query<OrderRow>(
            `SELECT DISTINCT ON (order_number) *
             FROM orders
             WHERE organization_id = $1
               AND (session_id IS NULL OR session_id = $2)
             ORDER BY order_number, (session_id IS NOT NULL) DESC`,
            [organizationId, sessionId],
          );

    if (ordersRes.rows.length === 0) {
      return [];
    }

    const orderIds = ordersRes.rows.map((row) => row.id);

    const [itemsRes, invoicesRes, cancelReqRes] = await Promise.all([
      pool.query<OrderItemRow>(
        `SELECT *
         FROM order_items
         WHERE order_id = ANY($1::uuid[])
         ORDER BY line_number ASC`,
        [orderIds],
      ),
      pool.query<InvoiceRow>(
        `SELECT *
         FROM invoices
         WHERE order_id = ANY($1::uuid[])
         ORDER BY issued_at DESC`,
        [orderIds],
      ),
      pool.query<{ order_id: string }>(
        `SELECT DISTINCT order_id
         FROM order_events
         WHERE order_id = ANY($1::uuid[])
           AND event_type = 'cancel_requested'`,
        [orderIds],
      ),
    ]);

    const itemsByOrder = new Map<string, DomainOrderItem[]>();
    for (const row of itemsRes.rows) {
      const list = itemsByOrder.get(row.order_id) ?? [];
      list.push(mapOrderItemRow(row));
      itemsByOrder.set(row.order_id, list);
    }

    const invoiceByOrder = new Map<string, DomainInvoice>();
    for (const row of invoicesRes.rows) {
      if (!invoiceByOrder.has(row.order_id)) {
        invoiceByOrder.set(row.order_id, mapInvoiceRow(row));
      }
    }

    const cancelRequestedOrderIds = new Set(cancelReqRes.rows.map((r) => r.order_id));

    const entries: StoredOrderListEntry[] = ordersRes.rows.map((row) => ({
      id: row.id,
      orderNumber: row.order_number,
      organizationId: row.organization_id,
      sessionId: row.session_id,
      supplierName: row.supplier_name,
      scenarioTitle: row.scenario_title,
      processingStatus: row.processing_status,
      paymentStatus: row.payment_status,
      currency: row.currency,
      paidKopecks: parseSafeKopecks(row.paid_kopecks),
      version: row.version,
      createdAt: toIsoString(row.created_at),
      updatedAt: toIsoString(row.updated_at),
      items: itemsByOrder.get(row.id) ?? [],
      invoice: invoiceByOrder.get(row.id) ?? null,
      hasCancelRequest: cancelRequestedOrderIds.has(row.id),
    }));

    return sortOrdersCanonically(entries);
  }

  public async getEffectiveOrder(
    organizationId: string,
    orderNumber: string,
    sessionId: string | null,
  ): Promise<StoredOrderAggregate | null> {
    return this.loadEffectiveOrderWithClient(pool, organizationId, orderNumber, sessionId);
  }

  private async loadEffectiveOrderWithClient(
    client: DbClient,
    organizationId: string,
    orderNumber: string,
    sessionId: string | null,
  ): Promise<StoredOrderAggregate | null> {
    const orderRes =
      sessionId === null
        ? await client.query<OrderRow>(
            `SELECT *
             FROM orders
             WHERE organization_id = $1
               AND order_number = $2
               AND session_id IS NULL
             LIMIT 1`,
            [organizationId, orderNumber],
          )
        : await client.query<OrderRow>(
            `SELECT *
             FROM orders
             WHERE organization_id = $1
               AND order_number = $2
               AND (session_id = $3 OR session_id IS NULL)
             ORDER BY (session_id IS NOT NULL) DESC
             LIMIT 1`,
            [organizationId, orderNumber, sessionId],
          );

    const orderRow = orderRes.rows[0];
    if (!orderRow) {
      return null;
    }

    return this.hydrateAggregate(client, orderRow);
  }

  private async hydrateAggregate(
    client: DbClient,
    orderRow: OrderRow,
  ): Promise<StoredOrderAggregate> {
    const orgRes = await client.query<OrganizationRow>(
      `SELECT id, name, inn, kpp, address, email, is_fictional, note
       FROM organizations
       WHERE id = $1`,
      [orderRow.organization_id],
    );
    const itemsRes = await client.query<OrderItemRow>(
      `SELECT *
       FROM order_items
       WHERE order_id = $1
       ORDER BY line_number ASC`,
      [orderRow.id],
    );
    const invoiceRes = await client.query<InvoiceRow>(
      `SELECT *
       FROM invoices
       WHERE order_id = $1
       ORDER BY issued_at DESC
       LIMIT 1`,
      [orderRow.id],
    );
    const eventsRes = await client.query<OrderEventRow>(
      `SELECT *
       FROM order_events
       WHERE order_id = $1
       ORDER BY created_at DESC, id DESC`,
      [orderRow.id],
    );

    const orgRow = orgRes.rows[0];
    if (!orgRow) {
      throw new NotFoundError('Организация плательщика не найдена');
    }

    return {
      id: orderRow.id,
      orderNumber: orderRow.order_number,
      organizationId: orderRow.organization_id,
      sessionId: orderRow.session_id,
      supplierName: orderRow.supplier_name,
      scenarioTitle: orderRow.scenario_title,
      processingStatus: orderRow.processing_status,
      paymentStatus: orderRow.payment_status,
      currency: orderRow.currency,
      paidKopecks: parseSafeKopecks(orderRow.paid_kopecks),
      processingNote: orderRow.processing_note,
      clarificationQuestion: orderRow.clarification_question,
      resolutionNote: orderRow.resolution_note,
      vatNote: orderRow.vat_note,
      version: orderRow.version,
      createdAt: toIsoString(orderRow.created_at),
      updatedAt: toIsoString(orderRow.updated_at),
      payer: mapOrganizationRow(orgRow),
      items: itemsRes.rows.map(mapOrderItemRow),
      invoice: invoiceRes.rows[0] ? mapInvoiceRow(invoiceRes.rows[0]) : null,
      events: eventsRes.rows.map(mapOrderEventRow),
    };
  }

  /**
   * Copy-on-Write мутация в одной транзакции:
   * 1) Ищет или клонирует персональную копию заявки для (organization_id, order_number, session_id).
   * 2) Проверяет expectedVersion (несовпадение или гонка 23505 -> 409 VERSION_CONFLICT).
   * 3) Применяет изменения позиций, статуса и события аудита с инкрементом version.
   */
  public async mutateOrderWithCow(params: {
    organizationId: string;
    orderNumber: string;
    sessionId: string;
    expectedVersion: number;
    planFn: (current: StoredOrderAggregate) => OrderMutationPlan;
  }): Promise<StoredOrderAggregate> {
    const { organizationId, orderNumber, sessionId, expectedVersion, planFn } = params;

    try {
      return await txManager.withTransaction(async (client) => {
        const sessionOrderRow = await this.ensureSessionOrderRow(
          client,
          organizationId,
          orderNumber,
          sessionId,
          expectedVersion,
        );

        const currentAggregate = await this.hydrateAggregate(client, sessionOrderRow);
        const plan = planFn(currentAggregate);

        // Обновляем строки order_items, у которых изменился status или previousStatus
        const currentByLine = new Map(
          currentAggregate.items.map((item) => [item.lineNumber, item]),
        );

        for (const nextItem of plan.updatedItems) {
          const prevItem = currentByLine.get(nextItem.lineNumber);
          if (
            !prevItem ||
            prevItem.status !== nextItem.status ||
            prevItem.previousStatus !== nextItem.previousStatus
          ) {
            await client.query(
              `UPDATE order_items
               SET status = $1,
                   previous_status = $2
               WHERE order_id = $3 AND line_number = $4`,
              [nextItem.status, nextItem.previousStatus, currentAggregate.id, nextItem.lineNumber],
            );
          }
        }

        // Записываем событие в историю order_events
        await client.query(
          `INSERT INTO order_events (id, order_id, actor_type, event_type, title, description, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, now())`,
          [
            crypto.randomUUID(),
            currentAggregate.id,
            plan.event.actorType,
            plan.event.eventType,
            plan.event.title,
            plan.event.description,
          ],
        );

        // Обновляем заявку с проверкой optimistic locking (WHERE id = ... AND version = expectedVersion)
        const updatedOrderRes = await client.query<OrderRow>(
          `UPDATE orders
           SET processing_status = $1,
               payment_status = $2,
               version = version + 1,
               updated_at = now()
           WHERE id = $3
             AND organization_id = $4
             AND version = $5
           RETURNING *`,
          [
            plan.processingStatus,
            plan.paymentStatus,
            currentAggregate.id,
            organizationId,
            expectedVersion,
          ],
        );

        const updatedRow = updatedOrderRes.rows[0];
        if (!updatedRow) {
          throw new VersionConflictError();
        }

        return this.hydrateAggregate(client, updatedRow);
      });
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new VersionConflictError(
          'Обнаружено параллельное изменение заявки в текущей сессии. Данные синхронизированы.',
        );
      }
      throw err;
    }
  }

  private async ensureSessionOrderRow(
    client: pg.PoolClient,
    organizationId: string,
    orderNumber: string,
    sessionId: string,
    expectedVersion: number,
  ): Promise<OrderRow> {
    const existingRes = await client.query<OrderRow>(
      `SELECT *
       FROM orders
       WHERE organization_id = $1
         AND order_number = $2
         AND session_id = $3
       FOR UPDATE`,
      [organizationId, orderNumber, sessionId],
    );

    if (existingRes.rows[0]) {
      const existing = existingRes.rows[0];
      if (existing.version !== expectedVersion) {
        throw new VersionConflictError();
      }
      return existing;
    }

    // Сессионной копии ещё нет — ищем эталон (session_id IS NULL), также с проверкой organization_id
    const templateRes = await client.query<OrderRow>(
      `SELECT *
       FROM orders
       WHERE organization_id = $1
         AND order_number = $2
         AND session_id IS NULL
       LIMIT 1`,
      [organizationId, orderNumber],
    );

    const template = templateRes.rows[0];
    if (!template) {
      throw new NotFoundError(`Заявка № ${orderNumber} не найдена`);
    }

    if (template.version !== expectedVersion) {
      throw new VersionConflictError();
    }

    const clonedOrderId = crypto.randomUUID();

    const clonedOrderRes = await client.query<OrderRow>(
      `INSERT INTO orders (
         id, order_number, organization_id, session_id, supplier_name, scenario_title,
         processing_status, payment_status, currency, paid_kopecks,
         processing_note, clarification_question, resolution_note, vat_note,
         version, created_at, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, $10,
         $11, $12, $13, $14,
         $15, $16, now()
       )
       RETURNING *`,
      [
        clonedOrderId,
        template.order_number,
        template.organization_id,
        sessionId,
        template.supplier_name,
        template.scenario_title,
        template.processing_status,
        template.payment_status,
        template.currency,
        parseSafeKopecks(template.paid_kopecks),
        template.processing_note,
        template.clarification_question,
        template.resolution_note,
        template.vat_note,
        template.version,
        template.created_at,
      ],
    );

    // Клонируем order_items
    const templateItemsRes = await client.query<OrderItemRow>(
      `SELECT *
       FROM order_items
       WHERE order_id = $1
       ORDER BY line_number ASC`,
      [template.id],
    );

    for (const item of templateItemsRes.rows) {
      await client.query(
        `INSERT INTO order_items (
           id, order_id, line_number, client_name, supplier_name, supplier_sku,
           quantity, unit, unit_price_kopecks, line_total_kopecks, shipping_eta,
           status, previous_status, item_note
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10, $11,
           $12, $13, $14
         )`,
        [
          crypto.randomUUID(),
          clonedOrderId,
          item.line_number,
          item.client_name,
          item.supplier_name,
          item.supplier_sku,
          item.quantity,
          item.unit,
          item.unit_price_kopecks === null ? null : parseSafeKopecks(item.unit_price_kopecks),
          item.line_total_kopecks === null ? null : parseSafeKopecks(item.line_total_kopecks),
          item.shipping_eta,
          item.status,
          item.previous_status,
          item.item_note,
        ],
      );
    }

    // Клонируем invoices
    const templateInvoicesRes = await client.query<InvoiceRow>(
      `SELECT *
       FROM invoices
       WHERE order_id = $1`,
      [template.id],
    );

    for (const inv of templateInvoicesRes.rows) {
      await client.query(
        `INSERT INTO invoices (
           id, order_id, invoice_number, filename, asset_key,
           amount_kopecks, included_items_count, is_training, note, issued_at
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9, $10
         )`,
        [
          crypto.randomUUID(),
          clonedOrderId,
          inv.invoice_number,
          inv.filename,
          inv.asset_key,
          parseSafeKopecks(inv.amount_kopecks),
          inv.included_items_count,
          inv.is_training,
          inv.note,
          inv.issued_at,
        ],
      );
    }

    // Клонируем order_events
    const templateEventsRes = await client.query<OrderEventRow>(
      `SELECT *
       FROM order_events
       WHERE order_id = $1
       ORDER BY created_at ASC`,
      [template.id],
    );

    for (const ev of templateEventsRes.rows) {
      await client.query(
        `INSERT INTO order_events (
           id, order_id, actor_type, event_type, title, description, created_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7
         )`,
        [
          crypto.randomUUID(),
          clonedOrderId,
          ev.actor_type,
          ev.event_type,
          ev.title,
          ev.description,
          ev.created_at,
        ],
      );
    }

    return clonedOrderRes.rows[0];
  }

  public async resetSessionOrder(
    organizationId: string,
    orderNumber: string,
    sessionId: string | null,
  ): Promise<StoredOrderAggregate | null> {
    if (sessionId !== null) {
      await pool.query(
        `DELETE FROM orders
         WHERE organization_id = $1
           AND order_number = $2
           AND session_id = $3`,
        [organizationId, orderNumber, sessionId],
      );
    }

    return this.getEffectiveOrder(organizationId, orderNumber, null);
  }

  public async resetAllSessionOrders(
    organizationId: string,
    sessionId: string | null,
  ): Promise<number> {
    if (sessionId === null) {
      return 0;
    }

    const res = await pool.query(
      `DELETE FROM orders
       WHERE organization_id = $1
         AND session_id = $2`,
      [organizationId, sessionId],
    );
    return res.rowCount ?? 0;
  }
}

export const postgresOrderRepository = new PostgresOrderRepository();
