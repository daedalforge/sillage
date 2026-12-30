mod db;
mod models;
mod nutrition;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use models::{
    AccountInput, AppState, BudgetInput, CategoryDeleteInput, CategoryInput, CreditInput,
    CustomNutritionInput, EnvelopeFullInput, EnvelopeInput, GoalsInput, ImportInput,
    MonthGoalsInput, NutritionEntry, RecurrenceInput, ResetInput, RestoreBackupResult,
    SettingsInput, ShoppingState, TransactionInput,
};
use rusqlite::Connection;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{Manager, State};

pub struct DbState {
    conn: Mutex<Connection>,
    db_path: PathBuf,
    backup_dir: PathBuf,
    export_dir: PathBuf,
}

fn lock_connection(db: &DbState) -> Result<std::sync::MutexGuard<'_, Connection>, String> {
    db.conn
        .lock()
        .map_err(|_| "La base de données est momentanément indisponible.".to_string())
}

fn load_from(db: &DbState, conn: &Connection) -> Result<AppState, String> {
    db::load_state(conn, &db.db_path, &db.backup_dir).map_err(|error| error.to_string())
}

fn run_mutation(
    db: &DbState,
    action: impl FnOnce(&mut Connection) -> anyhow::Result<()>,
) -> Result<AppState, String> {
    let mut conn = lock_connection(db)?;
    action(&mut conn).map_err(|error| error.to_string())?;
    load_from(db, &conn)
}

#[tauri::command]
fn load_state(db: State<'_, DbState>) -> Result<AppState, String> {
    let conn = lock_connection(&db)?;
    load_from(&db, &conn)
}

#[tauri::command]
fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn open_release_url(url: String) -> Result<(), String> {
    const PREFIX: &str = "https://github.com/daedalforge/sillage/releases/";
    if !url.starts_with(PREFIX) {
        return Err("URL de mise à jour non autorisée.".to_string());
    }
    std::process::Command::new("xdg-open")
        .arg(&url)
        .spawn()
        .map_err(|error| format!("Impossible d’ouvrir le navigateur : {error}"))?;
    Ok(())
}

#[tauri::command]
fn can_self_update() -> bool {
    std::env::var_os("APPIMAGE").is_some()
}

#[tauri::command]
fn save_category(input: CategoryInput, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::save_category(conn, input))
}

#[tauri::command]
fn delete_category(input: CategoryDeleteInput, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::delete_category(conn, input))
}

#[tauri::command]
fn save_account(input: AccountInput, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::save_account(conn, input))
}

#[tauri::command]
fn delete_account(id: i64, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::delete_account(conn, id))
}

#[tauri::command]
fn save_credit(input: CreditInput, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::save_credit(conn, input))
}

#[tauri::command]
fn delete_credit(id: i64, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::delete_credit(conn, id))
}

#[tauri::command]
fn save_envelope(input: EnvelopeInput, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::save_envelope(conn, input))
}

#[tauri::command]
fn save_envelope_full(
    input: EnvelopeFullInput,
    db: State<'_, DbState>,
) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::save_envelope_full(conn, input))
}

#[tauri::command]
fn delete_envelope(id: i64, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::delete_envelope(conn, id))
}

#[tauri::command]
fn save_transaction(input: TransactionInput, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::save_transaction(conn, input))
}

#[tauri::command]
fn delete_transaction(id: i64, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::delete_transaction(conn, id))
}

#[tauri::command]
fn import_transactions(input: ImportInput, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::import_transactions(conn, input))
}

#[tauri::command]
fn save_recurrence(input: RecurrenceInput, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::save_recurrence(conn, input))
}

#[tauri::command]
fn delete_recurrence(id: i64, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::delete_recurrence(conn, id))
}

#[tauri::command]
fn set_recurrence_active(
    id: i64,
    active: bool,
    db: State<'_, DbState>,
) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::set_recurrence_active(conn, id, active))
}

#[tauri::command]
fn post_recurrence(id: i64, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::post_recurrence(conn, id))
}

#[tauri::command]
fn skip_recurrence(id: i64, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::skip_recurrence(conn, id))
}

#[tauri::command]
fn post_due_recurrences(db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, db::post_due_recurrences)
}

#[tauri::command]
fn save_budget(input: BudgetInput, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::save_budget(conn, input))
}

