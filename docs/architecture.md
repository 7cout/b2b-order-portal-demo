# Фактическая архитектура проекта: b2b-order-portal-demo

Документ описывает **фактическую реализацию** проекта `b2b-order-portal-demo` по текущему состоянию кодовой базы в нотации **C4 Model (Context / Container / Component) + ERD + Sequence Diagrams**.

**Связанные документы:** [Техническая спецификация (SPEC.md)](SPEC.md) · [Пользовательские сценарии (user-scenarios.md)](user-scenarios.md) · [Реестр архитектурных решений (ADR)](decisions/INDEX.md)

---

## 1. Обзор и контекст системы (C4 Level 1 — Context)

`b2b-order-portal-demo` — B2B-кабинет покупателя торговой компании (`ООО Учебный поставщик (вымышленная организация)`), позволяющий клиенту (`ООО Учебный покупатель`) без экрана авторизации отслеживать входящую заявку на поставку инженерных систем, сверять сопоставленную номенклатуру поставщика с исходной сметой, скачивать PDF-счёт (`DEMO-853933`) и выполнять допустимые процессные действия с реальным сохранением состояния в PostgreSQL 16.

### Акторы и границы ответственности

| Актор / внешний контур | Зона ответственности в текущей реализации |
| --- | --- |
| **Снабженец / прораб покупателя** | Контролирует статус обработки, сверяет аналоги поставщика и артикулы (`DEMO-001`…`DEMO-009`), исключает или возвращает позиции до согласования, отвечает на уточнения менеджера, согласует предложение (включая частичное согласование по Варианту Б), подтверждает приёмку или фиксирует проблему поставки. |
| **Бухгалтер покупателя** | Проверяет реквизиты плательщика и примечание по НДС, скачивает/открывает PDF-счёт, печатает спецификацию (`@media print`), отправляет уведомления об оплате или доплате с номером платёжного поручения. |
| **Проверяющий / AI-агент** | Открывает `/` напрямую на эталонной заявке `№ 853933`, переключает 9 заготовленных состояний через верхнюю плашку `DemoToolbar` или реестр `/orders`, мутирует данные в изолированной Copy-on-Write сессии и сбрасывает изменения к эталону. |
| **Внешний контур ERP / 1С, ЭДО и Бухгалтерия** *(вне границ портала)* | Подбор позиций и цен, выставление/перевыставление счетов, разноска банковских выписок (`partially_paid` / `paid`), отгрузка, оформление юридического акта расхождений **ТОРГ-2**, корректировочного УПД в ЭДО и возврат средств на расчётный счёт. В демо-портале результаты работы ERP представлены преднастроенными сценариями в `db/seed.sql` (включая архивный статус `closed_with_issue`). |

```mermaid
flowchart LR
    Buyer["Снабженец / прораб покупателя"]
    Accountant["Бухгалтер покупателя"]
    Reviewer["Проверяющий / AI-агент"]

    Portal["B2B-кабинет покупателя (b2b-order-portal-demo)"]
    ERP["Внешний контур: 1С / ERP, ЭДО, Бухгалтерия (вне границ портала)"]

    Buyer -->|"Просмотр позиций, согласование, приёмка, комментарии (HTTPS)"| Portal
    Accountant -->|"Проверка реквизитов, PDF-счёт, уведомление об оплате (HTTPS)"| Portal
    Reviewer -->|"Демо-переключатель 9 сценариев, CoW-мутации, сброс (HTTPS)"| Portal
    ERP -.->|"В демо: 9 эталонных сценариев в db/seed.sql; ТОРГ-2, УПД и возвраты остаются в ERP"| Portal
```

---

## 2. Контейнерная архитектура и развёртывание (C4 Level 2 — Container)

Приложение поставляется как **Single Deployment Unit** (`Dockerfile`, multi-stage на `node:22-alpine`): в production-контейнере Express 4 раздаёт одновременно JSON/PDF API (`/api/v1/*`) и собранную статику Vue 3 (`dist/`) с одного домена и порта (`3000`), что исключает проблемы CORS.

