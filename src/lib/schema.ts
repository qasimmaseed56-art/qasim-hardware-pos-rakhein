// Generated from the SQL below. Keep schema changes here.
export const SCHEMA_SQL = `
-- Meezan Hardware and Paint Store POS - database schema (SQLite)
-- All money is stored as INTEGER paisa (1 rupee = 100 paisa) to avoid floating-point errors.
-- Quantities are stored as REAL because units like feet/meter/kg can be fractional.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('owner','cashier')),
  language      TEXT NOT NULL DEFAULT 'en',
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS units (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS products (
  id             INTEGER PRIMARY KEY,
  name           TEXT NOT NULL,
  code           TEXT NOT NULL UNIQUE COLLATE NOCASE,
  barcode        TEXT UNIQUE,
  category       TEXT NOT NULL,
  unit           TEXT NOT NULL,
  purchase_price INTEGER NOT NULL CHECK (purchase_price >= 0),
  sale_price     INTEGER NOT NULL CHECK (sale_price >= 0),
  quantity       REAL NOT NULL DEFAULT 0,
  reorder_level  REAL NOT NULL DEFAULT 0,
  photo_url      TEXT,
  active         INTEGER NOT NULL DEFAULT 1,
  is_dummy       INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);

-- Photos put in from the computer or phone (small JPEGs). Kept inside the database so every backup has them.
CREATE TABLE IF NOT EXISTS product_photos (
  product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  data       BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  phone      TEXT,
  notes      TEXT,
  is_walkin  INTEGER NOT NULL DEFAULT 0,
  is_dummy   INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sales (
  id             INTEGER PRIMARY KEY,
  bill_no        TEXT NOT NULL UNIQUE,
  client_txn_id  TEXT NOT NULL UNIQUE,         -- idempotency key (prevents duplicate bills)
  created_at     TEXT NOT NULL,
  local_date     TEXT NOT NULL,                -- YYYY-MM-DD in shop time zone (Asia/Karachi)
  user_id        INTEGER NOT NULL REFERENCES users(id),
  customer_id    INTEGER NOT NULL REFERENCES customers(id),
  subtotal       INTEGER NOT NULL,
  discount       INTEGER NOT NULL DEFAULT 0,
  total          INTEGER NOT NULL,             -- subtotal - discount
  paid_amount    INTEGER NOT NULL,             -- amount settled at sale time (after change)
  change_given   INTEGER NOT NULL DEFAULT 0,
  credit_amount  INTEGER NOT NULL DEFAULT 0,   -- udhaar given on this bill
  credit_paid    INTEGER NOT NULL DEFAULT 0,   -- udhaar later recovered against this bill
  due_date       TEXT,
  status         TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','cancelled')),
  cancel_reason  TEXT,
  cancelled_by   INTEGER REFERENCES users(id),
  cancelled_at   TEXT,
  sync_status    TEXT NOT NULL DEFAULT 'synced'
);
CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(local_date);
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);

CREATE TABLE IF NOT EXISTS sale_items (
  id            INTEGER PRIMARY KEY,
  sale_id       INTEGER NOT NULL REFERENCES sales(id),
  product_id    INTEGER NOT NULL REFERENCES products(id),
  product_name  TEXT NOT NULL,
  unit          TEXT NOT NULL,
  quantity      REAL NOT NULL CHECK (quantity > 0),
  sale_price    INTEGER NOT NULL,   -- selling price at time of sale
  cost_price    INTEGER NOT NULL,   -- purchase cost snapshot (Owner-only profit)
  line_total    INTEGER NOT NULL
);

-- Money movements. direction 'in' = shop receives money.
CREATE TABLE IF NOT EXISTS payments (
  id          INTEGER PRIMARY KEY,
  created_at  TEXT NOT NULL,
  local_date  TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('sale','khata','sale_reversal')),
  direction   TEXT NOT NULL CHECK (direction IN ('in','out')),
  method      TEXT NOT NULL CHECK (method IN ('cash','card','bank','easypaisa','jazzcash')),
  amount      INTEGER NOT NULL CHECK (amount > 0),
  sale_id     INTEGER REFERENCES sales(id),
  customer_id INTEGER REFERENCES customers(id),
  user_id     INTEGER NOT NULL REFERENCES users(id),
  notes       TEXT
);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(local_date);

-- Which bills a khata payment was applied to (oldest unpaid bill first).
CREATE TABLE IF NOT EXISTS payment_allocations (
  id         INTEGER PRIMARY KEY,
  payment_id INTEGER NOT NULL REFERENCES payments(id),
  sale_id    INTEGER NOT NULL REFERENCES sales(id),
  amount     INTEGER NOT NULL CHECK (amount > 0)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id            INTEGER PRIMARY KEY,
  product_id    INTEGER NOT NULL REFERENCES products(id),
  created_at    TEXT NOT NULL,
  type          TEXT NOT NULL CHECK (type IN ('opening','sale','sale_cancel','purchase','customer_return','supplier_return','adjustment','import')),
  qty_change    REAL NOT NULL,
  balance_after REAL NOT NULL,
  reference     TEXT,
  reason        TEXT,
  user_id       INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_stock_product ON stock_movements(product_id);

CREATE TABLE IF NOT EXISTS day_closings (
  id            INTEGER PRIMARY KEY,
  local_date    TEXT NOT NULL,
  expected_cash INTEGER NOT NULL,
  counted_cash  INTEGER NOT NULL,
  difference    INTEGER NOT NULL,
  notes         TEXT,
  user_id       INTEGER NOT NULL REFERENCES users(id),
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL,
  user_id    INTEGER REFERENCES users(id),
  action     TEXT NOT NULL,
  target     TEXT,
  reason     TEXT,
  before     TEXT,
  after      TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_log_time ON audit_log(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_log_target ON audit_log(target);

CREATE TABLE IF NOT EXISTS counters (
  name  TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

-- ---------- Login attempts (SRS US-01): every try is recorded, failed ones are shown in Settings ----------
CREATE TABLE IF NOT EXISTS login_attempts (
  id         INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL,
  username   TEXT NOT NULL,
  user_id    INTEGER REFERENCES users(id),
  success    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_time ON login_attempts(created_at);

-- ---------- Held bills (SRS FR-21): a bill parked while the customer brings more items ----------
CREATE TABLE IF NOT EXISTS held_bills (
  id          INTEGER PRIMARY KEY,
  created_at  TEXT NOT NULL,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  label       TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id),
  data        TEXT NOT NULL      -- JSON: { lines:[{productId,qty}], discount, customerId }
);

-- ---------- Customer returns and exchange (SRS FR-28, FR-29) ----------
-- A return is always made against the original bill. Its value first reduces that bill's
-- remaining udhaar; anything left is refunded. Stock goes back automatically.
CREATE TABLE IF NOT EXISTS customer_returns (
  id               INTEGER PRIMARY KEY,
  return_no        TEXT NOT NULL UNIQUE,
  sale_id          INTEGER NOT NULL REFERENCES sales(id),
  customer_id      INTEGER NOT NULL REFERENCES customers(id),
  created_at       TEXT NOT NULL,
  local_date       TEXT NOT NULL,
  total            INTEGER NOT NULL,              -- value of returned goods (after the bill's discount share)
  cost_total       INTEGER NOT NULL,              -- purchase cost of returned goods (for profit)
  udhaar_adjusted  INTEGER NOT NULL DEFAULT 0,    -- part of total taken off the bill's udhaar
  refund_amount    INTEGER NOT NULL DEFAULT 0,    -- part of total paid back
  refund_method    TEXT,
  exchange_sale_id INTEGER REFERENCES sales(id),  -- new bill made in the same exchange
  reason           TEXT NOT NULL,
  user_id          INTEGER NOT NULL REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_customer_returns_sale ON customer_returns(sale_id);

CREATE TABLE IF NOT EXISTS customer_return_items (
  id           INTEGER PRIMARY KEY,
  return_id    INTEGER NOT NULL REFERENCES customer_returns(id),
  sale_item_id INTEGER NOT NULL REFERENCES sale_items(id),
  product_id   INTEGER NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  unit         TEXT NOT NULL,
  quantity     REAL NOT NULL CHECK (quantity > 0),
  line_total   INTEGER NOT NULL,
  cost_total   INTEGER NOT NULL
);

-- ---------- Daily expenses (SRS FR-30). Never deleted; a wrong entry is cancelled with a reason ----------
CREATE TABLE IF NOT EXISTS expenses (
  id            INTEGER PRIMARY KEY,
  created_at    TEXT NOT NULL,
  local_date    TEXT NOT NULL,
  category      TEXT NOT NULL,
  amount        INTEGER NOT NULL CHECK (amount > 0),
  method        TEXT NOT NULL CHECK (method IN ('cash','card','bank','easypaisa','jazzcash')),
  note          TEXT,
  user_id       INTEGER NOT NULL REFERENCES users(id),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  cancel_reason TEXT,
  cancelled_by  INTEGER REFERENCES users(id),
  cancelled_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(local_date);

-- ---------- Paints section (new SRS section 5): saved mixing formulas per shade and pack size ----------
CREATE TABLE IF NOT EXISTS paint_formulas (
  id          INTEGER PRIMARY KEY,
  brand       TEXT NOT NULL DEFAULT '',
  shade_code  TEXT NOT NULL DEFAULT '',
  shade_name  TEXT NOT NULL DEFAULT '',
  pack_size   TEXT NOT NULL DEFAULT '',
  base        TEXT,
  formula     TEXT NOT NULL,
  notes       TEXT,
  updated_at  TEXT NOT NULL,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  UNIQUE (brand, shade_code, shade_name, pack_size)
);

-- ---------- New SRS section 6: backup (database file + Excel), Google Drive ----------
-- Small key/value settings (backup time, Google Drive connection). Owner-only screens change them.
CREATE TABLE IF NOT EXISTS app_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backups (
  id             INTEGER PRIMARY KEY,
  created_at     TEXT NOT NULL,
  local_date     TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('manual','auto','before_restore')),
  db_file        TEXT NOT NULL,          -- file name inside the backup folder
  xlsx_file      TEXT NOT NULL,
  db_size        INTEGER NOT NULL DEFAULT 0,
  xlsx_size      INTEGER NOT NULL DEFAULT 0,
  drive_status   TEXT NOT NULL DEFAULT 'off' CHECK (drive_status IN ('off','pending','uploaded','failed')),
  drive_db_id    TEXT,
  drive_xlsx_id  TEXT,
  drive_error    TEXT,
  drive_attempts INTEGER NOT NULL DEFAULT 0,
  uploaded_at    TEXT,
  local_deleted  INTEGER NOT NULL DEFAULT 0,
  user_id        INTEGER REFERENCES users(id)
);

-- ---------- New SRS step 5 ----------
-- FR-25: a special rate per customer type (contractor, shopkeeper, regular). No row = normal sale price.
CREATE TABLE IF NOT EXISTS product_rates (
  product_id    INTEGER NOT NULL REFERENCES products(id),
  customer_type TEXT NOT NULL CHECK (customer_type IN ('contractor','shopkeeper','regular')),
  price         INTEGER NOT NULL CHECK (price >= 0),
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (product_id, customer_type)
);

-- FR-22: quotation / estimate. Prices are kept as quoted; stock does not change until it becomes a bill.
CREATE TABLE IF NOT EXISTS quotations (
  id            INTEGER PRIMARY KEY,
  quote_no      TEXT NOT NULL UNIQUE,
  created_at    TEXT NOT NULL,
  local_date    TEXT NOT NULL,
  valid_until   TEXT NOT NULL,
  section       TEXT NOT NULL DEFAULT 'A',
  customer_id   INTEGER REFERENCES customers(id),
  customer_name TEXT,                   -- for a person who is not a saved customer
  customer_phone TEXT,
  subtotal      INTEGER NOT NULL,
  discount      INTEGER NOT NULL DEFAULT 0,
  total         INTEGER NOT NULL,
  notes         TEXT,
  status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','converted','cancelled')),
  sale_id       INTEGER REFERENCES sales(id),
  user_id       INTEGER NOT NULL REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS quotation_items (
  id           INTEGER PRIMARY KEY,
  quotation_id INTEGER NOT NULL REFERENCES quotations(id),
  product_id   INTEGER NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  unit         TEXT NOT NULL,
  quantity     REAL NOT NULL CHECK (quantity > 0),
  price        INTEGER NOT NULL,
  line_total   INTEGER NOT NULL,
  mix_note     TEXT
);

-- ---------- Phase 2: suppliers & purchases ----------
CREATE TABLE IF NOT EXISTS suppliers (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  phone      TEXT,
  notes      TEXT,
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

-- A purchase starts as an order ('ordered') and becomes 'received' when the goods arrive (GRN).
CREATE TABLE IF NOT EXISTS purchases (
  id            INTEGER PRIMARY KEY,
  purchase_no   TEXT NOT NULL UNIQUE,
  supplier_id   INTEGER NOT NULL REFERENCES suppliers(id),
  status        TEXT NOT NULL CHECK (status IN ('ordered','received','cancelled')),
  invoice_no    TEXT,
  notes         TEXT,
  total         INTEGER NOT NULL,
  created_at    TEXT NOT NULL,
  order_date    TEXT NOT NULL,
  received_at   TEXT,
  received_date TEXT,              -- YYYY-MM-DD shop time; used by reports
  user_id       INTEGER NOT NULL REFERENCES users(id),
  received_by   INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_purchases_supplier ON purchases(supplier_id);

CREATE TABLE IF NOT EXISTS purchase_items (
  id           INTEGER PRIMARY KEY,
  purchase_id  INTEGER NOT NULL REFERENCES purchases(id),
  product_id   INTEGER NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  unit         TEXT NOT NULL,
  quantity     REAL NOT NULL CHECK (quantity > 0),
  unit_cost    INTEGER NOT NULL CHECK (unit_cost >= 0),
  line_total   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS supplier_payments (
  id          INTEGER PRIMARY KEY,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  purchase_id INTEGER REFERENCES purchases(id),
  created_at  TEXT NOT NULL,
  local_date  TEXT NOT NULL,
  method      TEXT NOT NULL CHECK (method IN ('cash','card','bank','easypaisa','jazzcash')),
  amount      INTEGER NOT NULL CHECK (amount > 0),
  notes       TEXT,
  user_id     INTEGER NOT NULL REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS supplier_returns (
  id          INTEGER PRIMARY KEY,
  return_no   TEXT NOT NULL UNIQUE,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  created_at  TEXT NOT NULL,
  local_date  TEXT NOT NULL,
  total       INTEGER NOT NULL,
  reason      TEXT NOT NULL,
  user_id     INTEGER NOT NULL REFERENCES users(id)
);

-- Money a supplier pays back to the shop: only when goods returned after full payment left a credit
-- ("Supplier se lena hai"). Cash refunds go into the drawer.
CREATE TABLE IF NOT EXISTS supplier_refunds (
  id          INTEGER PRIMARY KEY,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  created_at  TEXT NOT NULL,
  local_date  TEXT NOT NULL,
  method      TEXT NOT NULL CHECK (method IN ('cash','card','bank','easypaisa','jazzcash')),
  amount      INTEGER NOT NULL CHECK (amount > 0),
  notes       TEXT,
  user_id     INTEGER NOT NULL REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS supplier_return_items (
  id           INTEGER PRIMARY KEY,
  return_id    INTEGER NOT NULL REFERENCES supplier_returns(id),
  product_id   INTEGER NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  quantity     REAL NOT NULL CHECK (quantity > 0),
  unit_cost    INTEGER NOT NULL,
  line_total   INTEGER NOT NULL
);

-- Barcode label prints (owner's decision, 16 Dec 2026). Every print is recorded. kind = 'new' when the code or the
-- printed price differs from the product's last printed label (Owner only), 'reprint' when it is the same label again.
CREATE TABLE IF NOT EXISTS label_prints (
  id          INTEGER PRIMARY KEY,
  created_at  TEXT NOT NULL,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  product_id  INTEGER NOT NULL REFERENCES products(id),
  code        TEXT NOT NULL,
  price       INTEGER,            -- NULL when printed without a price
  copies      INTEGER NOT NULL CHECK (copies > 0),
  kind        TEXT NOT NULL CHECK (kind IN ('new','reprint'))
);
CREATE INDEX IF NOT EXISTS idx_label_prints_product ON label_prints(product_id, id);
`;
