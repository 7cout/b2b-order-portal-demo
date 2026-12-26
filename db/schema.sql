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