- **Локальный запуск (`docker-compose.yml`):** контейнеры `app` и `db` (`postgres:16-alpine`), порты хоста параметризованы с дефолтами `${APP_HOST_PORT:-3000}:3000` и `${DB_HOST_PORT:-5432}:5432`. В dev-режиме (`npm run dev`) Vite (`:5173`) проксирует `/api` на локальный Express (`:3000`).
- **Production на VPS (`docker-compose.prod.yml` + `Caddyfile`):**
  - Порты `3000` (`b2b-portal-app`) и `5432` (`db`) **не публикуются наружу** (`ports:` отсутствуют, чтобы Docker не открывал их в `iptables` в обход `ufw`).
  - Контейнер `db` изолирован во внутренней сети `backend` (`internal: true`).
  - Контейнер `app` (`b2b-portal-app`) подключён к сетям `backend` и внешней прокси-сети `caddy_net` (`name: ${CADDY_NETWORK:-caddy_net}`), куда маршрутизирует трафик либо уже работающий общий `caddy` на VPS, либо встроенный контейнер `caddy:2-alpine` при запуске с `--profile standalone`.

```mermaid
flowchart LR
    Browser["Браузер пользователя (Vue 3 SPA)"]

    subgraph VPS["Хост VPS / Docker-окружение (prod)"]
        Caddy["Caddy 2 Reverse Proxy (порты 80, 443/tcp+udp, авто-HTTPS demo-portal.7cout.ru)"]

        subgraph ProxyNet["Docker-сеть: caddy_net (external)"]
            App["Контейнер b2b-portal-app: Node.js 22 + Express 4 (порт 3000 внутри сети, USER node, без проброса наружу)"]
        end

        subgraph InternalNet["Docker-сеть: backend (internal: true)"]
            PG["Контейнер db: PostgreSQL 16 Alpine (порт 5432 внутри сети, volume pg_data, без проброса наружу)"]
        end

        PdfAsset["Файловый ассет в образе: materials/invoice-demo.pdf (read-only)"]
    end

    Browser -->|"HTTPS (TLS 1.3)"| Caddy
    Caddy -->|"HTTP reverse_proxy b2b-portal-app:3000"| App
    App -->|"TCP SQL (pg.Pool)"| PG
    App -->|"fs.createReadStream по белому списку asset_key"| PdfAsset
```

---

## 3. Компонентная архитектура (C4 Level 3 — Component)

### Backend (`server/`) и общий пакет (`shared/`)

Бэкенд построен по слоистой архитектуре с чётким разделением HTTP-транспорта, оркестрации сценариев, чистого доменного ядра и SQL-репозитория:

- **`shared/`** — единый контракт фронтенда и бэкенда:
  - `shared/money.ts` — `parseSafeKopecks` (`BIGINT` → JS safe integer) и `formatKopecks` (целочисленная арифметика `BigInt` без `float`, формат `131 786,00 ₽` с `\u00A0`).
  - `shared/statuses.ts` — 11 статусов обработки, 5 статусов оплаты, 4 статуса позиций, 7 процессных действий FSM, метаданные бейджей и детерминированный построитель линейного 6-шагового степпера `buildOrderStepper`.
  - `shared/schemas.ts` — Zod-схемы входящих запросов/параметров (`ordersListQuerySchema`, `orderActionRequestSchema`, `patchOrderItemRequestSchema`, `addCommentRequestSchema`, `invoiceQuerySchema`, `lineNumberParamSchema`), DTO ответов и единый конверт ошибок `apiErrorEnvelopeSchema`.
- **`server/index.ts`** — composition root: вызывает `initDb()`, запускает `createApp().listen(port)` и обрабатывает `SIGINT`/`SIGTERM` (graceful shutdown HTTP-сервера и `closeDb()`).
- **`server/http/`** — транспортный слой Express 4:
  - `server/http/app.ts` — `createApp()`: `trust proxy = 1`, `helmet` (с отключённым `upgrade-insecure-requests` для локального HTTP), `express.json({ limit: '100kb' })`, подключение middleware и роутов, JSON `404 NOT_FOUND` для неизвестных `/api/*`, раздача `dist/` + SPA fallback.
  - `server/http/middleware/sessionContext.ts` — фиксирует `DEMO_ORG_ID`, парсит и валидирует cookie `demo_session` через `z.string().uuid()` (невалидное значение → `null`), подготавливает/коммитит `Set-Cookie` через `prepareMutationSession`.
  - `server/http/middleware/rateLimit.ts` — in-memory ограничитель по `req.ip` для `POST`/`PATCH` (`RATE_LIMIT_MAX=30`, `RATE_LIMIT_WINDOW_MS=60000`, ленивая чистка без `setInterval`).
  - `server/http/middleware/errorHandler.ts` — маппинг `DomainError`, `ZodError`, синтаксического `SyntaxError` JSON и непредвиденных исключений (`500 INTERNAL_ERROR` без утечки стектрейса/SQL) в единый JSON-конверт.
  - `server/http/routes/health.ts` (`GET /api/v1/health`) и `server/http/routes/orders.ts` (8 маршрутов `/api/v1/orders/*`).
