use super::finance::{
    advance_recurrence_date, recurring_transaction_key, row_to_transaction, TRANSACTION_COLUMNS,
};
use super::schema::{schema_version, set_schema_version, CURRENT_SCHEMA_VERSION};
use super::{get_setting, set_setting};
use crate::models::Transaction;
use anyhow::{bail, Context, Result};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::BTreeMap;

pub(crate) fn column_exists(conn: &Connection, table: &str, column: &str) -> Result<bool> {
    let mut statement = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let names = statement.query_map([], |row| row.get::<_, String>(1))?;
    for name in names {
        if name? == column {
            return Ok(true);
        }
    }
    Ok(false)
}

pub(crate) fn initialize_initial_balances(conn: &Connection) -> Result<()> {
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

pub(crate) fn migrate_schema(conn: &mut Connection) -> Result<()> {
    let version = schema_version(conn)?;
    if version > CURRENT_SCHEMA_VERSION {
        bail!(
            "Cette base de données a été créée par une version plus récente de Sillage (schéma v{version}). Mettez l’application à jour avant de l’ouvrir."
        );
    }
    if version >= CURRENT_SCHEMA_VERSION {
        return Ok(());
    }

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
    migrate_detach_provisions(conn)?;
    migrate_net_worth_basis(conn)?;
    migrate_nutrition_entries_v2(conn)?;
    set_schema_version(conn, CURRENT_SCHEMA_VERSION)?;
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

pub(crate) fn migrate_detach_provisions(conn: &mut Connection) -> Result<()> {
    if !column_exists(conn, "envelopes", "account_id")? {
        return Ok(());
    }

    let tx = conn.transaction()?;
    // Une provision n'est plus hébergée par un compte : sa valeur sort du solde
    // du compte qui la portait avant la suppression de la colonne.
    tx.execute(
        "UPDATE accounts
         SET balance = ROUND(balance - COALESCE((
           SELECT SUM(s.value)
           FROM envelopes e
           JOIN supports s ON s.envelope_id = e.id
           WHERE e.kind = 'provision' AND e.account_id = accounts.id
         ), 0), 2)
         WHERE id IN (
           SELECT DISTINCT account_id
           FROM envelopes
           WHERE kind = 'provision' AND account_id IS NOT NULL
         )",
        [],
    )
    .context("sortie des provisions des comptes impossible")?;
    tx.execute("ALTER TABLE envelopes DROP COLUMN account_id", [])
        .context("suppression du compte hébergeur des provisions impossible")?;
    tx.commit()?;
    Ok(())
}

fn migrate_nutrition_entries_v2(conn: &mut Connection) -> Result<()> {
    let definition: Option<String> = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'nutrition_entries'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    let has_custom = definition
        .as_deref()
        .map(|sql| sql.contains("'custom'"))
        .unwrap_or(true);
    let has_food_state = column_exists(conn, "nutrition_entries", "food_state")?;
    if has_custom && has_food_state {
        return Ok(());
    }

    let food_state_select = if has_food_state {
        "food_state"
    } else {
        "'unknown'"
    };
    let tx = conn.transaction()?;
    tx.execute_batch(&format!(
        "DROP TABLE IF EXISTS nutrition_entries_new;
         CREATE TABLE nutrition_entries_new (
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
           details TEXT NOT NULL DEFAULT '{{}}',
           fetched_at TEXT,
           updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
           UNIQUE(source, source_id)
         );
         INSERT INTO nutrition_entries_new(
           id, source, source_id, name, search_name, brand, quantity, group_name, basis,
           food_state, energy_kcal, energy_kj, water_g, protein_g, carbohydrate_g, fat_g,
           sugars_g, fiber_g, salt_g, sodium_mg, calcium_mg, iron_mg, magnesium_mg,
           potassium_mg, vitamin_c_mg, vitamin_e_mg, vitamin_d_ug, details, fetched_at, updated_at
         )
         SELECT
           id, source, source_id, name, search_name, brand, quantity, group_name, basis,
           {food_state_select}, energy_kcal, energy_kj, water_g, protein_g, carbohydrate_g, fat_g,
           sugars_g, fiber_g, salt_g, sodium_mg, calcium_mg, iron_mg, magnesium_mg,
           potassium_mg, vitamin_c_mg, vitamin_e_mg, vitamin_d_ug, details, fetched_at, updated_at
         FROM nutrition_entries;
         DROP TABLE nutrition_entries;
         ALTER TABLE nutrition_entries_new RENAME TO nutrition_entries;
         CREATE INDEX IF NOT EXISTS idx_nutrition_search_name ON nutrition_entries(search_name);"
    ))
    .context("migration de la table nutrition_entries impossible")?;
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

pub(crate) fn migrate_recurring_transactions(conn: &mut Connection) -> Result<()> {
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
