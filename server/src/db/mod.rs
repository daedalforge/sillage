mod demo;
mod finance;
mod migrations;
mod schema;
mod shopping;

#[cfg(test)]
mod tests;

use crate::models::*;
use anyhow::{bail, Context, Result};
use chrono::Local;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub use finance::{
    delete_account, delete_category, delete_credit, delete_envelope, delete_recurrence,
    delete_transaction, import_transactions, post_due_recurrences, post_recurrence, save_account,
    save_budget, save_category, save_credit, save_envelope, save_envelope_full, save_goals,
    save_month_goals, save_recurrence, save_settings, save_transaction, set_default_account,
    set_recurrence_active, skip_recurrence,
};
pub use shopping::{query_shopping as query_shopping_state, save_shopping, save_shopping_order};

use demo::{insert_default_categories, insert_demo};
use finance::{
    load_settings, query_accounts, query_budgets, query_categories, query_credits, query_envelopes,
    query_month_goals, query_month_plans, query_recurrences, query_snapshots, query_transactions,
    reconcile_recurrence_occurrences,
};
pub(crate) use finance::{validate_date, validate_month};
use migrations::{migrate_recurring_transactions, migrate_schema};
use schema::{
    clear_all, create_schema, schema_version, set_schema_version, CURRENT_SCHEMA_VERSION,
};
use shopping::{ensure_shopping_state, query_shopping, write_shopping};

pub(crate) const CASH_KINDS: [&str; 3] = ["checking", "savings", "cash"];
pub(crate) const ACCOUNT_KINDS: [&str; 6] = [
    "checking",
    "savings",
    "cash",
    "vehicle",
    "property",
    "other_asset",
];
pub(crate) const ENVELOPE_KINDS: [&str; 5] = ["pea", "av", "cto", "other", "provision"];

pub(crate) fn round2(value: f64) -> f64 {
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
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .with_context(|| format!("création du dossier {} impossible", parent.display()))?;
        }
    }
    let conn = Connection::open(path)
        .with_context(|| format!("ouverture de la base impossible : {}", path.display()))?;
    configure_connection(&conn)?;
    Ok(conn)
}

/// Ouvre une base SQLite chiffrée au repos avec SQLCipher (AES-256).
pub fn open_encrypted_database(path: &Path, hex_key: &str) -> Result<Connection> {
    if hex_key.len() != 64 || !hex_key.bytes().all(|b| b.is_ascii_hexdigit()) {
        bail!("Clé SQLCipher invalide : 64 caractères hexadécimaux attendus.");
    }
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .with_context(|| format!("création du dossier {} impossible", parent.display()))?;
        }
    }
    let conn = Connection::open(path).with_context(|| {
        format!(
            "ouverture de la base chiffrée impossible : {}",
            path.display()
        )
    })?;
    #[cfg(unix)]
    if path.exists() {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    conn.execute_batch(&format!("PRAGMA key = \"x'{hex_key}'\";"))
        .context("application de la clé SQLCipher impossible")?;
    let _: i64 = conn
        .query_row("SELECT COUNT(*) FROM sqlite_master", [], |row| row.get(0))
        .context("clé de chiffrement invalide ou base de données illisible")?;
    configure_connection(&conn)?;
    Ok(conn)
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

pub(crate) fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()?)
}