- **`server/service/orderService.ts`** — оркестратор use cases (`listOrders`, `getOrderDetail`, `executeAction`, `patchItem`, `addComment`, `resetOrder`, `resetAllOrders`, `resolveInvoicePdf` с белым списком `ALLOWED_INVOICE_ASSETS`).
- **`server/domain/`** — чистое доменное ядро без I/O:
  - `server/domain/errors.ts` — иерархия `DomainError` (`400`, `404`, `409`, `422`, `429`).
  - `server/domain/order.ts` — `calculateOrderTotals`, `buildShippingSummary`, расчёт `invoiceIsStale`.
  - `server/domain/fsm.ts` — `recalculateMatchingStatus` (4 ветки), `getAllowedActions`, `applyItemOperation`, `applyOrderAction` (включая Вариант Б частичного согласования), `buildClientCommentEvent`.
- **`server/repository/` (инверсия зависимостей):**
  - `server/repository/types.ts` — интерфейс `OrderRepository` и модели хранения (`StoredOrderAggregate`, `StoredOrderListEntry`, `OrderMutationPlan`). `OrderService` зависит от абстракции `OrderRepository` и принимает реализацию в конструктор (по умолчанию `postgresOrderRepository`).
  - `server/repository/postgres.ts` — **единственная** рабочая реализация на чистом `pg` (in-memory репозиторий `memory.ts` намеренно отсутствует согласно `ADR-010`). Все денежные поля `BIGINT` проходят через `parseSafeKopecks`. В `tests/api.orders.test.ts` DI через `OrderRepository` точечно используется для подмены сбойным стабом в тесте маскировки `500 INTERNAL_ERROR`, а все бизнес-сценарии тестируются против реального PostgreSQL 16.
- **`server/db/`** — `pool.ts` (`pg.Pool`, `query`, `checkDbConnection`, `closeDb`), `tx.ts` (`TransactionManager.withTransaction`), `init.ts` (`initDb` накатывает `db/schema.sql` и `db/seed.sql` при старте и очищает сессии старше 7 дней + `notifyNewSessionCreated` запускает ленивую очистку раз в 50 новых сессий).

### Frontend (`src/`)

- **`src/router/index.ts`** — маршруты `/` (`OrderDetailView`, `defaultOrderNumber = '853933'`), `/orders` (`OrdersListView`), `/orders/:number` (`OrderDetailView`), fallback-редирект на `/`.
- **`src/api/client.ts`** — типизированный `fetch`-клиент (`credentials: 'same-origin'`), разбирающий единый конверт ошибок в `ApiClientError`.
- **`src/composables/`** — `useOrder.ts` (общее состояние каталога 9 сценариев, единый лок `isMutating`, автоперечитывание заявки при `409 VERSION_CONFLICT`) и `useToast.ts` (уведомления).
- **`src/views/`** — `OrderDetailView.vue`, `OrdersListView.vue` (подключены через `src/App.vue`).
- **`src/components/`** — `DemoToolbar.vue`, `AppHeader.vue`, `StatusBadge.vue`, `OrderStepper.vue`, `ActionBanner.vue`, `OrderSummaryCards.vue`, `OrderItemsSection.vue`, `OrderTimeline.vue`, `ConfirmModal.vue`, `ToastContainer.vue`, `OrderSkeleton.vue`.

```mermaid
flowchart TD
    subgraph Shared["Общий пакет shared/"]
        ShMoney["money.ts (parseSafeKopecks, formatKopecks)"]
        ShStat["statuses.ts (11x5 статусов, buildOrderStepper)"]
        ShSchema["schemas.ts (Zod-контракты API v1 и DTO)"]
    end

    subgraph Frontend["Frontend: Vue 3 + Tailwind CSS v4 (src/)"]
        Router["router/index.ts (/, /orders, /orders/:number)"]
        AppVue["App.vue (DemoToolbar, AppHeader, ToastContainer)"]
        Views["views/ (OrderDetailView, OrdersListView)"]
        Comps["components/ (OrderStepper, ActionBanner, OrderSummaryCards, OrderItemsSection, OrderTimeline, ConfirmModal, StatusBadge, OrderSkeleton)"]
        Composables["composables/ (useOrder + лок isMutating, useToast)"]
        ApiClient["api/client.ts (fetch + ApiClientError)"]
    end

    subgraph Backend["Backend: Node.js 22 + Express 4 (server/)"]
        Entry["index.ts (initDb + listen + graceful shutdown)"]
        Http["http/ (app.ts, sessionContext, rateLimit, errorHandler, routes/health, routes/orders)"]
        Service["service/orderService.ts (OrderService + ALLOWED_INVOICE_ASSETS)"]
        Domain["domain/ (fsm.ts, order.ts, errors.ts — чистые функции без I/O)"]
        RepoIface["repository/types.ts (интерфейс OrderRepository)"]
        RepoPg["repository/postgres.ts (PostgresOrderRepository + Copy-on-Write)"]
        DbLayer["db/ (pool.ts, tx.ts, init.ts)"]
    end

    PG["PostgreSQL 16 (db/schema.sql + db/seed.sql)"]
    PDF["materials/invoice-demo.pdf"]

    Router --> Views
    AppVue --> Views
    Views --> Comps
    Views --> Composables
    Composables --> ApiClient
    ApiClient -->|"HTTP JSON / PDF (/api/v1/*)"| Http

    Entry --> DbLayer
    Entry --> Http
    Http --> Service
    Service --> Domain
    Service --> RepoIface
    RepoPg -.->|"implements"| RepoIface
    RepoPg --> DbLayer
    DbLayer --> PG
    Service --> PDF

    Frontend -.-> Shared
    Backend -.-> Shared
```

