use anyhow::{Context, Result};
use rusqlite::Connection;

pub(crate) const CURRENT_SCHEMA_VERSION: i32 = 2;

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
  color TEXT NOT NULL,
  withholding INTEGER NOT NULL DEFAULT 0,
  UNIQUE(name, kind)
);

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('checking', 'savings', 'cash', 'vehicle', 'property', 'other_asset')),
  provider TEXT NOT NULL DEFAULT '',
  balance REAL NOT NULL DEFAULT 0,
  initial_balance REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS credits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  lender TEXT NOT NULL DEFAULT '',
  initial_amount REAL NOT NULL DEFAULT 0,
  remaining REAL NOT NULL DEFAULT 0,
  rate REAL NOT NULL DEFAULT 0,
  monthly_payment REAL NOT NULL DEFAULT 0,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'credit-card'
);

CREATE TABLE IF NOT EXISTS envelopes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('pea', 'av', 'cto', 'other', 'provision')),
  provider TEXT NOT NULL DEFAULT '',
  contributions REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS supports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  envelope_id INTEGER NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  value REAL NOT NULL DEFAULT 0,
  color TEXT NOT NULL DEFAULT '#5f8771',
  is_cash INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS recurrences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount > 0),
  kind TEXT NOT NULL CHECK (kind IN ('expense', 'income', 'transfer')),
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  to_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  to_envelope_id INTEGER REFERENCES envelopes(id) ON DELETE SET NULL,
  credit_id INTEGER REFERENCES credits(id) ON DELETE SET NULL,
  note TEXT NOT NULL DEFAULT '',
  frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'monthly', 'quarterly', 'yearly')),
  next_date TEXT NOT NULL,
  end_date TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  fixed INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  label TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount > 0),
  kind TEXT NOT NULL CHECK (kind IN ('expense', 'income', 'transfer')),
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  to_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  to_envelope_id INTEGER REFERENCES envelopes(id) ON DELETE SET NULL,
  credit_id INTEGER REFERENCES credits(id) ON DELETE SET NULL,
  credit_principal REAL,
  note TEXT NOT NULL DEFAULT '',
  recurring INTEGER NOT NULL DEFAULT 0,
  recurrence_id INTEGER REFERENCES recurrences(id) ON DELETE SET NULL,
  import_source TEXT,
  import_key TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS budgets (
  month TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  amount REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (month, category_id)
);

CREATE TABLE IF NOT EXISTS month_plans (
  month TEXT PRIMARY KEY,
  expected_income REAL NOT NULL DEFAULT 0,
  fixed_included INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS month_goals (
  month TEXT PRIMARY KEY,
  savings REAL,
  investment REAL
);

CREATE TABLE IF NOT EXISTS net_worth_snapshots (
  month TEXT PRIMARY KEY,
  value REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS shopping_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nutrition_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL CHECK (source IN ('ciqual', 'openfoodfacts', 'custom')),
  source_id TEXT NOT NULL,
  name TEXT NOT NULL,
  search_name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  quantity TEXT NOT NULL DEFAULT '',
  group_name TEXT NOT NULL DEFAULT '',
  basis TEXT NOT NULL DEFAULT 'g' CHECK (basis IN ('g', 'ml')),
  food_state TEXT NOT NULL DEFAULT 'unknown' CHECK (food_state IN ('raw', 'cooked', 'ready', 'unknown')),
  energy_kcal REAL,
  energy_kj REAL,
  water_g REAL,
  protein_g REAL,
  carbohydrate_g REAL,
  fat_g REAL,
  sugars_g REAL,
  fiber_g REAL,
  salt_g REAL,
  sodium_mg REAL,
  calcium_mg REAL,
  iron_mg REAL,
  magnesium_mg REAL,
  potassium_mg REAL,
  vitamin_c_mg REAL,
  vitamin_e_mg REAL,
  vitamin_d_ug REAL,
  details TEXT NOT NULL DEFAULT '{}',
  fetched_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(source, source_id)
);

CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);
CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions(category_id);
CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_recurrences_next_date ON recurrences(next_date);
CREATE INDEX IF NOT EXISTS idx_nutrition_search_name ON nutrition_entries(search_name);
"#;

pub(crate) fn create_schema(conn: &Connection) -> Result<()> {
    conn.execute_batch(SCHEMA)
        .context("création du schéma SQLite impossible")?;
    Ok(())
}

pub(crate) fn schema_version(conn: &Connection) -> Result<i32> {
    Ok(conn.query_row("PRAGMA user_version", [], |row| row.get(0))?)
}

pub(crate) fn set_schema_version(conn: &Connection, version: i32) -> Result<()> {
    conn.execute_batch(&format!("PRAGMA user_version = {version};"))
        .context("mise à jour de la version du schéma SQLite impossible")?;
    Ok(())
}

pub(crate) fn clear_all(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "DELETE FROM transactions;
         DELETE FROM recurrences;
         DELETE FROM budgets;
         DELETE FROM month_plans;
         DELETE FROM month_goals;
         DELETE FROM net_worth_snapshots;
         DELETE FROM supports;
         DELETE FROM envelopes;
         DELETE FROM credits;
         DELETE FROM accounts;
         DELETE FROM categories;
         DELETE FROM shopping_state;
         DELETE FROM settings;",
    )?;
    Ok(())
}
