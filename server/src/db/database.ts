import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'aquaflow.db');
export const db = new DatabaseSync(dbPath);

// High-throughput SQLite tuning for 100,000+ (lakhs) of orders with minimal latency
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA cache_size = -64000;
  PRAGMA temp_store = MEMORY;
  PRAGMA mmap_size = 268435456;
  PRAGMA foreign_keys = ON;
`);

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS delivery_agents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      pin_code_auth TEXT NOT NULL DEFAULT '1234',
      areas TEXT NOT NULL DEFAULT '[]',
      pincodes TEXT NOT NULL DEFAULT '[]',
      hub_lat REAL NOT NULL,
      hub_lng REAL NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      vehicle_info TEXT NOT NULL DEFAULT 'Mini Van'
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT NOT NULL UNIQUE,
      order_type TEXT NOT NULL CHECK(order_type IN ('home', 'commercial')),
      whatsapp_number TEXT NOT NULL,
      contact_phone TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      can_size TEXT NOT NULL,
      can_count INTEGER NOT NULL,
      festival_name TEXT,
      people_count INTEGER,
      address TEXT NOT NULL,
      area_name TEXT NOT NULL,
      pincode TEXT NOT NULL,
      landmark TEXT NOT NULL DEFAULT '',
      lat REAL,
      lng REAL,
      preferred_date TEXT NOT NULL,
      preferred_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'order_made'
        CHECK(status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery', 'delivered', 'failed', 'cancelled')),
      assigned_agent_id INTEGER REFERENCES delivery_agents(id),
      assignment_method TEXT,
      booked_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      delivered_at TEXT
    );

    CREATE TABLE IF NOT EXISTS customer_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      whatsapp_number TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      order_code TEXT,
      message TEXT NOT NULL,
      reply TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'resolved')),
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS whatsapp_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      whatsapp_number TEXT NOT NULL,
      direction TEXT NOT NULL CHECK(direction IN ('inbound', 'outbound')),
      body TEXT NOT NULL,
      message_type TEXT NOT NULL DEFAULT 'chat',
      order_code TEXT,
      meta_message_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_sessions (
      whatsapp_number TEXT PRIMARY KEY,
      state TEXT NOT NULL DEFAULT 'MENU',
      draft_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );

    -- Shakthi Waters Proposal Modules --

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      whatsapp_number TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      area_name TEXT NOT NULL DEFAULT '',
      pincode TEXT NOT NULL DEFAULT '',
      landmark TEXT NOT NULL DEFAULT '',
      lat REAL,
      lng REAL,
      wallet_balance REAL NOT NULL DEFAULT 0,
      credit_due REAL NOT NULL DEFAULT 0,
      cans_delivered_total INTEGER NOT NULL DEFAULT 0,
      cans_returned_total INTEGER NOT NULL DEFAULT 0,
      cans_held INTEGER NOT NULL DEFAULT 0,
      deposit_amount REAL NOT NULL DEFAULT 0,
      avg_reorder_days INTEGER NOT NULL DEFAULT 4,
      last_order_at TEXT,
      preferred_lang TEXT NOT NULL DEFAULT 'en',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      whatsapp_number TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      can_size TEXT NOT NULL DEFAULT '20L Can',
      can_count INTEGER NOT NULL DEFAULT 2,
      frequency TEXT NOT NULL CHECK(frequency IN ('daily', 'alternate', 'weekly')),
      preferred_time TEXT NOT NULL DEFAULT '09:00 AM - 11:00 AM',
      address TEXT NOT NULL,
      area_name TEXT NOT NULL,
      pincode TEXT NOT NULL,
      landmark TEXT NOT NULL DEFAULT '',
      payment_mode TEXT NOT NULL DEFAULT 'wallet',
      active INTEGER NOT NULL DEFAULT 1,
      next_delivery_date TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      area_name TEXT NOT NULL,
      pincode TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      lat REAL,
      lng REAL,
      source TEXT NOT NULL DEFAULT 'field_agent',
      status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'invited', 'converted')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT,
      whatsapp_number TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      amount REAL NOT NULL,
      payment_mode TEXT NOT NULL CHECK(payment_mode IN ('upi', 'cod', 'wallet', 'credit', 'deposit')),
      tx_type TEXT NOT NULL CHECK(tx_type IN ('order_payment', 'wallet_topup', 'deposit', 'refund', 'credit_settlement')),
      status TEXT NOT NULL DEFAULT 'paid' CHECK(status IN ('paid', 'pending', 'refunded')),
      collected_by_agent_id INTEGER REFERENCES delivery_agents(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_otps (
      phone TEXT PRIMARY KEY,
      otp_code TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_sessions (
      token TEXT PRIMARY KEY,
      agent_id INTEGER NOT NULL REFERENCES delivery_agents(id),
      created_at TEXT NOT NULL
    );
  `);

  // Safe migrations for new order columns (payments, empty cans, ETA, route order, failure reason, invoice)
  ensureColumn('orders', 'unit_price', 'REAL NOT NULL DEFAULT 45');
  ensureColumn('orders', 'total_amount', 'REAL NOT NULL DEFAULT 90');
  ensureColumn('orders', 'payment_mode', "TEXT NOT NULL DEFAULT 'cod'");
  ensureColumn('orders', 'payment_status', "TEXT NOT NULL DEFAULT 'pending'");
  ensureColumn('orders', 'empty_cans_returned', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('orders', 'cash_collected', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('orders', 'eta_time', 'TEXT');
  ensureColumn('orders', 'route_sequence', 'INTEGER');
  ensureColumn('orders', 'failure_reason', 'TEXT');
  ensureColumn('orders', 'invoice_number', 'TEXT');

  // Safe table migration if existing orders table still has legacy CHECK(order_type IN ('regular','festival'))
  const tableSqlRow = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'orders'`)
    .get() as { sql?: string } | undefined;

  if (tableSqlRow?.sql && (tableSqlRow.sql.includes("'festival'") || !tableSqlRow.sql.includes("'cancelled'"))) {
    db.exec('PRAGMA foreign_keys = OFF; BEGIN;');
    db.exec(`
      CREATE TABLE orders_v2 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_code TEXT NOT NULL UNIQUE,
        order_type TEXT NOT NULL CHECK(order_type IN ('home', 'commercial')),
        whatsapp_number TEXT NOT NULL,
        contact_phone TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        can_size TEXT NOT NULL,
        can_count INTEGER NOT NULL,
        festival_name TEXT,
        people_count INTEGER,
        address TEXT NOT NULL,
        area_name TEXT NOT NULL,
        pincode TEXT NOT NULL,
        landmark TEXT NOT NULL DEFAULT '',
        lat REAL,
        lng REAL,
        preferred_date TEXT NOT NULL,
        preferred_time TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'order_made'
          CHECK(status IN ('order_made', 'picked', 'in_transit', 'out_for_delivery', 'delivered', 'failed', 'cancelled')),
        assigned_agent_id INTEGER REFERENCES delivery_agents(id),
        assignment_method TEXT,
        booked_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        delivered_at TEXT,
        unit_price REAL NOT NULL DEFAULT 45,
        total_amount REAL NOT NULL DEFAULT 90,
        payment_mode TEXT NOT NULL DEFAULT 'cod',
        payment_status TEXT NOT NULL DEFAULT 'pending',
        empty_cans_returned INTEGER NOT NULL DEFAULT 0,
        cash_collected REAL NOT NULL DEFAULT 0,
        eta_time TEXT,
        route_sequence INTEGER,
        failure_reason TEXT,
        invoice_number TEXT
      );

      INSERT INTO orders_v2 (
        id, order_code, order_type, whatsapp_number, contact_phone, customer_name,
        can_size, can_count, festival_name, people_count,
        address, area_name, pincode, landmark, lat, lng,
        preferred_date, preferred_time, status, assigned_agent_id, assignment_method,
        booked_at, updated_at, delivered_at,
        unit_price, total_amount, payment_mode, payment_status,
        empty_cans_returned, cash_collected, eta_time, route_sequence, failure_reason, invoice_number
      )
      SELECT
        id, order_code,
        CASE WHEN order_type = 'festival' THEN 'commercial' ELSE 'home' END,
        whatsapp_number, contact_phone, customer_name,
        can_size, can_count, festival_name, people_count,
        address, area_name, pincode, landmark, lat, lng,
        preferred_date, preferred_time, status, assigned_agent_id, assignment_method,
        booked_at, updated_at, delivered_at,
        COALESCE(unit_price, 45), COALESCE(total_amount, 90), COALESCE(payment_mode, 'cod'), COALESCE(payment_status, 'pending'),
        COALESCE(empty_cans_returned, 0), COALESCE(cash_collected, 0), eta_time, route_sequence, failure_reason, invoice_number
      FROM orders;

      DROP TABLE orders;
      ALTER TABLE orders_v2 RENAME TO orders;
    `);
    db.exec('COMMIT; PRAGMA foreign_keys = ON;');
  }

  // Composite & covering indexes for lakh-scale sub-10ms filtering & sorting
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_orders_booked_desc ON orders(booked_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_status_booked ON orders(status, booked_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_type_booked ON orders(order_type, booked_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_pref_date ON orders(preferred_date DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_agent_date ON orders(assigned_agent_id, preferred_date, status);
    CREATE INDEX IF NOT EXISTS idx_orders_pincode ON orders(pincode);
    CREATE INDEX IF NOT EXISTS idx_orders_area ON orders(area_name);
    CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(whatsapp_number);
    CREATE INDEX IF NOT EXISTS idx_orders_unassigned ON orders(assigned_agent_id) WHERE assigned_agent_id IS NULL;
    CREATE INDEX IF NOT EXISTS idx_messages_wa ON whatsapp_messages(whatsapp_number, id DESC);
    CREATE INDEX IF NOT EXISTS idx_alerts_status ON customer_alerts(status, id DESC);
    CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(whatsapp_number);
    CREATE INDEX IF NOT EXISTS idx_customers_cans_held ON customers(cans_held DESC);
    CREATE INDEX IF NOT EXISTS idx_subs_active ON subscriptions(active, next_delivery_date);
    CREATE INDEX IF NOT EXISTS idx_payments_created ON payment_transactions(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status, id DESC);
  `);
}

export const CAN_PRICES: Record<string, number> = {
  '20L Can': 45,
  '10L Can': 30,
  '5L Jar': 25,
  '1L Case (12)': 120,
};

export function getCanUnitPrice(canSize: string): number {
  return CAN_PRICES[canSize] ?? 45;
}

export function generateNextOrderCode(): string {
  const row = db.prepare('SELECT COALESCE(MAX(id), 0) AS maxId FROM orders').get() as { maxId: number };
  const nextNum = 100001 + Number(row?.maxId ?? 0);
  return `AQ-${nextNum}`;
}

export function generateInvoiceNumber(orderCode: string): string {
  const ym = new Date().toISOString().slice(0, 7).replace('-', '');
  return `SW-${ym}-${orderCode.replace('AQ-', '')}`;
}
