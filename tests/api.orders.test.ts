import crypto from 'node:crypto';
import fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ApiErrorEnvelope,
  OrderDetailResponse,
  OrdersListResponse,
  ResetAllResponse,
} from '../shared/schemas.js';
import { initDb } from '../server/db/init.js';
import { closeDb, pool } from '../server/db/pool.js';
import { createApp } from '../server/http/app.js';
import { resetRateLimiter } from '../server/http/middleware/rateLimit.js';
import type { OrderRepository } from '../server/repository/types.js';
import { OrderService } from '../server/service/orderService.js';

const rawOrderJson = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'materials/order.json'), 'utf8'),
) as {
  number: string;
  totalKopecks: number;
  items: Array<{
    id: number;
    clientName: string;
    supplierName: string | null;
    supplierSku: string | null;
    quantity: number;
    unit: string;
    unitPriceKopecks: number | null;
    lineTotalKopecks: number | null;
    shippingEta: string | null;
    status: string;
  }>;
};

const rawInvoicePdfBuffer = fs.readFileSync(
  path.resolve(process.cwd(), 'materials/invoice-demo.pdf'),
);

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie');
  expect(setCookie).toBeTruthy();
  const match = setCookie?.match(/demo_session=([^;]+)/);
  expect(match?.[1]).toBeTruthy();
  return `demo_session=${match![1]}`;
}

