# Техническая спецификация: b2b-order-portal-demo

**Проект:** `b2b-order-portal-demo` — B2B-кабинет покупателя торговой компании  
**Публичный URL:** `https://demo-portal.7cout.ru`  
**Стек:** Vue 3 (`<script setup>`) + TypeScript + Vite + Tailwind CSS v4 · Node.js 22 + Express 4 + Zod + Helmet + чистый `pg` + PostgreSQL 16 · Docker (Single Deployment Unit) + Caddy (авто-HTTPS) · Vitest + ESLint + GitHub Actions CI  
**Карта решений (ADR):** [docs/decisions/INDEX.md](decisions/INDEX.md) (`ADR-001` … `ADR-012`)  
**Пользовательские сценарии и диаграммы:** [docs/user-scenarios.md](user-scenarios.md) (`UC-01` … `UC-10`, Mermaid FSM/BPMN, Gherkin, матрица трассируемости)

---

## 1. Цели и границы (по ТЗ и ADR-001, ADR-002)

### Обязательные требования ТЗ (`materials/brief.md`)
1. **Прямой HTTPS-доступ без авторизации:** открытие `/` сразу показывает учебную заявку `№ 853933` в исходном состоянии (`9/10` подобраны, `1` ожидает подбора, итог `131 786,00 ₽`, оплата `Ожидает оплаты`, счёт `DEMO-853933`).
2. **Заявка и реквизиты:** номер `853933`, плательщик `ООО Учебный покупатель` (ИНН `0000000000`, КПП `000000000`, `Учебный адрес, дом 0`, `buyer@example.com`), поставщик `ООО Учебный поставщик (вымышленная организация)`, явная маркировка учебных данных («Вымышленные учебные реквизиты. Не для реальных платежей.»).
3. **Статусы глазами покупателя:** прозрачно видно, что сейчас происходит, какие этапы пройдены, что будет дальше и требуется ли действие покупателя. Процесс обработки заявки строго отделён от статуса оплаты. Предусмотрена наглядная демонстрация нескольких состояний заявки для проверяющего и AI-агента.
4. **Товарные позиции:** для каждой из 10 строк показаны исходное наименование клиента, предложенный товар поставщика и артикул (`DEMO-001`..`DEMO-009`), количество, ед. изм., цена, сумма и срок отгрузки.
5. **Необработанная позиция №10 и предварительный итог:** `Тройник DN160/110 45°` (4 шт.) не выглядит как `0 ₽` или ошибка; рядом с итогом `131 786,00 ₽` явно объясняется, что сумма предварительная (по 9 из 10 позиций, отдельное начисление НДС не предусмотрено) и изменится после оценки 10-й позиции.
6. **Скачивание PDF-счёта:** реально работающие кнопки скачивания и открытия учебного `materials/invoice-demo.pdf`.
7. **Визуальное качество и адаптивность:** деловой B2B-дизайн, удобство на десктопе (`1280px+`) и мобильном (`375px`) без горизонтального развала.
8. **Исходный код + README + объяснение решения:** GitHub-репозиторий, команды локального запуска, воспроизводимый деплой на VPS, обоснование стека, статусов, серверной архитектуры, ограничений прототипа и роли AI.

### Явные границы системы (вне компетенции портала)
- Юридическое оформление расхождений при приёмке (акт ТОРГ-2, корректировочный УПД в ЭДО), организация довоза, возврат средств на расчётный счёт и банковская разноска выписок находятся в контуре ERP/1С и бухгалтерии. Портал фиксирует факт приёмки или первичное обращение по расхождению и отображает финальный статус (`closed_with_issue`).

---

## 2. Анализ учебных данных и базовые демо-заявки (ADR-006, ADR-007, ADR-009, ADR-012)

### Учебная заявка №853933 (эталон из `materials/order.json`, `positions.csv`, `invoice-demo.pdf`)
- **Плательщик:** `ООО Учебный покупатель`, ИНН `0000000000`, КПП `000000000`, `Учебный адрес, дом 0`, `buyer@example.com` (`isFictional: true`, `note: "Вымышленные учебные реквизиты. Не для реальных платежей."`).
- **Поставщик:** `ООО Учебный поставщик (вымышленная организация)`.
- **Счёт:** `DEMO-853933`, файл `materials/invoice-demo.pdf`, сумма `131 786,00 ₽` (включены 9 подобранных позиций; `vat_note: "Учебная сумма; отдельное начисление НДС не предусмотрено."`; `note: "Учебный счёт. Не для реальных платежей. Банковские реквизиты не указаны: документ учебный."`).
- **Сверка позиций и сумм:**
  - Поз. 1–7 (`DEMO-001`..`DEMO-007`): срок отгрузки `2-3 рабочих дня после оплаты`, сумма `6 584 400` коп. (`65 844,00 ₽`, 90 шт.).
  - Поз. 8–9 (`DEMO-008`..`DEMO-009`): срок отгрузки `5-7 рабочих дней после оплаты`, сумма `6 594 200` коп. (`65 942,00 ₽`, 12 шт.).
  - Поз. 10 (`Тройник DN160/110 45°`, 4 шт.): `status = 'pending'`, все поля предложения, артикула, цены, суммы и срока — `null`.
  - **Итого по 9 подобранным позициям:** `13 178 600` коп. = `131 786,00 ₽` (102 шт. подобранных + 4 шт. в подборе = 106 шт.). *(Сверка: 8+32+12+10+6+14+8+10+2 = 102 шт., +4 = 106 шт.)*