pub(crate) fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO settings(key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub(crate) fn delete_setting(conn: &Connection, key: &str) -> Result<()> {
    conn.execute("DELETE FROM settings WHERE key = ?1", params![key])?;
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

/// Initialise la base dédiée d’un compte utilisateur web (espace vierge avec catégories par défaut).
pub fn init_user_database(conn: &mut Connection, profile_name: &str) -> Result<()> {
    create_schema(conn)?;
    migrate_schema(conn)?;
    crate::nutrition::seed_ciqual(conn)?;
    if !is_initialized(conn)? {
        let clean_name = profile_name.trim();
        let effective_name = if clean_name.is_empty() {
            "Mon espace"
        } else {
            clean_name
        };
        let tx = conn.transaction()?;
        clear_all(&tx)?;
        insert_default_categories(&tx)?;
        set_setting(&tx, "demo_mode", "0")?;
        set_setting(&tx, "profile_name", effective_name)?;
        write_shopping(&tx, &ShoppingState::default())?;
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

pub fn load_state(
    conn: &Connection,
    database_label: &Path,
    backup_label: &Path,
) -> Result<AppState> {
    let now = Local::now();
    let shopping = query_shopping(conn)?;
    let nutrition = crate::nutrition::query_referenced_entries(conn, &shopping)?;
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
        database_path: database_label.to_string_lossy().to_string(),
        backup_directory: backup_label.to_string_lossy().to_string(),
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

fn unique_backup_path(backup_dir: &Path, prefix: &str) -> PathBuf {
    let stamp = Local::now().format("%Y%m%d-%H%M%S");
    let first = backup_dir.join(format!("{prefix}-{stamp}.db"));
    if !first.exists() {
        return first;
    }
    let mut counter = 2;
    loop {
        let candidate = backup_dir.join(format!("{prefix}-{stamp}-{counter}.db"));
        if !candidate.exists() {
            return candidate;
        }
        counter += 1;
    }
}

fn export_backup_with_prefix(conn: &Connection, backup_dir: &Path, prefix: &str) -> Result<String> {
    fs::create_dir_all(backup_dir).with_context(|| {
        format!(
            "création du dossier de sauvegarde impossible : {}",
            backup_dir.display()
        )
    })?;
    let path = unique_backup_path(backup_dir, prefix);
    let path_text = path.to_string_lossy().to_string();
    conn.execute("VACUUM INTO ?1", params![path_text])
        .context("écriture de la sauvegarde impossible")?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }
    Ok(path.to_string_lossy().to_string())
}

pub fn export_backup(conn: &Connection, backup_dir: &Path) -> Result<String> {
    export_backup_with_prefix(conn, backup_dir, "sillage")
}

struct TempFileGuard(PathBuf);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

/// Exporte une copie SQLite standard non chiffrée en mémoire (pour téléchargement navigateur),
/// même lorsque la base active sur le serveur est chiffrée avec SQLCipher.
pub fn export_plaintext_backup(conn: &Connection) -> Result<Vec<u8>> {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let temp_path =
        std::env::temp_dir().join(format!("sillage-export-{}-{stamp}.db", std::process::id()));
    let _ = fs::remove_file(&temp_path);
    let _guard = TempFileGuard(temp_path.clone());

    let version = schema_version(conn)?;
    let temp_text = temp_path.to_string_lossy().to_string();
    conn.execute("ATTACH DATABASE ?1 AS plaintext KEY ''", params![temp_text])
        .context("préparation de l’export SQLite impossible")?;

    let export_result = (|| -> Result<()> {
        conn.query_row("SELECT sqlcipher_export('plaintext')", [], |_| Ok(()))
            .context("export SQLCipher vers SQLite standard impossible")?;
        conn.execute_batch(&format!("PRAGMA plaintext.user_version = {version};"))
            .context("écriture de la version du schéma exporté impossible")?;
        Ok(())
    })();

    let detach_result = conn.execute_batch("DETACH DATABASE plaintext;");
    export_result?;
    detach_result.context("fermeture de la base exportée impossible")?;

    fs::read(&temp_path).context("lecture du fichier d’export temporaire impossible")
}

fn validate_backup_database(source: &Connection) -> Result<()> {
    let integrity: String = source
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .context("Le fichier sélectionné n’est pas une base SQLite lisible.")?;
    if integrity.to_lowercase() != "ok" {
        bail!("La sauvegarde est corrompue ({integrity}).");
    }

    let version = schema_version(source)?;
    if version > CURRENT_SCHEMA_VERSION {
        bail!(
            "Cette sauvegarde provient d’une version plus récente de Sillage (schéma v{version}). Mettez l’application à jour avant de la restaurer."
        );
    }

    for table in ["settings", "categories", "accounts", "transactions"] {
        let found: i64 = source.query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
            params![table],
            |row| row.get(0),
        )?;
        if found == 0 {
            bail!("Ce fichier SQLite ne correspond pas à une sauvegarde Sillage valide.");
        }
    }
    Ok(())
}

fn quote_ident(ident: &str) -> String {
    format!("\"{}\"", ident.replace('"', "\"\""))
}

fn copy_attached_plain_schema_and_data(conn: &mut Connection, source_version: i32) -> Result<()> {
    conn.execute_batch("PRAGMA foreign_keys = OFF;")?;

    let copy_res = (|| -> Result<()> {
        let tx = conn.transaction()?;

        let existing_objects: Vec<(String, String)> = {
            let mut stmt = tx.prepare(
                "SELECT type, name FROM main.sqlite_master
                 WHERE type IN ('view', 'trigger', 'index', 'table')
                   AND name NOT LIKE 'sqlite_%'
                 ORDER BY CASE type
                   WHEN 'trigger' THEN 0
                   WHEN 'view' THEN 1
                   WHEN 'index' THEN 2
                   ELSE 3
                 END",
            )?;
            let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
            let mut out = Vec::new();
            for row in rows {
                out.push(row?);
            }
            out
        };

        for (kind, name) in existing_objects {
            if kind == "index" {
                let is_auto: i64 = tx.query_row(
                    "SELECT COUNT(*) FROM main.sqlite_master WHERE type = 'index' AND name = ?1 AND sql IS NULL",
                    params![name],
                    |r| r.get(0),
                )?;
                if is_auto > 0 {
                    continue;
                }
            }
            let quoted = quote_ident(&name);
            tx.execute_batch(&format!(
                "DROP {} IF EXISTS main.{quoted};",
                kind.to_uppercase()
            ))?;
        }

        let source_ddls: Vec<(String, String, String)> = {
            let mut stmt = tx.prepare(
                "SELECT type, name, sql FROM restore_src.sqlite_master
                 WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
                 ORDER BY CASE type
                   WHEN 'table' THEN 0
                   WHEN 'index' THEN 1
                   WHEN 'view' THEN 2
                   ELSE 3
                 END",
            )?;
            let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
            let mut out = Vec::new();
            for row in rows {
                out.push(row?);
            }
            out
        };

        let mut table_names = Vec::new();
        for (kind, name, sql) in &source_ddls {
            if kind == "table" {
                tx.execute_batch(sql)
                    .with_context(|| format!("recréation de la table {name} impossible"))?;
                table_names.push(name.clone());
            }
        }

        for table in &table_names {
            let quoted = quote_ident(table);
            tx.execute_batch(&format!(
                "INSERT INTO main.{quoted} SELECT * FROM restore_src.{quoted};"
            ))
            .with_context(|| format!("copie des données de la table {table} impossible"))?;
        }

        for (kind, name, sql) in &source_ddls {
            if kind != "table" {
                tx.execute_batch(sql)
                    .with_context(|| format!("recréation de {kind} {name} impossible"))?;
            }
        }

        tx.commit()?;
        set_schema_version(conn, source_version)?;
        Ok(())
    })();

    let _ = conn.execute_batch("PRAGMA foreign_keys = ON;");
    copy_res
}

pub fn export_encrypted_safety_backup(
    conn: &Connection,
    backup_dir: &Path,
    hex_key: &str,
) -> Result<String> {
    export_encrypted_safety_backup_with_prefix(
        conn,
        backup_dir,
        hex_key,
        "sillage-avant-restauration",
    )
}

pub fn export_encrypted_safety_backup_with_prefix(
    conn: &Connection,
    backup_dir: &Path,
    hex_key: &str,
    prefix: &str,
) -> Result<String> {
    if hex_key.len() != 64 || !hex_key.bytes().all(|b| b.is_ascii_hexdigit()) {
        bail!("Clé SQLCipher invalide.");
    }
    fs::create_dir_all(backup_dir).with_context(|| {
        format!(
            "création du dossier de sauvegarde impossible : {}",
            backup_dir.display()
        )
    })?;
    let path = unique_backup_path(backup_dir, prefix);
    let path_text = path.to_string_lossy().to_string();
    let version = schema_version(conn)?;
    let attach_sql = format!("ATTACH DATABASE ?1 AS safety_db KEY \"x'{hex_key}'\"");
    conn.execute(&attach_sql, params![path_text])
        .context("création de la copie de sécurité chiffrée impossible")?;
    let res = (|| -> Result<()> {
        conn.query_row("SELECT sqlcipher_export('safety_db')", [], |_| Ok(()))
            .context("écriture de la copie de sécurité chiffrée impossible")?;
        conn.execute_batch(&format!("PRAGMA safety_db.user_version = {version};"))?;
        Ok(())
    })();
    let detach = conn.execute_batch("DETACH DATABASE safety_db;");
    res?;
    detach.context("fermeture de la copie de sécurité chiffrée impossible")?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }
    Ok(path.to_string_lossy().to_string())
}

pub fn restore_backup(
    conn: &mut Connection,
    backup_bytes: &[u8],
    backup_dir: &Path,
) -> Result<String> {
    restore_backup_internal(conn, backup_bytes, backup_dir, None)
}

pub fn restore_encrypted_backup(
    conn: &mut Connection,
    backup_bytes: &[u8],
    backup_dir: &Path,
    hex_key: &str,
) -> Result<String> {
    restore_backup_internal(conn, backup_bytes, backup_dir, Some(hex_key))
}

fn restore_backup_internal(
    conn: &mut Connection,
    backup_bytes: &[u8],
    backup_dir: &Path,
    encryption_hex_key: Option<&str>,
) -> Result<String> {
    const SQLITE_MAGIC: &[u8; 16] = b"SQLite format 3\0";
    if backup_bytes.len() < SQLITE_MAGIC.len() || &backup_bytes[..16] != SQLITE_MAGIC {
        bail!("Le fichier sélectionné n’est pas une sauvegarde SQLite valide.");
    }

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let temp_path =
        std::env::temp_dir().join(format!("sillage-restore-{}-{stamp}.db", std::process::id()));
    fs::write(&temp_path, backup_bytes)
        .context("lecture temporaire de la sauvegarde impossible")?;
    let _guard = TempFileGuard(temp_path.clone());

    let source_version = {
        let source = Connection::open_with_flags(&temp_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .context("Impossible d’ouvrir le fichier de sauvegarde.")?;
        validate_backup_database(&source)?;
        schema_version(&source)?
    };

    let safety_backup_path = match encryption_hex_key {
        Some(hex_key) => export_encrypted_safety_backup(conn, backup_dir, hex_key)?,
        None => export_backup_with_prefix(conn, backup_dir, "sillage-avant-restauration")?,
    };

    let temp_text = temp_path.to_string_lossy().to_string();
    conn.execute(
        "ATTACH DATABASE ?1 AS restore_src KEY ''",
        params![temp_text],
    )
    .context("attachement de la sauvegarde impossible")?;

    let copy_result = copy_attached_plain_schema_and_data(conn, source_version);
    let detach_result = conn.execute_batch("DETACH DATABASE restore_src;");
    copy_result?;
    detach_result.context("détachement de la sauvegarde impossible")?;

    configure_connection(conn)?;
    init_database(conn)?;
    Ok(safety_backup_path)
}