---

## 4. Модель данных (ERD)

Схема БД определена в `db/schema.sql` (5 таблиц) и заполняется идемпотентным `db/seed.sql` (1 учебная организация и 9 эталонных заявок с `session_id IS NULL`).

```mermaid
erDiagram
    organizations ||--o{ orders : "places (organization_id)"
    orders ||--o{ order_items : "contains (order_id, CASCADE)"
    orders ||--o{ invoices : "billed_by (order_id, CASCADE)"
    orders ||--o{ order_events : "audit_log (order_id, CASCADE)"

    organizations {
        uuid id PK
        text name
        text inn
        text kpp
        text address
        text email
        boolean is_fictional
        text note
        timestamptz created_at
    }

    orders {
        uuid id PK
        text order_number
        uuid organization_id FK
        uuid session_id "NULL=эталон, UUID=CoW-копия"
        text supplier_name
        text scenario_title
        text processing_status "11 кодов CHECK"
        text payment_status "5 кодов CHECK"
        text currency "CHECK RUB"
        bigint paid_kopecks "CHECK >= 0"
        text processing_note
        text clarification_question
        text resolution_note
        text vat_note
        integer version "CHECK > 0, optimistic lock"
        timestamptz created_at
        timestamptz updated_at
    }

    order_items {
        uuid id PK
        uuid order_id FK
        integer line_number "UNIQUE(order_id, line_number)"
        text client_name
        text supplier_name
        text supplier_sku
        integer quantity "CHECK > 0"
        text unit
        bigint unit_price_kopecks "NULL для pending/unavailable"
        bigint line_total_kopecks "quantity * unit_price_kopecks"
        text shipping_eta
        text status "pending/matched/unavailable/excluded"
        text previous_status "NULL вне excluded"
        text item_note
    }

    invoices {
        uuid id PK
        uuid order_id FK
        text invoice_number "UNIQUE(order_id, invoice_number)"
        text filename
        text asset_key
        bigint amount_kopecks "CHECK >= 0"
        integer included_items_count "CHECK >= 0"
        boolean is_training
        text note
        timestamptz issued_at
    }

    order_events {
        uuid id PK
        uuid order_id FK
        text actor_type "system/manager/client"
        text event_type
        text title
        text description
        timestamptz created_at
    }
```

### Ключевые инварианты на уровне PostgreSQL

1. **Деньги только в целых копейках (`BIGINT`):** колонки `orders.paid_kopecks`, `order_items.unit_price_kopecks`, `order_items.line_total_kopecks`, `invoices.amount_kopecks` имеют тип `BIGINT` с `CHECK (... >= 0)`. В `server/repository/postgres.ts` все значения из `pg` (`OID 20` приходит как `string`) валидируются через `parseSafeKopecks` (`Number.isSafeInteger`).
2. **Двухконтурные `CHECK`-ограничения в `order_items`:**
   - `chk_item_excluded_prev`: `(status = 'excluded' AND previous_status IS NOT NULL) OR (status <> 'excluded' AND previous_status IS NULL)` — гарантирует безопасный возврат исключённых строк (`restore`).
   - `chk_item_pricing_consistency`: проверяет эффективный статус `COALESCE(previous_status, status)`:
     - для `'matched'` обязательны `supplier_name IS NOT NULL`, `supplier_sku IS NOT NULL`, `unit_price_kopecks IS NOT NULL` и `line_total_kopecks = quantity * unit_price_kopecks`;
     - для `'pending'` и `'unavailable'` строго обязательны `unit_price_kopecks IS NULL AND line_total_kopecks IS NULL` (на уровне СУБД запрещено сохранять `0 ₽` для неоценённой строки).