- **Выявленные граничные случаи:**
  1. Поз. 10 с `null`-полями — запрещено отображать `0,00 ₽` или `NaN`.
  2. Разные сроки отгрузки внутри одной заявки (`2-3` и `5-7` раб. дней + `null`) — в сводке показываем диапазон `2–7 раб. дней после оплаты (по 1 поз. уточняется)` и срок в каждой строке.
  3. Длинные различающиеся наименования клиента и поставщика (например, поз. 1: «Труба НПВХ для наружной канализации SN4 Ду110, 3 м» → «Труба ПВХ Sinikon DN110×3,2 SN4, 3000 мм») — нельзя обрезать технические параметры.
  4. Статический `materials/invoice-demo.pdf` зафиксирован на 9 позиций (`131 786,00 ₽`) — если клиент изменит состав подобранных позиций (`order.totalKopecks !== invoice.amount_kopecks`), сервер помечает счёт `isStale: true` («Предварительный счёт требует перевыставления»): PDF остаётся доступным для ознакомления, но действие `report_payment` блокируется (`422`) до перевыставления счёта или возврата прежнего состава.

### 9 базовых демо-заявок в `db/seed.sql` (покрытие всех состояний FSM)

| № заявки | Сценарий | Статус обработки | Статус оплаты | Позиции | Что может проверить пользователь |
| --- | --- | --- | --- | --- | --- |
| **`853933`** *(главная `/`)* | **Частичный подбор (эталон ТЗ)** | `partial_quote` | `unpaid` | 9 `matched`, 1 `pending` (`131 786,00 ₽`) | Скачать/открыть PDF, исключить 10-ю (→ `quote_ready`) или любую другую позицию, вернуть позицию, согласовать 9 позиций в 1 шаг (авто-исключив 10-ю → `confirmed`), сообщить об оплате, оставить комментарий, отменить, сбросить |
| `853945` | Новая заявка в работе | `matching` | `not_invoiced` | 3 `pending` | Посмотреть ранний этап без счёта, написать комментарий, отменить |
| `853940` | Вопрос менеджера по аналогу | `clarification_needed` | `not_invoiced` | 3 `matched`, 1 `unavailable` | Ответить на уточнение менеджера (→ `matching`) или исключить недоступную позицию (→ `quote_ready`) |
| `853918` | Всё подобрано, ждёт решения | `quote_ready` | `unpaid` | 5 `matched` | Согласовать заявку (→ `confirmed`), исключить/вернуть позицию, скачать счёт, сообщить об оплате, отменить |
| `853890` | Частичная оплата по счёту | `confirmed` | `partially_paid` | 4 `matched` (`paid < total`) | Увидеть замороженный состав, прогресс оплаты, «Сообщить о доплате» и «Запросить отмену у менеджера» (1-клик отмена заблокирована) |
| `853874` | Заказ едет на объект | `in_delivery` | `paid` | 4 `matched` | «Подтвердить получение» (→ `completed`) или «Сообщить о проблеме с поставкой» (→ `delivery_issue` → затем «Проблема решена») |
| `853812` | Успешно закрытая заявка | `completed` | `paid` | 3 `matched` | Архив только на чтение, полный таймлайн, скачивание счёта |
| `853780` | Закрыта с расхождением (ТОРГ-2) | `closed_with_issue` | `paid` | 3 `matched` | Негативный/частичный исход приёмки (закрыта ERP по акту ТОРГ-2, возврат в бухгалтерии) |
| `853799` | Отменённая заявка | `cancelled` | `not_invoiced` | 2 `pending` | Архивная отмена с зафиксированной причиной в истории |

---

## 3. Архитектура и структура проекта (ADR-001, ADR-010, ADR-011, ADR-012)

