# ADR-010: Отказ от in-memory репозитория и унификация контракта REST API

- **Статус:** Принято
- **Дата:** 2026-12-26
- **Уточняет:** [ADR-001](001-stack-and-deployment.md), [ADR-004](004-client-actions-and-invariants.md)

## Контекст

В `ADR-001` по инерции из предыдущего проекта (`minissp`, где две реализации слоя памяти писались вручную под разные сценарии запуска) была заложена пара `server/repository/postgres.ts` + `server/repository/memory.ts`. На ревью выявлено:

1. **Избыточность и ложная безопасность `memory.ts`:** Copy-on-Write клонирование графа из 4 таблиц, частичные уникальные индексы (`WHERE session_id IS NULL`), `CHECK`-ограничения и особенности драйвера `pg` (`BIGINT → string`, SQLSTATE `22P02` / `23505`) невозможно достоверно воспроизвести на JS-коллекциях без дублирования СУБД. Зелёные тесты на `memory.ts` скрывают реальные ошибки SQL.
2. **Несогласованность маршрутов и ошибок API:** действие `add_comment` дублировалось одновременно в `POST /api/v1/orders/:number/actions` (`200`) и `POST /api/v1/orders/:number/comments` (`201`), а формат тела ошибок не имел единой типизированной схемы для всех HTTP-статусов.

## Решение

1. **Единственная реализация хранения — PostgreSQL (`postgres.ts`):**
   - `server/repository/memory.ts` полностью исключается из архитектуры.
   - Доменная логика (`server/domain/fsm.ts`, `server/domain/order.ts`) реализуется в виде чистых детерминированных функций без I/O и тестируется мгновенными unit-тестами напрямую без репозитория и моков.
   - Сервисный и HTTP-слои (`tests/api.orders.test.ts`) тестируются интеграционно только против реального PostgreSQL 16 (локально в Docker и через `services: postgres:16-alpine` в GitHub Actions CI).
2. **Разделение мутирующих маршрутов без дублей (все возвращают `200 { order }`):**
   - `POST /api/v1/orders/:number/actions` — только переходы и процессные команды FSM (`confirm_order`, `answer_clarification`, `report_payment`, `cancel_order`, `request_cancel`, `confirm_delivery`, `report_delivery_issue`); `add_comment` из `actions` удаляется.
   - `PATCH /api/v1/orders/:number/items/:lineNumber` — исключение и возврат позиции (`exclude` / `restore`).
   - `POST /api/v1/orders/:number/comments` — добавление свободного комментария менеджеру (`200 { order }`, консистентно с остальными мутациями агрегата заявки).
3. **Единый типизированный конверт ошибок в `shared/schemas.ts`:**
   - Все ошибки `/api/*` возвращают структуру `{ error: { code, message, details? } }`:
     - `400 VALIDATION_ERROR` — ошибка схемы Zod или синтаксиса JSON;
     - `404 NOT_FOUND` — маршрут, заявка, позиция или счёт не найдены либо не принадлежат текущей организации (анти-IDOR без раскрытия `403`);
     - `409 VERSION_CONFLICT` — несовпадение `expectedVersion` или конкурентная гонка создания CoW-копии;
     - `422 INVALID_TRANSITION` — нарушение бизнес-правил FSM (например, отмена оплаченного заказа, исключение последней позиции, `report_payment` по устаревшему счёту);
     - `429 RATE_LIMITED` — превышение лимита мутирующих запросов с одного IP;
     - `500 INTERNAL_ERROR` — внутренняя ошибка без утечки стектрейса и деталей SQL.
   - Для `GET /api/v1/orders/:number/invoice` обязательно выставляется `Cache-Control: private, no-store`.

## Последствия

- Убран мёртвый слой абстракции `memory.ts`; каждый интеграционный автотест проверяет реальный SQL, транзакции и ограничения PostgreSQL 16.
- Клиентский код (`src/api/client.ts`) обрабатывает все ошибки и мутации по единому контракту.