#[tauri::command]
fn save_settings(input: SettingsInput, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::save_settings(conn, input))
}

#[tauri::command]
fn save_goals(input: GoalsInput, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::save_goals(conn, input))
}

#[tauri::command]
fn save_month_goals(input: MonthGoalsInput, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::save_month_goals(conn, input))
}

#[tauri::command]
fn set_default_account(id: Option<i64>, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::set_default_account(conn, id))
}

#[tauri::command]
fn reset_data(input: ResetInput, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::reset_data(conn, &input.mode))
}

#[tauri::command]
fn export_backup(db: State<'_, DbState>) -> Result<String, String> {
    let conn = lock_connection(&db)?;
    db::export_backup(&conn, &db.backup_dir).map_err(|error| error.to_string())
}

#[tauri::command]
fn restore_backup(data: String, db: State<'_, DbState>) -> Result<RestoreBackupResult, String> {
    let bytes = decode_export_data(&data)?;
    let mut conn = lock_connection(&db)?;
    let safety_backup_path =
        db::restore_backup(&mut conn, &bytes, &db.backup_dir).map_err(|error| error.to_string())?;
    let state = load_from(&db, &conn)?;
    Ok(RestoreBackupResult {
        state,
        safety_backup_path,
    })
}

fn decode_export_data(data: &str) -> Result<Vec<u8>, String> {
    BASE64
        .decode(data.trim())
        .map_err(|_| "Le contenu de l’export est invalide.".to_string())
}

fn export_filename(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("").trim();
    let cleaned: String = base
        .chars()
        .filter(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.')
        })
        .collect();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        "bon-de-commande.txt".to_string()
    } else {
        cleaned
    }
}

fn unique_export_path(dir: &Path, filename: &str) -> PathBuf {
    let candidate = dir.join(filename);
    if !candidate.exists() {
        return candidate;
    }
    let (stem, extension) = match filename.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() => (stem, format!(".{extension}")),
        _ => (filename, String::new()),
    };
    let mut counter = 2;
    loop {
        let candidate = dir.join(format!("{stem}-{counter}{extension}"));
        if !candidate.exists() {
            return candidate;
        }
        counter += 1;
    }
}