```text
b2b-order-portal-demo/
├── .github/workflows/ci.yml        # Postgres 16 service + lint, typecheck, Vitest, build, Docker build
├── materials/                      # Исходные учебные материалы ТЗ (неизменяемые)
│   ├── brief.md                    # Текст задания
│   ├── order.json                  # Эталонные данные заявки №853933
│   ├── positions.csv               # Таблица позиций заявки №853933
│   └── invoice-demo.pdf            # Учебный PDF-счёт (отдаётся сервером по белому списку)
├── db/
│   ├── schema.sql                  # Схема PostgreSQL 16 (таблицы, CHECK, частичные UNIQUE, индексы)
│   └── seed.sql                    # Идемпотентный seed (9 базовых заявок, включая №853933)
├── docs/
│   ├── SPEC.md                     # Этот документ
│   ├── user-scenarios.md           # Пользовательские сценарии (UC-01..10, Mermaid, Gherkin, трассируемость)
│   └── decisions/                  # Карта ADR (INDEX.md + 001..012)
├── shared/                         # Общий контракт фронта и бэка (DTO + Zod + константы статусов)
│   ├── statuses.ts                 # Коды, подписи, цвета, описания и порядок этапов
│   ├── schemas.ts                  # Zod-схемы запросов, ответов и единого конверта ошибок API v1
│   └── money.ts                    # Безопасное форматирование копеек (131 786,00 ₽)
├── server/
│   ├── db/
│   │   ├── pool.ts                 # pg.Pool, query(), checkDbConnection(), closeDb()
│   │   ├── tx.ts                   # TransactionManager (BEGIN / COMMIT / ROLLBACK)
│   │   └── init.ts                 # initDb(): идемпотентный накат schema.sql + seed.sql и очистка старых сессий
│   ├── domain/
│   │   ├── errors.ts               # DomainError: Validation, NotFound, InvalidTransition, VersionConflict, RateLimited
│   │   ├── fsm.ts                  # Чистые функции FSM: допустимые действия, пересчёт статуса, частичное согласование
│   │   └── order.ts                # Чистый расчёт итогов, диапазона сроков, флага isStale у счёта
│   ├── repository/
│   │   ├── types.ts                # Интерфейс OrderRepository
│   │   └── postgres.ts             # Единственная реализация на чистом pg + parseSafeKopecks + Copy-on-Write
│   ├── service/
│   │   └── orderService.ts         # Бизнес-сценарии (чтение, действия, позиции, комментарии, сброс, PDF)
│   ├── http/
│   │   ├── app.ts                  # createApp(): trust proxy, Helmet, JSON limit, роуты, SPA fallback
│   │   ├── middleware/
│   │   │   ├── sessionContext.ts   # Демо-организация + UUID-валидация и установка HttpOnly cookie demo_session
│   │   │   ├── rateLimit.ts        # In-memory защита мутирующих маршрутов (POST/PATCH) по IP → 429
│   │   │   └── errorHandler.ts     # Единый маппинг ошибок → { error: { code, message, details? } }
│   │   └── routes/
│   │       ├── health.ts           # GET /api/v1/health
│   │       └── orders.ts           # /api/v1/orders/*
│   └── index.ts                    # Composition root: initDb(), listen, graceful shutdown
├── src/                            # Frontend Vue 3 (<script setup>) + Tailwind v4
│   ├── api/client.ts               # Типизированный fetch-клиент к /api/v1/*
│   ├── composables/
│   │   ├── useToast.ts             # Централизованные toast-уведомления
│   │   └── useOrder.ts             # Состояние, единый лок isMutating, авто-обновление при 409
│   ├── components/
│   │   ├── DemoToolbar.vue         # Верхняя демо-плашка (print:hidden): дисклеймер, переключатель 9 сценариев, сброс
│   │   ├── AppHeader.vue           # Шапка B2B-кабинета: бренд поставщика, «Все заявки», плательщик, печать
│   │   ├── StatusBadge.vue         # Единый бейдж статуса (цвет + точка/иконка + текст)
│   │   ├── OrderStepper.vue        # Строго линейный 6-шаговый прогресс (с семантической индикацией отклонений)
│   │   ├── ActionBanner.vue        # Блок «Что происходит и что делать дальше» + процессные действия
│   │   ├── OrderSummaryCards.vue   # Карточка «Итог и счёт» (кнопки PDF) + карточка «Плательщик и условия»
│   │   ├── OrderItemsSection.vue   # Табы статусов строк, десктопная таблица + мобильные карточки 375px
│   │   ├── OrderTimeline.vue       # История событий (даты в МСК) + форма комментария / ответа менеджеру
│   │   ├── ConfirmModal.vue        # Модалка подтверждения (частичное согласование, отмена, оплата, проблема приёмки)
│   │   ├── ToastContainer.vue      # Всплывающие уведомления
│   │   └── OrderSkeleton.vue       # Loading-скелетоны
│   ├── views/
│   │   ├── OrderDetailView.vue     # Карточка заявки (`/` → 853933 и `/orders/:number`)
│   │   └── OrdersListView.vue      # Список всех заявок (`/orders`) + поиск/фильтры + «Сбросить все»
│   ├── router/index.ts             # `/` → 853933, `/orders`, `/orders/:number`
│   ├── App.vue
│   ├── main.ts
│   └── style.css                   # Tailwind v4 + @media print
├── tests/
│   ├── domain.fsm.test.ts          # Быстрые unit-тесты чистых функций domain/ (копейки, FSM, пересчёт статусов)
│   └── api.orders.test.ts          # Интеграционные HTTP-тесты Express поверх реального PostgreSQL 16
├── .gitattributes                  # LF для текста, binary для *.pdf
├── Caddyfile                       # Конфиг авто-HTTPS для demo-portal.7cout.ru
├── Dockerfile                      # Multi-stage (builder с shared/ + runner non-root с db/ и materials/)
├── docker-compose.yml              # Локальный запуск (Postgres 16 + App)
├── docker-compose.prod.yml         # Продакшн VPS (Postgres 16 + App в сети Caddy, без открытых портов 3000/5432)
├── eslint.config.js                # ESLint flat config (TS + Vue)
├── package.json
├── tsconfig.json                   # Включает src/, server/, shared/, tests/
├── vite.config.ts
└── README.md
```

---

## 4. Схема PostgreSQL и Copy-on-Write (ADR-005, ADR-007, ADR-009, ADR-011)

### Таблицы и ограничения (`db/schema.sql`)