describe('Интеграционные тесты Express API + PostgreSQL 16 (UC-01 … UC-10)', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    process.env.RATE_LIMIT_MAX = '200';
    await initDb();
    await pool.query('DELETE FROM orders WHERE session_id IS NOT NULL');

    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  beforeEach(async () => {
    process.env.RATE_LIMIT_MAX = '200';
    resetRateLimiter();
    await pool.query('DELETE FROM orders WHERE session_id IS NOT NULL');
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await pool.query('DELETE FROM orders WHERE session_id IS NOT NULL');
    await closeDb();
  });

  it('GET /api/v1/health возвращает 200 ok + Helmet-заголовки, а неизвестный /api/* — единый 404 JSON', async () => {
    const res = await fetch(`${baseUrl}/api/v1/health`);
    const body = (await res.json()) as { status: string; db: string };

    expect(res.status).toBe(200);
    expect(body).toEqual({ status: 'ok', db: 'connected' });
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(res.headers.get('x-powered-by')).toBeNull();

    const notFoundRes = await fetch(`${baseUrl}/api/v1/unknown-endpoint`);
    const errBody = (await notFoundRes.json()) as ApiErrorEnvelope;
    expect(notFoundRes.status).toBe(404);
    expect(errBody.error.code).toBe('NOT_FOUND');
  });

  it('UC-01: GET /api/v1/orders/853933 возвращает точные BIGINT-суммы, 9/10 позиций, null для №10 и дословные реквизиты', async () => {
    const res = await fetch(`${baseUrl}/api/v1/orders/853933`);
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();

    const { order } = (await res.json()) as OrderDetailResponse;
    expect(order.number).toBe('853933');
    expect(order.isModified).toBe(false);
    expect(order.isReferenceDemo).toBe(true);
    expect(order.processingStatus).toBe('partial_quote');
    expect(order.paymentStatus).toBe('unpaid');
    expect(typeof order.totalKopecks).toBe('number');
    expect(order.totalKopecks).toBe(13178600);
    expect(order.paidKopecks).toBe(0);
    expect(order.processedCount).toBe(9);
    expect(order.pendingCount).toBe(1);
    expect(order.totalCount).toBe(10);
    expect(order.activeCount).toBe(10);
    expect(order.matchedQuantityTotal).toBe(102);
    expect(order.pendingQuantityTotal).toBe(4);
    expect(order.shippingSummary).toBe(
      '2–7 раб. дн. после оплаты (по 1 позиции срок уточняется)',
    );

    // Проверка дословных учебных реквизитов и дисклеймеров
    expect(order.payer.name).toBe('ООО Учебный покупатель');
    expect(order.payer.inn).toBe('0000000000');
    expect(order.payer.kpp).toBe('000000000');
    expect(order.payer.address).toBe('Учебный адрес, дом 0');
    expect(order.payer.email).toBe('buyer@example.com');
    expect(order.payer.note).toBe('Вымышленные учебные реквизиты. Не для реальных платежей.');
    expect(order.supplierName).toBe('ООО Учебный поставщик (вымышленная организация)');
    expect(order.vatNote).toBe('Учебная сумма; отдельное начисление НДС не предусмотрено.');
    expect(order.invoice?.number).toBe('DEMO-853933');
    expect(order.invoice?.amountKopecks).toBe(13178600);
    expect(order.invoice?.isStale).toBe(false);
    expect(order.invoice?.note).toContain('Банковские реквизиты не указаны: документ учебный.');

    // Сверка всех 10 позиций с materials/order.json
    expect(order.items).toHaveLength(10);
    for (const rawItem of rawOrderJson.items) {
      const apiItem = order.items.find((i) => i.lineNumber === rawItem.id);
      expect(apiItem).toBeDefined();
      expect(apiItem?.clientName).toBe(rawItem.clientName);
      expect(apiItem?.supplierName).toBe(rawItem.supplierName);
      expect(apiItem?.supplierSku).toBe(rawItem.supplierSku);
      expect(apiItem?.quantity).toBe(rawItem.quantity);
      expect(apiItem?.unit).toBe(rawItem.unit);
      expect(apiItem?.unitPriceKopecks).toBe(rawItem.unitPriceKopecks);
      expect(apiItem?.lineTotalKopecks).toBe(rawItem.lineTotalKopecks);
      expect(apiItem?.shippingEta).toBe(rawItem.shippingEta);
      expect(apiItem?.status).toBe(rawItem.status);
    }

    // Несуществующая или чужая заявка -> 404 NOT_FOUND
    const missingRes = await fetch(`${baseUrl}/api/v1/orders/999999`);
    expect(missingRes.status).toBe(404);
    const missingBody = (await missingRes.json()) as ApiErrorEnvelope;
    expect(missingBody.error.code).toBe('NOT_FOUND');
  });

  it('UC-02: GET /api/v1/orders/:number/invoice отдаёт валидный %PDF- с Cache-Control: private, no-store и защитой 404', async () => {
    const attachRes = await fetch(`${baseUrl}/api/v1/orders/853933/invoice`);
    expect(attachRes.status).toBe(200);
    expect(attachRes.headers.get('content-type')).toContain('application/pdf');
    expect(attachRes.headers.get('cache-control')).toBe('private, no-store');
    expect(attachRes.headers.get('content-disposition')).toBe(
      'attachment; filename="invoice-demo.pdf"',
    );

    const pdfBytes = Buffer.from(await attachRes.arrayBuffer());
    expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBytes.length).toBe(rawInvoicePdfBuffer.length);

    const inlineRes = await fetch(
      `${baseUrl}/api/v1/orders/853933/invoice?disposition=inline`,
    );
    expect(inlineRes.status).toBe(200);
    expect(inlineRes.headers.get('content-disposition')).toBe(
      'inline; filename="invoice-demo.pdf"',
    );

    // Заявка без счёта (853945) и несуществующая заявка (999999) -> 404
    const noInvoiceRes = await fetch(`${baseUrl}/api/v1/orders/853945/invoice`);
    expect(noInvoiceRes.status).toBe(404);

    const unknownOrderInvoiceRes = await fetch(`${baseUrl}/api/v1/orders/999999/invoice`);
    expect(unknownOrderInvoiceRes.status).toBe(404);
  });

  it('UC-03: исключение и возврат позиций, пересчёт статусов, флаг isStale и запрет изменения замороженного заказа', async () => {
    // 1. Исключаем pending-позицию №10 -> статус становится quote_ready, счёт актуален
    const ex10Res = await fetch(`${baseUrl}/api/v1/orders/853933/items/10`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ operation: 'exclude', expectedVersion: 1 }),
    });
    expect(ex10Res.status).toBe(200);
    const cookie = extractSessionCookie(ex10Res);
    expect(ex10Res.headers.get('set-cookie')).toContain('HttpOnly');
    expect(ex10Res.headers.get('set-cookie')).toContain('SameSite=Lax');

    const afterEx10 = ((await ex10Res.json()) as OrderDetailResponse).order;
    expect(afterEx10.isModified).toBe(true);
    expect(afterEx10.version).toBe(2);
    expect(afterEx10.processingStatus).toBe('quote_ready');
    expect(afterEx10.totalKopecks).toBe(13178600);
    expect(afterEx10.invoice?.isStale).toBe(false);

    // 2. Возвращаем позицию №10 -> снова partial_quote
    const rest10Res = await fetch(`${baseUrl}/api/v1/orders/853933/items/10`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ operation: 'restore', expectedVersion: 2 }),
    });
    expect(rest10Res.status).toBe(200);
    const afterRest10 = ((await rest10Res.json()) as OrderDetailResponse).order;
    expect(afterRest10.processingStatus).toBe('partial_quote');
    expect(afterRest10.version).toBe(3);

    // 3. Исключаем matched-позицию №1 (1 630 400 коп.) -> сумма меняется, invoice.isStale = true
    const ex1Res = await fetch(`${baseUrl}/api/v1/orders/853933/items/1`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ operation: 'exclude', expectedVersion: 3 }),
    });
    expect(ex1Res.status).toBe(200);
    const afterEx1 = ((await ex1Res.json()) as OrderDetailResponse).order;
    expect(afterEx1.totalKopecks).toBe(11548200);
    expect(afterEx1.invoice?.isStale).toBe(true);

    // 4. Замороженная заявка 853890 (confirmed + partially_paid) запрещает exclude (422)
    const frozenRes = await fetch(`${baseUrl}/api/v1/orders/853890/items/1`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ operation: 'exclude', expectedVersion: 1 }),
    });
    expect(frozenRes.status).toBe(422);
    expect(((await frozenRes.json()) as ApiErrorEnvelope).error.code).toBe(
      'INVALID_TRANSITION',
    );
  });

  it('UC-04: ответ на уточнение менеджера (853940) и альтернативное исключение unavailable-позиции №4', async () => {
    // Пустой ответ -> 400 VALIDATION_ERROR
    const badRes = await fetch(`${baseUrl}/api/v1/orders/853940/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'answer_clarification',
        comment: '   ',
        expectedVersion: 1,
      }),
    });
    expect(badRes.status).toBe(400);
    expect(((await badRes.json()) as ApiErrorEnvelope).error.code).toBe('VALIDATION_ERROR');

    // Корректный ответ -> matching
    const okRes = await fetch(`${baseUrl}/api/v1/orders/853940/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'answer_clarification',
        comment: 'Согласны на замену на ревизию ПП SN8 DN160',
        expectedVersion: 1,
      }),
    });
    expect(okRes.status).toBe(200);
    const updated = ((await okRes.json()) as OrderDetailResponse).order;
    expect(updated.processingStatus).toBe('matching');
    expect(updated.events[0]?.description).toContain('Согласны на замену');

    // В новой сессии (без cookie) исключаем позицию №4 (unavailable) -> сразу quote_ready
    const altRes = await fetch(`${baseUrl}/api/v1/orders/853940/items/4`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ operation: 'exclude', expectedVersion: 1 }),
    });
    expect(altRes.status).toBe(200);
    const altOrder = ((await altRes.json()) as OrderDetailResponse).order;
    expect(altOrder.processingStatus).toBe('quote_ready');
  });

  it('UC-05: прямое согласование (853918) и частичное согласование Вариант Б (853933 -> авто-исключение №10)', async () => {
    const directRes = await fetch(`${baseUrl}/api/v1/orders/853918/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'confirm_order', expectedVersion: 1 }),
    });
    expect(directRes.status).toBe(200);
    const directOrder = ((await directRes.json()) as OrderDetailResponse).order;
    expect(directOrder.processingStatus).toBe('confirmed');
    expect(directOrder.canEditItems).toBe(false);

    const partialRes = await fetch(`${baseUrl}/api/v1/orders/853933/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'confirm_order', expectedVersion: 1 }),
    });
    expect(partialRes.status).toBe(200);
    const partialOrder = ((await partialRes.json()) as OrderDetailResponse).order;
    expect(partialOrder.processingStatus).toBe('confirmed');
    expect(partialOrder.totalKopecks).toBe(13178600);
    expect(partialOrder.pendingCount).toBe(0);
    expect(partialOrder.excludedCount).toBe(1);
    const line10 = partialOrder.items.find((i) => i.lineNumber === 10);
    expect(line10?.status).toBe('excluded');
    expect(line10?.previousStatus).toBe('pending');
  });

  it('UC-06: уведомление об оплате / доплате и блокировка report_payment при устаревшем счёте (isStale)', async () => {
    // Актуальный счёт DEMO-853933 -> payment_reported
    const payRes = await fetch(`${baseUrl}/api/v1/orders/853933/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'report_payment',
        paymentRef: 'ПП № 412 от 26.12.2026',
        expectedVersion: 1,
      }),
    });
    expect(payRes.status).toBe(200);
    const paidOrder = ((await payRes.json()) as OrderDetailResponse).order;
    expect(paidOrder.paymentStatus).toBe('payment_reported');
    expect(paidOrder.events[0]?.description).toContain('ПП № 412 от 26.12.2026');

    // Доплата по 853890 (partially_paid) -> payment_reported
    const topUpRes = await fetch(`${baseUrl}/api/v1/orders/853890/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'report_payment',
        paymentRef: 'ПП № 419 (доплата)',
        expectedVersion: 1,
      }),
    });
    expect(topUpRes.status).toBe(200);
    expect(((await topUpRes.json()) as OrderDetailResponse).order.paymentStatus).toBe(
      'payment_reported',
    );

    // Исключаем позицию №1 в новой сессии -> счёт становится isStale -> report_payment возвращает 422
    const exRes = await fetch(`${baseUrl}/api/v1/orders/853933/items/1`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ operation: 'exclude', expectedVersion: 1 }),
    });
    const staleCookie = extractSessionCookie(exRes);

    const blockedPayRes = await fetch(`${baseUrl}/api/v1/orders/853933/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: staleCookie },
      body: JSON.stringify({ action: 'report_payment', expectedVersion: 2 }),
    });
    expect(blockedPayRes.status).toBe(422);
    expect(((await blockedPayRes.json()) as ApiErrorEnvelope).error.code).toBe(
      'INVALID_TRANSITION',
    );
  });

  it('UC-07: прямая отмена неоплаченной заявки vs запрос отмены менеджеру после частичной оплаты', async () => {
    const cancelRes = await fetch(`${baseUrl}/api/v1/orders/853933/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'cancel_order',
        comment: 'Объект заморожен заказчиком',
        expectedVersion: 1,
      }),
    });
    expect(cancelRes.status).toBe(200);
    const cancelledCookie = extractSessionCookie(cancelRes);
    const cancelledOrder = ((await cancelRes.json()) as OrderDetailResponse).order;
    expect(cancelledOrder.processingStatus).toBe('cancelled');
    expect(cancelledOrder.paymentStatus).toBe('not_invoiced');
    expect(cancelledOrder.allowedActions).toEqual([]);

    // Аннулированный счёт отменённой заявки больше не отдаётся (404)
    const voidInvoiceRes = await fetch(`${baseUrl}/api/v1/orders/853933/invoice`, {
      headers: { cookie: cancelledCookie },
    });
    expect(voidInvoiceRes.status).toBe(404);

    // После уведомления об оплате (payment_reported) прямая отмена запрещена (422) -> только request_cancel
    const repPayRes = await fetch(`${baseUrl}/api/v1/orders/853933/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'report_payment', expectedVersion: 1 }),
    });
    expect(repPayRes.status).toBe(200);
    const paidReportedCookie = extractSessionCookie(repPayRes);

    const blockedAfterReportRes = await fetch(`${baseUrl}/api/v1/orders/853933/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: paidReportedCookie },
      body: JSON.stringify({ action: 'cancel_order', expectedVersion: 2 }),
    });
    expect(blockedAfterReportRes.status).toBe(422);

    const reqAfterReportRes = await fetch(`${baseUrl}/api/v1/orders/853933/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: paidReportedCookie },
      body: JSON.stringify({
        action: 'request_cancel',
        comment: 'Просим проверить платёж и отменить заявку',
        expectedVersion: 2,
      }),
    });
    expect(reqAfterReportRes.status).toBe(200);
    const afterReqOrder = ((await reqAfterReportRes.json()) as OrderDetailResponse).order;
    expect(afterReqOrder.allowedActions).not.toContain('request_cancel');

    // Повторный запрос отмены блокируется (422 INVALID_TRANSITION)
    const dupReqCancelRes = await fetch(`${baseUrl}/api/v1/orders/853933/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: paidReportedCookie },
      body: JSON.stringify({
        action: 'request_cancel',
        comment: 'Дубль запроса',
        expectedVersion: 3,
      }),
    });
    expect(dupReqCancelRes.status).toBe(422);

    // Прямой cancel_order на 853890 (partially_paid) запрещён -> 422
    const forbiddenCancelRes = await fetch(`${baseUrl}/api/v1/orders/853890/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'cancel_order', expectedVersion: 1 }),
    });
    expect(forbiddenCancelRes.status).toBe(422);

    // request_cancel на 853890 фиксирует обращение без смены статуса
    const reqCancelRes = await fetch(`${baseUrl}/api/v1/orders/853890/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'request_cancel',
        comment: 'Просим остановить комплектацию и оформить возврат аванса',
        expectedVersion: 1,
      }),
    });
    expect(reqCancelRes.status).toBe(200);
    const reqCancelOrder = ((await reqCancelRes.json()) as OrderDetailResponse).order;
    expect(reqCancelOrder.processingStatus).toBe('confirmed');
    expect(reqCancelOrder.events[0]?.eventType).toBe('cancel_requested');
  });

  it('UC-08: приёмка поставки на объекте (853874), фиксация проблемы и архив ТОРГ-2 (853780)', async () => {
    // Без issueType -> 400 VALIDATION_ERROR
    const invalidIssue = await fetch(`${baseUrl}/api/v1/orders/853874/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'report_delivery_issue',
        comment: 'Трещина на раструбе',
        expectedVersion: 1,
      }),
    });
    expect(invalidIssue.status).toBe(400);

    // Фиксация проблемы -> delivery_issue -> урегулирование -> completed
    const issueRes = await fetch(`${baseUrl}/api/v1/orders/853874/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'report_delivery_issue',
        issueType: 'damage',
        comment: 'Трещина на раструбе 2 труб DN160',
        expectedVersion: 1,
      }),
    });
    expect(issueRes.status).toBe(200);
    const cookie = extractSessionCookie(issueRes);
    const issueOrder = ((await issueRes.json()) as OrderDetailResponse).order;
    expect(issueOrder.processingStatus).toBe('delivery_issue');

    const confirmRes = await fetch(`${baseUrl}/api/v1/orders/853874/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ action: 'confirm_delivery', expectedVersion: 2 }),
    });
    expect(confirmRes.status).toBe(200);
    expect(((await confirmRes.json()) as OrderDetailResponse).order.processingStatus).toBe(
      'completed',
    );

    // Архивная 853780 (closed_with_issue) — только чтение
    const torg2Res = await fetch(`${baseUrl}/api/v1/orders/853780`);
    expect(torg2Res.status).toBe(200);
    const torg2Order = ((await torg2Res.json()) as OrderDetailResponse).order;
    expect(torg2Order.processingStatus).toBe('closed_with_issue');
    expect(torg2Order.allowedActions).toEqual([]);
    expect(torg2Order.canComment).toBe(false);
    expect(torg2Order.resolutionNote).toContain('ТОРГ-2');
  });

  it('UC-09: комментарии менеджеру (POST /comments), валидация 1..1000 и запрет в терминальных статусах', async () => {
    const okComment = await fetch(`${baseUrl}/api/v1/orders/853933/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        text: 'Машину ждём до 17:00, КПП №2',
        expectedVersion: 1,
      }),
    });
    expect(okComment.status).toBe(200);
    const commentedOrder = ((await okComment.json()) as OrderDetailResponse).order;
    expect(commentedOrder.version).toBe(2);
    expect(commentedOrder.events[0]?.actorType).toBe('client');
    expect(commentedOrder.events[0]?.description).toBe('Машину ждём до 17:00, КПП №2');

    // Пустой и слишком длинный комментарий -> 400
    const emptyRes = await fetch(`${baseUrl}/api/v1/orders/853933/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: '   ', expectedVersion: 1 }),
    });
    expect(emptyRes.status).toBe(400);

    const tooLongRes = await fetch(`${baseUrl}/api/v1/orders/853933/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'А'.repeat(1001), expectedVersion: 1 }),
    });
    expect(tooLongRes.status).toBe(400);

    // Дубль add_comment в POST /actions отсутствует (ADR-010) -> 400 VALIDATION_ERROR
    const legacyActionRes = await fetch(`${baseUrl}/api/v1/orders/853933/actions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'add_comment', comment: 'Тест', expectedVersion: 1 }),
    });
    expect(legacyActionRes.status).toBe(400);

    // Терминальная заявка 853812 (completed) -> 422 INVALID_TRANSITION
    const terminalCommentRes = await fetch(`${baseUrl}/api/v1/orders/853812/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Комментарий в архив', expectedVersion: 1 }),
    });
    expect(terminalCommentRes.status).toBe(422);
  });

  it('UC-10: реестр /orders, Copy-on-Write изоляция сессий, reset / reset-all, 409 гонка версий и битая cookie', async () => {
    // 1. Список всех 9 заявок и фильтрация
    const listRes = await fetch(`${baseUrl}/api/v1/orders`);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as OrdersListResponse;
    expect(listBody.orders).toHaveLength(9);
    expect(listBody.orders[0]?.number).toBe('853933');
    expect(listBody.hasModifiedOrders).toBe(false);

    const searchRes = await fetch(
      `${baseUrl}/api/v1/orders?search=${encodeURIComponent('Sinikon')}`,
    );
    const searchBody = (await searchRes.json()) as OrdersListResponse;
    expect(searchBody.orders.some((o) => o.number === '853933')).toBe(true);

    // 2. Сессия А изменяет 853933 и 853945
    const mutA1 = await fetch(`${baseUrl}/api/v1/orders/853933/items/10`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ operation: 'exclude', expectedVersion: 1 }),
    });
    const cookieA = extractSessionCookie(mutA1);

    const mutA2 = await fetch(`${baseUrl}/api/v1/orders/853945/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookieA },
      body: JSON.stringify({ text: 'Уточните срок по колодцам', expectedVersion: 1 }),
    });
    expect(mutA2.status).toBe(200);

    // Сессия А видит свои сохранённые изменения в PostgreSQL
    const getA = await fetch(`${baseUrl}/api/v1/orders/853933`, {
      headers: { cookie: cookieA },
    });
    const orderA = ((await getA.json()) as OrderDetailResponse).order;
    expect(orderA.isModified).toBe(true);
    expect(orderA.processingStatus).toBe('quote_ready');

    // Анонимный клиент (без cookie) и Сессия Б видят нетронутый эталон 853933!
    const getAnon = await fetch(`${baseUrl}/api/v1/orders/853933`);
    const orderAnon = ((await getAnon.json()) as OrderDetailResponse).order;
    expect(orderAnon.isModified).toBe(false);
    expect(orderAnon.processingStatus).toBe('partial_quote');
    expect(orderAnon.version).toBe(1);

    const cookieB = `demo_session=${crypto.randomUUID()}`;
    const getB = await fetch(`${baseUrl}/api/v1/orders/853933`, {
      headers: { cookie: cookieB },
    });
    expect(((await getB.json()) as OrderDetailResponse).order.processingStatus).toBe(
      'partial_quote',
    );

    // 3. Гонка версий (expectedVersion=1 на версии 2) -> 409 VERSION_CONFLICT
    const staleMut = await fetch(`${baseUrl}/api/v1/orders/853933/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookieA },
      body: JSON.stringify({ text: 'Устаревшая версия', expectedVersion: 1 }),
    });
    expect(staleMut.status).toBe(409);
    expect(((await staleMut.json()) as ApiErrorEnvelope).error.code).toBe('VERSION_CONFLICT');

    // 3b. Параллельная гонка первого клонирования одной сессии (23505 -> 409 VERSION_CONFLICT)
    const raceCookie = `demo_session=${crypto.randomUUID()}`;
    const [race1, race2] = await Promise.all([
      fetch(`${baseUrl}/api/v1/orders/853918/comments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: raceCookie },
        body: JSON.stringify({ text: 'Параллельный запрос 1', expectedVersion: 1 }),
      }),
      fetch(`${baseUrl}/api/v1/orders/853918/comments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: raceCookie },
        body: JSON.stringify({ text: 'Параллельный запрос 2', expectedVersion: 1 }),
      }),
    ]);
    const raceStatuses = [race1.status, race2.status].sort((a, b) => a - b);
    expect(raceStatuses).toEqual([200, 409]);

    // 4. Повреждённая cookie demo_session=not-a-valid-uuid безопасно игнорируется (не 500!)
    const brokenCookieRes = await fetch(`${baseUrl}/api/v1/orders/853933`, {
      headers: { cookie: 'demo_session=not-a-valid-uuid' },
    });
    expect(brokenCookieRes.status).toBe(200);
    expect(((await brokenCookieRes.json()) as OrderDetailResponse).order.isModified).toBe(
      false,
    );

    // 5. Битый JSON в теле запроса -> 400 VALIDATION_ERROR
    const brokenJsonRes = await fetch(`${baseUrl}/api/v1/orders/853933/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{broken-json',
    });
    expect(brokenJsonRes.status).toBe(400);
    expect(((await brokenJsonRes.json()) as ApiErrorEnvelope).error.code).toBe(
      'VALIDATION_ERROR',
    );

    // 6. Точечный сброс 853933 не стирает изменения в 853945, а reset-all очищает всё
    const resetOneRes = await fetch(`${baseUrl}/api/v1/orders/853933/reset`, {
      method: 'POST',
      headers: { cookie: cookieA },
    });
    expect(resetOneRes.status).toBe(200);
    const resetOneOrder = ((await resetOneRes.json()) as OrderDetailResponse).order;
    expect(resetOneOrder.isModified).toBe(false);
    expect(resetOneOrder.processingStatus).toBe('partial_quote');

    const checkOtherRes = await fetch(`${baseUrl}/api/v1/orders/853945`, {
      headers: { cookie: cookieA },
    });
    expect(((await checkOtherRes.json()) as OrderDetailResponse).order.isModified).toBe(true);

    const resetAllRes = await fetch(`${baseUrl}/api/v1/orders/reset-all`, {
      method: 'POST',
      headers: { cookie: cookieA },
    });
    expect(resetAllRes.status).toBe(200);
    const resetAllBody = (await resetAllRes.json()) as ResetAllResponse;
    expect(resetAllBody.resetCount).toBe(1);
  });

  it('AppSec: rate-limit (429 RATE_LIMITED), маскировка 500 без утечки SQL и SQL CHECK ограничения БД', async () => {
    // 1. Rate-limit мутаций
    process.env.RATE_LIMIT_MAX = '3';
    resetRateLimiter();

    for (let i = 0; i < 3; i += 1) {
      const r = await fetch(`${baseUrl}/api/v1/orders/reset-all`, { method: 'POST' });
      expect(r.status).toBe(200);
    }
    const limitedRes = await fetch(`${baseUrl}/api/v1/orders/reset-all`, { method: 'POST' });
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get('retry-after')).toBeTruthy();
    expect(((await limitedRes.json()) as ApiErrorEnvelope).error.code).toBe('RATE_LIMITED');

    // 2. Маскировка 500 без утечки деталей SQL или стектрейса
    const failingRepo: OrderRepository = {
      getOrganization: () => Promise.reject(new Error('SELECT * FROM secret_pg_table FAILED')),
      listEffectiveOrders: () => Promise.resolve([]),
      getEffectiveOrder: () => Promise.reject(new Error('FATAL pg password=app_secret')),
      mutateOrderWithCow: () => Promise.reject(new Error('SQL error')),
      resetSessionOrder: () => Promise.resolve(null),
      resetAllSessionOrders: () => Promise.resolve(0),
    };

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const isolatedApp = createApp({ service: new OrderService(failingRepo) });
    const isoServer = await new Promise<Server>((resolve) => {
      const s = isolatedApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const isoPort = (isoServer.address() as AddressInfo).port;

    try {
      const res500 = await fetch(`http://127.0.0.1:${isoPort}/api/v1/orders/853933`);
      const text500 = await res500.text();
      expect(res500.status).toBe(500);
      expect(text500).not.toContain('app_secret');
      expect(text500).not.toContain('FATAL');
      const parsed500 = JSON.parse(text500) as ApiErrorEnvelope;
      expect(parsed500.error.code).toBe('INTERNAL_ERROR');
    } finally {
      errSpy.mockRestore();
      await new Promise<void>((resolve) => isoServer.close(() => resolve()));
    }

    // 3. Прямая проверка SQL CHECK ограничений PostgreSQL (chk_item_pricing_consistency)
    await expect(
      pool.query(
        `INSERT INTO order_items (
           id, order_id, line_number, client_name, supplier_name, supplier_sku,
           quantity, unit, unit_price_kopecks, line_total_kopecks, status, previous_status
         ) VALUES (
           $1, '22222222-2222-4222-8222-000000853933', 999, 'Битая позиция с нулевой ценой в pending',
           NULL, NULL, 1, 'шт.', 0, 0, 'pending', NULL
         )`,
        [crypto.randomUUID()],
      ),
    ).rejects.toThrow();
  });
});