fn write_export_file(export_dir: &Path, filename: &str, data: &str) -> Result<String, String> {
    let bytes = decode_export_data(data)?;
    if bytes.is_empty() {
        return Err("Le fichier exporté est vide.".to_string());
    }
    fs::create_dir_all(export_dir).map_err(|error| {
        format!(
            "Création du dossier d’export impossible ({}) : {error}",
            export_dir.display()
        )
    })?;
    let path = unique_export_path(export_dir, &export_filename(filename));
    fs::write(&path, bytes).map_err(|error| {
        format!(
            "Écriture du fichier exporté impossible ({}) : {error}",
            path.display()
        )
    })?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn save_order_export(
    filename: String,
    data: String,
    db: State<'_, DbState>,
) -> Result<String, String> {
    write_export_file(&db.export_dir, &filename, &data)
}

#[tauri::command]
fn save_shopping(shopping: ShoppingState, db: State<'_, DbState>) -> Result<AppState, String> {
    run_mutation(&db, |conn| db::save_shopping(conn, shopping))
}

#[tauri::command]
fn save_shopping_order(
    order_id: i64,
    shopping: ShoppingState,
    transactions: Vec<TransactionInput>,
    db: State<'_, DbState>,
) -> Result<AppState, String> {
    run_mutation(&db, |conn| {
        db::save_shopping_order(conn, order_id, shopping, transactions)
    })
}

#[tauri::command]
fn search_nutrition(
    query: String,
    state_filter: Option<String>,
    source_filter: Option<String>,
    db: State<'_, DbState>,
) -> Result<Vec<NutritionEntry>, String> {
    let conn = lock_connection(&db)?;
    nutrition::search_filtered(
        &conn,
        &query,
        state_filter.as_deref(),
        source_filter.as_deref(),
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
fn nutrition_variants(
    entry_id: i64,
    db: State<'_, DbState>,
) -> Result<Vec<NutritionEntry>, String> {
    let conn = lock_connection(&db)?;
    nutrition::variants(&conn, entry_id).map_err(|error| error.to_string())
}

#[tauri::command]
fn save_custom_nutrition(
    input: CustomNutritionInput,
    db: State<'_, DbState>,
) -> Result<NutritionEntry, String> {
    let mut conn = lock_connection(&db)?;
    nutrition::save_custom(&mut conn, input).map_err(|error| error.to_string())
}

#[tauri::command]
fn delete_custom_nutrition(id: i64, db: State<'_, DbState>) -> Result<(), String> {
    let mut conn = lock_connection(&db)?;
    let shopping = db::query_shopping_state(&conn).map_err(|error| error.to_string())?;
    nutrition::delete_custom(&mut conn, id, &shopping).map_err(|error| error.to_string())
}

#[tauri::command]
async fn search_openfoodfacts(
    query: String,
    db: State<'_, DbState>,
) -> Result<Vec<NutritionEntry>, String> {
    let candidates = nutrition::fetch_openfoodfacts(&query)
        .await
        .map_err(|error| error.to_string())?;
    let mut conn = lock_connection(&db)?;
    nutrition::upsert_openfoodfacts(&mut conn, candidates).map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            fs::create_dir_all(&data_dir)?;
            let db_path = data_dir.join("sillage.db");
            let mut conn = db::open_database(&db_path)?;
            db::init_database(&mut conn)?;
            let documents_dir = app
                .path()
                .document_dir()
                .unwrap_or_else(|_| data_dir.clone());
            let backup_dir = documents_dir.join("Sillage").join("Sauvegardes");
            let export_dir = app
                .path()
                .download_dir()
                .unwrap_or_else(|_| documents_dir.join("Sillage"));
            app.manage(DbState {
                conn: Mutex::new(conn),
                db_path,
                backup_dir,
                export_dir,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_state,
            app_version,
            open_release_url,
            can_self_update,
            save_category,
            delete_category,
            save_account,
            delete_account,
            save_credit,
            delete_credit,
            save_envelope,
            save_envelope_full,
            delete_envelope,
            save_transaction,
            delete_transaction,
            import_transactions,
            save_recurrence,
            delete_recurrence,
            set_recurrence_active,
            post_recurrence,
            skip_recurrence,
            post_due_recurrences,
            save_budget,
            save_settings,
            save_goals,
            save_month_goals,
            set_default_account,
            reset_data,
            save_shopping,
            save_shopping_order,
            search_nutrition,
            nutrition_variants,
            save_custom_nutrition,
            delete_custom_nutrition,
            search_openfoodfacts,
            export_backup,
            restore_backup,
            save_order_export,
        ])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de Sillage");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("sillage-export-{name}-{stamp}"))
    }

    #[test]
    fn ecrit_un_export_dans_le_dossier_choisi() {
        let dir = temp_dir("write");
        let result = write_export_file(&dir, "bon-de-commande-2026-12-28.txt", "SGVsbG8=").unwrap();
        let path = PathBuf::from(&result);
        assert_eq!(path.parent(), Some(dir.as_path()));
        assert_eq!(fs::read_to_string(&path).unwrap(), "Hello");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn ajoute_un_suffixe_sans_ecraser_un_export_existant() {
        let dir = temp_dir("unique");
        let first = write_export_file(&dir, "bon.pdf", "SGVsbG8=").unwrap();
        let second = write_export_file(&dir, "bon.pdf", "V29ybGQ=").unwrap();
        assert!(first.ends_with("bon.pdf"));
        assert!(second.ends_with("bon-2.pdf"));
        assert_eq!(fs::read_to_string(second).unwrap(), "World");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn neutralise_les_chemins_dans_le_nom_de_fichier() {
        let dir = temp_dir("traversal");
        let result = write_export_file(&dir, "../../evasion.txt", "SGVsbG8=").unwrap();
        let path = PathBuf::from(result);
        assert_eq!(path.parent(), Some(dir.as_path()));
        assert!(path.ends_with("evasion.txt"));
        assert!(path.starts_with(&dir));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn refuse_un_contenu_invalide_ou_vide() {
        let dir = temp_dir("invalid");
        assert!(write_export_file(&dir, "bon.pdf", "%%%").is_err());
        assert!(write_export_file(&dir, "bon.pdf", "").is_err());
        assert!(!dir.exists());
    }
}