```sql
CREATE TABLE IF NOT EXISTS organizations (
  id           UUID PRIMARY KEY,
  name         TEXT NOT NULL,
  inn          TEXT NOT NULL,
  kpp          TEXT NOT NULL,
  address      TEXT NOT NULL,
  email        TEXT NOT NULL,
  is_fictional BOOLEAN NOT NULL DEFAULT true,
  note         TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
  id                     UUID PRIMARY KEY,
  order_number           TEXT NOT NULL,
  organization_id        UUID NOT NULL REFERENCES organizations(id),
  session_id             UUID NULL, -- NULL = read-only эталон, UUID = персональная копия сессии
  supplier_name          TEXT NOT NULL,
  scenario_title         TEXT NOT NULL, -- Краткая подпись сценария для демо-селектора и списка
  processing_status      TEXT NOT NULL CHECK (processing_status IN (
                           'received', 'matching', 'clarification_needed',
                           'partial_quote', 'quote_ready', 'confirmed',
                           'in_delivery', 'delivery_issue', 'completed',
                           'closed_with_issue', 'cancelled'
                         )),
  payment_status         TEXT NOT NULL CHECK (payment_status IN (
                           'not_invoiced', 'unpaid', 'payment_reported',
                           'partially_paid', 'paid'
                         )),
  currency               TEXT NOT NULL DEFAULT 'RUB' CHECK (currency = 'RUB'),
  paid_kopecks           BIGINT NOT NULL DEFAULT 0 CHECK (paid_kopecks >= 0),
  processing_note        TEXT,
  clarification_question TEXT,
  resolution_note        TEXT,
  vat_note               TEXT NOT NULL DEFAULT 'Учебная сумма; отдельное начисление НДС не предусмотрено.',
  version                INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_template_number
  ON orders (order_number) WHERE session_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_session_number
  ON orders (order_number, session_id) WHERE session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_org_session
  ON orders (organization_id, session_id);

CREATE INDEX IF NOT EXISTS idx_orders_session_updated
  ON orders (updated_at) WHERE session_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS order_items (
  id                 UUID PRIMARY KEY,
  order_id           UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  line_number        INTEGER NOT NULL CHECK (line_number > 0),
  client_name        TEXT NOT NULL,
  supplier_name      TEXT NULL,
  supplier_sku       TEXT NULL,
  quantity           INTEGER NOT NULL CHECK (quantity > 0),
  unit               TEXT NOT NULL,
  unit_price_kopecks BIGINT NULL CHECK (unit_price_kopecks >= 0),
  line_total_kopecks BIGINT NULL CHECK (line_total_kopecks >= 0),
  shipping_eta       TEXT NULL,
  status             TEXT NOT NULL CHECK (status IN ('pending', 'matched', 'unavailable', 'excluded')),
  previous_status    TEXT NULL CHECK (previous_status IN ('pending', 'matched', 'unavailable')),
  item_note          TEXT NULL,
  UNIQUE (order_id, line_number),
  CONSTRAINT chk_item_excluded_prev CHECK (
    (status = 'excluded' AND previous_status IS NOT NULL)
    OR
    (status <> 'excluded' AND previous_status IS NULL)
  ),
  CONSTRAINT chk_item_pricing_consistency CHECK (
    (COALESCE(previous_status, status) = 'matched'
      AND supplier_name IS NOT NULL
      AND supplier_sku IS NOT NULL
      AND unit_price_kopecks IS NOT NULL
      AND line_total_kopecks = quantity * unit_price_kopecks)
    OR
    (COALESCE(previous_status, status) IN ('pending', 'unavailable')
      AND unit_price_kopecks IS NULL
      AND line_total_kopecks IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_line
  ON order_items (order_id, line_number);

CREATE TABLE IF NOT EXISTS invoices (
  id                   UUID PRIMARY KEY,
  order_id             UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  invoice_number       TEXT NOT NULL,
  filename             TEXT NOT NULL,
  asset_key            TEXT NOT NULL, -- Ключ из белого списка сервера (напр. 'demo-invoice-pdf')
  amount_kopecks       BIGINT NOT NULL CHECK (amount_kopecks >= 0),
  included_items_count INTEGER NOT NULL CHECK (included_items_count >= 0),
  is_training          BOOLEAN NOT NULL DEFAULT true,
  note                 TEXT,
  issued_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (order_id, invoice_number)
);

CREATE TABLE IF NOT EXISTS order_events (
  id          UUID PRIMARY KEY,
  order_id    UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  actor_type  TEXT NOT NULL CHECK (actor_type IN ('system', 'manager', 'client')),
  event_type  TEXT NOT NULL,
  title       TEXT NOT NULL,
  description TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_events_order_created
  ON order_events (order_id, created_at DESC, id DESC);
```

### Граница `BIGINT` (`pg` → TypeScript) и инициализация БД (`initDb()`)
- **Парсинг копеек:** драйвер `pg` возвращает `BIGINT` (`OID 20`) как `string`. В `server/repository/postgres.ts` все денежные колонки маппятся через `parseSafeKopecks(val: string | number): number` с проверкой `Number.isSafeInteger`.
- **Программный `initDb()`:** при старте Node.js-сервера (`server/db/init.ts`) автоматически накатываются `db/schema.sql` и идемпотентный `db/seed.sql` (с фиксированными UUID и `ON CONFLICT (id) DO UPDATE` для эталонных записей `session_id IS NULL`), чтобы изменения сидов применялись даже на существующем Docker volume `pg_data`.
- **Очистка старых демо-сессий без фоновых таймеров:** запрос `DELETE FROM orders WHERE session_id IS NOT NULL AND updated_at < now() - interval '7 days'` выполняется один раз в `initDb()` при старте и лениво раз в 50 созданий новой сессии (без `setInterval`, чтобы не удерживать открытые хэндлы в тестах Vitest).

---

## 5. Машина состояний, правила действий и безопасность (ADR-003..005, ADR-009..011)

### Функция пересчёта статуса подбора по активным (`status <> 'excluded'`) позициям
При любом `exclude` или `restore` товарной позиции статус заявки вычисляется детерминированно:
1. Есть хотя бы одна активная `unavailable` → `clarification_needed`.
2. Все активные позиции `matched` → `quote_ready`.
3. Есть одновременно `matched` и `pending` → `partial_quote`.
4. Все активные позиции `pending` (`0` `matched`) → `matching`.

### Допустимые переходы по действиям покупателя