3. **Частичные уникальные индексы для Copy-on-Write:**
   - `uq_orders_template_number ON orders (order_number) WHERE session_id IS NULL` — ровно один эталон на номер заявки;
   - `uq_orders_session_number ON orders (order_number, session_id) WHERE session_id IS NOT NULL` — не более одной копии заявки на сессию (защита от гонки первого клонирования);
   - `idx_orders_org_session` и `idx_orders_session_updated` — быстрое наложение сессии поверх эталонов (`SELECT DISTINCT ON (order_number)`) и очистка старых сессий.
4. **Идемпотентный `db/seed.sql`:** выполняется в транзакции `BEGIN ... COMMIT` через `initDb()` при каждом старте сервера. Обновляет эталоны через `ON CONFLICT (id) DO UPDATE ... WHERE orders.session_id IS NULL` и пересобирает дочерние строки только для `session_id IS NULL`, не затрагивая живые пользовательские сессии.

---

## 5. Ключевые потоки выполнения (Sequence Diagrams)

### Поток 1. Мутация заявки с Copy-on-Write, FSM и Optimistic Locking

Пример: `POST /api/v1/orders/:number/actions`, `PATCH /api/v1/orders/:number/items/:lineNumber` или `POST /api/v1/orders/:number/comments`.

```mermaid
sequenceDiagram
    actor User as Браузер (Vue 3)
    participant MW as Express Middleware (sessionContext + rateLimit)
    participant Route as routes/orders.ts (Zod)
    participant Svc as OrderService
    participant Repo as PostgresOrderRepository
    participant FSM as server/domain/fsm.ts
    participant PG as PostgreSQL 16

    User->>MW: PATCH/POST /api/v1/orders/853933/... (expectedVersion, Cookie?)
    MW->>MW: Валидация demo_session (z.string().uuid() или null) и проверка rate-limit (30/мин)
    alt Превышен лимит IP
        MW-->>User: 429 RATE_LIMITED (+ Retry-After)
    end
    MW->>Route: req.sessionContext (organizationId, sessionId)
    Route->>Route: Валидация тела и параметров через Zod
    alt Ошибка валидации
        Route-->>User: 400 VALIDATION_ERROR
    end
    Route->>Route: prepareMutationSession (reuse sessionId или новый UUID без выдачи cookie)
    Route->>Svc: executeAction / patchItem / addComment
    Svc->>Repo: mutateOrderWithCow (organizationId, orderNumber, sessionId, expectedVersion, planFn)
    Repo->>PG: BEGIN
    Repo->>PG: SELECT ... FROM orders WHERE org_id & order_number & session_id FOR UPDATE
    alt Копии сессии ещё нет
        Repo->>PG: SELECT ... FROM orders WHERE org_id & order_number & session_id IS NULL
        alt Эталон не найден
            Repo->>PG: ROLLBACK
            Repo-->>User: 404 NOT_FOUND
        end
        Repo->>PG: INSERT клона в orders + order_items + invoices + order_events (session_id=UUID)
        Note over Repo,PG: Конкурентная вставка (SQLSTATE 23505 на uq_orders_session_number) маппится в 409 VERSION_CONFLICT
    end
    Repo->>Repo: Проверка current.version === expectedVersion (иначе 409)
    Repo->>FSM: Вызов чистой функции (applyOrderAction / applyItemOperation / buildClientCommentEvent)
    alt Нарушение правил FSM или invoice.isStale
        Repo->>PG: ROLLBACK
        Repo-->>User: 422 INVALID_TRANSITION
    end
    Repo->>PG: UPDATE изменившихся order_items (status, previous_status)
    Repo->>PG: INSERT нового события в order_events (actor_type='client')
    Repo->>PG: UPDATE orders SET ..., version = version + 1, updated_at = now() WHERE id & org_id & version = expectedVersion
    alt rowCount === 0
        Repo->>PG: ROLLBACK
        Repo-->>User: 409 VERSION_CONFLICT
    end
    Repo->>PG: COMMIT
    Repo-->>Svc: Обновлённый StoredOrderAggregate
    Svc-->>Route: OrderDetailDto (пересчитанные итоги, isStale, allowedActions)
    Route->>Route: commitCookieIfNew (Set-Cookie: demo_session HttpOnly SameSite=Lax + ленивая очистка раз в 50 сессий)
    Route-->>User: 200 { order }
```

