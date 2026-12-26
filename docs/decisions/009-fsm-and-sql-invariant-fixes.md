# ADR-009: Уточнение инвариантов FSM, частичного согласования и SQL-ограничений

- **Статус:** Принято
- **Дата:** 2026-12-26
- **Уточняет:** [ADR-003](003-status-model-and-fsm.md), [ADR-004](004-client-actions-and-invariants.md), [ADR-007](007-money-and-pending-items.md)

## Контекст

На предреализационном архитектурном ревью `SPEC.md` и сверке с исходными материалами ТЗ (`materials/brief.md`, `order.json`, `positions.csv`, `invoice-demo.pdf`) выявлены пять несостыковок в бизнес-логике и схеме данных:

1. **Зависание `pending`-позиции при согласовании из `partial_quote`:** в `ADR-004` действие `confirm_order` разрешалось из `partial_quote` и переводило заказ в `confirmed` (где состав замораживается). Если покупатель нажимал «Согласовать» на эталонной заявке `№ 853933` без предварительного исключения 10-й позиции, в замороженном заказе оставалась позиция `pending` с `NULL`-ценой.
2. **Неполный пересчёт статуса при `exclude_item` / `restore_item`:** при исключении всех подобранных (`matched`) позиций заявка с оставшейся `pending`-позицией оставалась бы в `partial_quote` («Частично подобрана: 0 из 1»).
3. **Ослабленный SQL `CHECK` в `order_items`:** в статусе `excluded` отключалась проверка ценовых полей (позволяя сохранить невалидную строку, которая упадёт с `23514` при `restore_item`), не гарантировался `previous_status IS NULL` вне `excluded` и не проверялось наличие `supplier_sku` для `matched`.
4. **Поведение оплаты при устаревшем счёте:** не было определено, доступно ли действие `report_payment`, если покупатель изменил состав заявки и её сумма разошлась с выставленным счётом `DEMO-853933` (`131 786,00 ₽`).
5. **Тип `BIGINT` на границе `node-postgres` → TypeScript:** драйвер `pg` по умолчанию возвращает `BIGINT` (`OID 20`) как `string`, что без явного парсинга ломает целочисленную арифметику копеек и Zod-схемы.

## Решение

1. **Атомарное частичное согласование (Вариант Б для `confirm_order`):**
   - Действие `confirm_order` доступно в `quote_ready` и в `partial_quote` (если в заявке есть хотя бы 1 активная `matched`-позиция).
   - При вызове `confirm_order` из `partial_quote` интерфейс запрашивает явное подтверждение в модальном окне («Согласовать подобранные позиции и исключить необработанные из заказа?»), а сервер **в одной SQL-транзакции** переводит все активные `pending` / `unavailable` позиции в `excluded` (сохраняя `previous_status`), записывает детализированное событие в `order_events` и переводит заявку в `confirmed`. В статусе `confirmed` гарантированно остаются только `matched` (и архивные `excluded`) позиции.
2. **Детерминированный пересчёт статуса подбора по активным (`status <> 'excluded'`) позициям:**
   - При каждом `exclude_item` и `restore_item` статус заявки пересчитывается чистой функцией:
     - есть хотя бы одна `unavailable` → `clarification_needed`;
     - все активные `matched` → `quote_ready`;
     - есть одновременно `matched` и `pending` → `partial_quote`;
     - все активные `pending` (`0` `matched`) → `matching`.
3. **Двухконтурный `CHECK` в таблице `order_items`:**
   - `chk_item_excluded_prev`: `(status = 'excluded' AND previous_status IS NOT NULL) OR (status <> 'excluded' AND previous_status IS NULL)`.
   - `chk_item_pricing_consistency` по эффективному статусу `COALESCE(previous_status, status)`:
     - для `'matched'`: `supplier_name IS NOT NULL AND supplier_sku IS NOT NULL AND unit_price_kopecks IS NOT NULL AND line_total_kopecks = quantity * unit_price_kopecks`;
     - для `'pending'` и `'unavailable'`: `unit_price_kopecks IS NULL AND line_total_kopecks IS NULL`.
4. **Контроль актуальности счёта при `report_payment`:**
   - Если `invoice.amount_kopecks <> order.totalKopecks`, сервер помечает счёт флагом `isStale: true`. Скачивание и просмотр PDF остаются доступными с явной пометкой «Предварительный счёт требует перевыставления», а действие `report_payment` блокируется (`422 INVALID_TRANSITION`) с понятным объяснением: сумма заказа изменилась, необходимо дождаться обновлённого счёта (либо вернуть прежний состав позиций).
5. **Явный маппинг `BIGINT` и дословные учебные тексты:**
   - В `server/repository/postgres.ts` все денежные колонки (`BIGINT`) преобразуются через единый парсер `parseSafeKopecks(val: string | number): number` с проверкой `Number.isSafeInteger`.
   - Для заявки `№ 853933` в `seed.sql` фиксируются дословные формулировки из `materials/order.json` и `materials/invoice-demo.pdf` (`«Вымышленные учебные реквизиты. Не для реальных платежей.»`, `«Учебная сумма; отдельное начисление НДС не предусмотрено.»`, `«Банковские реквизиты не указаны: документ учебный.»`).

## Последствия

- Исключены невалидные комбинации «замороженный заказ с неоценённой позицией» и ошибки `500` при возврате исключённых позиций или чтении `BIGINT` из PostgreSQL.