| Операция | Допустимый `processing_status` | Допустимый `payment_status` | Результат и бизнес-инварианты |
| --- | --- | --- | --- |
| `PATCH /items/:lineNumber` (`exclude`) | `partial_quote`, `quote_ready`, `clarification_needed` | `not_invoiced`, `unpaid` | Если остаётся ≥ 1 активная позиция: `previous_status = status`, `status → excluded`, пересчёт `processing_status` по функции выше. Исключение последней активной позиции запрещено (`422`). |
| `PATCH /items/:lineNumber` (`restore`) | `partial_quote`, `quote_ready`, `clarification_needed`, `matching` | `not_invoiced`, `unpaid` | `status → previous_status`, `previous_status → NULL`, пересчёт `processing_status` по функции выше. |
| `answer_clarification` (`POST /actions`) | `clarification_needed` | любой | Непустой ответ сохраняется в `order_events`, заявка `→ matching`. |
| `confirm_order` (`POST /actions`, **Вариант Б**) | `partial_quote` (при ≥ 1 активной `matched`), `quote_ready` | любой | В одной транзакции: если заявка в `partial_quote`, все активные `pending` / `unavailable` позиции атомарно переводятся в `excluded` (`previous_status` сохраняется); заявка `→ confirmed`, состав замораживается, запись в `order_events`. |
| `report_payment` (`POST /actions`) | не терминальный (`<> completed`, `closed_with_issue`, `cancelled`) | `unpaid`, `partially_paid` | Требуется наличие актуального счёта (`!invoice.isStale`, т.е. `invoice.amount_kopecks === order.totalKopecks`; иначе `422`). Оплата `→ payment_reported`, запись в `order_events` с опциональным номером платёжки. |
| `cancel_order` (`POST /actions`) | `received`, `matching`, `clarification_needed`, `partial_quote`, `quote_ready`, `confirmed` | `not_invoiced`, `unpaid`, `payment_reported` | Заявка `→ cancelled`, опциональная причина пишется в `order_events`. |
| `request_cancel` (`POST /actions`) | `confirmed` (при `partially_paid`/`paid`), `in_delivery`, `delivery_issue` | любой | Статус не меняется; в `order_events` фиксируется обращение «Запрос отмены менеджеру». |
| `confirm_delivery` (`POST /actions`) | `in_delivery`, `delivery_issue` | любой | Заявка `→ completed` (из `delivery_issue` пишется «Проблема урегулирована, получение подтверждено»). |
| `report_delivery_issue` (`POST /actions`) | `in_delivery` | любой | Заявка `→ delivery_issue`, тип (`shortage` / `damage` / `mismatch`) + описание в `order_events`. |
| `POST /comments` | любой нетерминальный | любой | Свободный комментарий покупателя (`1..1000` симв.) записывается с `actor_type = 'client'` в `order_events`. |

### Защита на уровне бэкенда (AppSec)
1. **Optimistic Locking:** все мутации принимают `expectedVersion`; в SQL `UPDATE orders SET ..., version = version + 1, updated_at = now() WHERE id = ... AND version = ...`. При несовпадении возвращается `409 VERSION_CONFLICT`.
2. **IDOR-защита:** все SQL-запросы скоупятся по `organization_id` из контекста (`DEMO_ORG_ID`). Чужие или несуществующие заявки и счета всегда возвращают `404 NOT_FOUND` (без утечки `403`).
3. **Защита PDF от Path Traversal:** сервер хранит карту `ALLOWED_INVOICE_ASSETS = { 'demo-invoice-pdf': path.resolve('materials/invoice-demo.pdf') }`; имя файла из БД никогда не склеивается с файловой системой, заголовок ответа включает `Cache-Control: private, no-store`.
4. **Укреплённый Copy-on-Write:**
   - `sessionContext.ts` проверяет cookie `demo_session` через `z.string().uuid()`; невалидное значение сбрасывается в `null` (защита от SQL `22P02`).
   - В Express включён `app.set('trust proxy', 1)`; cookie выставляется с `HttpOnly; SameSite=Lax; Path=/; Max-Age=604800` и `Secure` при `NODE_ENV === 'production'`.
   - Конкурентная гонка первого клонирования (`SQLSTATE 23505` на `uq_orders_session_number`) перехватывается и маппится в `409 VERSION_CONFLICT`.
5. **Защита от флуда:** мутирующие маршруты (`POST`, `PATCH`) ограничены in-memory rate-limiter по IP (`30 req/min` → `429 RATE_LIMITED`).

---

## 6. Спецификация REST API (`/api/v1/*`) (ADR-010)

| Метод и путь | Назначение | Тело запроса (Zod) | Ответы |
| --- | --- | --- | --- |
| `GET /api/v1/health` | Проверка сервера и PostgreSQL | — | `200 { status: "ok", db: "connected" }` / `503` |
| `GET /api/v1/orders` | Список заявок организации (с подменой на копии текущей `demo_session`) | query: `processingStatus?`, `paymentStatus?`, `search?` | `200 { organization, orders, hasModifiedOrders }` |
| `GET /api/v1/orders/:number` | Полная карточка заявки + вычисленные итоги + `invoice.isStale` + `allowedActions` + события | — | `200 { order }` / `404` |
| `POST /api/v1/orders/:number/actions` | Выполнить процессное действие FSM | `{ action, expectedVersion, comment?, paymentRef?, issueType? }` | `200 { order }` / `400` / `404` / `409` / `422` / `429` |
| `PATCH /api/v1/orders/:number/items/:lineNumber` | Исключить или вернуть товарную позицию | `{ operation: "exclude" \| "restore", expectedVersion }` | `200 { order }` / `400` / `404` / `409` / `422` / `429` |
| `POST /api/v1/orders/:number/comments` | Добавить комментарий менеджеру | `{ text: string (1..1000), expectedVersion }` | `200 { order }` / `400` / `404` / `409` / `422` / `429` |
| `POST /api/v1/orders/:number/reset` | Сбросить конкретную заявку текущей сессии к эталону | — | `200 { order }` / `404` / `429` |
| `POST /api/v1/orders/reset-all` | Сбросить все изменённые заявки текущей сессии к эталонам | — | `200 { resetCount, orders }` / `429` |
| `GET /api/v1/orders/:number/invoice` | Скачать (`attachment`) или открыть (`?disposition=inline`) PDF-счёт | query: `disposition?` | `200 application/pdf` / `404` |