### Поток 2. Безопасное скачивание / просмотр PDF-счёта

```mermaid
sequenceDiagram
    actor User as Браузер (Бухгалтер)
    participant MW as sessionContextMiddleware
    participant Route as GET /api/v1/orders/:number/invoice
    participant Svc as OrderService.resolveInvoicePdf
    participant Repo as PostgresOrderRepository
    participant PG as PostgreSQL 16
    participant FS as Файловая система (materials/invoice-demo.pdf)

    User->>MW: GET /api/v1/orders/853933/invoice?disposition=attachment|inline
    MW->>Route: req.sessionContext (organizationId=DEMO_ORG_ID, sessionId)
    Route->>Route: Проверка query disposition через invoiceQuerySchema
    Route->>Svc: resolveInvoicePdf (organizationId, orderNumber, sessionId)
    Svc->>Repo: getEffectiveOrder (строгий фильтр WHERE organization_id = $1)
    Repo->>PG: SELECT effective order + invoice (приоритет session_id над NULL)
    PG-->>Repo: Заявка и связанный счёт (или null)
    alt Заявка чужая/не найдена или счёт не выставлен
        Svc-->>User: 404 NOT_FOUND (анти-IDOR, без 403)
    end
    Svc->>Svc: Поиск пути в белом списке ALLOWED_INVOICE_ASSETS[invoice.assetKey]
    Svc->>FS: Проверка fs.existsSync(filePath) и санитизация имени файла
    Svc-->>Route: { filePath, safeFilename }
    Route->>Route: Заголовки Content-Type: application/pdf, Cache-Control: private, no-store, Content-Disposition
    Route->>FS: fs.createReadStream(filePath).pipe(res)
    FS-->>User: 200 application/pdf (%PDF- поток)
```

---

## 6. Безопасность, надёжность и эксплуатация

| Механизм | Фактическая реализация в коде |
| --- | --- |
| **Валидация входа (Zod)** | Все query, params и JSON-тела проверяются схемами из `shared/schemas.ts`; битый JSON перехватывается `errorHandler.ts` → `400 VALIDATION_ERROR`. |
| **Защита от IDOR** | Все SQL-запросы в `server/repository/postgres.ts` фильтруются по `organization_id` (`DEMO_ORG_ID`); чужие и несуществующие заявки/счета всегда возвращают `404 NOT_FOUND`. |
| **Защита от Path Traversal и кэширования PDF** | `ALLOWED_INVOICE_ASSETS` в `server/service/orderService.ts` отображает `asset_key` на `path.resolve(process.cwd(), 'materials/invoice-demo.pdf')`; путь никогда не собирается из пользовательского ввода или БД. Ответ отдаётся с `Cache-Control: private, no-store`. |
| **Optimistic Locking (`409`)** | Все мутации требуют `expectedVersion`; `UPDATE orders ... WHERE id = $3 AND organization_id = $4 AND version = $5` + перехват `SQLSTATE 23505` на `uq_orders_session_number` → `409 VERSION_CONFLICT`. На фронтенде `useOrder.ts` автоматически перечитывает свежую заявку и показывает toast. |
| **Строгая FSM (`422`)** | Валидация всех переходов и кросс-инвариантов (`Обработка × Оплата`, запрет исключения последней активной позиции, запрет `report_payment` при `invoice.isStale`, запрет `cancel_order` после частичной/полной оплаты или отгрузки) в `server/domain/fsm.ts`. |
| **Защита от XSS** | Во всех Vue-компонентах используется только текстовая интерполяция; `v-html` не применяется ни в одном файле (дополнительно контролируется ESLint `eslint-plugin-vue`). |
| **Cookie и Proxy Hardening** | `app.set('trust proxy', 1)`; `demo_session` проверяется `z.string().uuid()` (битое значение → `null`, никогда не SQL `22P02`); cookie выставляется с `HttpOnly; SameSite=Lax; Path=/; Max-Age=604800` (+ `Secure` при `NODE_ENV=production`). |
| **Rate-limiting мутаций (`429`)** | `server/http/middleware/rateLimit.ts` ограничивает `POST`/`PATCH` по IP (по умолчанию `30 req/min`, настраивается `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MS`), выставляет `Retry-After` и отвечает `429 RATE_LIMITED`. |
| **HTTP-заголовки и лимит тела** | `helmet` (с `upgradeInsecureRequests: null` для локального HTTP) и `express.json({ limit: '100kb' })` в `server/http/app.ts`. |
| **Маскировка `500`-ошибок** | `server/http/middleware/errorHandler.ts` логирует непредвиденные исключения только на сервере, клиенту отдаёт единый JSON `{ error: { code: "INTERNAL_ERROR", message: "..." } }` без стектрейсов и текстов PostgreSQL. |
| **Non-root Docker и Healthcheck** | `Dockerfile` переключается на `USER node` с правами владельца на `/app`; `HEALTHCHECK` проверяет `http://127.0.0.1:3000/api/v1/health` встроенным `fetch` Node 22. |
| **Graceful Shutdown** | `server/index.ts` перехватывает `SIGINT` и `SIGTERM`, закрывает HTTP-сервер (`server.close`) и корректно освобождает пул БД (`closeDb()`). |
| **Гигиена CoW-сессий без `setInterval`** | `server/db/init.ts` удаляет сессионные копии старше 7 дней (`cleanupExpiredSessions`) при старте сервера и лениво раз в 50 новых сессий (`notifyNewSessionCreated`), не оставляя открытых таймеров в процессе и тестах. |
| **CI-конвейер** | `.github/workflows/ci.yml` поднимает сервис `postgres:16-alpine` и выполняет `npm ci → npm run lint → npm run typecheck → npm test → npm run build → docker build`. |

