# Архитектура проекта: b2b-order-portal-demo

Фактическая архитектура текущей реализации (контейнеры, модель данных, основной поток мутации и меры безопасности).

## 1. Контейнеры и развёртывание (C4 Level 2)

В production Express 4 раздаёт одновременно `/api/v1/*` и собранный клиент Vue 3 (`dist/`) из одного контейнера `b2b-portal-app` (`USER node`, без CORS). Порты `3000` и `5432` наружу не пробрасываются — БД изолирована в `backend` (`internal: true`), а внешний HTTPS-трафик терминирует Caddy (`demo-portal.7cout.ru`).

```mermaid
flowchart LR
    Browser["Браузер покупателя (Vue 3 SPA)"]

    subgraph VPS["VPS Ubuntu 24.04 (Docker Compose)"]
        Caddy["Caddy 2 (порты 80, 443, авто-HTTPS)"]

        subgraph ProxyNet["Docker-сеть: caddy_net"]
            App["b2b-portal-app: Node.js 22 + Express 4 (порт 3000 внутри сети)"]
        end

        subgraph InternalNet["Docker-сеть: backend (internal)"]
            PG["b2b-portal-db: PostgreSQL 16 (порт 5432, volume pg_data)"]
        end

        Pdf["materials/invoice-demo.pdf (read-only)"]
    end

    Browser -->|"HTTPS"| Caddy
    Caddy -->|"reverse_proxy b2b-portal-app:3000"| App
    App -->|"TCP SQL (pg.Pool)"| PG
    App -->|"Чтение по белому списку asset_key"| Pdf
```

**Слои кода:**
- `shared/` — общий контракт фронта и бэка: форматирование копеек (`money.ts`), справочник статусов и 6-шагового степпера (`statuses.ts`), Zod-схемы запросов/ответов (`schemas.ts`).
- `server/` — `http/` (Express, middleware `sessionContext`, `rateLimit`, `errorHandler`, роуты `/api/v1/health` и `/api/v1/orders`) → `service/orderService.ts` → чистая доменная логика без I/O `domain/{fsm.ts,order.ts,errors.ts}` + `repository/{types.ts,postgres.ts}` → `db/{pool.ts,tx.ts,init.ts}`.
- `src/` — `router/index.ts` → `views/{OrderDetailView,OrdersListView}` → `components/*` + `composables/{useOrder,useToast}` + `api/client.ts`.

---

## 2. Модель данных (`db/schema.sql`)

```mermaid
erDiagram
    organizations ||--o{ orders : "organization_id"
    orders ||--o{ order_items : "order_id (CASCADE)"
    orders ||--o{ invoices : "order_id (CASCADE)"
    orders ||--o{ order_events : "order_id (CASCADE)"

    organizations {
        uuid id PK
        text name
        text inn
        text kpp
        text address
        text email
        boolean is_fictional
        text note
    }

    orders {
        uuid id PK
        text order_number
        uuid organization_id FK
        uuid session_id "NULL=эталон, UUID=копия сессии"
        text supplier_name
        text scenario_title
        text processing_status "11 кодов CHECK"
        text payment_status "5 кодов CHECK"
        bigint paid_kopecks
        integer version "optimistic lock"
        timestamptz updated_at
    }

    order_items {
        uuid id PK
        uuid order_id FK
        integer line_number "UNIQUE(order_id, line_number)"
        text client_name
        text supplier_name
        text supplier_sku
        integer quantity
        text unit
        bigint unit_price_kopecks "NULL для pending/unavailable"
        bigint line_total_kopecks "quantity * unit_price_kopecks"
        text shipping_eta
        text status "matched/pending/unavailable/excluded"
        text previous_status "NULL вне excluded"
    }

    invoices {
        uuid id PK
        uuid order_id FK
        text invoice_number
        text filename
        text asset_key
        bigint amount_kopecks
        integer included_items_count
        text note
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

Ключевые ограничения СУБД:
- **Копейки в `BIGINT`:** `chk_item_pricing_consistency` проверяет `COALESCE(previous_status, status)`: у `matched` обязательны `supplier_name`, `supplier_sku`, цена и равенство `line_total_kopecks = quantity * unit_price_kopecks`; у `pending`/`unavailable` цена и сумма строго `NULL`.
- **Частичные уникальные индексы CoW:** `uq_orders_template_number` (`WHERE session_id IS NULL`) и `uq_orders_session_number` (`WHERE session_id IS NOT NULL`).
- **Идемпотентный `initDb()`:** при старте сервера накатывает `db/schema.sql`, `db/seed.sql` (обновляя только `session_id IS NULL`) и удаляет сессии старше 7 дней.

---

## 3. Поток мутации с Copy-on-Write и Optimistic Locking

```mermaid
sequenceDiagram
    actor User as Браузер
    participant MW as sessionContext + rateLimit
    participant Route as routes/orders.ts (Zod)
    participant Repo as PostgresOrderRepository
    participant FSM as domain/fsm.ts
    participant PG as PostgreSQL 16

    User->>MW: POST /actions или PATCH /items/:line (expectedVersion, Cookie?)
    MW->>MW: Валидация UUID demo_session (иначе null), лимит 30/мин (429)
    MW->>Route: Проверка схемы Zod (400 при ошибке)
    Route->>Repo: mutateOrderWithCow (orgId, orderNumber, sessionId, expectedVersion)
    Repo->>PG: BEGIN + SELECT ... WHERE session_id = $3 FOR UPDATE
    alt Копии сессии ещё нет
        Repo->>PG: SELECT эталона (session_id IS NULL, проверка org_id -> 404)
        Repo->>PG: Клонирование orders + order_items + invoices + order_events
        Note over Repo,PG: Конкурентная вставка (SQLSTATE 23505) -> 409 VERSION_CONFLICT
    end
    Repo->>FSM: Чистая проверка переходов и инвариантов (422 при нарушении)
    Repo->>PG: UPDATE order_items + INSERT order_events
    Repo->>PG: UPDATE orders SET version = version + 1 WHERE id & org_id & version = expectedVersion
    alt rowCount === 0
        Repo->>PG: ROLLBACK -> 409 VERSION_CONFLICT
    end
    Repo->>PG: COMMIT
    Route->>User: 200 { order } (+ Set-Cookie demo_session при новой сессии)
```

---

## 4. Защита и эксплуатация

| Механизм | Где реализовано |
| --- | --- |
| Валидация входа (`400`) и единый JSON-конверт ошибок | `shared/schemas.ts`, `server/http/middleware/errorHandler.ts` (при `500` скрывает стектрейс и текст SQL) |
| Защита от IDOR (`404`) | Все SQL-запросы в `server/repository/postgres.ts` скоупятся по `organization_id` |
| Защита PDF от Path Traversal | Белый список `ALLOWED_INVOICE_ASSETS` в `server/service/orderService.ts`, `Cache-Control: private, no-store` |
| Гонки и двойные клики (`409`) | `expectedVersion` на сервере + единый лок `isMutating` и авто-перечитывание при `409` в `src/composables/useOrder.ts` |
| Защита от XSS и флуда (`429`) | В шаблонах Vue нет `v-html`; `helmet`, `express.json({ limit: '100kb' })`, `rateLimit.ts` (`30 req/min` на `POST`/`PATCH`) |
| Контейнер и завершение | `USER node`, `HEALTHCHECK` на `/api/v1/health`, graceful shutdown (`SIGINT`/`SIGTERM`) в `server/index.ts`, CI на `postgres:16-alpine` |