### Единый формат ошибок API
Все ошибочные ответы `/api/*` (включая неизвестные `/api/*` маршруты) возвращают JSON по единой схеме:
```json
{
  "error": {
    "code": "VALIDATION_ERROR | NOT_FOUND | VERSION_CONFLICT | INVALID_TRANSITION | RATE_LIMITED | INTERNAL_ERROR",
    "message": "Понятное сообщение для пользователя на русском языке",
    "details": {}
  }
}
```
При `500 INTERNAL_ERROR` стектрейсы и внутренние сообщения PostgreSQL клиенту никогда не передаются.

---

## 7. Дизайн-система, UX-стандарты и текстовые вайрфреймы (ADR-008, ADR-012)

### Дизайн-токены и правила интерфейса
- **Верхняя демо-плашка (`DemoToolbar.vue`, `print:hidden`):** тёмная полоса `bg-slate-900 text-slate-100` над шапкой кабинета — явно маркирует учебный стенд и даёт проверяющему / AI-агенту подписанный переключатель всех 9 демо-сценариев и кнопку сброса.
- **Фон кабинета:** `bg-slate-50` (`#F8FAFC`); **карточки:** `bg-white border border-slate-200 rounded-xl`.
- **Акцентный цвет (Primary CTA / активные ссылки / фокус):** **Деловой Blue (`#2563EB` / `blue-600`, hover `blue-700`)**.
- **Семантические бейджи статусов (всегда цвет + иконка/точка + текст):**
  - Серый (`slate-100 / slate-700 / slate-200`): `received`, `not_invoiced`, `excluded`, `closed_with_issue`.
  - Янтарный (`amber-50 / amber-800 / amber-200`): `partial_quote`, `quote_ready`, `clarification_needed`, `unpaid`, `partially_paid`, `pending`.
  - Голубой (`sky-50 / sky-700 / sky-200`): `matching`, `confirmed`, `in_delivery`, `payment_reported` *(мягкая пастель — не спорит с `blue-600` кнопкой)*.
  - Зелёный (`emerald-50 / emerald-700 / emerald-200`): `completed`, `paid`, `matched`.
  - Красный (`rose-50 / rose-700 / rose-200`): `cancelled`, `delivery_issue`, `unavailable`.
- **Разделение CTA без дублей:** кнопки `[⬇ Скачать счёт PDF]` и `[Открыть PDF]` (`target="_blank" rel="noopener"`) живут только в карточке **«Итог и счёт»**; в `ActionBanner` размещаются только процессные действия по заявке (один Primary CTA + вторичные действия).
- **Линейный `OrderStepper`:** всегда 6 шагов (`Получена → Подбор → Предложение → Согласование → Отгрузка → Выполнена`); отклонения (`clarification_needed`, `delivery_issue`, `closed_with_issue`, `cancelled`) меняют семантический цвет, иконку и подпись активного шага без 2D-развилок.
- **Типографика и даты:** `tabular-nums` + правое выравнивание + неразрывный пробел перед `₽` для всех сумм и количеств; `font-mono` для номеров заявок, счетов, артикулов, ИНН/КПП; даты событий форматируются детерминированно в `Europe/Moscow (МСК)`.
- **Обязательные состояния:** `loading` (скелетоны), `empty` (с кнопкой сброса фильтров), `error` (с кнопкой повтора), `toast`-уведомления, единая блокировка кнопок `isMutating` во время мутаций + авто-перечитывание заявки при `409`, печатный бланк `@media print`.

### Вайрфрейм 1 — Карточка заявки `/` и `/orders/:number` (Десктоп 1280px+)