---

## 7. Целевая Production-архитектура (масштабирование в реальной торговой компании)

В промышленной эксплуатации показанный прототип эволюционирует в **Read-heavy BFF-витрину** перед учётной системой торговой компании (1С:УТ / 1С:ERP, ЭДО, банк-клиент) без переписывания клиентской модели статусов и API-контракта:

1. **Read-heavy BFF и входящая синхронизация из 1С/ERP:**
   - Мастер-системой номенклатуры, цен, резервов, счетов и банковских выписок остаётся 1С/ERP.
   - Изменения из ERP (подбор позиций, перевыставление счёта, разноска оплат, статус отгрузки, закрытие по ТОРГ-2) поступают через подписанные вебхуки или брокер сообщений (RabbitMQ / Kafka) в воркер синхронизации и обновляют денормализованную Read Model в PostgreSQL портала.
2. **Исходящие команды покупателя через Transactional Outbox:**
   - Действия клиента (`confirm_order`, `exclude_item`, `answer_clarification`, `report_payment`, `report_delivery_issue`) фиксируются в PostgreSQL атомарно вместе с записью в таблице `outbox_events` (с ключом идемпотентности `idempotency_key` и `order.version`). Фоновый релей гарантированно доставляет команды в 1С с ретраями и защитой от дублей.
3. **Версионированные PDF-счета и УПД в S3 / MinIO:**
   - При каждом перевыставлении счёта ERP выгружает PDF в приватный бакет S3/MinIO (`invoices/{org_id}/{order_id}/v{n}.pdf` с контрольной суммой `sha256`), а в таблице `invoices` фиксируются версия, статус актуальности (`active` / `superseded` / `cancelled`) и срок резерва.
   - Бэкенд проверяет принадлежность счёта организации и права пользователя, после чего стримит файл через auth-прокси с `Cache-Control: private, no-store` или выдаёт короткоживущий pre-signed URL (TTL 60 с).
4. **Двухуровневый доступ (Magic-links + Личный кабинет с RBAC):**
   - **Уровень 1 (быстрый доступ к конкретной заявке):** подписанная ссылка (magic-link) с ограниченным TTL и scope `read:order` / `download:invoice` — для оперативной пересылки счёта бухгалтеру или согласования одной заявки.
   - **Уровень 2 (личный кабинет организации):** вход по корпоративному e-mail (OTP) или SSO/OIDC + 2FA, таблица связей `user_organizations` (поддержка холдингов с несколькими ЮЛ), скоупинг по `organization_id` (вплоть до PostgreSQL RLS) и ролевая матрица RBAC:
     - `Снабженец` — работа с позициями, ответы по аналогам, подтверждение приёмки и фиксация расхождений;
     - `Бухгалтер` — просмотр реквизитов, скачивание счетов/УПД, уведомления об оплате;
     - `Руководитель` — согласование сверхлимитных заказов, отмена, управление сотрудниками контрагента.

