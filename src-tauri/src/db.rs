use crate::models::*;
use anyhow::{bail, Context, Result};
use chrono::{Datelike, Duration, Local, Months, NaiveDate, Weekday};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::Path;

const CASH_KINDS: [&str; 3] = ["checking", "savings", "cash"];
const ACCOUNT_KINDS: [&str; 6] = [
    "checking",
    "savings",
    "cash",
    "vehicle",
    "property",
    "other_asset",
];
const ENVELOPE_KINDS: [&str; 5] = ["pea", "av", "cto", "other", "provision"];
const DEFAULT_SHOPPING_UNITS: [&str; 3] = ["kg", "L", "pièce"];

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
  contributions REAL NOT NULL DEFAULT 0,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL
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
  source TEXT NOT NULL CHECK (source IN ('ciqual', 'openfoodfacts')),
  source_id TEXT NOT NULL,
  name TEXT NOT NULL,
  search_name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  quantity TEXT NOT NULL DEFAULT '',
  group_name TEXT NOT NULL DEFAULT '',
  basis TEXT NOT NULL DEFAULT 'g' CHECK (basis IN ('g', 'ml')),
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

fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

pub fn configure_connection(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;",
    )
    .context("configuration SQLite impossible")?;
    Ok(())
}

pub fn open_database(path: &Path) -> Result<Connection> {
    let conn = Connection::open(path)
        .with_context(|| format!("ouverture de la base impossible : {}", path.display()))?;
    configure_connection(&conn)?;
    Ok(conn)
}

fn create_schema(conn: &Connection) -> Result<()> {
    conn.execute_batch(SCHEMA)
        .context("création du schéma SQLite impossible")?;
    Ok(())
}

fn column_exists(conn: &Connection, table: &str, column: &str) -> Result<bool> {
    let mut statement = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let names = statement.query_map([], |row| row.get::<_, String>(1))?;
    for name in names {
        if name? == column {
            return Ok(true);
        }
    }
    Ok(false)
}

fn initialize_initial_balances(conn: &Connection) -> Result<()> {
    conn.execute(
        "UPDATE accounts
         SET initial_balance = ROUND(
           balance - COALESCE((
             SELECT SUM(CASE
               WHEN t.kind = 'income' AND t.account_id = accounts.id THEN t.amount
               WHEN t.kind = 'expense' AND t.account_id = accounts.id THEN -t.amount
               WHEN t.kind = 'transfer' AND t.account_id = accounts.id THEN -t.amount
               WHEN t.kind = 'transfer' AND t.to_account_id = accounts.id THEN t.amount
               ELSE 0
             END)
             FROM transactions t
             WHERE t.account_id = accounts.id OR t.to_account_id = accounts.id
           ), 0),
           2
         )
         WHERE kind IN ('checking', 'savings', 'cash')",
        [],
    )?;
    conn.execute(
        "UPDATE accounts
         SET initial_balance = ROUND(balance, 2)
         WHERE kind NOT IN ('checking', 'savings', 'cash')",
        [],
    )?;
    Ok(())
}

fn migrate_schema(conn: &mut Connection) -> Result<()> {
    if !column_exists(conn, "categories", "withholding")? {
        conn.execute(
            "ALTER TABLE categories ADD COLUMN withholding INTEGER NOT NULL DEFAULT 0",
            [],
        )
        .context("ajout du prélèvement sur revenu aux catégories impossible")?;
        migrate_withholding_categories(conn)?;
    }
    if !column_exists(conn, "accounts", "initial_balance")? {
        let tx = conn.transaction()?;
        tx.execute(
            "ALTER TABLE accounts ADD COLUMN initial_balance REAL NOT NULL DEFAULT 0",
            [],
        )?;
        initialize_initial_balances(&tx)?;
        tx.commit()?;
    }
    if !column_exists(conn, "transactions", "recurrence_id")? {
        conn.execute(
            "ALTER TABLE transactions
             ADD COLUMN recurrence_id INTEGER REFERENCES recurrences(id) ON DELETE SET NULL",
            [],
        )
        .context("ajout de la récurrence aux opérations impossible")?;
    }
    if !column_exists(conn, "recurrences", "fixed")? {
        conn.execute(
            "ALTER TABLE recurrences ADD COLUMN fixed INTEGER NOT NULL DEFAULT 1",
            [],
        )
        .context("ajout de la nature fixe aux récurrences impossible")?;
    }
    if !column_exists(conn, "month_plans", "fixed_included")? {
        conn.execute(
            "ALTER TABLE month_plans ADD COLUMN fixed_included INTEGER NOT NULL DEFAULT 1",
            [],
        )
        .context("ajout de l’ancien format de budget aux plans mensuels impossible")?;
    }
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_transactions_recurrence
         ON transactions(recurrence_id)",
        [],
    )
    .context("création de l’index des récurrences impossible")?;
    if !column_exists(conn, "transactions", "import_source")? {
        conn.execute("ALTER TABLE transactions ADD COLUMN import_source TEXT", [])
            .context("ajout de la source d’import aux opérations impossible")?;
    }
    if !column_exists(conn, "transactions", "import_key")? {
        conn.execute("ALTER TABLE transactions ADD COLUMN import_key TEXT", [])
            .context("ajout de la clé d’import aux opérations impossible")?;
    }
    conn.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_import_key
         ON transactions(account_id, import_key)
         WHERE import_key IS NOT NULL",
        [],
    )
    .context("création de l’index d’import impossible")?;
    for (column, definition) in [
        ("calcium_mg", "REAL"),
        ("iron_mg", "REAL"),
        ("magnesium_mg", "REAL"),
        ("potassium_mg", "REAL"),
        ("vitamin_c_mg", "REAL"),
        ("vitamin_e_mg", "REAL"),
        ("vitamin_d_ug", "REAL"),
    ] {
        if !column_exists(conn, "nutrition_entries", column)? {
            conn.execute(
                &format!("ALTER TABLE nutrition_entries ADD COLUMN {column} {definition}"),
                [],
            )
            .with_context(|| format!("ajout de la colonne nutritionnelle {column} impossible"))?;
        }
    }
    migrate_envelope_provisions(conn)?;
    migrate_provision_accounts(conn)?;
    migrate_net_worth_basis(conn)?;
    Ok(())
}

fn migrate_withholding_categories(conn: &Connection) -> Result<()> {
    conn.execute(
        "UPDATE categories
         SET withholding = 1
         WHERE kind = 'expense'
           AND (
             lower(name) LIKE '%contribution%'
             OR lower(name) LIKE '%cotisation%'
             OR lower(name) LIKE '%prélèvement%'
             OR lower(name) LIKE '%prelevement%'
             OR lower(name) LIKE '%charge%'
             OR lower(name) LIKE '%urssaf%'
           )
           AND (
             lower(name) LIKE '%social%'
             OR lower(name) LIKE '%sociaux%'
             OR lower(name) LIKE '%sociale%'
             OR lower(name) LIKE '%urssaf%'
           )",
        [],
    )
    .context("repérage des prélèvements sociaux existants impossible")?;
    Ok(())
}

fn migrate_envelope_provisions(conn: &mut Connection) -> Result<()> {
    let definition: Option<String> = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'envelopes'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    if definition
        .as_deref()
        .map(|sql| sql.contains("'provision'"))
        .unwrap_or(true)
    {
        return Ok(());
    }

    conn.execute_batch("PRAGMA foreign_keys = OFF;")
        .context("désactivation temporaire des clés étrangères impossible")?;
    let result = rebuild_envelopes_for_provisions(conn);
    let restore = conn.execute_batch("PRAGMA foreign_keys = ON;");
    result?;
    restore.context("réactivation des clés étrangères impossible")?;
    Ok(())
}

fn rebuild_envelopes_for_provisions(conn: &mut Connection) -> Result<()> {
    let tx = conn.transaction()?;
    tx.execute_batch(
        "DROP TABLE IF EXISTS envelopes_new;
         CREATE TABLE envelopes_new (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           name TEXT NOT NULL,
           kind TEXT NOT NULL CHECK (kind IN ('pea', 'av', 'cto', 'other', 'provision')),
           provider TEXT NOT NULL DEFAULT '',
           contributions REAL NOT NULL DEFAULT 0
         );
         INSERT INTO envelopes_new(id, name, kind, provider, contributions)
           SELECT id, name, kind, provider, contributions FROM envelopes;
         UPDATE envelopes_new
           SET kind = 'provision'
           WHERE kind = 'other'
             AND NOT EXISTS (
               SELECT 1
               FROM supports s
               WHERE s.envelope_id = envelopes_new.id AND s.is_cash = 0
             );
         DROP TABLE envelopes;
         ALTER TABLE envelopes_new RENAME TO envelopes;",
    )?;
    {
        let mut check = tx.prepare("PRAGMA foreign_key_check")?;
        let mut rows = check.query([])?;
        if rows.next()?.is_some() {
            bail!("La migration des enveloppes a créé une incohérence de références.");
        }
    }
    tx.commit()?;
    Ok(())
}

fn first_cash_account(conn: &Connection) -> Result<Option<i64>> {
    Ok(conn
        .query_row(
            "SELECT id FROM accounts
             WHERE kind IN ('checking', 'savings', 'cash')
             ORDER BY CASE kind WHEN 'checking' THEN 0 WHEN 'savings' THEN 1 ELSE 2 END, id
             LIMIT 1",
            [],
            |row| row.get(0),
        )
        .optional()?)
}

fn create_provision_holder_account(conn: &Connection) -> Result<i64> {
    conn.execute(
        "INSERT INTO accounts(name, kind, provider, balance, initial_balance, note)
         VALUES ('Provisions et acomptes', 'checking', 'Sillage', 0, 0,
                 'Compte créé pour héberger les provisions existantes.')",
        [],
    )?;
    Ok(conn.last_insert_rowid())
}

fn migrate_provision_accounts(conn: &mut Connection) -> Result<()> {
    if !column_exists(conn, "envelopes", "account_id")? {
        conn.execute(
            "ALTER TABLE envelopes
             ADD COLUMN account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL",
            [],
        )
        .context("ajout du compte hébergeur aux provisions impossible")?;
    }

    let tx = conn.transaction()?;
    // Une provision devient une part du solde de son compte. On ajoute sa valeur
    // au compte hébergeur et on rééquilibre le solde initial au prorata des
    // virements déjà passés vers la provision.
    let provisions: Vec<(i64, f64)> = {
        let mut statement = tx.prepare(
            "SELECT e.id, COALESCE((SELECT SUM(s.value) FROM supports s WHERE s.envelope_id = e.id), 0)
             FROM envelopes e
             WHERE e.kind = 'provision' AND e.account_id IS NULL
             ORDER BY e.id",
        )?;
        let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    };

    for (id, raw_value) in provisions {
        let value = round2(raw_value);
        let transfers: f64 = tx.query_row(
            "SELECT COALESCE(SUM(amount), 0) FROM transactions WHERE to_envelope_id = ?1",
            params![id],
            |row| row.get(0),
        )?;
        let transfers = round2(transfers);
        let source: Option<i64> = tx
            .query_row(
                "SELECT account_id
                 FROM transactions
                 WHERE to_envelope_id = ?1
                 GROUP BY account_id
                 ORDER BY SUM(amount) DESC, account_id ASC
                 LIMIT 1",
                params![id],
                |row| row.get(0),
            )
            .optional()?;
        let source = match source {
            Some(account_id) => {
                let kind: Option<String> = tx
                    .query_row(
                        "SELECT kind FROM accounts WHERE id = ?1",
                        params![account_id],
                        |row| row.get(0),
                    )
                    .optional()?;
                match kind.as_deref() {
                    Some(kind) if is_cash_kind(kind) => Some(account_id),
                    _ => None,
                }
            }
            None => None,
        };
        let holder = match source {
            Some(account_id) => account_id,
            None => match first_cash_account(&tx)? {
                Some(account_id) => account_id,
                None => create_provision_holder_account(&tx)?,
            },
        };

        tx.execute(
            "UPDATE accounts
             SET balance = ROUND(balance + ?1, 2),
                 initial_balance = ROUND(initial_balance + ?1 - ?2, 2)
             WHERE id = ?3",
            params![value, transfers, holder],
        )?;
        let changed = tx.execute(
            "UPDATE envelopes SET account_id = ?1 WHERE id = ?2",
            params![holder, id],
        )?;
        if changed == 0 {
            bail!("Provision introuvable pendant la migration : {id}");
        }
    }

    tx.commit()?;
    Ok(())
}

fn migrate_net_worth_basis(conn: &mut Connection) -> Result<()> {
    if get_setting(conn, "net_worth_basis")?.as_deref() == Some("treasury_excluded") {
        return Ok(());
    }
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM net_worth_snapshots", [])?;
    set_setting(&tx, "net_worth_basis", "treasury_excluded")?;
    tx.commit()?;
    Ok(())
}

fn is_initialized(conn: &Connection) -> Result<bool> {
    let value: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'initialized'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    Ok(value.as_deref() == Some("1"))
}

fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()?)
}

fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO settings(key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

fn delete_setting(conn: &Connection, key: &str) -> Result<()> {
    conn.execute("DELETE FROM settings WHERE key = ?1", params![key])?;
    Ok(())
}

fn clear_all(conn: &Connection) -> Result<()> {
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

fn migrate_recurring_transactions(conn: &mut Connection) -> Result<()> {
    if get_setting(conn, "recurrences_migrated")?.as_deref() == Some("1") {
        return Ok(());
    }

    let tx = conn.transaction()?;
    let transactions = {
        let mut statement = tx.prepare(&format!(
            "SELECT {TRANSACTION_COLUMNS}
             FROM transactions
             WHERE recurring = 1 AND recurrence_id IS NULL
             ORDER BY date DESC, id DESC"
        ))?;
        let rows = statement.query_map([], row_to_transaction)?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    };

    let mut groups: BTreeMap<String, Vec<Transaction>> = BTreeMap::new();
    for transaction in transactions {
        groups
            .entry(recurring_transaction_key(&transaction))
            .or_default()
            .push(transaction);
    }

    for group in groups.values() {
        let Some(latest) = group.first() else {
            continue;
        };
        let next_date = advance_recurrence_date(&latest.date, "monthly")?;
        tx.execute(
            "INSERT INTO recurrences(label, amount, kind, category_id, account_id, to_account_id, to_envelope_id, credit_id, note, frequency, next_date, end_date, active)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'monthly', ?10, NULL, 1)",
            params![
                latest.label,
                latest.amount,
                latest.kind,
                latest.category_id,
                latest.account_id,
                latest.to_account_id,
                latest.to_envelope_id,
                latest.credit_id,
                latest.note,
                next_date,
            ],
        )?;
        let recurrence_id = tx.last_insert_rowid();
        for transaction in group {
            tx.execute(
                "UPDATE transactions SET recurrence_id = ?1 WHERE id = ?2",
                params![recurrence_id, transaction.id],
            )?;
        }
    }

    set_setting(&tx, "recurrences_migrated", "1")?;
    tx.commit()?;
    Ok(())
}

pub fn init_database(conn: &mut Connection) -> Result<()> {
    create_schema(conn)?;
    migrate_schema(conn)?;
    crate::nutrition::seed_ciqual(conn)?;
    if !is_initialized(conn)? {
        let tx = conn.transaction()?;
        clear_all(&tx)?;
        insert_demo(&tx)?;
        set_setting(&tx, "initialized", "1")?;
        tx.commit()?;
    }
    migrate_recurring_transactions(conn)?;
    reconcile_recurrence_occurrences(conn)?;
    ensure_shopping_state(conn)?;
    refresh_current_snapshot(conn)?;
    Ok(())
}

pub fn reset_data(conn: &mut Connection, mode: &str) -> Result<()> {
    if mode != "demo" && mode != "blank" {
        bail!("Mode de réinitialisation inconnu.");
    }
    let tx = conn.transaction()?;
    clear_all(&tx)?;
    if mode == "demo" {
        insert_demo(&tx)?;
    } else {
        insert_default_categories(&tx)?;
        set_setting(&tx, "demo_mode", "0")?;
        set_setting(&tx, "profile_name", "Mon espace")?;
        write_shopping(&tx, &ShoppingState::default())?;
    }
    set_setting(&tx, "initialized", "1")?;
    tx.commit()?;
    migrate_recurring_transactions(conn)?;
    reconcile_recurrence_occurrences(conn)?;
    ensure_shopping_state(conn)?;
    refresh_current_snapshot(conn)?;
    Ok(())
}

fn insert_default_categories(conn: &Connection) -> Result<()> {
    let categories = [
        (1_i64, "Logement", "expense", "#a4713e"),
        (2, "Alimentation", "expense", "#5f8c53"),
        (3, "Transport", "expense", "#4b7c9b"),
        (4, "Loisirs", "expense", "#a25e85"),
        (5, "Santé", "expense", "#5a927d"),
        (6, "Abonnements", "expense", "#7f6b9e"),
        (7, "Shopping", "expense", "#c06a55"),
        (8, "Crédits", "expense", "#7e7b6a"),
        (9, "Divers", "expense", "#7d8b82"),
        (10, "Salaire", "income", "#27745a"),
        (11, "Freelance", "income", "#3e8b66"),
        (12, "Remboursements", "income", "#6b9b8a"),
        (13, "Dividendes", "income", "#b69043"),
        (14, "Autres revenus", "income", "#8a8d7a"),
    ];

    for (id, name, kind, color) in categories {
        conn.execute(
            "INSERT INTO categories(id, name, kind, color) VALUES (?1, ?2, ?3, ?4)",
            params![id, name, kind, color],
        )?;
    }
    Ok(())
}

#[allow(clippy::type_complexity)]
fn insert_demo(conn: &Connection) -> Result<()> {
    insert_default_categories(conn)?;
    set_setting(conn, "demo_mode", "1")?;
    set_setting(conn, "profile_name", "Camille Martin")?;

    let accounts = [
        (
            1_i64,
            "Compte courant",
            "checking",
            "BoursoBank",
            3240.0,
            "Compte du quotidien",
        ),
        (
            2,
            "Livret A",
            "savings",
            "BoursoBank",
            8450.0,
            "Épargne de précaution",
        ),
        (
            3,
            "LDDS",
            "savings",
            "BoursoBank",
            2100.0,
            "Épargne disponible",
        ),
        (4, "Espèces", "cash", "", 120.0, "Liquide à la maison"),
        (
            5,
            "Voiture",
            "vehicle",
            "",
            8700.0,
            "Peugeot 208, valeur estimée",
        ),
    ];
    for (id, name, kind, provider, balance, note) in accounts {
        conn.execute(
            "INSERT INTO accounts(id, name, kind, provider, balance, note)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, name, kind, provider, balance, note],
        )?;
    }

    let credits = [
        (
            1_i64,
            "Crédit auto",
            "BoursoBank",
            14900.0,
            6480.0,
            3.4,
            212.0,
            "2024-09-05",
            "2029-08-05",
            "car",
        ),
        (
            2,
            "Crédit ordinateur",
            "Darty",
            1890.0,
            420.0,
            0.0,
            39.0,
            "2025-12-08",
            "2027-11-08",
            "laptop",
        ),
        (
            3,
            "Prêt personnel",
            "Cofidis",
            4000.0,
            1230.0,
            4.9,
            104.0,
            "2025-01-10",
            "2028-01-10",
            "user",
        ),
    ];
    for (id, name, lender, initial, remaining, rate, monthly, start, end, icon) in credits {
        conn.execute(
            "INSERT INTO credits(id, name, lender, initial_amount, remaining, rate, monthly_payment, start_date, end_date, icon)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![id, name, lender, initial, remaining, rate, monthly, start, end, icon],
        )?;
    }

    let envelopes = [
        (1_i64, "Bourse Direct", "pea", "Bourse Direct", 21500.0),
        (2, "Linxea Spirit 2", "av", "Linxea", 11800.0),
    ];
    for (id, name, kind, provider, contributions) in envelopes {
        conn.execute(
            "INSERT INTO envelopes(id, name, kind, provider, contributions)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id, name, kind, provider, contributions],
        )?;
    }

    let supports = [
        (1_i64, 1, "Amundi MSCI World", 16960.0, "#1e4d3b", 0),
        (2, 1, "iShares MSCI Emerging Markets", 3650.0, "#4e8a6a", 0),
        (3, 1, "Amundi Nasdaq-100", 1870.0, "#8db37f", 0),
        (4, 1, "Liquidités", 1700.0, "#c9d8cc", 1),
        (5, 2, "Fonds en euros", 4860.0, "#6b7e9c", 0),
        (6, 2, "ETF MSCI World", 5100.0, "#2e6b52", 0),
        (7, 2, "SCPI", 2800.0, "#c49a4a", 0),
    ];
    for (id, envelope_id, name, value, color, is_cash) in supports {
        conn.execute(
            "INSERT INTO supports(id, envelope_id, name, value, color, is_cash)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, envelope_id, name, value, color, is_cash],
        )?;
    }

    let transactions: [(
        &str,
        &str,
        f64,
        &str,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        Option<f64>,
        i64,
    ); 35] = [
        (
            "2026-12-27",
            "Boulangerie Landemaine",
            7.5,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-27",
            "Concert — Salle Rameau",
            49.5,
            "expense",
            Some(4),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-26",
            "Carrefour Market",
            64.3,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-24",
            "SNCF Connect",
            78.0,
            "expense",
            Some(3),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-23",
            "Netflix",
            14.49,
            "expense",
            Some(6),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-22",
            "Salaire — Atelier Nord",
            2900.0,
            "income",
            Some(10),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-22",
            "Cinéma Le Zola",
            12.5,
            "expense",
            Some(4),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-21",
            "Mission freelance",
            320.0,
            "income",
            Some(11),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-20",
            "Le Comptoir",
            62.0,
            "expense",
            Some(4),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-20",
            "Marché de Noël",
            42.8,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-19",
            "Pharmacie du Canal",
            24.5,
            "expense",
            Some(5),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-18",
            "Darty — casque audio",
            108.0,
            "expense",
            Some(7),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-17",
            "TotalEnergies",
            62.0,
            "expense",
            Some(3),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-16",
            "Don association",
            26.0,
            "expense",
            Some(9),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-14",
            "E.Leclerc",
            54.2,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-13",
            "Restaurant Le Grand Cerf",
            96.0,
            "expense",
            Some(4),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-12",
            "Virement vers Livret A",
            300.0,
            "transfer",
            None,
            Some(2),
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-11",
            "Le Petit Casino",
            23.7,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-10",
            "Prêt personnel",
            104.0,
            "expense",
            Some(8),
            None,
            None,
            Some(3),
            Some(98.58),
            1,
        ),
        (
            "2026-12-09",
            "Frais bancaires",
            12.0,
            "expense",
            Some(9),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-08",
            "Crédit ordinateur",
            39.0,
            "expense",
            Some(8),
            None,
            None,
            Some(2),
            Some(39.0),
            1,
        ),
        (
            "2026-12-08",
            "Boulangerie Landemaine",
            5.2,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-08",
            "Virement vers Assurance vie",
            150.0,
            "transfer",
            None,
            None,
            Some(2),
            None,
            None,
            0,
        ),
        (
            "2026-12-06",
            "Ticket TCL",
            8.0,
            "expense",
            Some(3),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-05",
            "Crédit auto",
            212.0,
            "expense",
            Some(8),
            None,
            None,
            Some(1),
            Some(193.09),
            1,
        ),
        (
            "2026-12-05",
            "Virement vers PEA",
            300.0,
            "transfer",
            None,
            None,
            Some(1),
            None,
            None,
            0,
        ),
        (
            "2026-12-04",
            "Free — box et mobile",
            39.99,
            "expense",
            Some(6),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-03",
            "EDF — électricité",
            80.0,
            "expense",
            Some(1),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-03",
            "Carrefour Market",
            71.3,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-03",
            "Doctolib — consultation",
            31.5,
            "expense",
            Some(5),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-03",
            "Service presse",
            9.5,
            "expense",
            Some(6),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-02",
            "Spotify",
            11.99,
            "expense",
            Some(6),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-02",
            "iCloud+",
            2.99,
            "expense",
            Some(6),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-01",
            "Loyer",
            840.0,
            "expense",
            Some(1),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-01",
            "Courses hebdo",
            97.0,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
    ];

    for (
        index,
        (
            date,
            label,
            amount,
            kind,
            category_id,
            to_account_id,
            to_envelope_id,
            credit_id,
            credit_principal,
            recurring,
        ),
    ) in transactions.into_iter().enumerate()
    {
        conn.execute(
            "INSERT INTO transactions(id, date, label, amount, kind, category_id, account_id, to_account_id, to_envelope_id, credit_id, credit_principal, note, recurring)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?8, ?9, ?10, '', ?11)",
            params![
                (index + 1) as i64,
                date,
                label,
                amount,
                kind,
                category_id,
                to_account_id,
                to_envelope_id,
                credit_id,
                credit_principal,
                recurring,
            ],
        )?;
    }

    let budgets = [
        (1_i64, 0.0),
        (2, 460.0),
        (3, 200.0),
        (4, 200.0),
        (5, 90.0),
        (6, 1.04),
        (7, 160.0),
        (8, 0.0),
        (9, 255.0),
    ];
    for (category_id, amount) in budgets {
        conn.execute(
            "INSERT INTO budgets(month, category_id, amount) VALUES ('2026-12', ?1, ?2)",
            params![category_id, amount],
        )?;
    }
    conn.execute(
        "INSERT INTO month_plans(month, expected_income, fixed_included)
         VALUES ('2026-12', 3220.0, 0)",
        [],
    )?;

    let snapshots = [
        ("2026-01", 29777.0),
        ("2026-02", 30376.0),
        ("2026-03", 30872.0),
        ("2026-04", 31499.0),
        ("2026-05", 32068.0),
        ("2026-06", 32666.0),
        ("2026-07", 33264.0),
        ("2026-08", 33760.0),
        ("2026-09", 34424.0),
        ("2026-10", 35030.0),
        ("2026-11", 36573.0),
        ("2026-12", 37510.0),
    ];
    for (month, value) in snapshots {
        conn.execute(
            "INSERT INTO net_worth_snapshots(month, value) VALUES (?1, ?2)",
            params![month, value],
        )?;
    }

    let mut shopping = demo_shopping_state();
    crate::nutrition::apply_demo_nutrition(conn, &mut shopping)?;
    validate_shopping(&shopping)?;
    write_shopping(conn, &shopping)?;
    initialize_initial_balances(conn)?;
    Ok(())
}

fn query_categories(conn: &Connection) -> Result<Vec<Category>> {
    let mut statement = conn.prepare(
        "SELECT id, name, kind, color, withholding FROM categories ORDER BY CASE kind WHEN 'expense' THEN 0 ELSE 1 END, id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(Category {
            id: row.get(0)?,
            name: row.get(1)?,
            kind: row.get(2)?,
            color: row.get(3)?,
            withholding: row.get::<_, i64>(4)? != 0,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn query_accounts(conn: &Connection) -> Result<Vec<Account>> {
    let mut statement = conn.prepare(
        "SELECT id, name, kind, provider, balance, initial_balance, note FROM accounts ORDER BY id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(Account {
            id: row.get(0)?,
            name: row.get(1)?,
            kind: row.get(2)?,
            provider: row.get(3)?,
            balance: row.get(4)?,
            initial_balance: row.get(5)?,
            note: row.get(6)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn query_credits(conn: &Connection) -> Result<Vec<Credit>> {
    let mut statement = conn.prepare(
        "SELECT id, name, lender, initial_amount, remaining, rate, monthly_payment, start_date, end_date, icon
         FROM credits ORDER BY id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(Credit {
            id: row.get(0)?,
            name: row.get(1)?,
            lender: row.get(2)?,
            initial_amount: row.get(3)?,
            remaining: row.get(4)?,
            rate: row.get(5)?,
            monthly_payment: row.get(6)?,
            start_date: row.get(7)?,
            end_date: row.get(8)?,
            icon: row.get(9)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn query_envelopes(conn: &Connection) -> Result<Vec<Envelope>> {
    let mut statement = conn.prepare(
        "SELECT id, name, kind, provider, contributions, account_id
         FROM envelopes ORDER BY id",
    )?;
    let mut envelopes = statement
        .query_map([], |row| {
            Ok(Envelope {
                id: row.get(0)?,
                name: row.get(1)?,
                kind: row.get(2)?,
                provider: row.get(3)?,
                contributions: row.get(4)?,
                account_id: row.get(5)?,
                supports: Vec::new(),
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    for envelope in &mut envelopes {
        envelope.supports = query_supports(conn, envelope.id)?;
    }
    Ok(envelopes)
}

fn query_supports(conn: &Connection, envelope_id: i64) -> Result<Vec<Support>> {
    let mut statement = conn.prepare(
        "SELECT id, envelope_id, name, value, color, is_cash
         FROM supports WHERE envelope_id = ?1 ORDER BY is_cash DESC, id",
    )?;
    let rows = statement.query_map(params![envelope_id], |row| {
        Ok(Support {
            id: row.get(0)?,
            envelope_id: row.get(1)?,
            name: row.get(2)?,
            value: row.get(3)?,
            color: row.get(4)?,
            is_cash: row.get::<_, i64>(5)? != 0,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn row_to_transaction(row: &rusqlite::Row<'_>) -> rusqlite::Result<Transaction> {
    Ok(Transaction {
        id: row.get(0)?,
        date: row.get(1)?,
        label: row.get(2)?,
        amount: row.get(3)?,
        kind: row.get(4)?,
        category_id: row.get(5)?,
        account_id: row.get(6)?,
        to_account_id: row.get(7)?,
        to_envelope_id: row.get(8)?,
        credit_id: row.get(9)?,
        credit_principal: row.get(10)?,
        note: row.get(11)?,
        recurring: row.get::<_, i64>(12)? != 0,
        recurrence_id: row.get(13)?,
        import_source: row.get(14)?,
        import_key: row.get(15)?,
    })
}

const TRANSACTION_COLUMNS: &str = "id, date, label, amount, kind, category_id, account_id, to_account_id, to_envelope_id, credit_id, credit_principal, note, recurring, recurrence_id, import_source, import_key";

fn query_transactions(conn: &Connection) -> Result<Vec<Transaction>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {TRANSACTION_COLUMNS} FROM transactions ORDER BY date DESC, id DESC"
    ))?;
    let rows = statement.query_map([], row_to_transaction)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn fetch_transaction(conn: &Connection, id: i64) -> Result<Transaction> {
    conn.query_row(
        &format!("SELECT {TRANSACTION_COLUMNS} FROM transactions WHERE id = ?1"),
        params![id],
        row_to_transaction,
    )
    .optional()?
    .with_context(|| format!("opération introuvable : {id}"))
}

const RECURRENCE_COLUMNS: &str = "id, label, amount, kind, category_id, account_id, to_account_id, to_envelope_id, credit_id, note, frequency, next_date, end_date, active, fixed";

fn row_to_recurrence(row: &rusqlite::Row<'_>) -> rusqlite::Result<Recurrence> {
    Ok(Recurrence {
        id: row.get(0)?,
        label: row.get(1)?,
        amount: row.get(2)?,
        kind: row.get(3)?,
        category_id: row.get(4)?,
        account_id: row.get(5)?,
        to_account_id: row.get(6)?,
        to_envelope_id: row.get(7)?,
        credit_id: row.get(8)?,
        note: row.get(9)?,
        frequency: row.get(10)?,
        next_date: row.get(11)?,
        end_date: row.get(12)?,
        active: row.get::<_, i64>(13)? != 0,
        fixed: row.get::<_, i64>(14)? != 0,
    })
}

fn query_recurrences(conn: &Connection) -> Result<Vec<Recurrence>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {RECURRENCE_COLUMNS} FROM recurrences ORDER BY active DESC, next_date, id"
    ))?;
    let rows = statement.query_map([], row_to_recurrence)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn fetch_recurrence(conn: &Connection, id: i64) -> Result<Recurrence> {
    conn.query_row(
        &format!("SELECT {RECURRENCE_COLUMNS} FROM recurrences WHERE id = ?1"),
        params![id],
        row_to_recurrence,
    )
    .optional()?
    .with_context(|| format!("récurrence introuvable : {id}"))
}

fn query_budgets(conn: &Connection) -> Result<Vec<BudgetRow>> {
    let mut statement =
        conn.prepare("SELECT month, category_id, amount FROM budgets ORDER BY month, category_id")?;
    let rows = statement.query_map([], |row| {
        Ok(BudgetRow {
            month: row.get(0)?,
            category_id: row.get(1)?,
            amount: row.get(2)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn query_month_plans(conn: &Connection) -> Result<Vec<MonthPlan>> {
    let mut statement = conn
        .prepare("SELECT month, expected_income, fixed_included FROM month_plans ORDER BY month")?;
    let rows = statement.query_map([], |row| {
        Ok(MonthPlan {
            month: row.get(0)?,
            expected_income: row.get(1)?,
            fixed_included: row.get::<_, i64>(2)? != 0,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn query_month_goals(conn: &Connection) -> Result<Vec<MonthGoal>> {
    let mut statement =
        conn.prepare("SELECT month, savings, investment FROM month_goals ORDER BY month")?;
    let rows = statement.query_map([], |row| {
        Ok(MonthGoal {
            month: row.get(0)?,
            savings: row.get(1)?,
            investment: row.get(2)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn query_snapshots(conn: &Connection) -> Result<Vec<Snapshot>> {
    let mut statement =
        conn.prepare("SELECT month, value FROM net_worth_snapshots ORDER BY month")?;
    let rows = statement.query_map([], |row| {
        Ok(Snapshot {
            month: row.get(0)?,
            value: row.get(1)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn load_settings(conn: &Connection) -> Result<Settings> {
    let demo = get_setting(conn, "demo_mode")?.as_deref() == Some("1");
    let profile_name =
        get_setting(conn, "profile_name")?.unwrap_or_else(|| "Mon espace".to_string());
    let default_account_id =
        get_setting(conn, "default_account_id")?.and_then(|value| value.parse::<i64>().ok());
    let emergency_savings_months = get_setting(conn, "emergency_savings_months")?
        .and_then(|value| value.parse::<i64>().ok())
        .unwrap_or(6);
    let emergency_savings_rate = get_setting(conn, "emergency_savings_rate")?
        .and_then(|value| value.parse::<f64>().ok())
        .unwrap_or(0.0);
    let investment_rate = get_setting(conn, "investment_rate")?
        .and_then(|value| value.parse::<f64>().ok())
        .unwrap_or(0.0);
    let shopping_units = load_shopping_units(conn)?;
    Ok(Settings {
        demo,
        profile_name,
        default_account_id,
        emergency_savings_months,
        emergency_savings_rate,
        investment_rate,
        shopping_units,
    })
}

fn default_shopping_units() -> Vec<String> {
    DEFAULT_SHOPPING_UNITS
        .iter()
        .map(|unit| unit.to_string())
        .collect()
}

fn load_shopping_units(conn: &Connection) -> Result<Vec<String>> {
    let Some(raw) = get_setting(conn, "shopping_units")? else {
        return Ok(default_shopping_units());
    };
    match serde_json::from_str::<Vec<String>>(&raw) {
        Ok(units) if !units.is_empty() => Ok(units),
        _ => Ok(default_shopping_units()),
    }
}

fn normalize_shopping_units(units: Vec<String>) -> Result<Vec<String>> {
    let mut normalized: Vec<String> = Vec::new();
    for raw in units {
        let unit = raw.trim();
        if unit.is_empty() {
            bail!("Une unité ne peut pas être vide.");
        }
        if unit.chars().count() > 30 {
            bail!("Le nom d’une unité ne doit pas dépasser 30 caractères.");
        }
        if normalized
            .iter()
            .any(|existing| existing.to_lowercase() == unit.to_lowercase())
        {
            bail!("Deux unités portent le même nom.");
        }
        normalized.push(unit.to_string());
    }
    if normalized.is_empty() {
        bail!("Conservez au moins une unité.");
    }
    if normalized.len() > 50 {
        bail!("La liste des unités est limitée à 50 entrées.");
    }
    Ok(normalized)
}

struct LegacyShoppingProduct {
    unit: String,
    unit_plural: String,
    net_quantity: Option<f64>,
    net_unit: Option<String>,
}

fn value_string(map: &serde_json::Map<String, serde_json::Value>, key: &str) -> String {
    map.get(key)
        .and_then(serde_json::Value::as_str)
        .unwrap_or("")
        .to_string()
}

fn set_json_string(
    map: &mut serde_json::Map<String, serde_json::Value>,
    key: &str,
    fallback: String,
) {
    let missing = map
        .get(key)
        .and_then(serde_json::Value::as_str)
        .map(|value| value.trim().is_empty())
        .unwrap_or(true);
    if missing {
        map.insert(key.to_string(), serde_json::Value::String(fallback));
    }
}

fn set_json_net_quantity(
    map: &mut serde_json::Map<String, serde_json::Value>,
    fallback: Option<f64>,
) {
    let valid = map
        .get("netQuantity")
        .and_then(serde_json::Value::as_f64)
        .map(|value| value.is_finite() && value > 0.0)
        .unwrap_or(false);
    if !valid {
        let value = fallback
            .filter(|value| value.is_finite() && *value > 0.0)
            .unwrap_or(1.0);
        map.insert("netQuantity".to_string(), serde_json::Value::from(value));
    }
}

fn legacy_net_unit(info: &LegacyShoppingProduct) -> String {
    info.net_unit
        .clone()
        .filter(|unit| !unit.trim().is_empty())
        .unwrap_or_else(|| info.unit.clone())
}

fn migrate_shopping_payload(payload: &str) -> Result<ShoppingState> {
    let mut value: serde_json::Value =
        serde_json::from_str(payload).context("lecture des données Shopping impossible")?;
    let mut legacy: BTreeMap<i64, LegacyShoppingProduct> = BTreeMap::new();

    if let Some(products) = value
        .get_mut("products")
        .and_then(serde_json::Value::as_array_mut)
    {
        for product in products.iter_mut() {
            let Some(map) = product.as_object_mut() else {
                continue;
            };
            let id = map
                .get("id")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(0);
            if id > 0 && map.contains_key("unit") {
                legacy.insert(
                    id,
                    LegacyShoppingProduct {
                        unit: value_string(map, "unit"),
                        unit_plural: value_string(map, "unitPlural"),
                        net_quantity: map.get("netQuantity").and_then(serde_json::Value::as_f64),
                        net_unit: map
                            .get("netUnit")
                            .and_then(serde_json::Value::as_str)
                            .map(str::to_string),
                    },
                );
            }
            if !map.contains_key("description") {
                map.insert(
                    "description".to_string(),
                    serde_json::Value::String(String::new()),
                );
            }
            map.remove("unit");
            map.remove("unitPlural");
            map.remove("netQuantity");
            map.remove("netUnit");
        }
    }

    if let Some(lots) = value
        .get_mut("lots")
        .and_then(serde_json::Value::as_array_mut)
    {
        for lot in lots.iter_mut() {
            let Some(map) = lot.as_object_mut() else {
                continue;
            };
            let product_id = map
                .get("productId")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(0);
            let info = legacy.get(&product_id);
            if !map.contains_key("brand") {
                map.insert(
                    "brand".to_string(),
                    serde_json::Value::String(String::new()),
                );
            }
            let unit = info.map(|entry| entry.unit.clone()).unwrap_or_default();
            set_json_string(map, "unit", unit.clone());
            let plural = info
                .map(|entry| entry.unit_plural.clone())
                .filter(|value| !value.trim().is_empty())
                .unwrap_or_else(|| unit.clone());
            set_json_string(map, "unitPlural", plural);
            set_json_net_quantity(map, info.and_then(|entry| entry.net_quantity));
            let net_unit = info.map(legacy_net_unit).unwrap_or_default();
            set_json_string(map, "netUnit", net_unit);
        }
    }

    if let Some(recipes) = value
        .get_mut("recipes")
        .and_then(serde_json::Value::as_array_mut)
    {
        for recipe in recipes.iter_mut() {
            let Some(ingredients) = recipe
                .get_mut("ingredients")
                .and_then(serde_json::Value::as_array_mut)
            else {
                continue;
            };
            for ingredient in ingredients.iter_mut() {
                let Some(map) = ingredient.as_object_mut() else {
                    continue;
                };
                let product_id = map
                    .get("productId")
                    .and_then(serde_json::Value::as_i64)
                    .unwrap_or(0);
                let info = legacy.get(&product_id);
                let unit = info.map(|entry| entry.unit.clone()).unwrap_or_default();
                set_json_string(map, "unit", unit.clone());
                let Some(info) = info else {
                    continue;
                };
                let net_quantity = info
                    .net_quantity
                    .filter(|value| value.is_finite() && *value > 0.0);
                let net_unit = legacy_net_unit(info);
                if let Some(net_quantity) = net_quantity {
                    if !net_unit.trim().is_empty() {
                        let quantity = map
                            .get("quantity")
                            .and_then(serde_json::Value::as_f64)
                            .unwrap_or(0.0);
                        map.insert(
                            "quantity".to_string(),
                            serde_json::Value::from(quantity * net_quantity),
                        );
                        map.insert("unit".to_string(), serde_json::Value::String(net_unit));
                    }
                }
            }
        }
    }

    if let Some(orders) = value
        .get_mut("orders")
        .and_then(serde_json::Value::as_array_mut)
    {
        for order in orders.iter_mut() {
            let Some(lines) = order
                .get_mut("lines")
                .and_then(serde_json::Value::as_array_mut)
            else {
                continue;
            };
            for line in lines.iter_mut() {
                let Some(map) = line.as_object_mut() else {
                    continue;
                };
                let product_id = map
                    .get("productId")
                    .and_then(serde_json::Value::as_i64)
                    .unwrap_or(0);
                let info = legacy.get(&product_id);
                if !map.contains_key("brand") {
                    map.insert(
                        "brand".to_string(),
                        serde_json::Value::String(String::new()),
                    );
                }
                let unit = info.map(|entry| entry.unit.clone()).unwrap_or_default();
                set_json_string(map, "unit", unit.clone());
                let plural = info
                    .map(|entry| entry.unit_plural.clone())
                    .filter(|value| !value.trim().is_empty())
                    .unwrap_or_else(|| unit.clone());
                set_json_string(map, "unitPlural", plural);
                set_json_net_quantity(map, info.and_then(|entry| entry.net_quantity));
                let net_unit = info.map(legacy_net_unit).unwrap_or_default();
                set_json_string(map, "netUnit", net_unit);
            }
        }
    }

    if let Some(overrides) = value
        .get_mut("planOverrides")
        .and_then(serde_json::Value::as_array_mut)
    {
        for plan_override in overrides.iter_mut() {
            let Some(map) = plan_override.as_object_mut() else {
                continue;
            };
            let product_id = map
                .get("productId")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(0);
            let Some(info) = legacy.get(&product_id) else {
                continue;
            };
            let Some(net_quantity) = info
                .net_quantity
                .filter(|value| value.is_finite() && *value > 0.0)
            else {
                continue;
            };
            if legacy_net_unit(info).trim().is_empty() {
                continue;
            }
            if let Some(quantity) = map.get("quantity").and_then(serde_json::Value::as_f64) {
                map.insert(
                    "quantity".to_string(),
                    serde_json::Value::from(quantity * net_quantity),
                );
            }
        }
    }

    serde_json::from_value(value).context("lecture des données Shopping impossible")
}

fn query_shopping(conn: &Connection) -> Result<ShoppingState> {
    let payload: Option<String> = conn
        .query_row(
            "SELECT payload FROM shopping_state WHERE id = 1",
            [],
            |row| row.get(0),
        )
        .optional()?;
    match payload {
        Some(payload) => migrate_shopping_payload(&payload),
        None => Ok(ShoppingState::default()),
    }
}

fn validate_shopping(shopping: &ShoppingState) -> Result<()> {
    let mut category_ids = HashSet::new();
    let mut category_names = HashSet::new();
    for category in &shopping.category_configs {
        if category.id.trim().is_empty()
            || category.id != category.id.trim()
            || !category_ids.insert(category.id.clone())
        {
            bail!("Un identifiant de catégorie de produit est invalide ou en double.");
        }
        let name = category.name.trim();
        if name.is_empty() {
            bail!("Le nom d’une catégorie de produit est obligatoire.");
        }
        if !category_names.insert(name.to_lowercase()) {
            bail!("Deux catégories de produit portent le même nom.");
        }
    }
    if category_ids.is_empty() {
        bail!("Il faut au moins une catégorie de produit.");
    }

    let mut product_ids = HashSet::new();
    let mut product_names = HashSet::new();
    for product in &shopping.products {
        if product.id <= 0 || !product_ids.insert(product.id) {
            bail!("Un identifiant de produit est invalide ou en double.");
        }
        let name = product.name.trim();
        if name.is_empty() {
            bail!("Le nom d’un produit est obligatoire.");
        }
        if !product_names.insert(name.to_lowercase()) {
            bail!("Deux produits portent le même nom.");
        }
        if !category_ids.contains(&product.category) {
            bail!("Catégorie de produit inconnue.");
        }
    }

    let product_by_id: BTreeMap<i64, &ShoppingProduct> = shopping
        .products
        .iter()
        .map(|product| (product.id, product))
        .collect();
    let mut lot_ids = HashSet::new();
    let mut lot_units: BTreeMap<i64, String> = BTreeMap::new();
    for lot in &shopping.lots {
        if lot.id <= 0 || !lot_ids.insert(lot.id) {
            bail!("Un identifiant de lot est invalide ou en double.");
        }
        if !product_by_id.contains_key(&lot.product_id) {
            bail!("Un lot référence un produit inconnu.");
        }
        if lot.store.trim().is_empty() {
            bail!("L’enseigne d’un lot est obligatoire.");
        }
        if lot.unit.trim().is_empty() || lot.unit_plural.trim().is_empty() {
            bail!("Le conditionnement d’un lot est obligatoire.");
        }
        if !lot.net_quantity.is_finite() || lot.net_quantity <= 0.0 {
            bail!("La contenance d’un conditionnement doit être positive.");
        }
        if lot.net_unit.trim().is_empty() {
            bail!("L’unité de contenance d’un lot est obligatoire.");
        }
        let net_unit = lot.net_unit.trim().to_lowercase();
        if let Some(existing) = lot_units.get(&lot.product_id) {
            if *existing != net_unit {
                bail!("Les lots d’un même produit doivent partager la même unité de base.");
            }
        } else {
            lot_units.insert(lot.product_id, net_unit);
        }
        validate_finite_non_negative(lot.quantity, "La quantité d’un lot")?;
        validate_finite_non_negative(lot.unit_price, "Le prix unitaire d’un lot")?;
        validate_date(&lot.purchase_date)?;
        if let Some(expiry) = &lot.expiry_date {
            validate_date(expiry)?;
        }
    }
    let lot_by_id: BTreeMap<i64, &ShoppingLot> =
        shopping.lots.iter().map(|lot| (lot.id, lot)).collect();

    let mut recipe_ids = HashSet::new();
    let mut recipe_names = HashSet::new();
    let mut recipe_units: BTreeMap<i64, String> = BTreeMap::new();
    for recipe in &shopping.recipes {
        if recipe.id <= 0 || !recipe_ids.insert(recipe.id) {
            bail!("Un identifiant de recette est invalide ou en double.");
        }
        let name = recipe.name.trim();
        if name.is_empty() {
            bail!("Le nom d’une recette est obligatoire.");
        }
        if !recipe_names.insert(name.to_lowercase()) {
            bail!("Deux recettes portent le même nom.");
        }
        if !matches!(recipe.kind.as_str(), "plat" | "dessert") {
            bail!("Type de recette inconnu.");
        }
        if !recipe.servings.is_finite() || recipe.servings < 1.0 {
            bail!("Une recette doit prévoir au moins une portion.");
        }
        if recipe.ingredients.is_empty() {
            bail!("Une recette doit contenir au moins un ingrédient.");
        }
        let mut ingredient_products = HashSet::new();
        for ingredient in &recipe.ingredients {
            let Some(product) = product_by_id.get(&ingredient.product_id) else {
                bail!("Un ingrédient de recette référence un produit inconnu.");
            };
            if !shopping.category_used_in_recipes(&product.category) {
                bail!("Les ingrédients d’une recette doivent appartenir à une catégorie autorisée dans les recettes.");
            }
            if !ingredient_products.insert(ingredient.product_id) {
                bail!("Un ingrédient est présent deux fois dans une recette.");
            }
            if !ingredient.quantity.is_finite() || ingredient.quantity <= 0.0 {
                bail!("La quantité d’un ingrédient doit être positive.");
            }
            let unit = ingredient.unit.trim().to_lowercase();
            if unit.is_empty() {
                bail!("L’unité d’un ingrédient est obligatoire.");
            }
            if let Some(existing) = recipe_units.get(&ingredient.product_id) {
                if *existing != unit {
                    bail!("Un même ingrédient doit utiliser une seule unité.");
                }
            } else {
                recipe_units.insert(ingredient.product_id, unit);
            }
        }
    }
    for (product_id, unit) in &recipe_units {
        if let Some(lot_unit) = lot_units.get(product_id) {
            if lot_unit != unit {
                bail!(
                    "L’unité d’un ingrédient doit correspondre à l’unité de base des lots du produit."
                );
            }
        }
    }
    let recipe_servings: BTreeMap<i64, f64> = shopping
        .recipes
        .iter()
        .map(|recipe| (recipe.id, recipe.servings))
        .collect();
    let recipe_by_id: BTreeMap<i64, &Recipe> = shopping
        .recipes
        .iter()
        .map(|recipe| (recipe.id, recipe))
        .collect();

    let mut menu_keys = HashSet::new();
    for slot in &shopping.menu_slots {
        let week_start = NaiveDate::parse_from_str(&slot.week_start, "%Y-%m-%d")
            .map_err(|_| anyhow::anyhow!("Date de semaine invalide : {}", slot.week_start))?;
        if week_start.weekday() != Weekday::Mon {
            bail!("Une semaine de menus doit commencer un lundi.");
        }
        if !(0..=6).contains(&slot.day_index) {
            bail!("Jour de menu invalide.");
        }
        if !matches!(slot.meal.as_str(), "breakfast" | "lunch" | "dinner") {
            bail!("Repas de menu inconnu.");
        }
        if !recipe_ids.contains(&slot.recipe_id) {
            bail!("Un menu référence une recette inconnue.");
        }
        if let Some(recipe) = recipe_by_id.get(&slot.recipe_id) {
            for ingredient in &recipe.ingredients {
                let Some(product) = product_by_id.get(&ingredient.product_id) else {
                    continue;
                };
                if !shopping.category_used_in_menus(&product.category) {
                    bail!("Un menu utilise une recette avec un produit d’une catégorie non autorisée dans les menus.");
                }
            }
        }
        if !matches!(slot.status.as_str(), "planned" | "done" | "skipped") {
            bail!("Statut de menu inconnu.");
        }
        match slot.status.as_str() {
            "done" => {
                let Some(consumed_at) = &slot.consumed_at else {
                    bail!("Un repas validé doit porter une date de consommation.");
                };
                validate_date(consumed_at)?;
                let Some(portions) = slot.portions else {
                    bail!("Un repas validé doit préciser ses portions.");
                };
                if !portions.is_finite() || portions <= 0.0 {
                    bail!("Le nombre de portions d’un repas validé doit être positif.");
                }
                if let Some(servings) = recipe_servings.get(&slot.recipe_id) {
                    if portions > servings + 1e-9 {
                        bail!("Un repas ne peut pas dépasser les portions de sa recette.");
                    }
                }
            }
            _ => {
                if slot.consumed_at.is_some() || slot.portions.is_some() {
                    bail!("Un repas non validé ne doit pas porter de consommation.");
                }
            }
        }
        if !menu_keys.insert((slot.week_start.clone(), slot.day_index, slot.meal.clone())) {
            bail!("Un menu contient deux plats sur le même créneau.");
        }
    }

    validate_stock_events(shopping, &product_by_id, &lot_by_id)?;

    validate_finite_non_negative(shopping.monthly_budget, "Le budget courses")?;
    let mut override_keys = HashSet::new();
    for plan_override in &shopping.plan_overrides {
        validate_month(&plan_override.month)?;
        if !product_by_id.contains_key(&plan_override.product_id) {
            bail!("Une adaptation du plan référence un produit inconnu.");
        }
        if let Some(quantity) = plan_override.quantity {
            validate_finite_non_negative(quantity, "La quantité du plan")?;
        }
        if let Some(store) = &plan_override.store {
            if store.trim().is_empty() {
                bail!("L’enseigne d’une adaptation du plan est obligatoire.");
            }
        }
        if !override_keys.insert((plan_override.month.clone(), plan_override.product_id)) {
            bail!("Un produit est adapté deux fois pour le même mois.");
        }
    }

    let mut order_override_keys = HashSet::new();
    for order_override in &shopping.order_overrides {
        validate_date(&order_override.start_date)?;
        if !product_by_id.contains_key(&order_override.product_id) {
            bail!("Une adaptation du bon de commande référence un produit inconnu.");
        }
        if let Some(quantity) = order_override.quantity {
            validate_finite_non_negative(quantity, "La quantité du bon de commande")?;
        }
        if let Some(unit_price) = order_override.unit_price {
            validate_finite_non_negative(unit_price, "Le prix unitaire du bon de commande")?;
        }
        if let Some(store) = &order_override.store {
            if store.trim().is_empty() {
                bail!("L’enseigne d’une adaptation du bon de commande est obligatoire.");
            }
        }
        if !order_override_keys
            .insert((order_override.start_date.clone(), order_override.product_id))
        {
            bail!("Un produit est adapté deux fois pour le même bon de commande.");
        }
    }
    let mut order_discount_keys = HashSet::new();
    for discount in &shopping.order_discounts {
        validate_date(&discount.start_date)?;
        if discount.store.trim().is_empty() {
            bail!("L’enseigne d’une remise de bon de commande est obligatoire.");
        }
        validate_finite_non_negative(
            discount.amount,
            "Le montant d’une remise de bon de commande",
        )?;
        if !order_discount_keys.insert((
            discount.start_date.clone(),
            discount.store.trim().to_string(),
        )) {
            bail!("Une enseigne porte deux remises pour le même bon de commande.");
        }
    }
    let mut order_ids = HashSet::new();
    for order in &shopping.orders {
        if order.id <= 0 || !order_ids.insert(order.id) {
            bail!("Un identifiant de bon de commande est invalide ou en double.");
        }
        validate_date(&order.start_date)?;
        validate_date(&order.created_at)?;
        if let Some(validated_at) = &order.validated_at {
            validate_date(validated_at)?;
        }
        let mut line_product_ids = HashSet::new();
        for line in &order.lines {
            if !product_by_id.contains_key(&line.product_id) {
                bail!("Un bon de commande référence un produit inconnu.");
            }
            if line.unit.trim().is_empty() || line.unit_plural.trim().is_empty() {
                bail!("Le conditionnement d’une ligne de bon de commande est obligatoire.");
            }
            if !line.net_quantity.is_finite() || line.net_quantity <= 0.0 {
                bail!("La contenance d’une ligne de bon de commande doit être positive.");
            }
            if line.net_unit.trim().is_empty() {
                bail!("L’unité de contenance d’une ligne de bon de commande est obligatoire.");
            }
            if let Some(expected) = lot_units
                .get(&line.product_id)
                .or_else(|| recipe_units.get(&line.product_id))
            {
                if expected != &line.net_unit.trim().to_lowercase() {
                    bail!(
                        "L’unité de contenance d’une ligne de bon de commande doit correspondre au produit."
                    );
                }
            }
            if !line_product_ids.insert(line.product_id) {
                bail!("Un produit figure deux fois dans le même bon de commande.");
            }
            if !line.quantity.is_finite() || line.quantity <= 0.0 {
                bail!("La quantité d’une ligne de bon de commande doit être positive.");
            }
            if let Some(unit_price) = line.unit_price {
                validate_finite_non_negative(
                    unit_price,
                    "Le prix unitaire d’une ligne de bon de commande",
                )?;
            }
            if let Some(store) = &line.store {
                if store.trim().is_empty() {
                    bail!("L’enseigne d’une ligne de bon de commande est obligatoire.");
                }
            }
        }
        let mut discount_stores = HashSet::new();
        for discount in &order.discounts {
            if discount.store.trim().is_empty() {
                bail!("L’enseigne d’une remise de bon de commande est obligatoire.");
            }
            validate_finite_non_negative(
                discount.amount,
                "Le montant d’une remise de bon de commande",
            )?;
            if !discount_stores.insert(discount.store.trim().to_string()) {
                bail!("Une enseigne porte deux remises dans le même bon de commande.");
            }
        }
    }
    Ok(())
}

fn validate_stock_events(
    shopping: &ShoppingState,
    product_by_id: &BTreeMap<i64, &ShoppingProduct>,
    lot_by_id: &BTreeMap<i64, &ShoppingLot>,
) -> Result<()> {
    let mut event_ids = HashSet::new();
    for event in &shopping.stock_events {
        if event.id <= 0 || !event_ids.insert(event.id) {
            bail!("Un identifiant d’événement de stock est invalide ou en double.");
        }
        if !matches!(
            event.kind.as_str(),
            "purchase" | "menu" | "consumption" | "waste" | "inventory" | "zero" | "reversal"
        ) {
            bail!("Type d’événement de stock inconnu.");
        }
        validate_date(&event.date)?;
        if event.label.trim().is_empty() {
            bail!("Le libellé d’un événement de stock est obligatoire.");
        }
        if !product_by_id.contains_key(&event.product_id) {
            bail!("Un événement de stock référence un produit inconnu.");
        }
        if event.items.is_empty() {
            bail!("Un événement de stock doit contenir au moins une ligne.");
        }
        if let Some(order_id) = event.order_id {
            if order_id <= 0 {
                bail!("Un bon de commande référencé par un événement est invalide.");
            }
        }
        for item in &event.items {
            let Some(lot) = lot_by_id.get(&item.lot_id) else {
                bail!("Un événement de stock référence un lot inconnu.");
            };
            if lot.product_id != event.product_id {
                bail!("Un événement de stock mélange plusieurs produits.");
            }
            if !item.delta.is_finite() || item.delta.abs() <= 1e-12 {
                bail!("La variation d’un événement de stock doit être non nulle.");
            }
        }
        if event.kind == "menu" {
            let Some(menu) = &event.menu else {
                bail!("Un événement de menu doit référencer un créneau.");
            };
            validate_menu_reference(menu)?;
        } else if event.menu.is_some() {
            bail!("Seul un événement de menu peut référencer un créneau.");
        }
    }

    let event_by_id: BTreeMap<i64, &StockEvent> = shopping
        .stock_events
        .iter()
        .map(|event| (event.id, event))
        .collect();
    let mut reversed_ids = HashSet::new();
    for event in &shopping.stock_events {
        if event.kind == "reversal" {
            if event.reversed {
                bail!("Une annulation ne peut pas être annulée.");
            }
            let Some(target_id) = event.reverses_event_id else {
                bail!("Une annulation doit référencer l’événement annulé.");
            };
            let Some(target) = event_by_id.get(&target_id) else {
                bail!("Une annulation référence un événement inconnu.");
            };
            if target.kind == "reversal" {
                bail!("Une annulation ne peut pas annuler une annulation.");
            }
            if target.product_id != event.product_id {
                bail!("Une annulation doit porter sur le même produit.");
            }
            if !target.reversed {
                bail!("L’événement annulé doit être marqué comme annulé.");
            }
            if !reversed_ids.insert(target_id) {
                bail!("Un événement de stock est annulé deux fois.");
            }
            if event.items.len() != target.items.len() {
                bail!("Une annulation doit reprendre exactement les lignes de l’événement annulé.");
            }
            for item in &event.items {
                let Some(original) = target.items.iter().find(|line| line.lot_id == item.lot_id)
                else {
                    bail!("Une annulation référence un lot absent de l’événement annulé.");
                };
                if (original.delta + item.delta).abs() > 1e-9 {
                    bail!("Une annulation doit inverser exactement les variations annulées.");
                }
            }
        }
    }
    for event in &shopping.stock_events {
        if event.kind == "reversal" {
            continue;
        }
        if event.reverses_event_id.is_some() {
            bail!("Seule une annulation peut référencer un événement annulé.");
        }
        if event.reversed != reversed_ids.contains(&event.id) {
            bail!("L’état d’annulation d’un événement de stock est incohérent.");
        }
    }

    let mut deltas_by_lot: BTreeMap<i64, f64> = BTreeMap::new();
    for event in &shopping.stock_events {
        for item in &event.items {
            *deltas_by_lot.entry(item.lot_id).or_insert(0.0) += item.delta;
        }
    }
    for lot in &shopping.lots {
        let total = deltas_by_lot.get(&lot.id).copied().unwrap_or(0.0);
        if (total - lot.quantity).abs() > 1e-6 {
            bail!(
                "Le stock du lot {} ne correspond pas à l’historique de ses événements.",
                lot.id
            );
        }
    }
    Ok(())
}

fn validate_menu_reference(menu: &MenuSlotRef) -> Result<()> {
    let week_start = NaiveDate::parse_from_str(&menu.week_start, "%Y-%m-%d")
        .map_err(|_| anyhow::anyhow!("Date de semaine invalide : {}", menu.week_start))?;
    if week_start.weekday() != Weekday::Mon {
        bail!("Un événement de menu doit référencer une semaine commençant un lundi.");
    }
    if !(0..=6).contains(&menu.day_index) {
        bail!("Jour de menu invalide.");
    }
    if !matches!(menu.meal.as_str(), "breakfast" | "lunch" | "dinner") {
        bail!("Repas de menu inconnu.");
    }
    Ok(())
}

fn write_shopping(conn: &Connection, shopping: &ShoppingState) -> Result<()> {
    let payload =
        serde_json::to_string(shopping).context("écriture des données Shopping impossible")?;
    conn.execute(
        "INSERT INTO shopping_state(id, payload) VALUES (1, ?1)
         ON CONFLICT(id) DO UPDATE SET payload = excluded.payload",
        params![payload],
    )
    .context("enregistrement des données Shopping impossible")?;
    Ok(())
}

pub fn save_shopping(conn: &mut Connection, shopping: ShoppingState) -> Result<()> {
    validate_shopping(&shopping)?;
    crate::nutrition::validate_product_links(conn, &shopping)?;
    let tx = conn.transaction()?;
    write_shopping(&tx, &shopping)?;
    tx.commit()?;
    Ok(())
}

/// Enregistre la validation d'un bon de commande et les opérations financières
/// qu'elle génère dans une seule transaction SQLite.
pub fn save_shopping_order(
    conn: &mut Connection,
    order_id: i64,
    shopping: ShoppingState,
    transactions: Vec<TransactionInput>,
) -> Result<()> {
    validate_shopping(&shopping)?;
    crate::nutrition::validate_product_links(conn, &shopping)?;

    let previous = query_shopping(conn)?;
    let previous_order = previous
        .orders
        .iter()
        .find(|order| order.id == order_id)
        .ok_or_else(|| anyhow::anyhow!("Le bon de commande est introuvable."))?;
    if previous_order.validated_at.is_some() {
        bail!("Ce bon de commande est déjà validé.");
    }
    let current_order = shopping
        .orders
        .iter()
        .find(|order| order.id == order_id)
        .ok_or_else(|| anyhow::anyhow!("Le bon de commande est introuvable."))?;
    if current_order.validated_at.is_none() {
        bail!("Le bon de commande n’est pas validé.");
    }

    let tx = conn.transaction()?;
    for input in transactions {
        if input.id.is_some() {
            bail!("Une opération issue d’un bon de commande ne peut pas être modifiée.");
        }
        validate_transaction(&tx, &input)?;
        let mut transaction = transaction_from_input(0, &input);
        if transaction.kind == "expense" {
            transaction.credit_principal =
                compute_credit_principal(&tx, transaction.credit_id, transaction.amount)?;
        }
        transaction.id = insert_transaction(&tx, &transaction)?;
        apply_side_effects(&tx, &transaction, 1.0)?;
    }
    write_shopping(&tx, &shopping)?;
    reconcile_recurrence_occurrences(&tx)?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

fn current_week_start() -> String {
    let today = Local::now().date_naive();
    let offset = today.weekday().num_days_from_monday() as i64;
    (today - Duration::days(offset))
        .format("%Y-%m-%d")
        .to_string()
}

fn demo_product_unit(product_id: i64) -> (&'static str, &'static str) {
    match product_id {
        1 | 3 | 4 | 11 | 16 => ("paquet", "paquets"),
        2 => ("brique", "briques"),
        5 => ("bouteille", "bouteilles"),
        6 | 8 | 10 => ("boîte", "boîtes"),
        7 => ("plaquette", "plaquettes"),
        9 => ("pot", "pots"),
        12 => ("tube", "tubes"),
        13 | 18 => ("flacon", "flacons"),
        14 => ("savon", "savons"),
        15 => ("bidon", "bidons"),
        17 => ("rouleau", "rouleaux"),
        _ => ("unité", "unités"),
    }
}

fn demo_shopping_state() -> ShoppingState {
    let week_start = current_week_start();
    let products = vec![
        ShoppingProduct {
            id: 1,
            name: "Café en grains 500 g".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 2,
            name: "Lait demi-écrémé 1 L".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 3,
            name: "Pâtes complètes 500 g".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 4,
            name: "Riz basmati 1 kg".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 5,
            name: "Huile d’olive vierge 75 cl".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 6,
            name: "Tomates concassées 400 g".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 7,
            name: "Beurre doux 250 g".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 8,
            name: "Œufs plein air × 6".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 9,
            name: "Yaourts nature 125 g".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 10,
            name: "Thé vert 20 sachets".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 11,
            name: "Papier toilette 12 rouleaux".to_string(),
            category: "hygiene".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 12,
            name: "Dentifrice 75 ml".to_string(),
            category: "hygiene".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 13,
            name: "Shampoing 400 ml".to_string(),
            category: "hygiene".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 14,
            name: "Savon de Marseille 100 g".to_string(),
            category: "hygiene".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 15,
            name: "Lessive 30 lavages".to_string(),
            category: "home".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 16,
            name: "Éponges × 3".to_string(),
            category: "home".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 17,
            name: "Sacs-poubelle 20 L".to_string(),
            category: "home".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 18,
            name: "Gel douche 250 ml".to_string(),
            category: "hygiene".to_string(),
            ..ShoppingProduct::default()
        },
    ];
    let lots = vec![
        (
            1,
            1,
            "E.Leclerc",
            1.0,
            6.9,
            "2026-11-28",
            Some("2027-08-31"),
        ),
        (
            2,
            1,
            "Carrefour Market",
            0.0,
            6.7,
            "2026-10-12",
            Some("2027-07-15"),
        ),
        (
            3,
            2,
            "E.Leclerc",
            4.0,
            1.05,
            "2026-12-18",
            Some("2027-01-06"),
        ),
        (
            4,
            2,
            "Carrefour Market",
            2.0,
            1.12,
            "2026-12-15",
            Some("2027-01-08"),
        ),
        (5, 2, "Monoprix", 0.0, 1.3, "2026-11-20", Some("2027-01-02")),
        (
            6,
            3,
            "E.Leclerc",
            2.0,
            1.2,
            "2026-12-04",
            Some("2028-03-31"),
        ),
        (
            7,
            3,
            "Carrefour Market",
            0.0,
            1.15,
            "2026-11-05",
            Some("2028-02-28"),
        ),
        (
            8,
            4,
            "E.Leclerc",
            1.0,
            2.6,
            "2026-12-09",
            Some("2028-09-30"),
        ),
        (
            9,
            4,
            "Carrefour Market",
            0.0,
            2.85,
            "2026-11-10",
            Some("2028-08-31"),
        ),
        (
            10,
            5,
            "Monoprix",
            1.0,
            11.2,
            "2026-11-22",
            Some("2027-12-31"),
        ),
        (
            11,
            5,
            "Carrefour Market",
            0.0,
            9.6,
            "2026-10-20",
            Some("2027-11-30"),
        ),
        (
            12,
            6,
            "E.Leclerc",
            2.0,
            1.05,
            "2026-12-12",
            Some("2028-06-30"),
        ),
        (
            13,
            6,
            "Carrefour Market",
            1.0,
            1.15,
            "2026-11-30",
            Some("2028-05-31"),
        ),
        (
            14,
            7,
            "Carrefour Market",
            1.0,
            2.3,
            "2026-12-17",
            Some("2027-01-12"),
        ),
        (
            15,
            7,
            "E.Leclerc",
            0.0,
            2.45,
            "2026-11-25",
            Some("2027-01-20"),
        ),
        (
            16,
            8,
            "E.Leclerc",
            1.0,
            2.15,
            "2026-12-14",
            Some("2027-01-04"),
        ),
        (
            17,
            8,
            "Carrefour Market",
            0.0,
            2.35,
            "2026-12-03",
            Some("2027-01-02"),
        ),
        (
            18,
            9,
            "E.Leclerc",
            6.0,
            0.42,
            "2026-12-10",
            Some("2027-01-05"),
        ),
        (
            19,
            9,
            "Carrefour Market",
            2.0,
            0.45,
            "2026-12-08",
            Some("2027-01-07"),
        ),
        (
            20,
            10,
            "E.Leclerc",
            3.0,
            2.95,
            "2026-11-18",
            Some("2028-12-31"),
        ),
        (
            21,
            10,
            "Monoprix",
            2.0,
            2.8,
            "2026-10-22",
            Some("2028-11-30"),
        ),
        (22, 11, "E.Leclerc", 1.0, 6.1, "2026-12-02", None),
        (23, 11, "Carrefour Market", 2.0, 5.8, "2026-11-15", None),
        (
            24,
            12,
            "E.Leclerc",
            1.0,
            2.25,
            "2026-12-06",
            Some("2028-04-30"),
        ),
        (
            25,
            12,
            "Carrefour Market",
            0.0,
            2.4,
            "2026-11-01",
            Some("2028-03-31"),
        ),
        (
            26,
            13,
            "E.Leclerc",
            0.0,
            4.1,
            "2026-10-16",
            Some("2028-05-31"),
        ),
        (
            27,
            13,
            "Monoprix",
            0.0,
            3.9,
            "2026-09-28",
            Some("2028-04-30"),
        ),
        (
            28,
            14,
            "E.Leclerc",
            3.0,
            1.35,
            "2026-11-08",
            Some("2029-06-30"),
        ),
        (
            29,
            14,
            "Biocoop",
            2.0,
            1.8,
            "2026-10-25",
            Some("2029-05-31"),
        ),
        (30, 15, "Carrefour Market", 1.0, 14.2, "2026-11-27", None),
        (31, 15, "E.Leclerc", 0.0, 14.6, "2026-10-14", None),
        (32, 16, "E.Leclerc", 1.0, 1.2, "2026-12-01", None),
        (33, 16, "Carrefour Market", 0.0, 1.35, "2026-11-03", None),
        (34, 17, "E.Leclerc", 0.0, 3.6, "2026-10-18", None),
        (35, 17, "Carrefour Market", 0.0, 3.9, "2026-09-30", None),
        (
            36,
            18,
            "E.Leclerc",
            0.0,
            2.6,
            "2026-10-05",
            Some("2028-02-28"),
        ),
        (
            37,
            18,
            "Carrefour Market",
            0.0,
            2.9,
            "2026-09-22",
            Some("2028-01-31"),
        ),
    ]
    .into_iter()
    .map(
        |(id, product_id, store, quantity, unit_price, purchase_date, expiry_date)| {
            let (unit, unit_plural) = demo_product_unit(product_id);
            ShoppingLot {
                id,
                product_id,
                store: store.to_string(),
                brand: String::new(),
                unit: unit.to_string(),
                unit_plural: unit_plural.to_string(),
                quantity,
                net_quantity: 1.0,
                net_unit: unit.to_string(),
                unit_price,
                purchase_date: purchase_date.to_string(),
                expiry_date: expiry_date.map(str::to_string),
            }
        },
    )
    .collect();
    let recipes = vec![
        Recipe {
            id: 1,
            name: "Pâtes à la tomate".to_string(),
            kind: "plat".to_string(),
            servings: 2.0,
            description: "Un plat de semaine simple, avec des tomates concassées et un filet d’huile d’olive.".to_string(),
            ingredients: vec![
                RecipeIngredient { product_id: 3, quantity: 0.5, unit: demo_product_unit(3).0.to_string() },
                RecipeIngredient { product_id: 6, quantity: 1.0, unit: demo_product_unit(6).0.to_string() },
                RecipeIngredient { product_id: 5, quantity: 0.05, unit: demo_product_unit(5).0.to_string() },
            ],
        },
        Recipe {
            id: 2,
            name: "Riz aux tomates".to_string(),
            kind: "plat".to_string(),
            servings: 2.0,
            description: "Un riz crémeux cuit directement avec les tomates et un peu d’huile.".to_string(),
            ingredients: vec![
                RecipeIngredient { product_id: 4, quantity: 0.5, unit: demo_product_unit(4).0.to_string() },
                RecipeIngredient { product_id: 6, quantity: 0.75, unit: demo_product_unit(6).0.to_string() },
                RecipeIngredient { product_id: 5, quantity: 0.05, unit: demo_product_unit(5).0.to_string() },
            ],
        },
        Recipe {
            id: 3,
            name: "Œufs brouillés".to_string(),
            kind: "plat".to_string(),
            servings: 2.0,
            description: "Trois œufs et une noix de beurre, prêts en quelques minutes.".to_string(),
            ingredients: vec![
                RecipeIngredient { product_id: 8, quantity: 0.5, unit: demo_product_unit(8).0.to_string() },
                RecipeIngredient { product_id: 7, quantity: 0.3, unit: demo_product_unit(7).0.to_string() },
            ],
        },
        Recipe {
            id: 4,
            name: "Gratin de pâtes au lait".to_string(),
            kind: "plat".to_string(),
            servings: 2.0,
            description: "Des pâtes fondantes au lait, avec tomates et beurre pour un dîner réconfortant.".to_string(),
            ingredients: vec![
                RecipeIngredient { product_id: 3, quantity: 0.5, unit: demo_product_unit(3).0.to_string() },
                RecipeIngredient { product_id: 2, quantity: 1.0, unit: demo_product_unit(2).0.to_string() },
                RecipeIngredient { product_id: 7, quantity: 0.3, unit: demo_product_unit(7).0.to_string() },
                RecipeIngredient { product_id: 6, quantity: 0.5, unit: demo_product_unit(6).0.to_string() },
            ],
        },
        Recipe {
            id: 5,
            name: "Pâtes au beurre".to_string(),
            kind: "plat".to_string(),
            servings: 2.0,
            description: "Le classique du placard, sans viande et sans détour.".to_string(),
            ingredients: vec![
                RecipeIngredient { product_id: 3, quantity: 0.5, unit: demo_product_unit(3).0.to_string() },
                RecipeIngredient { product_id: 7, quantity: 0.4, unit: demo_product_unit(7).0.to_string() },
            ],
        },
        Recipe {
            id: 6,
            name: "Riz au lait".to_string(),
            kind: "dessert".to_string(),
            servings: 2.0,
            description: "Un dessert doux à base de riz, de lait et d’une noix de beurre.".to_string(),
            ingredients: vec![
                RecipeIngredient { product_id: 4, quantity: 0.25, unit: demo_product_unit(4).0.to_string() },
                RecipeIngredient { product_id: 2, quantity: 2.0, unit: demo_product_unit(2).0.to_string() },
                RecipeIngredient { product_id: 7, quantity: 0.2, unit: demo_product_unit(7).0.to_string() },
            ],
        },
    ];
    let mut menu_slots = Vec::new();
    for (day_index, lunch, dinner) in [
        (0_i64, Some(1_i64), Some(3_i64)),
        (1, Some(2), Some(4)),
        (2, Some(5), Some(3)),
        (3, Some(1), Some(6)),
        (4, None, None),
        (5, Some(4), Some(3)),
        (6, Some(1), Some(5)),
    ] {
        if let Some(recipe_id) = lunch {
            menu_slots.push(MenuSlot {
                week_start: week_start.clone(),
                day_index,
                meal: "lunch".to_string(),
                recipe_id,
                status: "planned".to_string(),
                consumed_at: None,
                portions: None,
            });
        }
        if let Some(recipe_id) = dinner {
            menu_slots.push(MenuSlot {
                week_start: week_start.clone(),
                day_index,
                meal: "dinner".to_string(),
                recipe_id,
                status: "planned".to_string(),
                consumed_at: None,
                portions: None,
            });
        }
    }
    let mut shopping = ShoppingState {
        products,
        lots,
        recipes,
        menu_slots,
        monthly_budget: 180.0,
        plan_overrides: Vec::new(),
        order_overrides: Vec::new(),
        order_discounts: Vec::new(),
        orders: Vec::new(),
        stock_events: Vec::new(),
        ..ShoppingState::default()
    };
    seed_initial_stock_events(&mut shopping);
    shopping
}

fn seed_initial_stock_events(shopping: &mut ShoppingState) -> usize {
    let referenced: HashSet<i64> = shopping
        .stock_events
        .iter()
        .flat_map(|event| event.items.iter().map(|item| item.lot_id))
        .collect();
    let mut next_event_id = shopping
        .stock_events
        .iter()
        .map(|event| event.id)
        .max()
        .unwrap_or(0);
    let mut created = 0;
    for lot in &shopping.lots {
        if lot.quantity <= 1e-9 || referenced.contains(&lot.id) {
            continue;
        }
        next_event_id += 1;
        shopping.stock_events.push(StockEvent {
            id: next_event_id,
            date: lot.purchase_date.clone(),
            kind: "purchase".to_string(),
            label: "Achat".to_string(),
            product_id: lot.product_id,
            items: vec![StockEventItem {
                lot_id: lot.id,
                delta: lot.quantity,
            }],
            menu: None,
            order_id: None,
            reversed: false,
            reverses_event_id: None,
        });
        created += 1;
    }
    created
}

fn shopping_state_exists(conn: &Connection) -> Result<bool> {
    Ok(conn
        .query_row("SELECT 1 FROM shopping_state WHERE id = 1", [], |_| Ok(()))
        .optional()?
        .is_some())
}

fn ensure_shopping_state(conn: &mut Connection) -> Result<()> {
    if !shopping_state_exists(conn)? {
        let mut state = if load_settings(conn)?.demo {
            demo_shopping_state()
        } else {
            ShoppingState::default()
        };
        crate::nutrition::apply_demo_nutrition(conn, &mut state)?;
        validate_shopping(&state)?;
        let tx = conn.transaction()?;
        write_shopping(&tx, &state)?;
        tx.commit()?;
    }
    migrate_shopping_stock_events(conn)?;
    Ok(())
}

fn migrate_shopping_stock_events(conn: &mut Connection) -> Result<()> {
    let mut shopping = query_shopping(conn)?;
    if seed_initial_stock_events(&mut shopping) == 0 {
        return Ok(());
    }
    validate_shopping(&shopping)?;
    let tx = conn.transaction()?;
    write_shopping(&tx, &shopping)?;
    tx.commit()?;
    Ok(())
}

pub fn load_state(
    conn: &Connection,
    database_path: &Path,
    backup_directory: &Path,
) -> Result<AppState> {
    let now = Local::now();
    let shopping = query_shopping(conn)?;
    let nutrition = crate::nutrition::query_referenced_entries(conn, &shopping.products)?;
    Ok(AppState {
        categories: query_categories(conn)?,
        accounts: query_accounts(conn)?,
        transactions: query_transactions(conn)?,
        recurrences: query_recurrences(conn)?,
        budgets: query_budgets(conn)?,
        month_plans: query_month_plans(conn)?,
        month_goals: query_month_goals(conn)?,
        credits: query_credits(conn)?,
        envelopes: query_envelopes(conn)?,
        snapshots: query_snapshots(conn)?,
        shopping,
        nutrition,
        settings: load_settings(conn)?,
        database_path: database_path.to_string_lossy().to_string(),
        backup_directory: backup_directory.to_string_lossy().to_string(),
        today: now.format("%Y-%m-%d").to_string(),
        current_month: now.format("%Y-%m").to_string(),
    })
}

pub fn compute_net_worth(conn: &Connection) -> Result<f64> {
    let goods: f64 = conn.query_row(
        "SELECT COALESCE(SUM(balance), 0)
         FROM accounts
         WHERE kind IN ('vehicle', 'property', 'other_asset')",
        [],
        |row| row.get(0),
    )?;
    let supports: f64 = conn.query_row(
        "SELECT COALESCE(SUM(s.value), 0)
         FROM supports s
         JOIN envelopes e ON e.id = s.envelope_id
         WHERE e.kind <> 'provision'",
        [],
        |row| row.get(0),
    )?;
    let credits: f64 = conn.query_row(
        "SELECT COALESCE(SUM(remaining), 0) FROM credits",
        [],
        |row| row.get(0),
    )?;
    Ok(round2(goods + supports - credits))
}

pub fn refresh_current_snapshot(conn: &Connection) -> Result<()> {
    let month = Local::now().format("%Y-%m").to_string();
    let value = compute_net_worth(conn)?;
    conn.execute(
        "INSERT INTO net_worth_snapshots(month, value) VALUES (?1, ?2)
         ON CONFLICT(month) DO UPDATE SET value = excluded.value",
        params![month, value],
    )?;
    Ok(())
}

fn is_cash_kind(kind: &str) -> bool {
    CASH_KINDS.contains(&kind)
}

fn fetch_account(conn: &Connection, id: i64) -> Result<Account> {
    conn.query_row(
        "SELECT id, name, kind, provider, balance, initial_balance, note FROM accounts WHERE id = ?1",
        params![id],
        |row| {
            Ok(Account {
                id: row.get(0)?,
                name: row.get(1)?,
                kind: row.get(2)?,
                provider: row.get(3)?,
                balance: row.get(4)?,
                initial_balance: row.get(5)?,
                note: row.get(6)?,
            })
        },
    )
    .optional()?
    .with_context(|| format!("compte introuvable : {id}"))
}

fn fetch_category(conn: &Connection, id: i64) -> Result<Category> {
    conn.query_row(
        "SELECT id, name, kind, color, withholding FROM categories WHERE id = ?1",
        params![id],
        |row| {
            Ok(Category {
                id: row.get(0)?,
                name: row.get(1)?,
                kind: row.get(2)?,
                color: row.get(3)?,
                withholding: row.get::<_, i64>(4)? != 0,
            })
        },
    )
    .optional()?
    .with_context(|| format!("catégorie introuvable : {id}"))
}

fn fetch_credit(conn: &Connection, id: i64) -> Result<Credit> {
    conn.query_row(
        "SELECT id, name, lender, initial_amount, remaining, rate, monthly_payment, start_date, end_date, icon
         FROM credits WHERE id = ?1",
        params![id],
        |row| {
            Ok(Credit {
                id: row.get(0)?,
                name: row.get(1)?,
                lender: row.get(2)?,
                initial_amount: row.get(3)?,
                remaining: row.get(4)?,
                rate: row.get(5)?,
                monthly_payment: row.get(6)?,
                start_date: row.get(7)?,
                end_date: row.get(8)?,
                icon: row.get(9)?,
            })
        },
    )
    .optional()?
    .with_context(|| format!("crédit introuvable : {id}"))
}

fn validate_date(value: &str) -> Result<()> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d")
        .map_err(|_| anyhow::anyhow!("Date invalide : {value}"))?;
    Ok(())
}

fn validate_month(value: &str) -> Result<()> {
    let candidate = format!("{value}-01");
    NaiveDate::parse_from_str(&candidate, "%Y-%m-%d")
        .map_err(|_| anyhow::anyhow!("Mois invalide : {value}"))?;
    if value.len() != 7 || value.as_bytes().get(4) != Some(&b'-') {
        bail!("Mois invalide : {value}");
    }
    Ok(())
}

fn advance_recurrence_date(date: &str, frequency: &str) -> Result<String> {
    let parsed = NaiveDate::parse_from_str(date, "%Y-%m-%d")
        .map_err(|_| anyhow::anyhow!("Date de récurrence invalide : {date}"))?;
    let next = match frequency {
        "weekly" => parsed.checked_add_signed(Duration::days(7)),
        "monthly" => parsed.checked_add_months(Months::new(1)),
        "quarterly" => parsed.checked_add_months(Months::new(3)),
        "yearly" => parsed.checked_add_months(Months::new(12)),
        _ => bail!("Fréquence de récurrence inconnue."),
    }
    .ok_or_else(|| anyhow::anyhow!("La prochaine échéance sort des dates représentables."))?;
    Ok(next.format("%Y-%m-%d").to_string())
}

fn recurring_transaction_key(transaction: &Transaction) -> String {
    serde_json::to_string(&(
        transaction.kind.as_str(),
        transaction.label.as_str(),
        round2(transaction.amount),
        transaction.category_id,
        transaction.account_id,
        transaction.to_account_id,
        transaction.to_envelope_id,
        transaction.credit_id,
    ))
    .unwrap_or_default()
}

fn validate_finite_non_negative(value: f64, field: &str) -> Result<()> {
    if !value.is_finite() || value < 0.0 {
        bail!("{field} doit être un nombre positif.");
    }
    Ok(())
}

fn validate_finite(value: f64, field: &str) -> Result<()> {
    if !value.is_finite() {
        bail!("{field} doit être un nombre valide.");
    }
    Ok(())
}

fn count_category_usage(conn: &Connection, id: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT
           (SELECT COUNT(*) FROM transactions WHERE category_id = ?1) +
           (SELECT COUNT(*) FROM recurrences WHERE category_id = ?1)",
        params![id],
        |row| row.get(0),
    )?)
}

fn count_account_usage(conn: &Connection, id: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT
           (SELECT COUNT(*) FROM transactions WHERE account_id = ?1 OR to_account_id = ?1) +
           (SELECT COUNT(*) FROM recurrences WHERE account_id = ?1 OR to_account_id = ?1)",
        params![id],
        |row| row.get(0),
    )?)
}

fn count_account_provisions(conn: &Connection, id: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT COUNT(*) FROM envelopes WHERE kind = 'provision' AND account_id = ?1",
        params![id],
        |row| row.get(0),
    )?)
}

fn count_credit_usage(conn: &Connection, id: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT
           (SELECT COUNT(*) FROM transactions WHERE credit_id = ?1) +
           (SELECT COUNT(*) FROM recurrences WHERE credit_id = ?1)",
        params![id],
        |row| row.get(0),
    )?)
}

fn count_envelope_usage(conn: &Connection, id: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT
           (SELECT COUNT(*) FROM transactions WHERE to_envelope_id = ?1) +
           (SELECT COUNT(*) FROM recurrences WHERE to_envelope_id = ?1)",
        params![id],
        |row| row.get(0),
    )?)
}

fn fetch_support(conn: &Connection, id: i64) -> Result<Support> {
    conn.query_row(
        "SELECT id, envelope_id, name, value, color, is_cash FROM supports WHERE id = ?1",
        params![id],
        |row| {
            Ok(Support {
                id: row.get(0)?,
                envelope_id: row.get(1)?,
                name: row.get(2)?,
                value: row.get(3)?,
                color: row.get(4)?,
                is_cash: row.get::<_, i64>(5)? != 0,
            })
        },
    )
    .optional()?
    .with_context(|| format!("support introuvable : {id}"))
}

fn ensure_cash_support(conn: &Connection, envelope_id: i64) -> Result<i64> {
    conn.query_row(
        "SELECT id FROM supports WHERE envelope_id = ?1 AND is_cash = 1 ORDER BY id LIMIT 1",
        params![envelope_id],
        |row| row.get(0),
    )
    .optional()?
    .map_or_else(
        || {
            conn.execute(
                "INSERT INTO supports(envelope_id, name, value, color, is_cash)
                 VALUES (?1, 'Liquidités', 0, '#c9d8cc', 1)",
                params![envelope_id],
            )?;
            Ok(conn.last_insert_rowid())
        },
        Ok,
    )
}

fn add_balance(conn: &Connection, account_id: i64, delta: f64) -> Result<()> {
    let changed = conn.execute(
        "UPDATE accounts SET balance = ROUND(balance + ?1, 2) WHERE id = ?2",
        params![round2(delta), account_id],
    )?;
    if changed == 0 {
        bail!("Compte introuvable : {account_id}");
    }
    Ok(())
}

fn apply_side_effects(conn: &Connection, transaction: &Transaction, direction: f64) -> Result<()> {
    let direction = if direction >= 0.0 { 1.0 } else { -1.0 };
    match transaction.kind.as_str() {
        "expense" => {
            add_balance(
                conn,
                transaction.account_id,
                -transaction.amount * direction,
            )?;
            if let (Some(credit_id), Some(principal)) =
                (transaction.credit_id, transaction.credit_principal)
            {
                conn.execute(
                    "UPDATE credits SET remaining = ROUND(remaining - ?1, 2) WHERE id = ?2",
                    params![round2(principal * direction), credit_id],
                )?;
            }
        }
        "income" => {
            add_balance(conn, transaction.account_id, transaction.amount * direction)?;
        }
        "transfer" => {
            add_balance(
                conn,
                transaction.account_id,
                -transaction.amount * direction,
            )?;
            if let Some(to_account_id) = transaction.to_account_id {
                add_balance(conn, to_account_id, transaction.amount * direction)?;
            } else if let Some(to_envelope_id) = transaction.to_envelope_id {
                let envelope: Option<(String, Option<i64>)> = conn
                    .query_row(
                        "SELECT kind, account_id FROM envelopes WHERE id = ?1",
                        params![to_envelope_id],
                        |row| Ok((row.get(0)?, row.get(1)?)),
                    )
                    .optional()?;
                let Some((kind, account_id)) = envelope else {
                    bail!("Enveloppe introuvable : {to_envelope_id}");
                };
                let changed = conn.execute(
                    "UPDATE envelopes
                     SET contributions = ROUND(contributions + ?1, 2)
                     WHERE id = ?2",
                    params![round2(transaction.amount * direction), to_envelope_id],
                )?;
                if changed == 0 {
                    bail!("Enveloppe introuvable : {to_envelope_id}");
                }
                let support_id = ensure_cash_support(conn, to_envelope_id)?;
                conn.execute(
                    "UPDATE supports SET value = ROUND(value + ?1, 2) WHERE id = ?2",
                    params![round2(transaction.amount * direction), support_id],
                )?;
                if kind == "provision" {
                    // Le compte hébergeur porte la provision : le virement y revient,
                    // même s'il part d'un autre compte.
                    let holder = account_id.ok_or_else(|| {
                        anyhow::anyhow!("La provision n’est rattachée à aucun compte.")
                    })?;
                    add_balance(conn, holder, transaction.amount * direction)?;
                }
            } else {
                bail!("Transfert sans destination.");
            }
        }
        _ => bail!("Type d’opération inconnu : {}", transaction.kind),
    }
    Ok(())
}

fn compute_credit_principal(
    conn: &Connection,
    credit_id: Option<i64>,
    amount: f64,
) -> Result<Option<f64>> {
    let Some(credit_id) = credit_id else {
        return Ok(None);
    };
    let credit = fetch_credit(conn, credit_id)?;
    let remaining = credit.remaining.max(0.0);
    let interest = remaining * credit.rate / 100.0 / 12.0;
    let principal = (amount - interest).clamp(0.0, remaining);
    Ok(Some(round2(principal)))
}

fn validate_transaction(conn: &Connection, input: &TransactionInput) -> Result<()> {
    if !input.amount.is_finite() || input.amount <= 0.0 {
        bail!("Le montant doit être strictement positif.");
    }
    if input.label.trim().is_empty() {
        bail!("Le libellé est obligatoire.");
    }
    validate_date(&input.date)?;
    if !["expense", "income", "transfer"].contains(&input.kind.as_str()) {
        bail!("Type d’opération inconnu.");
    }
    let account = fetch_account(conn, input.account_id)?;
    if !is_cash_kind(&account.kind) {
        bail!("Les opérations ne peuvent être saisies que sur un compte courant, un livret ou des espèces.");
    }

    match input.kind.as_str() {
        "expense" => {
            if input.to_account_id.is_some() || input.to_envelope_id.is_some() {
                bail!("Une dépense ne peut pas avoir de destination.");
            }
            let category_id = input
                .category_id
                .ok_or_else(|| anyhow::anyhow!("La catégorie est obligatoire."))?;
            let category = fetch_category(conn, category_id)?;
            if category.kind != "expense" {
                bail!("Cette catégorie n’est pas une catégorie de dépense.");
            }
            if let Some(credit_id) = input.credit_id {
                fetch_credit(conn, credit_id)?;
            }
        }
        "income" => {
            if input.to_account_id.is_some()
                || input.to_envelope_id.is_some()
                || input.credit_id.is_some()
            {
                bail!("Un revenu ne peut pas avoir de destination ni de crédit associé.");
            }
            let category_id = input
                .category_id
                .ok_or_else(|| anyhow::anyhow!("La catégorie est obligatoire."))?;
            let category = fetch_category(conn, category_id)?;
            if category.kind != "income" {
                bail!("Cette catégorie n’est pas une catégorie de revenu.");
            }
        }
        "transfer" => {
            if input.credit_id.is_some() {
                bail!("Un transfert ne peut pas être lié à un crédit.");
            }
            let destinations = usize::from(input.to_account_id.is_some())
                + usize::from(input.to_envelope_id.is_some());
            if destinations != 1 {
                bail!("Un transfert doit avoir une seule destination.");
            }
            if let Some(to_account_id) = input.to_account_id {
                if to_account_id == input.account_id {
                    bail!("Le compte de destination doit être différent du compte source.");
                }
                let destination = fetch_account(conn, to_account_id)?;
                if !is_cash_kind(&destination.kind) {
                    bail!("Le compte de destination doit être un compte courant, un livret ou des espèces.");
                }
            }
            if let Some(to_envelope_id) = input.to_envelope_id {
                conn.query_row(
                    "SELECT id FROM envelopes WHERE id = ?1",
                    params![to_envelope_id],
                    |row| row.get::<_, i64>(0),
                )
                .optional()?
                .ok_or_else(|| anyhow::anyhow!("Enveloppe d’investissement introuvable."))?;
            }
        }
        _ => {}
    }

    Ok(())
}

fn transaction_from_input(id: i64, input: &TransactionInput) -> Transaction {
    Transaction {
        id,
        date: input.date.clone(),
        label: input.label.trim().to_string(),
        amount: round2(input.amount),
        kind: input.kind.clone(),
        category_id: if input.kind == "transfer" {
            None
        } else {
            input.category_id
        },
        account_id: input.account_id,
        to_account_id: if input.kind == "transfer" {
            input.to_account_id
        } else {
            None
        },
        to_envelope_id: if input.kind == "transfer" {
            input.to_envelope_id
        } else {
            None
        },
        credit_id: if input.kind == "expense" {
            input.credit_id
        } else {
            None
        },
        credit_principal: None,
        note: input.note.trim().to_string(),
        recurring: input.recurring,
        recurrence_id: None,
        import_source: None,
        import_key: None,
    }
}

fn insert_transaction(conn: &Connection, transaction: &Transaction) -> Result<i64> {
    conn.execute(
        "INSERT INTO transactions(date, label, amount, kind, category_id, account_id, to_account_id, to_envelope_id, credit_id, credit_principal, note, recurring, recurrence_id, import_source, import_key)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
        params![
            transaction.date,
            transaction.label,
            transaction.amount,
            transaction.kind,
            transaction.category_id,
            transaction.account_id,
            transaction.to_account_id,
            transaction.to_envelope_id,
            transaction.credit_id,
            transaction.credit_principal,
            transaction.note,
            if transaction.recurring { 1 } else { 0 },
            transaction.recurrence_id,
            transaction.import_source,
            transaction.import_key,
        ],
    )?;
    Ok(conn.last_insert_rowid())
}

fn update_transaction(conn: &Connection, transaction: &Transaction) -> Result<()> {
    let changed = conn.execute(
        "UPDATE transactions
         SET date = ?1, label = ?2, amount = ?3, kind = ?4, category_id = ?5, account_id = ?6,
             to_account_id = ?7, to_envelope_id = ?8, credit_id = ?9, credit_principal = ?10,
             note = ?11, recurring = ?12
         WHERE id = ?13",
        params![
            transaction.date,
            transaction.label,
            transaction.amount,
            transaction.kind,
            transaction.category_id,
            transaction.account_id,
            transaction.to_account_id,
            transaction.to_envelope_id,
            transaction.credit_id,
            transaction.credit_principal,
            transaction.note,
            if transaction.recurring { 1 } else { 0 },
            transaction.id,
        ],
    )?;
    if changed == 0 {
        bail!("Opération introuvable : {}", transaction.id);
    }
    Ok(())
}

pub fn save_category(conn: &mut Connection, input: CategoryInput) -> Result<()> {
    let name = input.name.trim();
    if name.is_empty() {
        bail!("Le nom de la catégorie est obligatoire.");
    }
    if input.kind != "expense" && input.kind != "income" {
        bail!("Type de catégorie inconnu.");
    }
    let color = if input.color.trim().is_empty() {
        "#7d8b82"
    } else {
        input.color.trim()
    };
    let withholding = input.kind == "expense" && input.withholding;

    let tx = conn.transaction()?;
    let duplicate: Option<i64> = tx
        .query_row(
            "SELECT id FROM categories
             WHERE name = ?1 COLLATE NOCASE AND kind = ?2
               AND (?3 IS NULL OR id != ?3)",
            params![name, input.kind, input.id],
            |row| row.get(0),
        )
        .optional()?;
    if duplicate.is_some() {
        bail!("Une catégorie porte déjà ce nom.");
    }

    if let Some(id) = input.id {
        let existing = fetch_category(&tx, id)?;
        if existing.kind != input.kind && count_category_usage(&tx, id)? > 0 {
            bail!(
                "Cette catégorie est utilisée par des opérations ou des récurrences : son type ne peut plus changer."
            );
        }
        tx.execute(
            "UPDATE categories SET name = ?1, kind = ?2, color = ?3, withholding = ?4 WHERE id = ?5",
            params![name, input.kind, color, withholding, id],
        )?;
        if input.kind == "income" {
            tx.execute("DELETE FROM budgets WHERE category_id = ?1", params![id])?;
        }
    } else {
        tx.execute(
            "INSERT INTO categories(name, kind, color, withholding) VALUES (?1, ?2, ?3, ?4)",
            params![name, input.kind, color, withholding],
        )?;
    }
    tx.commit()?;
    Ok(())
}

pub fn delete_category(conn: &mut Connection, input: CategoryDeleteInput) -> Result<()> {
    let tx = conn.transaction()?;
    let category = fetch_category(&tx, input.id)?;
    let usage = count_category_usage(&tx, input.id)?;
    let target = if let Some(target_id) = input.reassign_to {
        if target_id == input.id {
            bail!("La catégorie de remplacement doit être différente de la catégorie supprimée.");
        }
        let target = fetch_category(&tx, target_id)?;
        if target.kind != category.kind {
            bail!("La catégorie de remplacement doit être du même type.");
        }
        Some(target)
    } else {
        if usage > 0 {
            bail!(
                "La catégorie « {} » est utilisée par des opérations ou des récurrences. Réaffectez-les avant de la supprimer.",
                category.name
            );
        }
        None
    };

    if let Some(target) = target {
        tx.execute(
            "UPDATE transactions SET category_id = ?1 WHERE category_id = ?2",
            params![target.id, input.id],
        )?;
        tx.execute(
            "UPDATE recurrences SET category_id = ?1 WHERE category_id = ?2",
            params![target.id, input.id],
        )?;
        let old_budgets: Vec<(String, f64)> = {
            let mut statement =
                tx.prepare("SELECT month, amount FROM budgets WHERE category_id = ?1")?;
            let rows = statement.query_map(params![input.id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, f64>(1)?))
            })?;
            rows.collect::<rusqlite::Result<Vec<_>>>()?
        };
        for (month, amount) in old_budgets {
            let existing: Option<f64> = tx
                .query_row(
                    "SELECT amount FROM budgets WHERE month = ?1 AND category_id = ?2",
                    params![month, target.id],
                    |row| row.get(0),
                )
                .optional()?;
            if existing.is_some() {
                tx.execute(
                    "UPDATE budgets SET amount = amount + ?1 WHERE month = ?2 AND category_id = ?3",
                    params![amount, month, target.id],
                )?;
            } else {
                tx.execute(
                    "UPDATE budgets SET category_id = ?1 WHERE month = ?2 AND category_id = ?3",
                    params![target.id, month, input.id],
                )?;
            }
        }
    }
    tx.execute(
        "DELETE FROM budgets WHERE category_id = ?1",
        params![input.id],
    )?;
    tx.execute("DELETE FROM categories WHERE id = ?1", params![input.id])?;
    tx.commit()?;
    Ok(())
}

pub fn save_account(conn: &mut Connection, input: AccountInput) -> Result<()> {
    let name = input.name.trim();
    if name.is_empty() {
        bail!("Le nom du compte est obligatoire.");
    }
    if !ACCOUNT_KINDS.contains(&input.kind.as_str()) {
        bail!("Type de compte inconnu.");
    }
    validate_finite(input.initial_balance, "Le solde initial")?;
    let initial_balance = round2(input.initial_balance);

    let tx = conn.transaction()?;
    if let Some(id) = input.id {
        let existing = fetch_account(&tx, id)?;
        if existing.kind != input.kind && count_account_usage(&tx, id)? > 0 {
            bail!(
                "Ce compte est utilisé par des opérations ou des récurrences : son type ne peut plus changer."
            );
        }
        if existing.kind != input.kind
            && !is_cash_kind(&input.kind)
            && count_account_provisions(&tx, id)? > 0
        {
            bail!(
                "Ce compte héberge des provisions : son type doit rester un compte courant, un livret ou des espèces."
            );
        }
        if existing.kind != input.kind
            && !is_cash_kind(&input.kind)
            && get_setting(&tx, "default_account_id")?.and_then(|value| value.parse::<i64>().ok())
                == Some(id)
        {
            delete_setting(&tx, "default_account_id")?;
        }
        let balance = round2(existing.balance + initial_balance - existing.initial_balance);
        tx.execute(
            "UPDATE accounts
             SET name = ?1, kind = ?2, provider = ?3, balance = ?4, initial_balance = ?5, note = ?6
             WHERE id = ?7",
            params![
                name,
                input.kind,
                input.provider.trim(),
                balance,
                initial_balance,
                input.note.trim(),
                id
            ],
        )?;
    } else {
        tx.execute(
            "INSERT INTO accounts(name, kind, provider, balance, initial_balance, note)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                name,
                input.kind,
                input.provider.trim(),
                initial_balance,
                initial_balance,
                input.note.trim()
            ],
        )?;
    }
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_account(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let account = fetch_account(&tx, id)?;
    if count_account_usage(&tx, id)? > 0 {
        bail!(
            "Le compte « {} » est utilisé par des opérations ou des récurrences. Supprimez-les ou déplacez-les d’abord.",
            account.name
        );
    }
    if count_account_provisions(&tx, id)? > 0 {
        bail!(
            "Le compte « {} » héberge des provisions. Déplacez-les vers un autre compte ou supprimez-les d’abord.",
            account.name
        );
    }
    if get_setting(&tx, "default_account_id")?.and_then(|value| value.parse::<i64>().ok())
        == Some(id)
    {
        delete_setting(&tx, "default_account_id")?;
    }
    tx.execute("DELETE FROM accounts WHERE id = ?1", params![id])?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn save_credit(conn: &mut Connection, input: CreditInput) -> Result<()> {
    let name = input.name.trim();
    if name.is_empty() {
        bail!("Le nom du crédit est obligatoire.");
    }
    validate_finite(input.initial_amount, "Le capital initial")?;
    validate_finite(input.remaining, "Le capital restant dû")?;
    validate_finite(input.rate, "Le taux")?;
    validate_finite(input.monthly_payment, "La mensualité")?;
    if input.initial_amount < 0.0
        || input.remaining < 0.0
        || input.rate < 0.0
        || input.monthly_payment < 0.0
    {
        bail!("Les montants d’un crédit ne peuvent pas être négatifs.");
    }
    validate_date(&input.start_date)?;
    validate_date(&input.end_date)?;
    if input.end_date < input.start_date {
        bail!("La date de fin doit être postérieure à la date de début.");
    }
    let icon = if input.icon.trim().is_empty() {
        "credit-card"
    } else {
        input.icon.trim()
    };

    let tx = conn.transaction()?;
    if let Some(id) = input.id {
        fetch_credit(&tx, id)?;
        tx.execute(
            "UPDATE credits
             SET name = ?1, lender = ?2, initial_amount = ?3, remaining = ?4, rate = ?5,
                 monthly_payment = ?6, start_date = ?7, end_date = ?8, icon = ?9
             WHERE id = ?10",
            params![
                name,
                input.lender.trim(),
                round2(input.initial_amount),
                round2(input.remaining),
                input.rate,
                round2(input.monthly_payment),
                input.start_date,
                input.end_date,
                icon,
                id
            ],
        )?;
    } else {
        tx.execute(
            "INSERT INTO credits(name, lender, initial_amount, remaining, rate, monthly_payment, start_date, end_date, icon)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                name,
                input.lender.trim(),
                round2(input.initial_amount),
                round2(input.remaining),
                input.rate,
                round2(input.monthly_payment),
                input.start_date,
                input.end_date,
                icon
            ],
        )?;
    }
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_credit(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let credit = fetch_credit(&tx, id)?;
    if count_credit_usage(&tx, id)? > 0 {
        bail!(
            "Le crédit « {} » est lié à des opérations ou des récurrences. Détachez-les avant de le supprimer.",
            credit.name
        );
    }
    tx.execute("DELETE FROM credits WHERE id = ?1", params![id])?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

fn validate_provision_holder(
    conn: &Connection,
    kind: &str,
    account_id: Option<i64>,
) -> Result<Option<i64>> {
    if kind != "provision" {
        return Ok(None);
    }
    let account_id = account_id
        .ok_or_else(|| anyhow::anyhow!("Choisissez le compte qui héberge la provision."))?;
    let account = fetch_account(conn, account_id)?;
    if !is_cash_kind(&account.kind) {
        bail!("Une provision doit être hébergée sur un compte courant, un livret ou des espèces.");
    }
    Ok(Some(account_id))
}

fn ensure_provision_kind_transition(old_kind: Option<&str>, new_kind: &str) -> Result<()> {
    if let Some(old_kind) = old_kind {
        if (old_kind == "provision") != (new_kind == "provision") {
            bail!(
                "Une provision ne peut pas être transformée en placement, ni un placement en provision."
            );
        }
    }
    Ok(())
}

fn provision_metadata(conn: &Connection, id: i64) -> Result<(String, Option<i64>, f64)> {
    let (kind, account_id): (String, Option<i64>) = conn.query_row(
        "SELECT kind, account_id FROM envelopes WHERE id = ?1",
        params![id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    let value: f64 = conn.query_row(
        "SELECT COALESCE(SUM(value), 0) FROM supports WHERE envelope_id = ?1",
        params![id],
        |row| row.get(0),
    )?;
    Ok((kind, account_id, round2(value)))
}

fn move_provision_holder(
    conn: &Connection,
    name: &str,
    old_holder: Option<i64>,
    new_holder: Option<i64>,
    value: f64,
) -> Result<()> {
    let (Some(old_holder), Some(new_holder)) = (old_holder, new_holder) else {
        return Ok(());
    };
    if old_holder == new_holder || value <= 0.0 {
        return Ok(());
    }
    let today = Local::now().format("%Y-%m-%d").to_string();
    conn.execute(
        "INSERT INTO transactions(date, label, amount, kind, account_id, to_account_id, note)
         VALUES (?1, ?2, ?3, 'transfer', ?4, ?5, ?6)",
        params![
            today,
            format!("Déplacement de la provision « {name} »"),
            round2(value),
            old_holder,
            new_holder,
            "Changement du compte qui héberge la provision."
        ],
    )?;
    let transaction = fetch_transaction(conn, conn.last_insert_rowid())?;
    apply_side_effects(conn, &transaction, 1.0)?;
    Ok(())
}

pub fn save_envelope(conn: &mut Connection, input: EnvelopeInput) -> Result<()> {
    let name = input.name.trim();
    if name.is_empty() {
        bail!("Le nom de l’enveloppe est obligatoire.");
    }
    if !ENVELOPE_KINDS.contains(&input.kind.as_str()) {
        bail!("Type d’enveloppe inconnu.");
    }
    validate_finite(input.contributions, "Les versements")?;
    if input.contributions < 0.0 {
        bail!("Les versements ne peuvent pas être négatifs.");
    }
    let holder = validate_provision_holder(conn, &input.kind, input.account_id)?;

    let tx = conn.transaction()?;
    if let Some(id) = input.id {
        conn_envelope_guard(&tx, id)?;
        let (old_kind, old_holder, old_value) = provision_metadata(&tx, id)?;
        ensure_provision_kind_transition(Some(&old_kind), &input.kind)?;
        if old_kind == "provision" {
            if old_holder != holder && count_envelope_usage(&tx, id)? > 0 {
                bail!(
                    "Le compte d’une provision qui reçoit des virements ou des récurrences ne peut pas changer."
                );
            }
            move_provision_holder(&tx, name, old_holder, holder, old_value)?;
        }
        tx.execute(
            "UPDATE envelopes
             SET name = ?1, kind = ?2, provider = ?3, contributions = ?4, account_id = ?5
             WHERE id = ?6",
            params![
                name,
                input.kind,
                input.provider.trim(),
                round2(input.contributions),
                holder,
                id
            ],
        )?;
    } else {
        tx.execute(
            "INSERT INTO envelopes(name, kind, provider, contributions, account_id)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                name,
                input.kind,
                input.provider.trim(),
                round2(input.contributions),
                holder
            ],
        )?;
    }
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn save_envelope_full(conn: &mut Connection, input: EnvelopeFullInput) -> Result<()> {
    let name = input.name.trim();
    if name.is_empty() {
        bail!("Le nom de l’enveloppe est obligatoire.");
    }
    if !ENVELOPE_KINDS.contains(&input.kind.as_str()) {
        bail!("Type d’enveloppe inconnu.");
    }
    validate_finite(input.contributions, "Les versements")?;
    if input.contributions < 0.0 {
        bail!("Les versements ne peuvent pas être négatifs.");
    }
    let cash_supports = input
        .supports
        .iter()
        .filter(|support| support.is_cash)
        .count();
    if cash_supports > 1 {
        bail!("Une enveloppe ne peut avoir qu’une seule poche de liquidités.");
    }
    for support in &input.supports {
        if support.name.trim().is_empty() {
            bail!("Le nom d’un support est obligatoire.");
        }
        validate_finite(support.value, "La valeur d’un support")?;
    }
    let holder = validate_provision_holder(conn, &input.kind, input.account_id)?;

    let tx = conn.transaction()?;
    let envelope_id = if let Some(id) = input.id {
        conn_envelope_guard(&tx, id)?;
        if count_envelope_usage(&tx, id)? > 0 && cash_supports == 0 {
            bail!(
                "Cette enveloppe reçoit des transferts ou des récurrences : gardez une poche de liquidités."
            );
        }
        let (old_kind, old_holder, old_value) = provision_metadata(&tx, id)?;
        ensure_provision_kind_transition(Some(&old_kind), &input.kind)?;
        if old_kind == "provision" {
            if old_holder != holder && count_envelope_usage(&tx, id)? > 0 {
                bail!(
                    "Le compte d’une provision qui reçoit des virements ou des récurrences ne peut pas changer."
                );
            }
            move_provision_holder(&tx, name, old_holder, holder, old_value)?;
        }
        tx.execute(
            "UPDATE envelopes
             SET name = ?1, kind = ?2, provider = ?3, contributions = ?4, account_id = ?5
             WHERE id = ?6",
            params![
                name,
                input.kind,
                input.provider.trim(),
                round2(input.contributions),
                holder,
                id
            ],
        )?;
        id
    } else {
        tx.execute(
            "INSERT INTO envelopes(name, kind, provider, contributions, account_id)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                name,
                input.kind,
                input.provider.trim(),
                round2(input.contributions),
                holder
            ],
        )?;
        tx.last_insert_rowid()
    };

    tx.execute(
        "DELETE FROM supports WHERE envelope_id = ?1",
        params![envelope_id],
    )?;
    for support in &input.supports {
        let color = if support.color.trim().is_empty() {
            "#5f8771"
        } else {
            support.color.trim()
        };
        tx.execute(
            "INSERT INTO supports(envelope_id, name, value, color, is_cash)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                envelope_id,
                support.name.trim(),
                round2(support.value),
                color,
                if support.is_cash { 1 } else { 0 }
            ],
        )?;
    }
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

fn conn_envelope_guard(conn: &Connection, id: i64) -> Result<()> {
    let found: Option<i64> = conn
        .query_row(
            "SELECT id FROM envelopes WHERE id = ?1",
            params![id],
            |row| row.get(0),
        )
        .optional()?;
    found
        .map(|_| ())
        .ok_or_else(|| anyhow::anyhow!("Enveloppe introuvable : {id}"))
}

pub fn delete_envelope(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    conn_envelope_guard(&tx, id)?;
    if count_envelope_usage(&tx, id)? > 0 {
        bail!(
            "Cette enveloppe est liée à des transferts ou des récurrences. Détachez-les avant de la supprimer."
        );
    }
    tx.execute("DELETE FROM envelopes WHERE id = ?1", params![id])?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn save_support(conn: &mut Connection, input: SupportInput) -> Result<()> {
    let name = input.name.trim();
    if name.is_empty() {
        bail!("Le nom du support est obligatoire.");
    }
    validate_finite(input.value, "La valeur")?;
    let color = if input.color.trim().is_empty() {
        "#5f8771"
    } else {
        input.color.trim()
    };

    let tx = conn.transaction()?;
    conn_envelope_guard(&tx, input.envelope_id)?;
    if let Some(id) = input.id {
        let existing = fetch_support(&tx, id)?;
        if existing.envelope_id != input.envelope_id {
            bail!("Ce support n’appartient pas à cette enveloppe.");
        }
        tx.execute(
            "UPDATE supports SET name = ?1, value = ?2, color = ?3 WHERE id = ?4",
            params![name, round2(input.value), color, id],
        )?;
    } else {
        tx.execute(
            "INSERT INTO supports(envelope_id, name, value, color, is_cash) VALUES (?1, ?2, ?3, ?4, 0)",
            params![input.envelope_id, name, round2(input.value), color],
        )?;
    }
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_support(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let support = fetch_support(&tx, id)?;
    if support.is_cash {
        bail!("La poche de liquidités est liée aux transferts et ne peut pas être supprimée.");
    }
    tx.execute("DELETE FROM supports WHERE id = ?1", params![id])?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn save_transaction(conn: &mut Connection, input: TransactionInput) -> Result<()> {
    if input.amount.is_finite() && round2(input.amount) <= 0.0 {
        bail!("Le montant doit être strictement positif.");
    }
    let tx = conn.transaction()?;
    validate_transaction(&tx, &input)?;
    let old = match input.id {
        Some(id) => Some(fetch_transaction(&tx, id)?),
        None => None,
    };
    if let Some(old) = &old {
        apply_side_effects(&tx, old, -1.0)?;
    }

    let mut transaction = transaction_from_input(input.id.unwrap_or(0), &input);
    if transaction.kind == "expense" {
        transaction.credit_principal =
            compute_credit_principal(&tx, transaction.credit_id, transaction.amount)?;
    }

    if let Some(old) = old {
        transaction.id = old.id;
        update_transaction(&tx, &transaction)?;
    } else {
        transaction.id = insert_transaction(&tx, &transaction)?;
    }
    apply_side_effects(&tx, &transaction, 1.0)?;
    reconcile_recurrence_occurrences(&tx)?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_transaction(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let transaction = fetch_transaction(&tx, id)?;
    apply_side_effects(&tx, &transaction, -1.0)?;
    tx.execute("DELETE FROM transactions WHERE id = ?1", params![id])?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn import_transactions(conn: &mut Connection, input: ImportInput) -> Result<()> {
    let ImportInput {
        account_id,
        expense_category_id,
        income_category_id,
        source,
        keep_balance,
        transactions,
    } = input;
    let tx = conn.transaction()?;
    let account = fetch_account(&tx, account_id)?;
    if !is_cash_kind(&account.kind) {
        bail!(
            "Les opérations ne peuvent être importées que sur un compte courant, un livret ou des espèces."
        );
    }
    let expense_category = fetch_category(&tx, expense_category_id)?;
    if expense_category.kind != "expense" {
        bail!("La catégorie des dépenses importées doit être une catégorie de dépense.");
    }
    let income_category = fetch_category(&tx, income_category_id)?;
    if income_category.kind != "income" {
        bail!("La catégorie des revenus importés doit être une catégorie de revenu.");
    }
    let source = source.trim();
    let source = if source.is_empty() {
        "Import CSV"
    } else {
        source
    };
    let mut inserted_net = 0.0;

    for row in transactions {
        let key = row.key.trim();
        if key.is_empty() {
            bail!("Clé d’import manquante.");
        }
        let exists: bool = tx.query_row(
            "SELECT EXISTS(
               SELECT 1 FROM transactions WHERE account_id = ?1 AND import_key = ?2
             )",
            params![account_id, key],
            |row| row.get(0),
        )?;
        if exists {
            continue;
        }
        let amount = round2(row.amount);
        if !amount.is_finite() || amount == 0.0 {
            bail!("Le montant importé doit être différent de zéro.");
        }
        let kind = if amount < 0.0 { "expense" } else { "income" };
        let fallback_category_id = if amount < 0.0 {
            expense_category_id
        } else {
            income_category_id
        };
        let category_id = match row.category_id {
            Some(id) => {
                let category = fetch_category(&tx, id)?;
                if category.kind != kind {
                    bail!(
                        "La catégorie choisie pour « {} » ne correspond pas au type d’opération.",
                        row.label.trim()
                    );
                }
                id
            }
            None => fallback_category_id,
        };
        let label = row.label.trim();
        let transaction_input = TransactionInput {
            id: None,
            date: row.date.clone(),
            label: label.to_string(),
            amount: amount.abs(),
            kind: kind.to_string(),
            category_id: Some(category_id),
            account_id,
            to_account_id: None,
            to_envelope_id: None,
            credit_id: None,
            note: String::new(),
            recurring: false,
        };
        validate_transaction(&tx, &transaction_input)?;
        let mut transaction = transaction_from_input(0, &transaction_input);
        transaction.import_source = Some(source.to_string());
        transaction.import_key = Some(key.to_string());
        let id = insert_transaction(&tx, &transaction)?;
        transaction.id = id;
        apply_side_effects(&tx, &transaction, 1.0)?;
        inserted_net += amount;
    }

    if keep_balance && inserted_net != 0.0 {
        tx.execute(
            "UPDATE accounts
             SET initial_balance = ROUND(initial_balance - ?1, 2),
                 balance = ROUND(balance - ?1, 2)
             WHERE id = ?2",
            params![round2(inserted_net), account_id],
        )?;
    }
    reconcile_recurrence_occurrences(&tx)?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

fn validate_recurrence(conn: &Connection, input: &RecurrenceInput) -> Result<()> {
    if !["weekly", "monthly", "quarterly", "yearly"].contains(&input.frequency.as_str()) {
        bail!("Fréquence de récurrence inconnue.");
    }
    validate_date(&input.next_date)?;
    if let Some(end_date) = input
        .end_date
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        validate_date(end_date)?;
        if end_date < input.next_date.as_str() {
            bail!("La date de fin doit être postérieure ou égale à la prochaine échéance.");
        }
    }
    validate_transaction(
        conn,
        &TransactionInput {
            id: None,
            date: input.next_date.clone(),
            label: input.label.clone(),
            amount: input.amount,
            kind: input.kind.clone(),
            category_id: input.category_id,
            account_id: input.account_id,
            to_account_id: input.to_account_id,
            to_envelope_id: input.to_envelope_id,
            credit_id: input.credit_id,
            note: input.note.clone(),
            recurring: true,
        },
    )
}

pub fn save_recurrence(conn: &mut Connection, input: RecurrenceInput) -> Result<()> {
    let tx = conn.transaction()?;
    validate_recurrence(&tx, &input)?;
    let kind = input.kind.as_str();
    let category_id = if kind == "transfer" {
        None
    } else {
        input.category_id
    };
    let to_account_id = if kind == "transfer" {
        input.to_account_id
    } else {
        None
    };
    let to_envelope_id = if kind == "transfer" {
        input.to_envelope_id
    } else {
        None
    };
    let credit_id = if kind == "expense" {
        input.credit_id
    } else {
        None
    };
    let fixed = if kind == "expense" && credit_id.is_none() {
        input.fixed
    } else {
        true
    };
    let end_date = input
        .end_date
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    let label = input.label.trim();
    let note = input.note.trim();
    let source_transaction = match (input.id, input.source_transaction_id) {
        (None, Some(source_id)) => {
            let source = fetch_transaction(&tx, source_id)?;
            if source.recurrence_id.is_some() {
                bail!("Cette opération est déjà rattachée à une récurrence.");
            }
            if source.kind != kind {
                bail!("La récurrence doit garder le type de l’opération d’origine.");
            }
            if input.next_date.as_str() <= source.date.as_str() {
                bail!("La prochaine échéance doit être postérieure à l’opération d’origine.");
            }
            Some(source)
        }
        _ => None,
    };

    if let Some(id) = input.id {
        fetch_recurrence(&tx, id)?;
        tx.execute(
            "UPDATE recurrences
             SET label = ?1, amount = ?2, kind = ?3, category_id = ?4, account_id = ?5,
                 to_account_id = ?6, to_envelope_id = ?7, credit_id = ?8, note = ?9,
                 frequency = ?10, next_date = ?11, end_date = ?12, active = ?13,
                 fixed = ?14
             WHERE id = ?15",
            params![
                label,
                round2(input.amount),
                kind,
                category_id,
                input.account_id,
                to_account_id,
                to_envelope_id,
                credit_id,
                note,
                input.frequency,
                input.next_date,
                end_date,
                if input.active { 1 } else { 0 },
                if fixed { 1 } else { 0 },
                id
            ],
        )?;
    } else {
        tx.execute(
            "INSERT INTO recurrences(label, amount, kind, category_id, account_id, to_account_id, to_envelope_id, credit_id, note, frequency, next_date, end_date, active, fixed)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![
                label,
                round2(input.amount),
                kind,
                category_id,
                input.account_id,
                to_account_id,
                to_envelope_id,
                credit_id,
                note,
                input.frequency,
                input.next_date,
                end_date,
                if input.active { 1 } else { 0 },
                if fixed { 1 } else { 0 }
            ],
        )?;
        if let Some(source) = source_transaction {
            let recurrence_id = tx.last_insert_rowid();
            tx.execute(
                "UPDATE transactions SET recurrence_id = ?1, recurring = 1 WHERE id = ?2",
                params![recurrence_id, source.id],
            )?;
        }
    }
    reconcile_recurrence_occurrences(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_recurrence(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    fetch_recurrence(&tx, id)?;
    tx.execute("DELETE FROM recurrences WHERE id = ?1", params![id])?;
    tx.commit()?;
    Ok(())
}

pub fn set_recurrence_active(conn: &mut Connection, id: i64, active: bool) -> Result<()> {
    let tx = conn.transaction()?;
    let recurrence = fetch_recurrence(&tx, id)?;
    if active {
        if let Some(end_date) = recurrence.end_date.as_deref() {
            if recurrence.next_date.as_str() > end_date {
                bail!("Cette récurrence est terminée. Modifiez sa date de fin pour la reprendre.");
            }
        }
    }
    tx.execute(
        "UPDATE recurrences SET active = ?1 WHERE id = ?2",
        params![if active { 1 } else { 0 }, id],
    )?;
    tx.commit()?;
    Ok(())
}

fn next_recurrence_state(recurrence: &Recurrence) -> Result<(String, bool)> {
    let next_date = advance_recurrence_date(&recurrence.next_date, &recurrence.frequency)?;
    let active = match recurrence.end_date.as_deref() {
        Some(end_date) => next_date.as_str() <= end_date,
        None => true,
    };
    Ok((next_date, active))
}

fn reconcile_recurrence_occurrences(conn: &Connection) -> Result<()> {
    let recurrences = query_recurrences(conn)?;
    for recurrence in recurrences {
        if !recurrence.active {
            continue;
        }
        let mut next_date = recurrence.next_date.clone();
        let mut active = recurrence.active;
        loop {
            if !active {
                break;
            }
            if let Some(end_date) = recurrence.end_date.as_deref() {
                if next_date.as_str() > end_date {
                    break;
                }
            }
            let candidate: Option<i64> = conn
                .query_row(
                    "SELECT id FROM transactions
                     WHERE recurrence_id IS NULL
                       AND date = ?1
                       AND kind = ?2
                       AND label = ?3
                       AND ABS(amount - ?4) < 0.005
                       AND category_id IS ?5
                       AND account_id = ?6
                       AND to_account_id IS ?7
                       AND to_envelope_id IS ?8
                       AND credit_id IS ?9
                     ORDER BY id
                     LIMIT 1",
                    params![
                        next_date,
                        recurrence.kind,
                        recurrence.label,
                        recurrence.amount,
                        recurrence.category_id,
                        recurrence.account_id,
                        recurrence.to_account_id,
                        recurrence.to_envelope_id,
                        recurrence.credit_id,
                    ],
                    |row| row.get(0),
                )
                .optional()?;
            let Some(transaction_id) = candidate else {
                break;
            };
            conn.execute(
                "UPDATE transactions SET recurrence_id = ?1, recurring = 1 WHERE id = ?2",
                params![recurrence.id, transaction_id],
            )?;
            let mut state = recurrence.clone();
            state.next_date = next_date;
            let (advanced, next_active) = next_recurrence_state(&state)?;
            next_date = advanced;
            active = next_active;
        }
        if next_date != recurrence.next_date || active != recurrence.active {
            conn.execute(
                "UPDATE recurrences SET next_date = ?1, active = ?2 WHERE id = ?3",
                params![next_date, if active { 1 } else { 0 }, recurrence.id],
            )?;
        }
    }
    Ok(())
}

fn post_next_occurrence(conn: &Connection, recurrence: &Recurrence) -> Result<Recurrence> {
    if !recurrence.active {
        bail!("La récurrence « {} » est en pause.", recurrence.label);
    }
    if let Some(end_date) = recurrence.end_date.as_deref() {
        if recurrence.next_date.as_str() > end_date {
            bail!("La récurrence « {} » est terminée.", recurrence.label);
        }
    }
    let input = TransactionInput {
        id: None,
        date: recurrence.next_date.clone(),
        label: recurrence.label.clone(),
        amount: recurrence.amount,
        kind: recurrence.kind.clone(),
        category_id: recurrence.category_id,
        account_id: recurrence.account_id,
        to_account_id: recurrence.to_account_id,
        to_envelope_id: recurrence.to_envelope_id,
        credit_id: recurrence.credit_id,
        note: recurrence.note.clone(),
        recurring: true,
    };
    validate_transaction(conn, &input)?;
    let mut transaction = transaction_from_input(0, &input);
    transaction.recurrence_id = Some(recurrence.id);
    if transaction.kind == "expense" {
        transaction.credit_principal =
            compute_credit_principal(conn, transaction.credit_id, transaction.amount)?;
    }
    insert_transaction(conn, &transaction)?;
    apply_side_effects(conn, &transaction, 1.0)?;

    let (next_date, active) = next_recurrence_state(recurrence)?;
    conn.execute(
        "UPDATE recurrences SET next_date = ?1, active = ?2 WHERE id = ?3",
        params![next_date, if active { 1 } else { 0 }, recurrence.id],
    )?;
    let mut updated = recurrence.clone();
    updated.next_date = next_date;
    updated.active = active;
    Ok(updated)
}

pub fn post_recurrence(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let recurrence = fetch_recurrence(&tx, id)?;
    post_next_occurrence(&tx, &recurrence)?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn skip_recurrence(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let recurrence = fetch_recurrence(&tx, id)?;
    if !recurrence.active {
        bail!("La récurrence « {} » est en pause.", recurrence.label);
    }
    let (next_date, active) = next_recurrence_state(&recurrence)?;
    tx.execute(
        "UPDATE recurrences SET next_date = ?1, active = ?2 WHERE id = ?3",
        params![next_date, if active { 1 } else { 0 }, id],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn post_due_recurrences(conn: &mut Connection) -> Result<()> {
    let tx = conn.transaction()?;
    let today = Local::now().format("%Y-%m-%d").to_string();
    let mut recurrences = query_recurrences(&tx)?;
    for recurrence in recurrences.iter_mut() {
        let mut guard = 0;
        while recurrence.active && recurrence.next_date.as_str() <= today.as_str() && guard < 600 {
            *recurrence = post_next_occurrence(&tx, recurrence)?;
            guard += 1;
        }
    }
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn save_budget(conn: &mut Connection, input: BudgetInput) -> Result<()> {
    validate_month(&input.month)?;
    validate_finite_non_negative(input.expected_income, "Le revenu prévu")?;

    let tx = conn.transaction()?;
    for line in &input.lines {
        validate_finite_non_negative(line.amount, "Le budget")?;
        let category = fetch_category(&tx, line.category_id)?;
        if category.kind != "expense" {
            bail!("Seules les catégories de dépenses peuvent recevoir un budget.");
        }
    }

    tx.execute(
        "INSERT INTO month_plans(month, expected_income, fixed_included) VALUES (?1, ?2, 0)
         ON CONFLICT(month) DO UPDATE SET expected_income = excluded.expected_income,
                                        fixed_included = 0",
        params![input.month, round2(input.expected_income)],
    )?;
    tx.execute("DELETE FROM budgets WHERE month = ?1", params![input.month])?;
    for line in &input.lines {
        tx.execute(
            "INSERT INTO budgets(month, category_id, amount) VALUES (?1, ?2, ?3)
             ON CONFLICT(month, category_id) DO UPDATE SET amount = excluded.amount",
            params![input.month, line.category_id, round2(line.amount)],
        )?;
    }
    tx.commit()?;
    Ok(())
}

pub fn save_month_goals(conn: &mut Connection, input: MonthGoalsInput) -> Result<()> {
    validate_month(&input.month)?;
    for (value, label) in [
        (input.savings, "Le montant d’épargne"),
        (input.investment, "Le montant d’investissement"),
    ] {
        if let Some(value) = value {
            validate_finite_non_negative(value, label)?;
        }
    }

    let tx = conn.transaction()?;
    if input.savings.is_none() && input.investment.is_none() {
        tx.execute(
            "DELETE FROM month_goals WHERE month = ?1",
            params![input.month],
        )?;
    } else {
        tx.execute(
            "INSERT INTO month_goals(month, savings, investment) VALUES (?1, ?2, ?3)
             ON CONFLICT(month) DO UPDATE SET savings = excluded.savings,
                                            investment = excluded.investment",
            params![
                input.month,
                input.savings.map(round2),
                input.investment.map(round2)
            ],
        )?;
    }
    tx.commit()?;
    Ok(())
}

pub fn save_settings(conn: &mut Connection, input: SettingsInput) -> Result<()> {
    let name = input.profile_name.trim();
    if name.is_empty() {
        bail!("Le nom affiché est obligatoire.");
    }
    let tx = conn.transaction()?;
    set_setting(&tx, "profile_name", name)?;
    tx.commit()?;
    Ok(())
}

pub fn save_shopping_units(conn: &mut Connection, input: ShoppingUnitsInput) -> Result<()> {
    let units = normalize_shopping_units(input.units)?;
    let payload =
        serde_json::to_string(&units).context("écriture des unités de courses impossible")?;
    let tx = conn.transaction()?;
    set_setting(&tx, "shopping_units", &payload)?;
    tx.commit()?;
    Ok(())
}

pub fn save_goals(conn: &mut Connection, input: GoalsInput) -> Result<()> {
    if input.emergency_savings_months < 0 || input.emergency_savings_months > 120 {
        bail!("Le nombre de mois d’épargne doit être compris entre 0 et 120.");
    }
    for (value, label) in [
        (input.emergency_savings_rate, "Le taux d’épargne"),
        (input.investment_rate, "Le taux d’investissement"),
    ] {
        if !value.is_finite() || !(0.0..=100.0).contains(&value) {
            bail!("{label} doit être compris entre 0 et 100.");
        }
    }
    let tx = conn.transaction()?;
    set_setting(
        &tx,
        "emergency_savings_months",
        &input.emergency_savings_months.to_string(),
    )?;
    set_setting(
        &tx,
        "emergency_savings_rate",
        &round2(input.emergency_savings_rate).to_string(),
    )?;
    set_setting(
        &tx,
        "investment_rate",
        &round2(input.investment_rate).to_string(),
    )?;
    tx.commit()?;
    Ok(())
}

pub fn set_default_account(conn: &mut Connection, id: Option<i64>) -> Result<()> {
    if let Some(account_id) = id {
        let account = fetch_account(conn, account_id)?;
        if !is_cash_kind(&account.kind) {
            bail!(
                "Seuls les comptes courants, livrets ou espèces peuvent être choisis comme compte par défaut."
            );
        }
        set_setting(conn, "default_account_id", &account_id.to_string())?;
    } else {
        delete_setting(conn, "default_account_id")?;
    }
    Ok(())
}

pub fn export_backup(conn: &Connection, backup_dir: &Path) -> Result<String> {
    fs::create_dir_all(backup_dir).with_context(|| {
        format!(
            "création du dossier de sauvegarde impossible : {}",
            backup_dir.display()
        )
    })?;
    let filename = format!("sillage-{}.db", Local::now().format("%Y%m%d-%H%M%S"));
    let path = backup_dir.join(filename);
    let path_text = path.to_string_lossy().to_string();
    conn.execute("VACUUM INTO ?1", params![path_text])
        .context("écriture de la sauvegarde impossible")?;
    Ok(path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seeded_connection() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        configure_connection(&conn).unwrap();
        init_database(&mut conn).unwrap();
        conn
    }

    fn state_of(conn: &Connection) -> AppState {
        load_state(
            conn,
            Path::new("/tmp/sillage-test.db"),
            Path::new("/tmp/sillage-test-backups"),
        )
        .unwrap()
    }

    fn expense(
        label: &str,
        amount: f64,
        category_id: i64,
        account_id: i64,
        credit_id: Option<i64>,
    ) -> TransactionInput {
        TransactionInput {
            id: None,
            date: "2026-12-28".to_string(),
            label: label.to_string(),
            amount,
            kind: "expense".to_string(),
            category_id: Some(category_id),
            account_id,
            to_account_id: None,
            to_envelope_id: None,
            credit_id,
            note: String::new(),
            recurring: false,
        }
    }

    fn recurrence_input(label: &str, next_date: &str) -> RecurrenceInput {
        RecurrenceInput {
            id: None,
            label: label.to_string(),
            amount: 100.0,
            kind: "expense".to_string(),
            category_id: Some(1),
            account_id: 1,
            to_account_id: None,
            to_envelope_id: None,
            credit_id: None,
            note: String::new(),
            frequency: "monthly".to_string(),
            next_date: next_date.to_string(),
            end_date: None,
            active: true,
            fixed: true,
            source_transaction_id: None,
        }
    }

    fn provision_input(name: &str, account_id: i64, value: f64) -> EnvelopeFullInput {
        EnvelopeFullInput {
            id: None,
            name: name.to_string(),
            kind: "provision".to_string(),
            provider: String::new(),
            contributions: value,
            account_id: Some(account_id),
            supports: vec![EnvelopeSupportInput {
                name: "Liquidités".to_string(),
                value,
                color: "#c9d8cc".to_string(),
                is_cash: true,
            }],
        }
    }

    fn import_input(transactions: Vec<ImportTransactionInput>, keep_balance: bool) -> ImportInput {
        ImportInput {
            account_id: 1,
            expense_category_id: 9,
            income_category_id: 14,
            source: "Société Générale (CSV)".to_string(),
            keep_balance,
            transactions,
        }
    }

    #[test]
    fn demo_seed_is_coherent() {
        let conn = seeded_connection();
        let state = state_of(&conn);
        assert_eq!(state.categories.len(), 14);
        assert_eq!(state.accounts.len(), 5);
        assert_eq!(state.transactions.len(), 35);
        assert_eq!(state.credits.len(), 3);
        assert_eq!(state.envelopes.len(), 2);
        assert_eq!(state.budgets.len(), 9);
        assert_eq!(state.snapshots.len(), 12);
        assert!(state.month_plans.iter().all(|plan| !plan.fixed_included));
        assert_eq!(compute_net_worth(&conn).unwrap(), 37510.0);
        assert_eq!(
            state
                .envelopes
                .iter()
                .map(|envelope| envelope
                    .supports
                    .iter()
                    .map(|support| support.value)
                    .sum::<f64>())
                .sum::<f64>(),
            36940.0
        );
        for account in &state.accounts {
            if is_cash_kind(&account.kind) {
                let flow: f64 = state
                    .transactions
                    .iter()
                    .map(|transaction| match transaction.kind.as_str() {
                        "income" if transaction.account_id == account.id => transaction.amount,
                        "expense" if transaction.account_id == account.id => -transaction.amount,
                        "transfer" if transaction.account_id == account.id => -transaction.amount,
                        "transfer" if transaction.to_account_id == Some(account.id) => {
                            transaction.amount
                        }
                        _ => 0.0,
                    })
                    .sum();
                assert!(
                    (account.initial_balance + flow - account.balance).abs() < 0.005,
                    "le solde initial du compte {} doit expliquer son solde actuel",
                    account.name
                );
            } else {
                assert!((account.initial_balance - account.balance).abs() < 0.005);
            }
        }
    }

    #[test]
    fn shopping_demo_seed_contains_stock_recipes_and_menu() {
        let conn = seeded_connection();
        let state = state_of(&conn);
        let shopping = &state.shopping;

        assert_eq!(shopping.products.len(), 18);
        assert_eq!(shopping.lots.len(), 37);
        assert_eq!(shopping.recipes.len(), 6);
        assert_eq!(shopping.menu_slots.len(), 12);
        assert_eq!(shopping.monthly_budget, 180.0);
        assert!(shopping.plan_overrides.is_empty());
        assert!(shopping.order_overrides.is_empty());
        assert!(!shopping.stock_events.is_empty());
        assert!(shopping
            .stock_events
            .iter()
            .all(|event| event.kind == "purchase" && !event.reversed));
        assert!(shopping
            .menu_slots
            .iter()
            .all(|slot| slot.week_start == current_week_start()));
        validate_shopping(shopping).unwrap();
        assert_eq!(state.nutrition.len(), 9);
        let pasta = shopping
            .products
            .iter()
            .find(|product| product.name == "Pâtes complètes 500 g")
            .unwrap();
        assert!(pasta.nutrition_id.is_some());
        let pasta_lot = shopping
            .lots
            .iter()
            .find(|lot| lot.product_id == pasta.id)
            .unwrap();
        assert_eq!(pasta_lot.net_quantity, 500.0);
        assert_eq!(pasta_lot.net_unit, "g");

        let stock_value: f64 = shopping
            .lots
            .iter()
            .map(|lot| lot.quantity * lot.unit_price)
            .sum();
        assert!((stock_value - 98.11).abs() < 0.005);
    }

    #[test]
    fn shopping_state_round_trips_and_is_validated() {
        let mut conn = seeded_connection();
        let mut shopping = state_of(&conn).shopping;
        shopping.monthly_budget = 210.0;
        shopping.plan_overrides.push(ShoppingPlanOverride {
            month: "2026-12".to_string(),
            product_id: 1,
            quantity: Some(4.0),
            store: Some("Carrefour Market".to_string()),
            included: false,
        });
        save_shopping(&mut conn, shopping.clone()).unwrap();

        let loaded = state_of(&conn).shopping;
        assert_eq!(loaded.monthly_budget, 210.0);
        let plan_override = loaded.plan_overrides.first().unwrap();
        assert_eq!(plan_override.product_id, 1);
        assert_eq!(plan_override.quantity, Some(4.0));
        assert_eq!(plan_override.store.as_deref(), Some("Carrefour Market"));
        assert!(!plan_override.included);

        let mut invalid = shopping.clone();
        invalid.lots[0].product_id = 999;
        assert!(save_shopping(&mut conn, invalid).is_err());

        let mut non_food_recipe = shopping.clone();
        non_food_recipe.recipes[0].ingredients[0].product_id = 11;
        assert!(save_shopping(&mut conn, non_food_recipe).is_err());

        let mut chat_product = shopping.clone();
        chat_product.products[10].category = "chat".to_string();
        save_shopping(&mut conn, chat_product.clone()).unwrap();
        let mut chat_recipe = chat_product;
        chat_recipe.recipes[0].ingredients[0].product_id = 11;
        assert!(save_shopping(&mut conn, chat_recipe).is_err());

        let mut duplicate_slot = shopping;
        duplicate_slot.menu_slots.push(MenuSlot {
            week_start: current_week_start(),
            day_index: 0,
            meal: "lunch".to_string(),
            recipe_id: 1,
            status: "planned".to_string(),
            consumed_at: None,
            portions: None,
        });
        assert!(save_shopping(&mut conn, duplicate_slot).is_err());
    }

    #[test]
    fn shopping_order_overrides_round_trip_and_are_validated() {
        let mut conn = seeded_connection();
        let mut shopping = state_of(&conn).shopping;
        shopping.order_overrides.push(ShoppingOrderOverride {
            start_date: "2026-12-26".to_string(),
            product_id: 1,
            store: Some("Carrefour Market".to_string()),
            quantity: Some(2.5),
            unit_price: Some(3.4),
            included: false,
        });

        let json = serde_json::to_value(&shopping).unwrap();
        assert_eq!(
            json["orderOverrides"][0]["startDate"].as_str(),
            Some("2026-12-26")
        );
        assert_eq!(json["orderOverrides"][0]["unitPrice"].as_f64(), Some(3.4));

        save_shopping(&mut conn, shopping.clone()).unwrap();
        let loaded = state_of(&conn).shopping;
        let order_override = loaded.order_overrides.first().unwrap();
        assert_eq!(order_override.start_date, "2026-12-26");
        assert_eq!(order_override.product_id, 1);
        assert_eq!(order_override.store.as_deref(), Some("Carrefour Market"));
        assert_eq!(order_override.quantity, Some(2.5));
        assert_eq!(order_override.unit_price, Some(3.4));
        assert!(!order_override.included);

        let mut unknown_product = shopping.clone();
        unknown_product.order_overrides[0].product_id = 999;
        assert!(save_shopping(&mut conn, unknown_product).is_err());

        let mut negative_quantity = shopping.clone();
        negative_quantity.order_overrides[0].quantity = Some(-1.0);
        assert!(save_shopping(&mut conn, negative_quantity).is_err());

        let mut duplicate = shopping;
        duplicate.order_overrides.push(ShoppingOrderOverride {
            start_date: "2026-12-26".to_string(),
            product_id: 1,
            store: None,
            quantity: None,
            unit_price: None,
            included: true,
        });
        assert!(save_shopping(&mut conn, duplicate).is_err());

        let mut with_discount = state_of(&conn).shopping;
        with_discount
            .order_discounts
            .push(ShoppingOrderDiscountOverride {
                start_date: "2026-12-26".to_string(),
                store: "Carrefour Market".to_string(),
                amount: 2.5,
            });
        save_shopping(&mut conn, with_discount.clone()).unwrap();
        let loaded = state_of(&conn).shopping;
        assert_eq!(loaded.order_discounts[0].store, "Carrefour Market");
        assert_eq!(loaded.order_discounts[0].amount, 2.5);

        let mut duplicate_discount = with_discount.clone();
        duplicate_discount
            .order_discounts
            .push(ShoppingOrderDiscountOverride {
                start_date: "2026-12-26".to_string(),
                store: "Carrefour Market".to_string(),
                amount: 1.0,
            });
        assert!(save_shopping(&mut conn, duplicate_discount).is_err());

        let mut negative_discount = with_discount.clone();
        negative_discount.order_discounts[0].amount = -1.0;
        assert!(save_shopping(&mut conn, negative_discount).is_err());

        let mut empty_discount_store = with_discount;
        empty_discount_store.order_discounts[0].store = "  ".to_string();
        assert!(save_shopping(&mut conn, empty_discount_store).is_err());
    }

    #[test]
    fn shopping_orders_round_trip_and_are_validated() {
        let mut conn = seeded_connection();
        let mut shopping = state_of(&conn).shopping;
        shopping.orders.push(ShoppingOrder {
            id: 1,
            start_date: "2026-12-26".to_string(),
            created_at: "2026-12-26".to_string(),
            validated_at: None,
            account_id: None,
            lines: vec![ShoppingOrderLine {
                product_id: 1,
                store: Some("Carrefour Market".to_string()),
                brand: String::new(),
                unit: "paquet".to_string(),
                unit_plural: "paquets".to_string(),
                net_quantity: 500.0,
                net_unit: "g".to_string(),
                quantity: 0.125,
                unit_price: Some(3.4),
                added: false,
            }],
            discounts: vec![ShoppingOrderDiscount {
                store: "Carrefour Market".to_string(),
                amount: 2.0,
            }],
        });

        let json = serde_json::to_value(&shopping).unwrap();
        assert_eq!(json["orders"][0]["startDate"].as_str(), Some("2026-12-26"));
        assert_eq!(json["orders"][0]["validatedAt"], serde_json::Value::Null);
        assert_eq!(json["orders"][0]["lines"][0]["productId"].as_i64(), Some(1));
        assert_eq!(
            json["orders"][0]["lines"][0]["quantity"].as_f64(),
            Some(0.125)
        );
        assert_eq!(
            json["orders"][0]["lines"][0]["unitPrice"].as_f64(),
            Some(3.4)
        );
        assert_eq!(
            json["orders"][0]["lines"][0]["added"],
            serde_json::Value::Bool(false)
        );
        assert_eq!(
            json["orders"][0]["discounts"][0]["store"].as_str(),
            Some("Carrefour Market")
        );
        assert_eq!(
            json["orders"][0]["discounts"][0]["amount"].as_f64(),
            Some(2.0)
        );

        save_shopping(&mut conn, shopping.clone()).unwrap();
        let loaded = state_of(&conn).shopping;
        let order = loaded.orders.first().unwrap();
        assert_eq!(order.id, 1);
        assert_eq!(order.start_date, "2026-12-26");
        assert_eq!(order.created_at, "2026-12-26");
        assert_eq!(order.validated_at, None);
        let line = order.lines.first().unwrap();
        assert_eq!(line.product_id, 1);
        assert_eq!(line.store.as_deref(), Some("Carrefour Market"));
        assert_eq!(line.quantity, 0.125);
        assert_eq!(line.unit_price, Some(3.4));
        assert!(!line.added);
        let discount = order.discounts.first().unwrap();
        assert_eq!(discount.store, "Carrefour Market");
        assert_eq!(discount.amount, 2.0);

        let mut unknown_product = shopping.clone();
        unknown_product.orders[0].lines[0].product_id = 999;
        assert!(save_shopping(&mut conn, unknown_product).is_err());

        let mut duplicate_line = shopping.clone();
        duplicate_line.orders[0].lines.push(ShoppingOrderLine {
            product_id: 1,
            store: None,
            brand: String::new(),
            unit: "paquet".to_string(),
            unit_plural: "paquets".to_string(),
            net_quantity: 500.0,
            net_unit: "g".to_string(),
            quantity: 1.0,
            unit_price: None,
            added: true,
        });
        assert!(save_shopping(&mut conn, duplicate_line).is_err());

        let mut zero_quantity = shopping.clone();
        zero_quantity.orders[0].lines[0].quantity = 0.0;
        assert!(save_shopping(&mut conn, zero_quantity).is_err());

        let mut negative_price = shopping.clone();
        negative_price.orders[0].lines[0].unit_price = Some(-1.0);
        assert!(save_shopping(&mut conn, negative_price).is_err());

        let mut empty_store = shopping.clone();
        empty_store.orders[0].lines[0].store = Some("  ".to_string());
        assert!(save_shopping(&mut conn, empty_store).is_err());

        let mut duplicate_discount = shopping.clone();
        duplicate_discount.orders[0]
            .discounts
            .push(ShoppingOrderDiscount {
                store: "Carrefour Market".to_string(),
                amount: 1.0,
            });
        assert!(save_shopping(&mut conn, duplicate_discount).is_err());

        let mut negative_discount = shopping.clone();
        negative_discount.orders[0].discounts[0].amount = -1.0;
        assert!(save_shopping(&mut conn, negative_discount).is_err());

        let mut empty_discount_store = shopping.clone();
        empty_discount_store.orders[0].discounts[0].store = "  ".to_string();
        assert!(save_shopping(&mut conn, empty_discount_store).is_err());

        let mut duplicate_order = shopping.clone();
        duplicate_order.orders.push(ShoppingOrder {
            id: 1,
            start_date: "2026-12-26".to_string(),
            created_at: "2026-12-26".to_string(),
            validated_at: None,
            account_id: None,
            lines: Vec::new(),
            discounts: Vec::new(),
        });
        assert!(save_shopping(&mut conn, duplicate_order).is_err());

        let mut bad_date = shopping;
        bad_date.orders[0].start_date = "26/12/2026".to_string();
        assert!(save_shopping(&mut conn, bad_date).is_err());
    }

    #[test]
    fn shopping_order_validation_saves_transactions_and_marks_order() {
        let mut conn = seeded_connection();
        let mut shopping = state_of(&conn).shopping;
        shopping.default_order_account_id = Some(1);
        shopping.orders.push(ShoppingOrder {
            id: 1,
            start_date: "2026-12-26".to_string(),
            created_at: "2026-12-26".to_string(),
            validated_at: None,
            account_id: Some(1),
            lines: vec![ShoppingOrderLine {
                product_id: 1,
                store: Some("Carrefour Market".to_string()),
                brand: String::new(),
                unit: "paquet".to_string(),
                unit_plural: "paquets".to_string(),
                net_quantity: 500.0,
                net_unit: "g".to_string(),
                quantity: 2.0,
                unit_price: Some(3.4),
                added: false,
            }],
            discounts: vec![ShoppingOrderDiscount {
                store: "Carrefour Market".to_string(),
                amount: 1.0,
            }],
        });
        save_shopping(&mut conn, shopping.clone()).unwrap();

        let before = state_of(&conn);
        let before_balance = before
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance;
        let before_transactions = before.transactions.len();

        let mut validated = state_of(&conn).shopping;
        validated.orders[0].validated_at = Some("2026-12-28".to_string());
        save_shopping_order(
            &mut conn,
            1,
            validated.clone(),
            vec![TransactionInput {
                id: None,
                date: "2026-12-28".to_string(),
                label: "Courses — Carrefour Market (bon #1)".to_string(),
                amount: 5.8,
                kind: "expense".to_string(),
                category_id: Some(7),
                account_id: 1,
                to_account_id: None,
                to_envelope_id: None,
                credit_id: None,
                note: "Bon de commande #1".to_string(),
                recurring: false,
            }],
        )
        .unwrap();

        let after = state_of(&conn);
        assert_eq!(
            after.shopping.orders[0].validated_at.as_deref(),
            Some("2026-12-28")
        );
        assert_eq!(after.shopping.orders[0].account_id, Some(1));
        assert_eq!(after.shopping.default_order_account_id, Some(1));
        assert_eq!(after.transactions.len(), before_transactions + 1);
        let created = after
            .transactions
            .iter()
            .find(|transaction| transaction.label == "Courses — Carrefour Market (bon #1)")
            .unwrap();
        assert_eq!(created.amount, 5.8);
        assert_eq!(created.kind, "expense");
        assert_eq!(created.category_id, Some(7));
        assert_eq!(created.account_id, 1);
        let after_balance = after
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance;
        assert_eq!(after_balance, round2(before_balance - 5.8));

        assert!(save_shopping_order(
            &mut conn,
            1,
            validated,
            vec![TransactionInput {
                id: None,
                date: "2026-12-28".to_string(),
                label: "Courses — Carrefour Market (bon #1)".to_string(),
                amount: 5.8,
                kind: "expense".to_string(),
                category_id: Some(7),
                account_id: 1,
                to_account_id: None,
                to_envelope_id: None,
                credit_id: None,
                note: "Bon de commande #1".to_string(),
                recurring: false,
            }],
        )
        .is_err());
        assert_eq!(state_of(&conn).transactions.len(), before_transactions + 1);
    }

    #[test]
    fn shopping_menu_accepts_breakfast_and_rejects_unknown_meal() {
        let mut conn = seeded_connection();
        let mut shopping = state_of(&conn).shopping;
        shopping.menu_slots.push(MenuSlot {
            week_start: current_week_start(),
            day_index: 0,
            meal: "breakfast".to_string(),
            recipe_id: 1,
            status: "planned".to_string(),
            consumed_at: None,
            portions: None,
        });
        save_shopping(&mut conn, shopping.clone()).unwrap();
        assert_eq!(
            state_of(&conn)
                .shopping
                .menu_slots
                .iter()
                .filter(|slot| slot.meal == "breakfast")
                .count(),
            1
        );

        shopping.menu_slots.push(MenuSlot {
            week_start: current_week_start(),
            day_index: 0,
            meal: "brunch".to_string(),
            recipe_id: 1,
            status: "planned".to_string(),
            consumed_at: None,
            portions: None,
        });
        assert!(save_shopping(&mut conn, shopping).is_err());
    }

    #[test]
    fn shopping_stock_events_guard_lot_quantity() {
        let mut conn = seeded_connection();
        let mut shopping = state_of(&conn).shopping;
        assert!(!shopping.stock_events.is_empty());

        let mut untracked = shopping.clone();
        untracked.lots[0].quantity += 1.0;
        assert!(save_shopping(&mut conn, untracked).is_err());

        let next_lot_id = shopping.lots.iter().map(|lot| lot.id).max().unwrap_or(0) + 1;
        let product_id = shopping.lots[0].product_id;
        shopping.lots.push(ShoppingLot {
            id: next_lot_id,
            product_id,
            store: "Test".to_string(),
            brand: String::new(),
            unit: "paquet".to_string(),
            unit_plural: "paquets".to_string(),
            quantity: 1.0,
            net_quantity: 500.0,
            net_unit: "g".to_string(),
            unit_price: 2.0,
            purchase_date: "2026-12-28".to_string(),
            expiry_date: None,
        });
        let next_event_id = shopping
            .stock_events
            .iter()
            .map(|event| event.id)
            .max()
            .unwrap_or(0)
            + 1;
        shopping.stock_events.push(StockEvent {
            id: next_event_id,
            date: "2026-12-28".to_string(),
            kind: "purchase".to_string(),
            label: "Achat".to_string(),
            product_id,
            items: vec![StockEventItem {
                lot_id: next_lot_id,
                delta: 1.0,
            }],
            menu: None,
            order_id: Some(7),
            reversed: false,
            reverses_event_id: None,
        });
        save_shopping(&mut conn, shopping.clone()).unwrap();

        let mut bad_reversal = shopping.clone();
        let next_reversal_id = next_event_id + 1;
        bad_reversal.stock_events.push(StockEvent {
            id: next_reversal_id,
            date: "2026-12-29".to_string(),
            kind: "reversal".to_string(),
            label: "Annulation".to_string(),
            product_id,
            items: vec![StockEventItem {
                lot_id: next_lot_id,
                delta: -1.0,
            }],
            menu: None,
            order_id: None,
            reversed: false,
            reverses_event_id: Some(next_event_id),
        });
        assert!(save_shopping(&mut conn, bad_reversal).is_err());

        shopping
            .stock_events
            .iter_mut()
            .find(|event| event.id == next_event_id)
            .unwrap()
            .reversed = true;
        shopping.stock_events.push(StockEvent {
            id: next_reversal_id,
            date: "2026-12-29".to_string(),
            kind: "reversal".to_string(),
            label: "Annulation".to_string(),
            product_id,
            items: vec![StockEventItem {
                lot_id: next_lot_id,
                delta: -1.0,
            }],
            menu: None,
            order_id: None,
            reversed: false,
            reverses_event_id: Some(next_event_id),
        });
        shopping
            .lots
            .iter_mut()
            .find(|lot| lot.id == next_lot_id)
            .unwrap()
            .quantity = 0.0;
        save_shopping(&mut conn, shopping).unwrap();
    }

    #[test]
    fn shopping_stock_events_are_seeded_for_existing_lots() {
        let mut conn = seeded_connection();
        let mut shopping = state_of(&conn).shopping;
        shopping.stock_events.clear();
        write_shopping(&conn, &shopping).unwrap();

        init_database(&mut conn).unwrap();
        let migrated = state_of(&conn).shopping;
        let positive_lots = migrated
            .lots
            .iter()
            .filter(|lot| lot.quantity > 1e-9)
            .count();
        assert_eq!(migrated.stock_events.len(), positive_lots);
        assert!(migrated
            .stock_events
            .iter()
            .all(|event| event.kind == "purchase"));
        validate_shopping(&migrated).unwrap();
    }

    #[test]
    fn shopping_state_is_seeded_for_existing_demo_and_cleared_for_blank() {
        let mut conn = seeded_connection();
        conn.execute("DELETE FROM shopping_state", []).unwrap();
        init_database(&mut conn).unwrap();
        assert_eq!(state_of(&conn).shopping.products.len(), 18);

        reset_data(&mut conn, "blank").unwrap();
        let shopping = state_of(&conn).shopping;
        assert!(shopping.products.is_empty());
        assert!(shopping.lots.is_empty());
        assert!(shopping.recipes.is_empty());
        assert!(shopping.menu_slots.is_empty());
        assert_eq!(shopping.monthly_budget, 0.0);

        reset_data(&mut conn, "demo").unwrap();
        assert_eq!(state_of(&conn).shopping.products.len(), 18);
    }

    #[test]
    fn savings_goals_are_saved_and_loaded_with_defaults() {
        let mut conn = seeded_connection();
        let defaults = state_of(&conn).settings;
        assert_eq!(defaults.emergency_savings_months, 6);
        assert_eq!(defaults.emergency_savings_rate, 0.0);
        assert_eq!(defaults.investment_rate, 0.0);

        save_goals(
            &mut conn,
            GoalsInput {
                emergency_savings_months: 9,
                emergency_savings_rate: 12.5,
                investment_rate: 20.0,
            },
        )
        .unwrap();
        let saved = state_of(&conn).settings;
        assert_eq!(saved.emergency_savings_months, 9);
        assert_eq!(saved.emergency_savings_rate, 12.5);
        assert_eq!(saved.investment_rate, 20.0);
    }

    #[test]
    fn shopping_units_are_saved_loaded_and_validated() {
        let mut conn = seeded_connection();
        assert_eq!(
            state_of(&conn).settings.shopping_units,
            vec!["kg", "L", "pièce"]
        );

        save_shopping_units(
            &mut conn,
            ShoppingUnitsInput {
                units: vec![" kg ".to_string(), "pot".to_string()],
            },
        )
        .unwrap();
        assert_eq!(state_of(&conn).settings.shopping_units, vec!["kg", "pot"]);

        assert!(save_shopping_units(&mut conn, ShoppingUnitsInput { units: vec![] }).is_err());
        assert!(save_shopping_units(
            &mut conn,
            ShoppingUnitsInput {
                units: vec!["kg".to_string(), " KG ".to_string()],
            },
        )
        .is_err());
        assert!(save_shopping_units(
            &mut conn,
            ShoppingUnitsInput {
                units: vec![" ".to_string()],
            },
        )
        .is_err());
        assert_eq!(state_of(&conn).settings.shopping_units, vec!["kg", "pot"]);
    }

    #[test]
    fn savings_goals_reject_out_of_range_values() {
        let mut conn = seeded_connection();
        for input in [
            GoalsInput {
                emergency_savings_months: -1,
                emergency_savings_rate: 10.0,
                investment_rate: 20.0,
            },
            GoalsInput {
                emergency_savings_months: 121,
                emergency_savings_rate: 10.0,
                investment_rate: 20.0,
            },
            GoalsInput {
                emergency_savings_months: 6,
                emergency_savings_rate: 100.1,
                investment_rate: 20.0,
            },
            GoalsInput {
                emergency_savings_months: 6,
                emergency_savings_rate: 10.0,
                investment_rate: -0.1,
            },
        ] {
            assert!(save_goals(&mut conn, input).is_err());
        }
    }

    #[test]
    fn month_goals_can_be_saved_updated_and_cleared() {
        let mut conn = seeded_connection();
        save_month_goals(
            &mut conn,
            MonthGoalsInput {
                month: "2027-01".to_string(),
                savings: Some(150.0),
                investment: Some(0.0),
            },
        )
        .unwrap();
        let saved = state_of(&conn).month_goals;
        assert_eq!(saved.len(), 1);
        assert_eq!(saved[0].month, "2027-01");
        assert_eq!(saved[0].savings, Some(150.0));
        assert_eq!(saved[0].investment, Some(0.0));

        save_month_goals(
            &mut conn,
            MonthGoalsInput {
                month: "2027-01".to_string(),
                savings: None,
                investment: Some(40.0),
            },
        )
        .unwrap();
        let updated = state_of(&conn).month_goals;
        assert_eq!(updated[0].savings, None);
        assert_eq!(updated[0].investment, Some(40.0));

        save_month_goals(
            &mut conn,
            MonthGoalsInput {
                month: "2027-01".to_string(),
                savings: None,
                investment: None,
            },
        )
        .unwrap();
        assert!(state_of(&conn).month_goals.is_empty());
    }

    #[test]
    fn month_goals_reject_negative_values() {
        let mut conn = seeded_connection();
        for input in [
            MonthGoalsInput {
                month: "2027-01".to_string(),
                savings: Some(-1.0),
                investment: None,
            },
            MonthGoalsInput {
                month: "2027-01".to_string(),
                savings: None,
                investment: Some(-0.01),
            },
            MonthGoalsInput {
                month: "2027-01".to_string(),
                savings: Some(f64::NAN),
                investment: None,
            },
        ] {
            assert!(save_month_goals(&mut conn, input).is_err());
        }
    }

    #[test]
    fn changing_an_initial_balance_preserves_the_current_balance_equation() {
        let mut conn = seeded_connection();
        let before = state_of(&conn);
        let checking_before = before
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .clone();
        save_account(
            &mut conn,
            AccountInput {
                id: Some(1),
                name: "Compte courant".to_string(),
                kind: "checking".to_string(),
                provider: "BoursoBank".to_string(),
                initial_balance: 4000.0,
                note: "Compte du quotidien".to_string(),
            },
        )
        .unwrap();
        let after = state_of(&conn);
        let checking_after = after
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap();
        assert_eq!(checking_after.initial_balance, 4000.0);
        assert_eq!(
            checking_after.balance,
            checking_before.balance + (4000.0 - checking_before.initial_balance)
        );
    }

    #[test]
    fn a_new_account_starts_at_its_initial_balance() {
        let mut conn = seeded_connection();
        save_account(
            &mut conn,
            AccountInput {
                id: None,
                name: "Compte test".to_string(),
                kind: "checking".to_string(),
                provider: String::new(),
                initial_balance: 500.0,
                note: String::new(),
            },
        )
        .unwrap();
        let state = state_of(&conn);
        let account = state
            .accounts
            .iter()
            .find(|account| account.name == "Compte test")
            .unwrap();
        assert_eq!(account.initial_balance, 500.0);
        assert_eq!(account.balance, 500.0);
    }

    #[test]
    fn legacy_accounts_receive_initial_balances_on_migration() {
        let mut conn = seeded_connection();
        conn.execute("ALTER TABLE accounts DROP COLUMN initial_balance", [])
            .unwrap();
        init_database(&mut conn).unwrap();
        let state = state_of(&conn);
        let checking = state
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap();
        assert!((checking.initial_balance - 3059.96).abs() < 0.005);
        assert_eq!(checking.balance, 3240.0);
    }

    #[test]
    fn legacy_cash_only_other_envelopes_become_provisions() {
        let mut conn = Connection::open_in_memory().unwrap();
        configure_connection(&conn).unwrap();
        conn.execute_batch(
            "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             INSERT INTO settings(key, value) VALUES ('initialized', '1');
             CREATE TABLE envelopes (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               name TEXT NOT NULL,
               kind TEXT NOT NULL CHECK (kind IN ('pea', 'av', 'cto', 'other')),
               provider TEXT NOT NULL DEFAULT '',
               contributions REAL NOT NULL DEFAULT 0
             );
             CREATE TABLE supports (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               envelope_id INTEGER NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
               name TEXT NOT NULL,
               value REAL NOT NULL DEFAULT 0,
               color TEXT NOT NULL DEFAULT '#5f8771',
               is_cash INTEGER NOT NULL DEFAULT 0
             );
             INSERT INTO envelopes(id, name, kind, provider, contributions) VALUES
               (1, 'Impôt', 'other', '', 300),
               (2, 'Autre placement', 'other', '', 500);
             INSERT INTO supports(envelope_id, name, value, color, is_cash) VALUES
               (1, 'Liquidités', 300, '#c9d8cc', 1),
               (2, 'Actions', 500, '#5f8771', 0);",
        )
        .unwrap();

        init_database(&mut conn).unwrap();
        let envelopes = query_envelopes(&conn).unwrap();
        assert_eq!(envelopes.len(), 2);
        let provision = envelopes.iter().find(|envelope| envelope.id == 1).unwrap();
        assert_eq!(provision.kind, "provision");
        assert_eq!(provision.supports.len(), 1);
        let placement = envelopes.iter().find(|envelope| envelope.id == 2).unwrap();
        assert_eq!(placement.kind, "other");
        let accounts = query_accounts(&conn).unwrap();
        assert_eq!(accounts.len(), 1);
        assert_eq!(accounts[0].kind, "checking");
        assert_eq!(accounts[0].balance, 300.0);
        assert_eq!(provision.account_id, Some(accounts[0].id));
        assert_eq!(compute_net_worth(&conn).unwrap(), 500.0);

        let mut check = conn.prepare("PRAGMA foreign_key_check").unwrap();
        assert!(check.query([]).unwrap().next().unwrap().is_none());
    }

    #[test]
    fn provision_earmarks_holder_account_without_changing_net_worth() {
        let mut conn = seeded_connection();
        let net_worth_before = compute_net_worth(&conn).unwrap();
        let before = state_of(&conn);
        let checking_before = before
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance;
        let savings_before = before
            .accounts
            .iter()
            .find(|account| account.id == 2)
            .unwrap()
            .balance;

        save_envelope_full(&mut conn, provision_input("Impôt", 1, 300.0)).unwrap();
        let state = state_of(&conn);
        let provision = state
            .envelopes
            .iter()
            .find(|envelope| envelope.kind == "provision")
            .unwrap();
        assert_eq!(provision.account_id, Some(1));
        assert_eq!(
            provision
                .supports
                .iter()
                .map(|support| support.value)
                .sum::<f64>(),
            300.0
        );
        assert_eq!(
            state
                .accounts
                .iter()
                .find(|account| account.id == 1)
                .unwrap()
                .balance,
            checking_before
        );
        assert_eq!(compute_net_worth(&conn).unwrap(), net_worth_before);

        let provision_id = provision.id;
        let transfer = |source: i64, amount: f64| TransactionInput {
            id: None,
            date: "2026-12-28".to_string(),
            label: "Provision".to_string(),
            amount,
            kind: "transfer".to_string(),
            category_id: None,
            account_id: source,
            to_account_id: None,
            to_envelope_id: Some(provision_id),
            credit_id: None,
            note: String::new(),
            recurring: false,
        };

        save_transaction(&mut conn, transfer(1, 100.0)).unwrap();
        let state = state_of(&conn);
        assert_eq!(
            state
                .accounts
                .iter()
                .find(|account| account.id == 1)
                .unwrap()
                .balance,
            checking_before
        );
        let provision = state
            .envelopes
            .iter()
            .find(|envelope| envelope.id == provision_id)
            .unwrap();
        assert_eq!(
            provision
                .supports
                .iter()
                .map(|support| support.value)
                .sum::<f64>(),
            400.0
        );
        assert_eq!(compute_net_worth(&conn).unwrap(), net_worth_before);

        save_transaction(&mut conn, transfer(2, 50.0)).unwrap();
        let state = state_of(&conn);
        assert_eq!(
            state
                .accounts
                .iter()
                .find(|account| account.id == 1)
                .unwrap()
                .balance,
            checking_before + 50.0
        );
        assert_eq!(
            state
                .accounts
                .iter()
                .find(|account| account.id == 2)
                .unwrap()
                .balance,
            savings_before - 50.0
        );
        assert_eq!(compute_net_worth(&conn).unwrap(), net_worth_before);
    }

    #[test]
    fn legacy_provision_is_attached_and_account_balance_is_restored() {
        let mut conn = seeded_connection();
        let net_worth_before = compute_net_worth(&conn).unwrap();
        let before = state_of(&conn);
        let checking = before
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .clone();

        conn.execute(
            "INSERT INTO envelopes(id, name, kind, provider, contributions)
             VALUES (100, 'Impôt', 'provision', '', 300)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO supports(envelope_id, name, value, color, is_cash)
             VALUES (100, 'Liquidités', 300, '#c9d8cc', 1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO transactions(date, label, amount, kind, account_id, to_envelope_id)
             VALUES ('2026-12-20', 'Provision', 300, 'transfer', 1, 100)",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE accounts SET balance = ROUND(balance - 300, 2) WHERE id = 1",
            [],
        )
        .unwrap();

        init_database(&mut conn).unwrap();
        let state = state_of(&conn);
        let provision = state
            .envelopes
            .iter()
            .find(|envelope| envelope.id == 100)
            .unwrap();
        assert_eq!(provision.account_id, Some(1));
        let checking_after = state
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap();
        assert_eq!(checking_after.balance, checking.balance);
        assert_eq!(checking_after.initial_balance, checking.initial_balance);
        assert_eq!(compute_net_worth(&conn).unwrap(), net_worth_before);
    }

    #[test]
    fn account_with_provision_cannot_be_deleted_or_retyped() {
        let mut conn = seeded_connection();
        reset_data(&mut conn, "blank").unwrap();
        save_account(
            &mut conn,
            AccountInput {
                id: None,
                name: "Compte".to_string(),
                kind: "checking".to_string(),
                provider: String::new(),
                initial_balance: 1000.0,
                note: String::new(),
            },
        )
        .unwrap();
        let state = state_of(&conn);
        let account_id = state.accounts[0].id;
        save_envelope_full(&mut conn, provision_input("Impôt", account_id, 300.0)).unwrap();

        assert!(delete_account(&mut conn, account_id).is_err());
        assert!(save_account(
            &mut conn,
            AccountInput {
                id: Some(account_id),
                name: "Compte".to_string(),
                kind: "vehicle".to_string(),
                provider: String::new(),
                initial_balance: 1000.0,
                note: String::new(),
            },
        )
        .is_err());
    }

    #[test]
    fn provision_holder_changes_only_before_it_is_funded() {
        let mut conn = seeded_connection();
        reset_data(&mut conn, "blank").unwrap();
        save_account(
            &mut conn,
            AccountInput {
                id: None,
                name: "Compte".to_string(),
                kind: "checking".to_string(),
                provider: String::new(),
                initial_balance: 1000.0,
                note: String::new(),
            },
        )
        .unwrap();
        save_account(
            &mut conn,
            AccountInput {
                id: None,
                name: "Livret".to_string(),
                kind: "savings".to_string(),
                provider: String::new(),
                initial_balance: 500.0,
                note: String::new(),
            },
        )
        .unwrap();
        let state = state_of(&conn);
        let checking_id = state
            .accounts
            .iter()
            .find(|account| account.name == "Compte")
            .unwrap()
            .id;
        let savings_id = state
            .accounts
            .iter()
            .find(|account| account.name == "Livret")
            .unwrap()
            .id;
        save_envelope_full(&mut conn, provision_input("Impôt", checking_id, 300.0)).unwrap();
        let state = state_of(&conn);
        let provision = state
            .envelopes
            .iter()
            .find(|envelope| envelope.kind == "provision")
            .unwrap();
        let mut edit = provision_input("Impôt", savings_id, 300.0);
        edit.id = Some(provision.id);
        save_envelope_full(&mut conn, edit).unwrap();

        let state = state_of(&conn);
        assert_eq!(
            state
                .envelopes
                .iter()
                .find(|envelope| envelope.id == provision.id)
                .unwrap()
                .account_id,
            Some(savings_id)
        );
        assert_eq!(
            state
                .accounts
                .iter()
                .find(|account| account.id == checking_id)
                .unwrap()
                .balance,
            700.0
        );
        assert_eq!(
            state
                .accounts
                .iter()
                .find(|account| account.id == savings_id)
                .unwrap()
                .balance,
            800.0
        );

        save_transaction(
            &mut conn,
            TransactionInput {
                id: None,
                date: "2026-12-28".to_string(),
                label: "Provision".to_string(),
                amount: 100.0,
                kind: "transfer".to_string(),
                category_id: None,
                account_id: savings_id,
                to_account_id: None,
                to_envelope_id: Some(provision.id),
                credit_id: None,
                note: String::new(),
                recurring: false,
            },
        )
        .unwrap();
        let mut edit_back = provision_input("Impôt", checking_id, 400.0);
        edit_back.id = Some(provision.id);
        assert!(save_envelope_full(&mut conn, edit_back).is_err());
    }

    #[test]
    fn expense_moves_balance_and_can_be_edited_and_deleted() {
        let mut conn = seeded_connection();
        let before = compute_net_worth(&conn).unwrap();
        save_transaction(&mut conn, expense("Test", 10.0, 2, 1, None)).unwrap();
        let after = state_of(&conn);
        assert_eq!(
            after
                .accounts
                .iter()
                .find(|account| account.id == 1)
                .unwrap()
                .balance,
            3230.0
        );
        assert_eq!(compute_net_worth(&conn).unwrap(), before);
        let id: i64 = conn
            .query_row(
                "SELECT id FROM transactions WHERE label = 'Test'",
                [],
                |row| row.get(0),
            )
            .unwrap();

        let mut update = expense("Test", 20.0, 2, 1, None);
        update.id = Some(id);
        save_transaction(&mut conn, update).unwrap();
        assert_eq!(
            state_of(&conn)
                .accounts
                .iter()
                .find(|account| account.id == 1)
                .unwrap()
                .balance,
            3220.0
        );

        delete_transaction(&mut conn, id).unwrap();
        assert_eq!(
            state_of(&conn)
                .accounts
                .iter()
                .find(|account| account.id == 1)
                .unwrap()
                .balance,
            3240.0
        );
        assert_eq!(compute_net_worth(&conn).unwrap(), before);
    }

    #[test]
    fn import_transactions_updates_balance_categories_and_deduplicates() {
        let mut conn = seeded_connection();
        let before = state_of(&conn);
        let balance_before = before
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance;
        let input = import_input(
            vec![
                ImportTransactionInput {
                    date: "2026-10-05".to_string(),
                    label: "Salaire".to_string(),
                    amount: 1200.0,
                    key: "csv-1|salaire".to_string(),
                    category_id: None,
                },
                ImportTransactionInput {
                    date: "2026-10-06".to_string(),
                    label: "Boulangerie".to_string(),
                    amount: -8.1,
                    key: "csv-1|boulangerie".to_string(),
                    category_id: Some(2),
                },
            ],
            false,
        );

        import_transactions(&mut conn, input.clone()).unwrap();
        let after = state_of(&conn);
        let account_after = after
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap();
        assert!((account_after.balance - (balance_before + 1200.0 - 8.1)).abs() < 0.005);
        let imported: Vec<&Transaction> = after
            .transactions
            .iter()
            .filter(|transaction| {
                transaction.import_source.as_deref() == Some("Société Générale (CSV)")
            })
            .collect();
        assert_eq!(imported.len(), 2);
        let salary = imported
            .iter()
            .find(|transaction| transaction.label == "Salaire")
            .unwrap();
        assert_eq!(salary.kind, "income");
        assert_eq!(salary.category_id, Some(14));
        assert_eq!(salary.amount, 1200.0);
        assert_eq!(salary.import_key.as_deref(), Some("csv-1|salaire"));
        let bread = imported
            .iter()
            .find(|transaction| transaction.label == "Boulangerie")
            .unwrap();
        assert_eq!(bread.kind, "expense");
        assert_eq!(bread.category_id, Some(2));
        assert_eq!(bread.amount, 8.1);

        import_transactions(&mut conn, input).unwrap();
        let after_again = state_of(&conn);
        assert_eq!(after_again.transactions.len(), after.transactions.len());
        assert_eq!(
            after_again
                .accounts
                .iter()
                .find(|account| account.id == 1)
                .unwrap()
                .balance,
            account_after.balance
        );
    }

    #[test]
    fn importing_can_preserve_the_current_balance() {
        let mut conn = seeded_connection();
        let before = state_of(&conn);
        let account_before = before
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .clone();

        import_transactions(
            &mut conn,
            import_input(
                vec![ImportTransactionInput {
                    date: "2026-10-07".to_string(),
                    label: "Prime".to_string(),
                    amount: 250.0,
                    key: "csv-1|prime".to_string(),
                    category_id: None,
                }],
                true,
            ),
        )
        .unwrap();

        let after = state_of(&conn);
        let account_after = after
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap();
        assert!((account_after.balance - account_before.balance).abs() < 0.005);
        assert!(
            (account_after.initial_balance - (account_before.initial_balance - 250.0)).abs()
                < 0.005
        );
    }

    #[test]
    fn import_rejects_a_category_of_the_wrong_kind() {
        let mut conn = seeded_connection();
        let input = ImportInput {
            account_id: 1,
            expense_category_id: 14,
            income_category_id: 9,
            source: "Import CSV".to_string(),
            keep_balance: false,
            transactions: Vec::new(),
        };
        assert!(import_transactions(&mut conn, input).is_err());
    }

    #[test]
    fn import_rejects_a_row_category_of_the_wrong_kind() {
        let mut conn = seeded_connection();
        let input = import_input(
            vec![ImportTransactionInput {
                date: "2026-10-08".to_string(),
                label: "Boulangerie".to_string(),
                amount: -8.1,
                key: "csv-1|boulangerie-category".to_string(),
                category_id: Some(14),
            }],
            false,
        );
        assert!(import_transactions(&mut conn, input).is_err());
    }

    #[test]
    fn transfer_to_envelope_changes_cash_contributions_and_support() {
        let mut conn = seeded_connection();
        let before = state_of(&conn);
        let input = TransactionInput {
            id: None,
            date: "2026-12-28".to_string(),
            label: "Versement test".to_string(),
            amount: 100.0,
            kind: "transfer".to_string(),
            category_id: None,
            account_id: 1,
            to_account_id: None,
            to_envelope_id: Some(1),
            credit_id: None,
            note: String::new(),
            recurring: false,
        };
        save_transaction(&mut conn, input).unwrap();
        let after = state_of(&conn);
        assert_eq!(
            after
                .accounts
                .iter()
                .find(|account| account.id == 1)
                .unwrap()
                .balance,
            3140.0
        );
        let pea = after
            .envelopes
            .iter()
            .find(|envelope| envelope.id == 1)
            .unwrap();
        let pea_before = before
            .envelopes
            .iter()
            .find(|envelope| envelope.id == 1)
            .unwrap();
        assert_eq!(pea.contributions, pea_before.contributions + 100.0);
        let cash_after = pea
            .supports
            .iter()
            .find(|support| support.is_cash)
            .unwrap()
            .value;
        let cash_before = pea_before
            .supports
            .iter()
            .find(|support| support.is_cash)
            .unwrap()
            .value;
        assert_eq!(cash_after, cash_before + 100.0);

        let id: i64 = conn
            .query_row(
                "SELECT id FROM transactions WHERE label = 'Versement test'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        delete_transaction(&mut conn, id).unwrap();
        assert_eq!(
            state_of(&conn)
                .accounts
                .iter()
                .find(|account| account.id == 1)
                .unwrap()
                .balance,
            3240.0
        );
    }

    #[test]
    fn credit_payment_reduces_remaining_and_is_reversed_on_delete() {
        let mut conn = seeded_connection();
        let before = state_of(&conn);
        let credit_before = before
            .credits
            .iter()
            .find(|credit| credit.id == 1)
            .unwrap()
            .remaining;
        save_transaction(&mut conn, expense("Échéance test", 212.0, 8, 1, Some(1))).unwrap();
        let after = state_of(&conn);
        let credit_after = after
            .credits
            .iter()
            .find(|credit| credit.id == 1)
            .unwrap()
            .remaining;
        assert!(credit_after < credit_before);
        let id: i64 = conn
            .query_row(
                "SELECT id FROM transactions WHERE label = 'Échéance test'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        delete_transaction(&mut conn, id).unwrap();
        let restored = state_of(&conn);
        assert_eq!(
            restored
                .credits
                .iter()
                .find(|credit| credit.id == 1)
                .unwrap()
                .remaining,
            credit_before
        );
    }

    #[test]
    fn budgets_can_be_saved_for_a_new_month() {
        let mut conn = seeded_connection();
        save_budget(
            &mut conn,
            BudgetInput {
                month: "2027-01".to_string(),
                expected_income: 3300.0,
                lines: vec![
                    BudgetLineInput {
                        category_id: 1,
                        amount: 950.0,
                    },
                    BudgetLineInput {
                        category_id: 2,
                        amount: 500.0,
                    },
                ],
            },
        )
        .unwrap();
        let state = state_of(&conn);
        let plan = state
            .month_plans
            .iter()
            .find(|plan| plan.month == "2027-01")
            .unwrap();
        assert_eq!(plan.expected_income, 3300.0);
        assert!(!plan.fixed_included);
        assert_eq!(
            state
                .budgets
                .iter()
                .filter(|line| line.month == "2027-01")
                .count(),
            2
        );
    }

    #[test]
    fn legacy_month_plans_default_to_fixed_included() {
        let mut conn = seeded_connection();
        conn.execute("ALTER TABLE month_plans DROP COLUMN fixed_included", [])
            .unwrap();

        init_database(&mut conn).unwrap();
        assert!(column_exists(&conn, "month_plans", "fixed_included").unwrap());
        assert!(state_of(&conn)
            .month_plans
            .iter()
            .all(|plan| plan.fixed_included));
    }

    #[test]
    fn category_used_by_operations_cannot_be_deleted() {
        let mut conn = seeded_connection();
        let error = delete_category(
            &mut conn,
            CategoryDeleteInput {
                id: 2,
                reassign_to: None,
            },
        )
        .unwrap_err()
        .to_string();
        assert!(error.contains("utilisée"));
    }

    #[test]
    fn deleting_a_used_category_reassigns_operations_and_budgets() {
        let mut conn = seeded_connection();
        let before = state_of(&conn);
        let moved_count = before
            .transactions
            .iter()
            .filter(|transaction| transaction.category_id == Some(2))
            .count();
        let target_budget = before
            .budgets
            .iter()
            .find(|budget| budget.month == "2026-12" && budget.category_id == 1)
            .unwrap()
            .amount;
        let moved_budget = before
            .budgets
            .iter()
            .find(|budget| budget.month == "2026-12" && budget.category_id == 2)
            .unwrap()
            .amount;
        let target_transactions = before
            .transactions
            .iter()
            .filter(|transaction| transaction.category_id == Some(1))
            .count();

        delete_category(
            &mut conn,
            CategoryDeleteInput {
                id: 2,
                reassign_to: Some(1),
            },
        )
        .unwrap();
        let after = state_of(&conn);

        assert!(!after.categories.iter().any(|category| category.id == 2));
        assert_eq!(
            after
                .transactions
                .iter()
                .filter(|transaction| transaction.category_id == Some(1))
                .count(),
            target_transactions + moved_count
        );
        assert_eq!(
            after
                .budgets
                .iter()
                .find(|budget| budget.month == "2026-12" && budget.category_id == 1)
                .unwrap()
                .amount,
            target_budget + moved_budget
        );
        assert!(!after.budgets.iter().any(|budget| budget.category_id == 2));
    }

    #[test]
    fn category_reassignment_requires_the_same_kind() {
        let mut conn = seeded_connection();
        let error = delete_category(
            &mut conn,
            CategoryDeleteInput {
                id: 2,
                reassign_to: Some(10),
            },
        )
        .unwrap_err()
        .to_string();
        assert!(error.contains("même type"));
    }

    #[test]
    fn category_withholding_flag_is_saved_only_for_expenses() {
        let mut conn = seeded_connection();
        save_category(
            &mut conn,
            CategoryInput {
                id: None,
                name: "Prélèvements test".to_string(),
                kind: "expense".to_string(),
                color: "#c06a55".to_string(),
                withholding: true,
            },
        )
        .unwrap();
        let created = state_of(&conn)
            .categories
            .into_iter()
            .find(|category| category.name == "Prélèvements test")
            .unwrap();
        assert!(created.withholding);

        save_category(
            &mut conn,
            CategoryInput {
                id: Some(created.id),
                name: "Prélèvements test".to_string(),
                kind: "income".to_string(),
                color: "#c06a55".to_string(),
                withholding: true,
            },
        )
        .unwrap();
        let retyped = state_of(&conn)
            .categories
            .into_iter()
            .find(|category| category.name == "Prélèvements test")
            .unwrap();
        assert!(!retyped.withholding);
    }

    #[test]
    fn legacy_social_contribution_categories_become_withholding() {
        let mut conn = seeded_connection();
        conn.execute(
            "UPDATE categories SET name = 'Social contributions' WHERE id = 2",
            [],
        )
        .unwrap();
        conn.execute("ALTER TABLE categories DROP COLUMN withholding", [])
            .unwrap();

        init_database(&mut conn).unwrap();

        let categories = state_of(&conn).categories;
        assert!(
            categories
                .iter()
                .find(|category| category.id == 2)
                .unwrap()
                .withholding
        );
        assert!(
            !categories
                .iter()
                .find(|category| category.id == 1)
                .unwrap()
                .withholding
        );
    }

    #[test]
    fn backup_creates_a_readable_sqlite_file() {
        let conn = seeded_connection();
        let directory =
            std::env::temp_dir().join(format!("sillage-backup-test-{}", std::process::id()));
        let path = export_backup(&conn, &directory).unwrap();
        let backup = Connection::open(&path).unwrap();
        let count: i64 = backup
            .query_row("SELECT COUNT(*) FROM categories", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 14);
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn posting_a_recurrence_records_the_operation_and_advances_the_date() {
        let mut conn = seeded_connection();
        let before = state_of(&conn);
        let checking_before = before
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance;
        save_recurrence(&mut conn, recurrence_input("Loyer test", "2026-12-28")).unwrap();
        let recurrence = state_of(&conn)
            .recurrences
            .into_iter()
            .find(|recurrence| recurrence.label == "Loyer test")
            .unwrap();

        post_recurrence(&mut conn, recurrence.id).unwrap();
        let after = state_of(&conn);
        let checking_after = after
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance;
        assert_eq!(checking_after, checking_before - 100.0);
        assert_eq!(after.transactions.len(), before.transactions.len() + 1);
        let generated = after
            .transactions
            .iter()
            .find(|transaction| transaction.recurrence_id == Some(recurrence.id))
            .unwrap();
        assert_eq!(generated.date, "2026-12-28");
        assert_eq!(generated.amount, 100.0);
        assert!(generated.recurring);
        let advanced = after
            .recurrences
            .iter()
            .find(|item| item.id == recurrence.id)
            .unwrap();
        assert_eq!(advanced.next_date, "2027-01-28");
        assert!(advanced.active);
    }

    #[test]
    fn recurrence_created_from_an_operation_links_it_without_duplicating() {
        let mut conn = seeded_connection();
        let before = state_of(&conn);
        let source = before
            .transactions
            .iter()
            .find(|transaction| {
                transaction.kind == "expense" && transaction.recurrence_id.is_none()
            })
            .unwrap()
            .clone();
        let mut input = recurrence_input("Depuis une opération", "2027-01-28");
        input.amount = source.amount;
        input.kind = source.kind.clone();
        input.category_id = source.category_id;
        input.account_id = source.account_id;
        input.note = source.note.clone();
        input.source_transaction_id = Some(source.id);

        save_recurrence(&mut conn, input).unwrap();

        let after = state_of(&conn);
        assert_eq!(after.recurrences.len(), before.recurrences.len() + 1);
        assert_eq!(after.transactions.len(), before.transactions.len());
        let recurrence = after
            .recurrences
            .iter()
            .find(|recurrence| recurrence.label == "Depuis une opération")
            .unwrap();
        let linked = after
            .transactions
            .iter()
            .find(|transaction| transaction.id == source.id)
            .unwrap();
        assert_eq!(linked.recurrence_id, Some(recurrence.id));
        assert!(linked.recurring);
    }

    #[test]
    fn recorded_operation_is_linked_to_its_pending_recurrence() {
        let mut conn = seeded_connection();
        let mut recurrence = recurrence_input("Assurance test", "2027-02-15");
        recurrence.amount = 123.45;
        save_recurrence(&mut conn, recurrence).unwrap();

        let mut operation = expense("Assurance test", 123.45, 1, 1, None);
        operation.date = "2027-02-15".to_string();
        save_transaction(&mut conn, operation).unwrap();

        let after = state_of(&conn);
        let stored = after
            .recurrences
            .iter()
            .find(|recurrence| recurrence.label == "Assurance test")
            .unwrap();
        let linked = after
            .transactions
            .iter()
            .find(|transaction| transaction.label == "Assurance test")
            .unwrap();
        assert_eq!(linked.recurrence_id, Some(stored.id));
        assert!(linked.recurring);
        assert_eq!(stored.next_date, "2027-03-15");
    }

    #[test]
    fn a_new_recurrence_adopts_an_operation_already_recorded_on_its_due_date() {
        let mut conn = seeded_connection();
        let mut operation = expense("Échéance déjà saisie", 88.0, 1, 1, None);
        operation.date = "2027-01-20".to_string();
        save_transaction(&mut conn, operation).unwrap();
        let transaction_id = state_of(&conn)
            .transactions
            .iter()
            .find(|transaction| transaction.label == "Échéance déjà saisie")
            .unwrap()
            .id;

        let mut recurrence = recurrence_input("Échéance déjà saisie", "2027-01-20");
        recurrence.amount = 88.0;
        save_recurrence(&mut conn, recurrence).unwrap();

        let after = state_of(&conn);
        let stored = after
            .recurrences
            .iter()
            .find(|recurrence| recurrence.label == "Échéance déjà saisie")
            .unwrap();
        let linked = after
            .transactions
            .iter()
            .find(|transaction| transaction.id == transaction_id)
            .unwrap();
        assert_eq!(linked.recurrence_id, Some(stored.id));
        assert!(linked.recurring);
        assert_eq!(stored.next_date, "2027-02-20");
    }

    #[test]
    fn startup_links_operations_already_recorded_for_several_due_dates() {
        let mut conn = seeded_connection();
        let mut recurrence = recurrence_input("Loyer rapproché", "2027-03-10");
        recurrence.amount = 99.9;
        save_recurrence(&mut conn, recurrence).unwrap();

        for date in ["2027-03-10", "2027-04-10"] {
            let input = TransactionInput {
                id: None,
                date: date.to_string(),
                label: "Loyer rapproché".to_string(),
                amount: 99.9,
                kind: "expense".to_string(),
                category_id: Some(1),
                account_id: 1,
                to_account_id: None,
                to_envelope_id: None,
                credit_id: None,
                note: String::new(),
                recurring: false,
            };
            let transaction = transaction_from_input(0, &input);
            insert_transaction(&conn, &transaction).unwrap();
        }
        init_database(&mut conn).unwrap();

        let after = state_of(&conn);
        let stored = after
            .recurrences
            .iter()
            .find(|recurrence| recurrence.label == "Loyer rapproché")
            .unwrap();
        assert_eq!(stored.next_date, "2027-05-10");
        let linked: Vec<_> = after
            .transactions
            .iter()
            .filter(|transaction| transaction.label == "Loyer rapproché")
            .collect();
        assert_eq!(linked.len(), 2);
        assert!(linked.iter().all(
            |transaction| transaction.recurrence_id == Some(stored.id) && transaction.recurring
        ));
    }

    #[test]
    fn reconciliation_ignores_operations_that_do_not_match_the_recurrence() {
        let mut conn = seeded_connection();
        let recurrence = recurrence_input("Abonnement test", "2027-02-15");
        save_recurrence(&mut conn, recurrence).unwrap();

        let mut operation = expense("Abonnement test", 90.0, 1, 1, None);
        operation.date = "2027-02-15".to_string();
        save_transaction(&mut conn, operation).unwrap();

        let after = state_of(&conn);
        let stored = after
            .recurrences
            .iter()
            .find(|recurrence| recurrence.label == "Abonnement test")
            .unwrap();
        assert_eq!(stored.next_date, "2027-02-15");
        let unlinked = after
            .transactions
            .iter()
            .find(|transaction| transaction.label == "Abonnement test")
            .unwrap();
        assert_eq!(unlinked.recurrence_id, None);
    }

    #[test]
    fn recurrence_from_an_operation_requires_a_later_due_date() {
        let mut conn = seeded_connection();
        let source = state_of(&conn)
            .transactions
            .into_iter()
            .find(|transaction| {
                transaction.kind == "expense" && transaction.recurrence_id.is_none()
            })
            .unwrap();
        let mut input = recurrence_input("Échéance trop tôt", &source.date);
        input.amount = source.amount;
        input.kind = source.kind.clone();
        input.category_id = source.category_id;
        input.account_id = source.account_id;
        input.source_transaction_id = Some(source.id);

        let error = save_recurrence(&mut conn, input).unwrap_err().to_string();
        assert!(error.contains("postérieure"));
    }

    #[test]
    fn posting_due_recurrences_skips_paused_ones() {
        let mut conn = seeded_connection();
        let before = state_of(&conn);
        let today = Local::now().date_naive();
        let due_date = (today - Duration::days(2)).format("%Y-%m-%d").to_string();

        save_recurrence(&mut conn, recurrence_input("Échéance due", &due_date)).unwrap();
        let mut paused = recurrence_input("Échéance en pause", &due_date);
        paused.active = false;
        save_recurrence(&mut conn, paused).unwrap();

        post_due_recurrences(&mut conn).unwrap();
        let after = state_of(&conn);
        assert_eq!(after.transactions.len(), before.transactions.len() + 1);
        assert!(after
            .transactions
            .iter()
            .any(|transaction| transaction.label == "Échéance due"));
        assert!(!after
            .transactions
            .iter()
            .any(|transaction| transaction.label == "Échéance en pause"));
        let paused_after = after
            .recurrences
            .iter()
            .find(|recurrence| recurrence.label == "Échéance en pause")
            .unwrap();
        assert_eq!(paused_after.next_date, due_date);
        let due_after = after
            .recurrences
            .iter()
            .find(|recurrence| recurrence.label == "Échéance due")
            .unwrap();
        assert!(due_after.next_date > today.format("%Y-%m-%d").to_string());
    }

    #[test]
    fn recurrence_classification_is_saved_and_legacy_rows_default_to_fixed() {
        let mut conn = seeded_connection();
        let mut variable = recurrence_input("Courses variables", "2026-12-28");
        variable.fixed = false;
        save_recurrence(&mut conn, variable).unwrap();
        let stored = state_of(&conn)
            .recurrences
            .into_iter()
            .find(|recurrence| recurrence.label == "Courses variables")
            .unwrap();
        assert!(!stored.fixed);

        let mut credit = recurrence_input("Échéance crédit", "2026-12-28");
        credit.credit_id = Some(1);
        credit.fixed = false;
        save_recurrence(&mut conn, credit).unwrap();
        let credit_recurrence = state_of(&conn)
            .recurrences
            .into_iter()
            .find(|recurrence| recurrence.label == "Échéance crédit")
            .unwrap();
        assert!(credit_recurrence.fixed);

        conn.execute("ALTER TABLE recurrences DROP COLUMN fixed", [])
            .unwrap();
        init_database(&mut conn).unwrap();
        assert!(column_exists(&conn, "recurrences", "fixed").unwrap());
        assert!(state_of(&conn)
            .recurrences
            .iter()
            .all(|recurrence| recurrence.fixed));
    }

    #[test]
    fn a_paused_recurrence_cannot_be_posted() {
        let mut conn = seeded_connection();
        let mut input = recurrence_input("En pause", "2026-12-28");
        input.active = false;
        save_recurrence(&mut conn, input).unwrap();
        let recurrence = state_of(&conn)
            .recurrences
            .into_iter()
            .find(|recurrence| recurrence.label == "En pause")
            .unwrap();
        let error = post_recurrence(&mut conn, recurrence.id)
            .unwrap_err()
            .to_string();
        assert!(error.contains("pause"));
    }

    #[test]
    fn deleting_a_recurrence_keeps_its_operations() {
        let mut conn = seeded_connection();
        save_recurrence(&mut conn, recurrence_input("À supprimer", "2026-12-28")).unwrap();
        let recurrence = state_of(&conn)
            .recurrences
            .into_iter()
            .find(|recurrence| recurrence.label == "À supprimer")
            .unwrap();
        post_recurrence(&mut conn, recurrence.id).unwrap();
        let count_before = state_of(&conn).transactions.len();

        delete_recurrence(&mut conn, recurrence.id).unwrap();
        let after = state_of(&conn);
        assert_eq!(after.transactions.len(), count_before);
        let operation = after
            .transactions
            .iter()
            .find(|transaction| transaction.label == "À supprimer")
            .unwrap();
        assert_eq!(operation.recurrence_id, None);
        assert!(operation.recurring);
    }

    #[test]
    fn legacy_recurring_operations_are_migrated() {
        let mut conn = seeded_connection();
        conn.execute_batch(
            "UPDATE transactions SET recurrence_id = NULL;
             DELETE FROM recurrences;
             DELETE FROM settings WHERE key = 'recurrences_migrated';",
        )
        .unwrap();
        init_database(&mut conn).unwrap();
        let state = state_of(&conn);
        assert!(!state.recurrences.is_empty());
        assert!(state
            .transactions
            .iter()
            .filter(|transaction| transaction.recurring)
            .all(|transaction| transaction.recurrence_id.is_some()));
    }

    #[test]
    fn a_database_without_recurrences_gets_the_schema_on_open() {
        let mut conn = seeded_connection();
        conn.execute_batch(
            "DROP INDEX IF EXISTS idx_transactions_recurrence;
             ALTER TABLE transactions DROP COLUMN recurrence_id;
             DROP TABLE recurrences;
             DELETE FROM settings WHERE key = 'recurrences_migrated';",
        )
        .unwrap();

        init_database(&mut conn).unwrap();
        let state = state_of(&conn);
        assert!(!state.recurrences.is_empty());
        assert!(column_exists(&conn, "transactions", "recurrence_id").unwrap());
    }

    #[test]
    fn legacy_transactions_receive_import_columns() {
        let mut conn = seeded_connection();
        conn.execute_batch(
            "DROP INDEX IF EXISTS idx_transactions_import_key;
             ALTER TABLE transactions DROP COLUMN import_source;
             ALTER TABLE transactions DROP COLUMN import_key;",
        )
        .unwrap();

        init_database(&mut conn).unwrap();
        assert!(column_exists(&conn, "transactions", "import_source").unwrap());
        assert!(column_exists(&conn, "transactions", "import_key").unwrap());
        let index_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master
                 WHERE type = 'index' AND name = 'idx_transactions_import_key'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(index_count, 1);
    }

    #[test]
    fn legacy_nutrition_table_receives_micronutrient_columns() {
        let mut conn = seeded_connection();
        conn.execute_batch(
            "ALTER TABLE nutrition_entries DROP COLUMN calcium_mg;
             ALTER TABLE nutrition_entries DROP COLUMN iron_mg;
             ALTER TABLE nutrition_entries DROP COLUMN magnesium_mg;
             ALTER TABLE nutrition_entries DROP COLUMN potassium_mg;
             ALTER TABLE nutrition_entries DROP COLUMN vitamin_c_mg;
             ALTER TABLE nutrition_entries DROP COLUMN vitamin_e_mg;
             ALTER TABLE nutrition_entries DROP COLUMN vitamin_d_ug;",
        )
        .unwrap();

        init_database(&mut conn).unwrap();
        for column in [
            "calcium_mg",
            "iron_mg",
            "magnesium_mg",
            "potassium_mg",
            "vitamin_c_mg",
            "vitamin_e_mg",
            "vitamin_d_ug",
        ] {
            assert!(column_exists(&conn, "nutrition_entries", column).unwrap());
        }
    }

    #[test]
    fn une_base_existante_reimporte_les_micronutriments() {
        let mut conn = seeded_connection();
        conn.execute(
            "UPDATE settings SET value = '2025-11-03' WHERE key = 'ciqual_version'",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE nutrition_entries
             SET calcium_mg = NULL, vitamin_c_mg = NULL
             WHERE source = 'ciqual' AND source_id = '20023'",
            [],
        )
        .unwrap();

        init_database(&mut conn).unwrap();
        let calcium: Option<f64> = conn
            .query_row(
                "SELECT calcium_mg FROM nutrition_entries
                 WHERE source = 'ciqual' AND source_id = '20023'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(calcium, Some(46.0));
    }

    #[test]
    fn default_account_is_saved_checked_and_cleared() {
        let mut conn = seeded_connection();
        assert_eq!(state_of(&conn).settings.default_account_id, None);

        set_default_account(&mut conn, Some(1)).unwrap();
        assert_eq!(state_of(&conn).settings.default_account_id, Some(1));

        // Un bien ne peut pas recevoir d’opérations : il ne peut pas être le compte par défaut.
        assert!(set_default_account(&mut conn, Some(5)).is_err());

        save_account(
            &mut conn,
            AccountInput {
                id: None,
                name: "Compte temporaire".to_string(),
                kind: "checking".to_string(),
                provider: String::new(),
                initial_balance: 100.0,
                note: String::new(),
            },
        )
        .unwrap();
        let temporary_id = state_of(&conn)
            .accounts
            .iter()
            .find(|account| account.name == "Compte temporaire")
            .unwrap()
            .id;
        set_default_account(&mut conn, Some(temporary_id)).unwrap();
        assert_eq!(
            state_of(&conn).settings.default_account_id,
            Some(temporary_id)
        );

        delete_account(&mut conn, temporary_id).unwrap();
        assert_eq!(state_of(&conn).settings.default_account_id, None);

        set_default_account(&mut conn, None).unwrap();
        assert_eq!(state_of(&conn).settings.default_account_id, None);
    }

    #[test]
    fn legacy_shopping_payload_is_migrated_to_packaging_on_lots() {
        let legacy = r#"{
          "products": [{
            "id": 1,
            "name": "Pâtes",
            "category": "food",
            "unit": "paquet",
            "unitPlural": "paquets",
            "nutritionId": null,
            "netQuantity": 500.0,
            "netUnit": "g"
          }],
          "lots": [{
            "id": 1,
            "productId": 1,
            "store": "E.Leclerc",
            "quantity": 2.0,
            "unitPrice": 1.5,
            "purchaseDate": "2026-01-01",
            "expiryDate": null
          }],
          "recipes": [{
            "id": 1,
            "name": "Recette",
            "kind": "plat",
            "servings": 2.0,
            "description": "",
            "ingredients": [{ "productId": 1, "quantity": 0.5 }]
          }],
          "menuSlots": [],
          "monthlyBudget": 0.0,
          "planOverrides": [{
            "month": "2026-01",
            "productId": 1,
            "quantity": 4.0,
            "store": null,
            "included": true
          }],
          "orderOverrides": [],
          "orderDiscounts": [],
          "orders": [{
            "id": 1,
            "startDate": "2026-01-01",
            "createdAt": "2026-01-01",
            "validatedAt": null,
            "lines": [{
              "productId": 1,
              "store": "E.Leclerc",
              "quantity": 1.0,
              "unitPrice": 1.5,
              "added": false
            }],
            "discounts": []
          }],
          "stockEvents": [{
            "id": 1,
            "date": "2026-01-01",
            "kind": "purchase",
            "label": "Achat",
            "productId": 1,
            "items": [{ "lotId": 1, "delta": 2.0 }],
            "menu": null,
            "orderId": null,
            "reversed": false,
            "reversesEventId": null
          }]
        }"#;
        let state = migrate_shopping_payload(legacy).unwrap();
        assert_eq!(state.category_configs.len(), 4);
        assert!(state.category_used_in_recipes("food"));
        assert!(!state.category_used_in_menus("chat"));
        let product = state.products.first().unwrap();
        assert_eq!(product.description, "");
        let lot = state.lots.first().unwrap();
        assert_eq!(lot.unit, "paquet");
        assert_eq!(lot.unit_plural, "paquets");
        assert_eq!(lot.net_quantity, 500.0);
        assert_eq!(lot.net_unit, "g");
        let ingredient = state.recipes[0].ingredients.first().unwrap();
        assert_eq!(ingredient.unit, "g");
        assert_eq!(ingredient.quantity, 250.0);
        assert_eq!(state.plan_overrides[0].quantity, Some(2000.0));
        let line = state.orders[0].lines.first().unwrap();
        assert_eq!(line.unit, "paquet");
        assert_eq!(line.net_unit, "g");
        assert_eq!(line.net_quantity, 500.0);
        assert_eq!(line.quantity, 1.0);
        validate_shopping(&state).unwrap();
    }

    #[test]
    fn shopping_category_configs_are_seeded_and_validated() {
        let mut conn = seeded_connection();
        let shopping = state_of(&conn).shopping;
        assert_eq!(shopping.category_configs.len(), 4);
        assert!(shopping.category_used_in_recipes("food"));
        assert!(!shopping.category_used_in_menus("chat"));

        let mut custom = shopping.clone();
        custom
            .category_configs
            .push(crate::models::ShoppingCategoryConfig {
                id: "custom".to_string(),
                name: "Custom".to_string(),
                color: "#123456".to_string(),
                used_in_recipes: true,
                used_in_menus: false,
            });
        save_shopping(&mut conn, custom).unwrap();
        let loaded = state_of(&conn).shopping;
        assert!(loaded.category_used_in_recipes("custom"));
        assert!(!loaded.category_used_in_menus("custom"));

        let mut no_recipes = shopping.clone();
        no_recipes
            .category_configs
            .iter_mut()
            .find(|category| category.id == "food")
            .unwrap()
            .used_in_recipes = false;
        assert!(save_shopping(&mut conn, no_recipes).is_err());

        let mut no_menus = shopping;
        no_menus
            .category_configs
            .iter_mut()
            .find(|category| category.id == "food")
            .unwrap()
            .used_in_menus = false;
        assert!(save_shopping(&mut conn, no_menus).is_err());
    }
}