```text
+---------------------------------------------------------------------------------------------------+
| [УЧЕБНЫЙ ДЕМО-СТЕНД · Не для реальных платежей]  Проверить состояние: [№ 853933 — Частичный ▾]    |
|                                                                     Все заявки (9) | [Сбросить]   |
+---------------------------------------------------------------------------------------------------+
| [Logo] Кабинет покупателя · ООО Учебный поставщик       ООО Учебный покупатель · ИНН 0000000000   |
|        ← Все заявки (9)                                                             [🖨 Печать]    |
+---------------------------------------------------------------------------------------------------+
| Заявка № 853933  [Изменена · Сбросить заявку]        [● Частично подобрана (9/10)] [○ Ожидает оплаты]
|                                                                                                   |
| (✓) Получена ── (✓) Подбор ── (●) Предложение ── ( ) Согласование ── ( ) Отгрузка ── ( ) Выполнена|
|                                                                                                   |
| +-----------------------------------------------------------------------------------------------+ |
| | Что сейчас происходит и что делать дальше                                                     | |
| | Подобраны 9 из 10 позиций на 131 786,00 ₽. Позиция №10 «Тройник DN160/110 45°» (4 шт.)        | |
| | ожидает подбора — итоговая сумма изменится после её оценки. Вы можете согласовать 9 готовых   | |
| | позиций уже сейчас (10-я будет исключена), оплатить предварительный счёт или дождаться подбора.| |
| | [✓ Согласовать 9 позиций (Primary Blue)]   [Сообщить об оплате]   [Отменить заявку]           | |
| +-----------------------------------------------------------------------------------------------+ |
+---------------------------------------------------------------------------------------------------+
| +------------------------------------------------+ +--------------------------------------------+ |
| | ИТОГ И СЧЁТ                                    | | ПЛАТЕЛЬЩИК И УСЛОВИЯ                       | |
| | Предварительный итог (9 из 10 позиций)         | | ООО Учебный покупатель        [Копировать] | |
| | 131 786,00 ₽  (font-semibold tabular-nums)     | | ИНН 0000000000 · КПП 000000000 (font-mono) | |
| | Учебная сумма; отдельное начисление НДС        | | Учебный адрес, дом 0 · buyer@example.com   | |
| | не предусмотрено. + 1 позиция в подборе.       | | Поставщик: ООО Учебный поставщик           | |
| |                                                | | Отгрузка: 2–7 раб. дн. после оплаты        | |
| | Счёт DEMO-853933 · на 9 подобранных позиций    | |           (по 1 позиции срок уточняется)   | |
| | [⬇ Скачать счёт PDF]   [↗ Открыть PDF]         | |                                            | |
| | ℹ Учебный счёт. Не для реальных платежей.      | | ℹ Вымышленные учебные реквизиты.           | |
| |   Банковские реквизиты не указаны.             | |   Не для реальных платежей.                | |
| +------------------------------------------------+ +--------------------------------------------+ |
+---------------------------------------------------------------------------------------------------+
| ТОВАРНЫЕ ПОЗИЦИИ (10)                                        [Все 10] [Подобраны 9] [В подборе 1] |
| +----+-------------------------------------------+--------+-----------+-----------+-------------+ |
| | №  | Ваша заявка → Подобрано поставщиком       | Кол-во |      Цена |     Сумма | Отгрузка    | |
| +----+-------------------------------------------+--------+-----------+-----------+-------------+ |
| | 01 | Заявка: Труба НПВХ... SN4 Ду110, 3 м      |  8 шт. | 2 038,00 ₽|16 304,00 ₽| 2–3 раб. дн.| |
| |    | → Труба ПВХ Sinikon DN110×3,2... DEMO-001 |        |           |           | [Подобрана] | |
| |    |                                           |        |           |           | [Исключить] | |
| +----+-------------------------------------------+--------+-----------+-----------+-------------+ |
| | 10 |┃Заявка: Тройник DN160/110 45°             |  4 шт. |         — |         — | Уточняется  | |
| |    |┃Менеджер подбирает товар поставщика       |        | Уточняется| Уточняется| [В подборе] | |
| |    |┃                                          |        |           |           | [Исключить] | |
| +----+-------------------------------------------+--------+-----------+-----------+-------------+ |
| | Итого по 9 подобранным позициям (102 шт.):              |           |131 786,00 ₽|            | |
| | + 1 позиция (4 шт.) ожидает оценки — итог обновится после подбора                             | |
| +-----------------------------------------------------------------------------------------------+ |
+---------------------------------------------------------------------------------------------------+
| ИСТОРИЯ И КОММЕНТАРИИ МЕНЕДЖЕРУ (время МСК)                                                       |
| [ Написать комментарий или вопрос менеджеру...                                ] [ Отправить ]     |
| ● Выставлен предварительный счёт DEMO-853933 на 9 подобранных позиций (131 786,00 ₽)              |
| ● Подобраны 9 из 10 позиций; позиция №10 передана в дополнительный подбор                         |
| ● Заявка №853933 зарегистрирована в учётной системе                                               |
+---------------------------------------------------------------------------------------------------+
```

### Вайрфрейм 2 — Мобильный (375px) и Список заявок `/orders`

```text
--- Карточка заявки (375px) ---              --- Список заявок /orders (1280px / 375px) ---
+-----------------------------------+        +--------------------------------------------------+
| УЧЕБНЫЙ СТЕНД · Не для платежей   |        | Все заявки · ООО Учебный покупатель [Сбросить все]|
| Сценарий: [№ 853933 · Част. (ТЗ)▾]|        | [ Поиск по номеру/товару ] [Обработка▾] [Оплата▾]|
+-----------------------------------+        +--------------------------------------------------+
| Кабинет · ← Все заявки (9) [Печ.] |        | № 853933 ★ Учебная  [Частично 9/10] [Не оплач.]  |
+-----------------------------------+        | 9/10 позиций · 131 786,00 ₽ · 1 в подборе        |
| Заявка № 853933                   |        +--------------------------------------------------+
| [● Частично (9/10)] [○ Не оплач.] |        | № 853945  [Идёт подбор 0/3] [Счёт не выставлен]  |
| Шаг 3 из 6 · Предложение          |        | № 853940  [Нужно уточнение] [Счёт не выставлен]  |
+-----------------------------------+        | № 853918  [Предложение готово] [Ожидает оплаты]  |
| Что делать дальше                 |        | № 853890  [Согласована] [Частично оплачено]      |
| Подобраны 9 из 10. Поз. №10 в     |        | № 853874  [В отгрузке] [Оплачено]                |
| подборе — сумма изменится.        |        | № 853812  [Выполнена] [Оплачено]                 |
| [ ✓ Согласовать 9 поз. (Primary)] |        | № 853780  [Закрыта с расхожд.] [Оплачено]        |
| [ Сообщ. об опл. ]  [ Отменить ]  |        | № 853799  [Отменена] [Счёт не выставлен]         |
+-----------------------------------+        +--------------------------------------------------+
| Итог (9 из 10): 131 786,00 ₽      |
| + 1 поз. в подборе · без доп. НДС |
| Счёт DEMO-853933 (учебный)        |
| [ ⬇ Скачать счёт PDF ]  [Открыть] |
+-----------------------------------+
| [▼ Реквизиты плательщика]         |
+-----------------------------------+
| Товарные позиции (10)             |
| [Все 10] [Подобр. 9] [В подб. 1]  |
| +-------------------------------+ |
| | №01 · DEMO-001    [Подобрана] | |
| | Заявка: Труба НПВХ... 3 м     | |
| | → Труба ПВХ Sinikon DN110...  | |
| | Кол-во: 8 шт.  Цена: 2 038,00 | |
| | Сумма: 16 304,00 ₽            | |
| | Отгрузка: 2–3 раб. дн.        | |
| | [ Исключить ]                 | |
| +-------------------------------+ |
| |┃№10               [В подборе] | |
| |┃Заявка: Тройник DN160/110 45° | |
| |┃Цена/сумма: — (уточняется)    | |
| |┃[ Исключить позицию ]         | |
| +-------------------------------+ |
+-----------------------------------+
```