```mermaid
flowchart LR
    subgraph Clients["Пользователи покупателя (RBAC)"]
        U1["Снабженец / прораб"]
        U2["Бухгалтер"]
        U3["Руководитель закупок"]
    end

    Edge["Reverse Proxy / WAF (HTTPS + Rate Limit)"]

    subgraph BFF["B2B-портал (BFF-витрина)"]
        Auth["Auth & RBAC (Magic-link с TTL / OTP / SSO + org_id RLS)"]
        Api["API / BFF (Node.js + Vue 3 SPA)"]
        ReadDb["PostgreSQL (Read Model + Outbox + аудит событий)"]
        OutboxWorker["Outbox Relay Worker (идемпотентная доставка команд)"]
        SyncWorker["ERP Sync Consumer (вебхуки / брокер)"]
    end

    S3["Приватный S3 / MinIO (версии PDF-счетов и УПД)"]

    subgraph ERP["Контур поставщика"]
        OneC["1С:УТ / 1С:ERP (подбор, цены, резервы, ТОРГ-2)"]
        Bank["Банк-клиент и ЭДО (выписки, УПД, возвраты)"]
    end

    U1 & U2 & U3 -->|"HTTPS"| Edge --> Auth --> Api
    Api -->|"Чтение витрины + запись команд и Outbox"| ReadDb
    Api -->|"Auth-прокси / Presigned URL (60 с)"| S3
    ReadDb --> OutboxWorker -->|"Идемпотентный API / Брокер"| OneC
    OneC <--> Bank
    OneC -->|"События статусов и выписок"| SyncWorker --> ReadDb
    OneC -->|"Выгрузка версий PDF"| S3
```

---

## 8. Ограничения прототипа и заметки по сверке с `SPEC.md` / ADR

### Ограничения демо-прототипа
- **Без экрана входа:** прямой доступ по URL реализован намеренно по условию ТЗ; изоляция параллельных проверяющих обеспечивается Copy-on-Write сессиями (`demo_session`).
- **Один учебный PDF-документ:** для всех заявок со счётом отдаётся приложенный `materials/invoice-demo.pdf` по ключу `demo-invoice-pdf`. При изменении состава подобранных позиций сумма заявки расходится с суммой счёта, и включается защита `invoice.isStale = true` с блокировкой `report_payment`.
- **Имитация внешнего контура ERP/банка:** действия менеджера, банковская разноска выписок и закрытие по ТОРГ-2 не выполняются из клиентского интерфейса, а демонстрируются 9 готовыми заявками в `db/seed.sql`.

### Сверка фактического кода с `docs/SPEC.md` и `docs/decisions/`
Фактическая реализация строго соответствует сводной спецификации `docs/SPEC.md` и уточняющим решениям `ADR-009`…`ADR-012`. Зафиксированы следующие технические уточнения относительно ранних ADR и описания каркаса:

1. **Единственная реализация репозитория (`postgres.ts` без `memory.ts`):** в отличие от первоначальной формулировки `ADR-001` (уточнённой в `ADR-010`), файла `server/repository/memory.ts` в проекте нет. Инверсия зависимостей сохранена через интерфейс `OrderRepository` (`server/repository/types.ts`), что позволяет подменять репозиторий в модульных проверках обработки ошибок, но все функциональные тесты `tests/api.orders.test.ts` выполняются поверх реального PostgreSQL 16.
2. **Параметризация портов в `docker-compose.yml`:** порты хоста объявлены как `${APP_HOST_PORT:-3000}:3000` и `${DB_HOST_PORT:-5432}:5432` (по умолчанию соответствуют `SPEC.md` — `3000` и `5432`, но позволяют поднимать стенд рядом с другими локальными сервисами без правки compose-файла).
3. **Два режима Caddy в `docker-compose.prod.yml`:** сеть `backend` сделана `internal: true`, внешняя сеть прокси настраивается через `CADDY_NETWORK` (для общего `caddy` на VPS, `ADR-011`), а встроенный сервис `caddy:2-alpine` вынесен в `profiles: ["standalone"]` для автономного запуска на чистом сервере.
4. **Явные директивы `@source` в `src/style.css`:** добавлены `@source "../index.html";` и `@source "./";` для Tailwind CSS v4, чтобы локальная сборка на Windows внутри вложенного воркспейса не пропускала утилитарные классы из-за родительского `.gitignore`.
5. **Отложенная выдача `demo_session` cookie (`prepareMutationSession`):** `Set-Cookie` выставляется в `server/http/routes/orders.ts` только после успешного завершения транзакции мутации — отклонённые запросы (`400`/`404`/`409`/`422`) не выдают cookie и не увеличивают счётчик ленивой очистки.
6. **Отсутствие `assets/`, CSV-экспорта, чипов сроков, `add_comment` в `/actions` и `setInterval`:** реализовано строго в соответствии с уточняющими `ADR-010`, `ADR-011` и `ADR-012` (которые отменяют соответствующие пункты ранних `ADR-001`, `ADR-002`, `ADR-004`).