---

## 8. План тестирования и качества (ADR-010)

- **Unit-тесты чистого домена (`tests/domain.fsm.test.ts`, без I/O и моков):**
  - Точность расчёта сумм в копейках (эталонная `853933` = `13 178 600` коп., форматирование `131 786,00 ₽`, `null`-цена поз. №10, диапазон сроков `2–7 раб. дней`).
  - Полная матрица функции пересчёта статуса заявки при `exclude` / `restore` (`clarification_needed`, `quote_ready`, `partial_quote`, `matching`) и запрет исключения последней активной позиции (`422`).
  - Атомарное частичное согласование (Вариант Б): `confirm_order` из `partial_quote` переводит `pending`/`unavailable` позиции в `excluded` и заказ в `confirmed`.
  - Блокировка `report_payment` при `invoice.isStale === true` и запрет 1-клик отмены при `partially_paid` / `paid` / `in_delivery`.
  - Цикл приёмки `in_delivery` → `delivery_issue` → `completed` и терминальность `completed`, `closed_with_issue`, `cancelled`.
- **Интеграционные HTTP + PostgreSQL 16 тесты (`tests/api.orders.test.ts`):**
  - `GET /api/v1/health`, заголовки Helmet, единый JSON-конверт `404` для неизвестных `/api/*`.
  - `GET /api/v1/orders/853933` — проверка корректного чтения `BIGINT` из реального Postgres как JS `number` (`13178600`), 9/10 позиций, дословных дисклеймеров.
  - Copy-on-Write изоляция в PostgreSQL: мутации с `cookie A` не затрагивают эталон (`GET` без cookie) и `cookie B`; `POST /reset` и `POST /reset-all` возвращают эталоны.
  - Optimistic locking и гонки: повторная мутация со старым `expectedVersion` → `409 VERSION_CONFLICT`.
  - AppSec: битая cookie `demo_session=not-a-uuid` не вызывает `500`; чужие/несуществующие номера заявок → `404`; валидация Zod → `400 VALIDATION_ERROR`; превышение лимита мутаций → `429 RATE_LIMITED`.
  - `GET /api/v1/orders/853933/invoice` → `200`, `application/pdf`, `Cache-Control: private, no-store`, корректный `Content-Disposition` (`attachment` и `inline`), сигнатура `%PDF-`.
- **CI (`.github/workflows/ci.yml` с `services: postgres:16-alpine`):** `npm ci` → `npm run lint` → `npm run typecheck` → `npm test` → `npm run build` → `docker build`.

---

## 9. Поэтапный план реализации на 24 часа

| Часы | Фаза | Содержание и артефакт выхода |
| --- | --- | --- |
| **0–2** | **Фаза 1. Спецификация и каркас** | `docs/decisions/` (`ADR-001..012`), `docs/SPEC.md`, сверка `materials/*`, инициализация проекта, `.gitattributes`, `package.json`, конфиги TS (`src`+`server`+`shared`+`tests`) / Vite / ESLint |
| **2–6** | **Фаза 2. PostgreSQL и слоистый бэкенд** | `db/schema.sql`, идемпотентный `db/seed.sql` (9 заявок), `shared/`, `server/{db,domain,repository/postgres.ts,service,http,index.ts}` с `initDb()`, rate-limit и тестами Vitest против PostgreSQL 16 |
| **6–11** | **Фаза 3. Фронтенд Vue 3 + Tailwind v4** | `DemoToolbar`, карточка заявки (`/` и `/orders/:number`), список `/orders`, все действия клиента и модалки (включая Вариант Б частичного согласования), `@media print`, адаптив `1280px+` и `375px`, состояния `loading`/`empty`/`error`/`toast` |
| **11–13** | **Фаза 4. Первый деплой на VPS (до середины срока)** | `Dockerfile` (с `shared/`, `db/`, `materials/`), `docker-compose.prod.yml`, подключение к reverse-proxy `caddy` на `demo-portal.7cout.ru`, проверка HTTPS, PDF и мобильного вида |
| **13–17** | **Фаза 5. Полировка, тесты, CI** | Доводка интеграционных Vitest-тестов с Postgres-сервисом в GitHub Actions CI, 0 ошибок ESLint/`vue-tsc`, визуальный и UX-аудит `375px` и `1280px` |
| **17–20** | **Фаза 6. README и форма сдачи** | Сильный `README.md` (локальный запуск, standalone и shared-Caddy деплой на VPS, обоснование стека и двухосевой FSM, история ADR, production-архитектура BFF + 1С/ERP, ограничения, роль AI) + тексты для формы сдачи |
| **20–24** | **Буфер и финальная приёмка** | Дымовая проверка в инкогнито (глазами AI-агента и проверяющего / мобилка / печать / сброс), отправка результата |
