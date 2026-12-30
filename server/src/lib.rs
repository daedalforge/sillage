pub mod auth;
pub mod crypto;
pub mod db;
pub mod models;
pub mod nutrition;
pub mod registry;

use auth::{AuthUser, SsoVerifier, SSO_COOKIE_NAME};
use axum::{
    body::Body,
    extract::{DefaultBodyLimit, Path as AxumPath, State},
    http::{header, HeaderMap, HeaderValue, Method, Request, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::Local;
use crypto::MasterKey;
use models::{
    AccountInput, AppState, BudgetInput, CategoryDeleteInput, CategoryInput, CreditInput,
    CustomNutritionInput, EnvelopeFullInput, EnvelopeInput, GoalsInput, ImportInput,
    MonthGoalsInput, RecurrenceInput, ResetDataResult, ResetInput, RestoreBackupResult,
    SettingsInput, ShoppingState, TransactionInput,
};
use registry::{Registry, SpaceInfo, UserSpace};
use rusqlite::Connection;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tower_http::services::{ServeDir, ServeFile};

const DEFAULT_BODY_LIMIT: usize = 2 * 1024 * 1024; // 2 Mio
const RESTORE_BODY_LIMIT: usize = 48 * 1024 * 1024; // 48 Mio (base64 d'un fichier SQLite <= 32 Mio)

pub struct ServerConfig {
    pub data_dir: PathBuf,
    pub web_dist: PathBuf,
    pub is_production: bool,
    pub app_origin: Option<String>,
    pub auth_base_url: String,
    pub sso_verifier: SsoVerifier,
    pub master_key: MasterKey,
}

struct UserDatabase {
    conn: Mutex<Connection>,
    display_db_label: PathBuf,
    backup_dir: PathBuf,
}

pub struct ServerState {
    config: ServerConfig,
    registry: Registry,
    users: Mutex<HashMap<String, Arc<UserDatabase>>>,
}

impl ServerState {
    pub fn new(config: ServerConfig) -> anyhow::Result<Self> {
        std::fs::create_dir_all(config.data_dir.join("users"))?;
        std::fs::create_dir_all(config.data_dir.join("backups"))?;
        let registry = Registry::open(&config.data_dir, &config.master_key)?;
        Ok(Self {
            config,
            registry,
            users: Mutex::new(HashMap::new()),
        })
    }

    fn space_db_label(&self, space: &UserSpace, user: &AuthUser) -> PathBuf {
        if space.is_owner {
            PathBuf::from(format!("Espace chiffré AES-256 ({})", user.email))
        } else {
            PathBuf::from("Espace partagé chiffré AES-256")
        }
    }

    fn open_or_get_space_db(
        &self,
        user: &AuthUser,
        space: &UserSpace,
    ) -> Result<Arc<UserDatabase>, ApiError> {
        if space.storage_id.len() != 32 || !space.storage_id.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err(ApiError::bad_request("Identifiant de stockage invalide."));
        }
        let mut map = self
            .users
            .lock()
            .map_err(|_| ApiError::internal("Verrou des bases utilisateurs indisponible."))?;
        if let Some(existing) = map.get(&space.storage_id) {
            return Ok(Arc::clone(existing));
        }

        let db_path = self
            .config
            .data_dir
            .join("users")
            .join(format!("{}.db", space.storage_id));
        let backup_dir = self.config.data_dir.join("backups").join(&space.storage_id);
        std::fs::create_dir_all(&backup_dir).map_err(|e| {
            ApiError::internal(format!(
                "Création du dossier de sauvegarde impossible : {e}"
            ))
        })?;

        let hex_key = self.config.master_key.user_db_hex_key(&space.owner_sub);
        let mut conn = db::open_encrypted_database(&db_path, &hex_key)
            .map_err(|e| ApiError::internal(e.to_string()))?;
        db::init_user_database(&mut conn, &user.display_name)
            .map_err(|e| ApiError::internal(e.to_string()))?;

        let user_db = Arc::new(UserDatabase {
            conn: Mutex::new(conn),
            display_db_label: self.space_db_label(space, user),
            backup_dir,
        });
        map.insert(space.storage_id.clone(), Arc::clone(&user_db));
        Ok(user_db)
    }

    fn open_or_get_user_db(
        &self,
        user: &AuthUser,
    ) -> Result<(UserSpace, Arc<UserDatabase>), ApiError> {
        let space = self
            .registry
            .ensure_user_space(user)
            .map_err(|e| ApiError::internal(e.to_string()))?;
        let user_db = self.open_or_get_space_db(user, &space)?;
        Ok((space, user_db))
    }

    fn purge_orphaned_space(&self, old_space_storage_id: &str) {
        // 1. Ferme la connexion SQLite/SQLCipher en mémoire si elle est ouverte
        if let Ok(mut map) = self.users.lock() {
            map.remove(old_space_storage_id);
        }
        // 2. Supprime la base chiffrée (.db, -wal, -shm) et ses sauvegardes associées
        let users_dir = self.config.data_dir.join("users");
        for suffix in [".db", ".db-wal", ".db-shm"] {
            let path = users_dir.join(format!("{old_space_storage_id}{suffix}"));
            if path.exists() {
                let _ = std::fs::remove_file(&path);
            }
        }
        let backup_dir = self
            .config
            .data_dir
            .join("backups")
            .join(old_space_storage_id);
        if backup_dir.exists() {
            let _ = std::fs::remove_dir_all(&backup_dir);
        }
    }

    fn extract_sso_cookie(&self, headers: &HeaderMap) -> Option<String> {
        let cookie_header = headers.get(header::COOKIE)?.to_str().ok()?;
        for part in cookie_header.split(';') {
            let Some((name, value)) = part.trim().split_once('=') else {
                continue;
            };
            if name.trim() == SSO_COOKIE_NAME {
                let clean = value.trim();
                if !clean.is_empty() {
                    return Some(clean.to_string());
                }
            }
        }
        None
    }

    fn current_user(&self, headers: &HeaderMap) -> Option<AuthUser> {
        let token = self.extract_sso_cookie(headers);
        self.config
            .sso_verifier
            .verify_token(token.as_deref(), None)
    }

    fn require_user(&self, headers: &HeaderMap) -> Result<AuthUser, ApiError> {
        self.current_user(headers)
            .ok_or_else(|| ApiError::unauthorized("Authentification Google requise."))
    }
}

struct ApiError {
    status: StatusCode,
    message: String,
}

impl ApiError {
    fn bad_request(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            message: msg.into(),
        }
    }

    fn unauthorized(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::UNAUTHORIZED,
            message: msg.into(),
        }
    }

    fn forbidden(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::FORBIDDEN,
            message: msg.into(),
        }
    }

    fn internal(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            message: msg.into(),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.status,
            Json(serde_json::json!({ "error": self.message })),
        )
            .into_response()
    }
}

fn verify_csrf(headers: &HeaderMap, state: &ServerState) -> Result<(), ApiError> {
    let requested_with = headers
        .get("x-requested-with")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if requested_with != "sillage" {
        return Err(ApiError::forbidden(
            "Requête refusée (en-tête de protection CSRF manquant).",
        ));
    }

    if let Some(fetch_site) = headers.get("sec-fetch-site").and_then(|v| v.to_str().ok()) {
        if fetch_site.eq_ignore_ascii_case("cross-site") {
            return Err(ApiError::forbidden("Requête cross-site refusée."));
        }
    }

    if let Some(origin) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) {
        if let Some(expected) = &state.config.app_origin {
            if !origin.eq_ignore_ascii_case(expected) {
                return Err(ApiError::forbidden("Origine de la requête non autorisée."));
            }
        } else if let Some(host) = headers.get(header::HOST).and_then(|v| v.to_str().ok()) {
            let expected_https = format!("https://{host}");
            let expected_http = format!("http://{host}");
            if !origin.eq_ignore_ascii_case(&expected_https)
                && !origin.eq_ignore_ascii_case(&expected_http)
            {
                return Err(ApiError::forbidden("Origine incohérente avec l’hôte."));
            }
        }
    }
    Ok(())
}

async fn security_middleware(
    State(state): State<Arc<ServerState>>,
    request: Request<Body>,
    next: Next,
) -> Response {
    let is_api = request.uri().path().starts_with("/api/");
    let method = request.method().clone();

    if is_api
        && matches!(
            method,
            Method::POST | Method::PUT | Method::DELETE | Method::PATCH
        )
    {
        if let Err(err) = verify_csrf(request.headers(), &state) {
            return apply_security_headers(err.into_response(), is_api, state.config.is_production);
        }
    }

    let response = next.run(request).await;
    apply_security_headers(response, is_api, state.config.is_production)
}

fn apply_security_headers(mut response: Response, is_api: bool, is_production: bool) -> Response {
    let headers = response.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("same-origin"),
    );
    headers.insert(
        "permissions-policy",
        HeaderValue::from_static("camera=(), microphone=(), geolocation=(), payment=()"),
    );
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(
            "default-src 'self'; script-src 'self'; worker-src 'self'; manifest-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://lh3.googleusercontent.com; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
        ),
    );
    if is_production {
        headers.insert(
            header::STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static("max-age=63072000; includeSubDomains"),
        );
    }
    if is_api {
        headers.insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-store, max-age=0"),
        );
    }
    response
}

async fn health_handler() -> impl IntoResponse {
    Json(serde_json::json!({
        "status": "ok",
        "version": env!("CARGO_PKG_VERSION"),
    }))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SessionResponse {
    user: Option<AuthUser>,
    space: Option<SpaceInfo>,
    login_url: String,
    logout_url: String,
    version: &'static str,
}

async fn auth_me_handler(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
) -> Json<SessionResponse> {
    let base = state.config.auth_base_url.trim_end_matches('/');
    let user = state.current_user(&headers);
    let space = user
        .as_ref()
        .and_then(|u| state.registry.space_info(u).ok());
    Json(SessionResponse {
        user,
        space,
        login_url: format!("{base}/login"),
        logout_url: format!("{base}/logout"),
        version: env!("CARGO_PKG_VERSION"),
    })
}

fn require_owner(space: &UserSpace, action_label: &str) -> Result<(), ApiError> {
    if !space.is_owner {
        return Err(ApiError::forbidden(format!(
            "Seul le propriétaire de la base peut modifier {action_label}."
        )));
    }
    Ok(())
}

fn ensure_shopping_settings_unchanged(
    conn: &Connection,
    incoming: &ShoppingState,
) -> Result<(), ApiError> {
    let current = db::query_shopping_state(conn).map_err(|e| ApiError::internal(e.to_string()))?;
    if current.default_order_account_id != incoming.default_order_account_id {
        return Err(ApiError::forbidden(
            "Seul le propriétaire de la base peut modifier le compte par défaut des bons de commande.",
        ));
    }
    let current_cats = serde_json::to_value(&current.category_configs)
        .map_err(|e| ApiError::internal(e.to_string()))?;
    let incoming_cats = serde_json::to_value(&incoming.category_configs)
        .map_err(|e| ApiError::internal(e.to_string()))?;
    if current_cats != incoming_cats {
        return Err(ApiError::forbidden(
            "Seul le propriétaire de la base peut modifier les catégories de courses.",
        ));
    }
    Ok(())
}

async fn backup_export_handler(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let user = state.require_user(&headers)?;
    let (space, user_db) = state.open_or_get_user_db(&user)?;
    require_owner(&space, "les sauvegardes (export)")?;
    let bytes = {
        let conn = user_db.conn.lock().map_err(|_| {
            ApiError::internal("La base de données est momentanément indisponible.")
        })?;
        db::export_plaintext_backup(&conn).map_err(|e| ApiError::bad_request(e.to_string()))?
    };
    let filename = format!("sillage-{}.db", Local::now().format("%Y%m%d-%H%M%S"));
    let mut response = (StatusCode::OK, bytes).into_response();
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    if let Ok(disposition) = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
    {
        response
            .headers_mut()
            .insert(header::CONTENT_DISPOSITION, disposition);
    }
    if let Ok(header_name) = HeaderValue::from_str(&filename) {
        response
            .headers_mut()
            .insert("x-backup-filename", header_name);
    }
    Ok(response)
}

#[derive(Deserialize)]
struct RestorePayload {
    data: String,
}

async fn restore_backup_handler(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
    Json(payload): Json<RestorePayload>,
) -> Result<Json<RestoreBackupResult>, ApiError> {
    let user = state.require_user(&headers)?;
    let bytes = BASE64
        .decode(payload.data.trim())
        .map_err(|_| ApiError::bad_request("Le contenu de la sauvegarde est invalide."))?;
    if bytes.len() > 32 * 1024 * 1024 {
        return Err(ApiError::bad_request(
            "La sauvegarde dépasse la taille maximale autorisée (32 Mo).",
        ));
    }
    let (space, user_db) = state.open_or_get_user_db(&user)?;
    require_owner(&space, "les sauvegardes (restauration)")?;
    let mut conn = user_db
        .conn
        .lock()
        .map_err(|_| ApiError::internal("La base de données est momentanément indisponible."))?;
    let hex_key = state.config.master_key.user_db_hex_key(&space.owner_sub);
    let safety_path =
        db::restore_encrypted_backup(&mut conn, &bytes, &user_db.backup_dir, &hex_key)
            .map_err(|e| ApiError::bad_request(e.to_string()))?;
    let safety_filename = Path::new(&safety_path)
        .file_name()
        .map(|f| f.to_string_lossy().to_string())
        .unwrap_or_else(|| "copie-de-securite.db".to_string());
    let next_state = db::load_state(
        &conn,
        &user_db.display_db_label,
        Path::new("Téléchargement navigateur (.db)"),
    )
    .map_err(|e| ApiError::internal(e.to_string()))?;
    Ok(Json(RestoreBackupResult {
        state: next_state,
        safety_backup_path: format!("Copie serveur chiffrée : {safety_filename}"),
    }))
}

fn normalize_confirm_phrase(raw: &str) -> String {
    raw.trim()
        .chars()
        .map(|ch| match ch {
            'é' | 'è' | 'ê' | 'ë' | 'É' | 'È' | 'Ê' | 'Ë' => 'E',
            other => other.to_ascii_uppercase(),
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn validate_reset_confirmation(input: &ResetInput) -> Result<(), ApiError> {
    let expected = match input.mode.as_str() {
        "demo" => "REMPLACER PAR DEMO",
        "blank" => "TOUT EFFACER",
        _ => return Err(ApiError::bad_request("Mode de réinitialisation inconnu.")),
    };
    if normalize_confirm_phrase(&input.confirm_phrase) != expected {
        return Err(ApiError::bad_request(format!(
            "Confirmation explicite requise : saisissez « {expected} »."
        )));
    }
    Ok(())
}

fn load_user_state(user_db: &UserDatabase) -> Result<AppState, ApiError> {
    let conn = user_db
        .conn
        .lock()
        .map_err(|_| ApiError::internal("La base de données est momentanément indisponible."))?;
    db::load_state(
        &conn,
        &user_db.display_db_label,
        Path::new("Téléchargement navigateur (.db)"),
    )
    .map_err(|e| ApiError::internal(e.to_string()))
}

fn mutate_user_state(
    user_db: &UserDatabase,
    action: impl FnOnce(&mut Connection) -> anyhow::Result<()>,
) -> Result<AppState, ApiError> {
    let mut conn = user_db
        .conn
        .lock()
        .map_err(|_| ApiError::internal("La base de données est momentanément indisponible."))?;
    action(&mut conn).map_err(|e| ApiError::bad_request(e.to_string()))?;
    db::load_state(
        &conn,
        &user_db.display_db_label,
        Path::new("Téléchargement navigateur (.db)"),
    )
    .map_err(|e| ApiError::internal(e.to_string()))
}

fn parse_field<T: DeserializeOwned>(body: &Value, field: &str) -> Result<T, ApiError> {
    let sub = body.get(field).cloned().unwrap_or(Value::Null);
    serde_json::from_value(sub)
        .map_err(|e| ApiError::bad_request(format!("Paramètre `{field}` invalide : {e}")))
}

async fn rpc_handler(
    State(state): State<Arc<ServerState>>,
    AxumPath(command): AxumPath<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Result<Response, ApiError> {
    let user = state.require_user(&headers)?;

    // Commandes de gestion du registre (liaison / invitations de comptes)
    match command.as_str() {
        "get_space_info" => {
            let info = state
                .registry
                .space_info(&user)
                .map_err(|e| ApiError::bad_request(e.to_string()))?;
            return Ok(Json(info).into_response());
        }
        "create_account_invite" => {
            let space = state
                .registry
                .ensure_user_space(&user)
                .map_err(|e| ApiError::internal(e.to_string()))?;
            require_owner(&space, "les comptes reliés (invitation)")?;
            let email: String = parse_field(&body, "email")?;
            let _invite = state
                .registry
                .create_invite(&user, &email)
                .map_err(|e| ApiError::bad_request(e.to_string()))?;
            let info = state
                .registry
                .space_info(&user)
                .map_err(|e| ApiError::internal(e.to_string()))?;
            return Ok(Json(info).into_response());
        }
        "revoke_account_invite" => {
            let space = state
                .registry
                .ensure_user_space(&user)
                .map_err(|e| ApiError::internal(e.to_string()))?;
            require_owner(&space, "les invitations")?;
            let invite_id: i64 = parse_field(&body, "inviteId")?;
            state
                .registry
                .revoke_invite(&user, invite_id)
                .map_err(|e| ApiError::bad_request(e.to_string()))?;
            let info = state
                .registry
                .space_info(&user)
                .map_err(|e| ApiError::internal(e.to_string()))?;
            return Ok(Json(info).into_response());
        }
        "decline_account_invite" => {
            let invite_id: i64 = parse_field(&body, "inviteId")?;
            state
                .registry
                .decline_invite(&user, invite_id)
                .map_err(|e| ApiError::bad_request(e.to_string()))?;
            let info = state
                .registry
                .space_info(&user)
                .map_err(|e| ApiError::internal(e.to_string()))?;
            return Ok(Json(info).into_response());
        }
        "accept_account_invite" => {
            let invite_id: i64 = parse_field(&body, "inviteId")?;
            let outcome = state
                .registry
                .accept_invite(&user, invite_id)
                .map_err(|e| ApiError::bad_request(e.to_string()))?;
            if outcome.old_space_is_orphaned {
                state.purge_orphaned_space(&outcome.old_space_storage_id);
            }
            let space = state
                .registry
                .space_info(&user)
                .map_err(|e| ApiError::internal(e.to_string()))?;
            let user_db = state.open_or_get_space_db(&user, &outcome.new_space)?;
            let next_state = load_user_state(&user_db)?;
            return Ok(Json(serde_json::json!({
                "space": space,
                "state": next_state,
            }))
            .into_response());
        }
        "remove_space_member" => {
            let space = state
                .registry
                .ensure_user_space(&user)
                .map_err(|e| ApiError::internal(e.to_string()))?;
            require_owner(&space, "les comptes reliés")?;
            let sub: String = parse_field(&body, "sub")?;
            let _outcome = state
                .registry
                .remove_member(&user, &sub)
                .map_err(|e| ApiError::bad_request(e.to_string()))?;
            let info = state
                .registry
                .space_info(&user)
                .map_err(|e| ApiError::internal(e.to_string()))?;
            return Ok(Json(info).into_response());
        }
        _ => {}
    }

    let (space, user_db) = state.open_or_get_user_db(&user)?;

    match command.as_str() {
        "load_state" => Ok(Json(load_user_state(&user_db)?).into_response()),
        "app_version" => Ok(Json(env!("CARGO_PKG_VERSION")).into_response()),
        "can_self_update" => Ok(Json(false).into_response()),
        "save_category" => {
            let input: CategoryInput = parse_field(&body, "input")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::save_category(c, input)
            })?)
            .into_response())
        }
        "delete_category" => {
            let input: CategoryDeleteInput = parse_field(&body, "input")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::delete_category(c, input)
            })?)
            .into_response())
        }
        "save_account" => {
            let input: AccountInput = parse_field(&body, "input")?;
            Ok(Json(mutate_user_state(&user_db, |c| db::save_account(c, input))?).into_response())
        }
        "delete_account" => {
            let id: i64 = parse_field(&body, "id")?;
            Ok(Json(mutate_user_state(&user_db, |c| db::delete_account(c, id))?).into_response())
        }
        "save_credit" => {
            let input: CreditInput = parse_field(&body, "input")?;
            Ok(Json(mutate_user_state(&user_db, |c| db::save_credit(c, input))?).into_response())
        }
        "delete_credit" => {
            let id: i64 = parse_field(&body, "id")?;
            Ok(Json(mutate_user_state(&user_db, |c| db::delete_credit(c, id))?).into_response())
        }
        "save_envelope" => {
            let input: EnvelopeInput = parse_field(&body, "input")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::save_envelope(c, input)
            })?)
            .into_response())
        }
        "save_envelope_full" => {
            let input: EnvelopeFullInput = parse_field(&body, "input")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::save_envelope_full(c, input)
            })?)
            .into_response())
        }
        "delete_envelope" => {
            let id: i64 = parse_field(&body, "id")?;
            Ok(Json(mutate_user_state(&user_db, |c| db::delete_envelope(c, id))?).into_response())
        }
        "save_transaction" => {
            let input: TransactionInput = parse_field(&body, "input")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::save_transaction(c, input)
            })?)
            .into_response())
        }
        "delete_transaction" => {
            let id: i64 = parse_field(&body, "id")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::delete_transaction(c, id)
            })?)
            .into_response())
        }
        "import_transactions" => {
            let input: ImportInput = parse_field(&body, "input")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::import_transactions(c, input)
            })?)
            .into_response())
        }
        "save_recurrence" => {
            let input: RecurrenceInput = parse_field(&body, "input")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::save_recurrence(c, input)
            })?)
            .into_response())
        }
        "delete_recurrence" => {
            let id: i64 = parse_field(&body, "id")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::delete_recurrence(c, id)
            })?)
            .into_response())
        }
        "set_recurrence_active" => {
            let id: i64 = parse_field(&body, "id")?;
            let active: bool = parse_field(&body, "active")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::set_recurrence_active(c, id, active)
            })?)
            .into_response())
        }
        "post_recurrence" => {
            let id: i64 = parse_field(&body, "id")?;
            Ok(Json(mutate_user_state(&user_db, |c| db::post_recurrence(c, id))?).into_response())
        }
        "skip_recurrence" => {
            let id: i64 = parse_field(&body, "id")?;
            Ok(Json(mutate_user_state(&user_db, |c| db::skip_recurrence(c, id))?).into_response())
        }
        "post_due_recurrences" => {
            Ok(Json(mutate_user_state(&user_db, db::post_due_recurrences)?).into_response())
        }
        "save_budget" => {
            let input: BudgetInput = parse_field(&body, "input")?;
            Ok(Json(mutate_user_state(&user_db, |c| db::save_budget(c, input))?).into_response())
        }
        "save_settings" => {
            require_owner(&space, "les réglages de l’espace")?;
            let input: SettingsInput = parse_field(&body, "input")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::save_settings(c, input)
            })?)
            .into_response())
        }
        "save_goals" => {
            require_owner(&space, "les objectifs d’épargne et d’investissement")?;
            let input: GoalsInput = parse_field(&body, "input")?;
            Ok(Json(mutate_user_state(&user_db, |c| db::save_goals(c, input))?).into_response())
        }
        "save_month_goals" => {
            require_owner(&space, "les objectifs mensuels")?;
            let input: MonthGoalsInput = parse_field(&body, "input")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::save_month_goals(c, input)
            })?)
            .into_response())
        }
        "set_default_account" => {
            require_owner(&space, "le compte par défaut")?;
            let id: Option<i64> = parse_field(&body, "id")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::set_default_account(c, id)
            })?)
            .into_response())
        }
        "reset_data" => {
            require_owner(&space, "la réinitialisation des données")?;
            let input: ResetInput = parse_field(&body, "input")?;
            validate_reset_confirmation(&input)?;
            let mut conn = user_db.conn.lock().map_err(|_| {
                ApiError::internal("La base de données est momentanément indisponible.")
            })?;
            let hex_key = state.config.master_key.user_db_hex_key(&space.owner_sub);
            let safety_path = db::export_encrypted_safety_backup_with_prefix(
                &conn,
                &user_db.backup_dir,
                &hex_key,
                "sillage-avant-reinitialisation",
            )
            .map_err(|e| ApiError::internal(e.to_string()))?;
            let safety_filename = Path::new(&safety_path)
                .file_name()
                .map(|f| f.to_string_lossy().to_string())
                .unwrap_or_else(|| "copie-avant-reinitialisation.db".to_string());
            db::reset_data(&mut conn, &input.mode)
                .map_err(|e| ApiError::bad_request(e.to_string()))?;
            let next_state = db::load_state(
                &conn,
                &user_db.display_db_label,
                Path::new("Téléchargement navigateur (.db)"),
            )
            .map_err(|e| ApiError::internal(e.to_string()))?;
            Ok(Json(ResetDataResult {
                state: next_state,
                safety_backup_path: format!("Copie serveur chiffrée : {safety_filename}"),
            })
            .into_response())
        }
        "save_shopping" => {
            let shopping: ShoppingState = parse_field(&body, "shopping")?;
            let mut conn = user_db.conn.lock().map_err(|_| {
                ApiError::internal("La base de données est momentanément indisponible.")
            })?;
            if !space.is_owner {
                ensure_shopping_settings_unchanged(&conn, &shopping)?;
            }
            db::save_shopping(&mut conn, shopping)
                .map_err(|e| ApiError::bad_request(e.to_string()))?;
            let next_state = db::load_state(
                &conn,
                &user_db.display_db_label,
                Path::new("Téléchargement navigateur (.db)"),
            )
            .map_err(|e| ApiError::internal(e.to_string()))?;
            Ok(Json(next_state).into_response())
        }
        "save_shopping_order" => {
            let order_id: i64 = parse_field(&body, "orderId")?;
            let shopping: ShoppingState = parse_field(&body, "shopping")?;
            let transactions: Vec<TransactionInput> = parse_field(&body, "transactions")?;
            Ok(Json(mutate_user_state(&user_db, |c| {
                db::save_shopping_order(c, order_id, shopping, transactions)
            })?)
            .into_response())
        }
        "search_nutrition" => {
            let query: String = parse_field(&body, "query")?;
            let state_filter: Option<String> = parse_field(&body, "stateFilter")?;
            let source_filter: Option<String> = parse_field(&body, "sourceFilter")?;
            let entries = {
                let conn = user_db.conn.lock().map_err(|_| {
                    ApiError::internal("La base de données est momentanément indisponible.")
                })?;
                nutrition::search_filtered(
                    &conn,
                    &query,
                    state_filter.as_deref(),
                    source_filter.as_deref(),
                )
                .map_err(|e| ApiError::bad_request(e.to_string()))?
            };
            Ok(Json(entries).into_response())
        }
        "nutrition_variants" => {
            let entry_id: i64 = parse_field(&body, "entryId")?;
            let entries = {
                let conn = user_db.conn.lock().map_err(|_| {
                    ApiError::internal("La base de données est momentanément indisponible.")
                })?;
                nutrition::variants(&conn, entry_id)
                    .map_err(|e| ApiError::bad_request(e.to_string()))?
            };
            Ok(Json(entries).into_response())
        }
        "save_custom_nutrition" => {
            let input: CustomNutritionInput = parse_field(&body, "input")?;
            let entry = {
                let mut conn = user_db.conn.lock().map_err(|_| {
                    ApiError::internal("La base de données est momentanément indisponible.")
                })?;
                nutrition::save_custom(&mut conn, input)
                    .map_err(|e| ApiError::bad_request(e.to_string()))?
            };
            Ok(Json(entry).into_response())
        }
        "delete_custom_nutrition" => {
            let id: i64 = parse_field(&body, "id")?;
            {
                let mut conn = user_db.conn.lock().map_err(|_| {
                    ApiError::internal("La base de données est momentanément indisponible.")
                })?;
                let shopping = db::query_shopping_state(&conn)
                    .map_err(|e| ApiError::bad_request(e.to_string()))?;
                nutrition::delete_custom(&mut conn, id, &shopping)
                    .map_err(|e| ApiError::bad_request(e.to_string()))?;
            }
            Ok(Json(Value::Null).into_response())
        }
        "search_openfoodfacts" => {
            let query: String = parse_field(&body, "query")?;
            let candidates = nutrition::fetch_openfoodfacts(&query)
                .await
                .map_err(|e| ApiError::bad_request(e.to_string()))?;
            let entries = {
                let mut conn = user_db.conn.lock().map_err(|_| {
                    ApiError::internal("La base de données est momentanément indisponible.")
                })?;
                nutrition::upsert_openfoodfacts(&mut conn, candidates)
                    .map_err(|e| ApiError::bad_request(e.to_string()))?
            };
            Ok(Json(entries).into_response())
        }
        _ => Err(ApiError::bad_request(format!(
            "Commande API inconnue : {command}"
        ))),
    }
}

pub fn build_router(state: Arc<ServerState>) -> Router {
    let index_file = state.config.web_dist.join("index.html");
    let static_service =
        ServeDir::new(&state.config.web_dist).not_found_service(ServeFile::new(index_file));

    let restore_route = Router::new()
        .route("/api/rpc/restore_backup", post(restore_backup_handler))
        .layer(DefaultBodyLimit::max(RESTORE_BODY_LIMIT));

    let api_routes = Router::new()
        .route("/api/health", get(health_handler))
        .route("/api/auth/me", get(auth_me_handler))
        .route("/api/backup/export", post(backup_export_handler))
        .route("/api/rpc/{command}", post(rpc_handler))
        .layer(DefaultBodyLimit::max(DEFAULT_BODY_LIMIT));

    Router::new()
        .merge(restore_route)
        .merge(api_routes)
        .fallback_service(static_service)
        .layer(middleware::from_fn_with_state(
            Arc::clone(&state),
            security_middleware,
        ))
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;
    use ring::{
        rand::SystemRandom,
        signature::{Ed25519KeyPair, KeyPair},
    };
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};
    use tower::ServiceExt;

    fn make_keypair() -> (Ed25519KeyPair, String) {
        let rng = SystemRandom::new();
        let pkcs8 = Ed25519KeyPair::generate_pkcs8(&rng).unwrap();
        let kp = Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap();
        let pub_b64 = URL_SAFE_NO_PAD.encode(kp.public_key().as_ref());
        (kp, pub_b64)
    }

    fn issue_sso_cookie(kp: &Ed25519KeyPair, sub: &str, email: &str, name: &str) -> String {
        let now = chrono::Utc::now().timestamp();
        let header = URL_SAFE_NO_PAD.encode(r#"{"alg":"EdDSA","typ":"JWT"}"#);
        let payload = URL_SAFE_NO_PAD.encode(
            serde_json::json!({
                "iss": "https://auth.daedalforge.fr",
                "sub": sub,
                "email": email,
                "email_verified": true,
                "name": name,
                "picture": "",
                "iat": now - 5,
                "exp": now + 3600
            })
            .to_string(),
        );
        let input = format!("{header}.{payload}");
        let sig = kp.sign(input.as_bytes());
        format!(
            "{SSO_COOKIE_NAME}={input}.{}",
            URL_SAFE_NO_PAD.encode(sig.as_ref())
        )
    }

    fn test_server(name: &str) -> (Arc<ServerState>, Router, Ed25519KeyPair, PathBuf) {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let root = std::env::temp_dir().join(format!("sillage-http-{name}-{stamp}"));
        let data_dir = root.join("data");
        let web_dist = root.join("dist");
        fs::create_dir_all(&web_dist).unwrap();
        fs::write(
            web_dist.join("index.html"),
            "<!doctype html><title>Sillage</title>",
        )
        .unwrap();

        let (kp, pub_b64) = make_keypair();
        let verifier = SsoVerifier::new(
            Some(&pub_b64),
            Some("https://auth.daedalforge.fr".to_string()),
            None,
            true,
        )
        .unwrap();

        let state = Arc::new(
            ServerState::new(ServerConfig {
                data_dir,
                web_dist,
                is_production: true,
                app_origin: Some("https://sillage.daedalforge.fr".to_string()),
                auth_base_url: "https://auth.daedalforge.fr".to_string(),
                sso_verifier: verifier,
                master_key: MasterKey::from_bytes([99u8; 32]),
            })
            .unwrap(),
        );
        let router = build_router(Arc::clone(&state));
        (state, router, kp, root)
    }

    #[tokio::test]
    async fn healthcheck_and_security_headers_work() {
        let (_state, app, _kp, root) = test_server("health");
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/api/health")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            response.headers().get(header::X_FRAME_OPTIONS).unwrap(),
            "DENY"
        );
        assert!(response
            .headers()
            .contains_key(header::STRICT_TRANSPORT_SECURITY));
        assert_eq!(
            response.headers().get(header::CACHE_CONTROL).unwrap(),
            "no-store, max-age=0"
        );
        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn csrf_and_unauthenticated_requests_are_blocked() {
        let (_state, app, kp, root) = test_server("csrf");
        let cookie = issue_sso_cookie(&kp, "google-1", "a@b.fr", "Alice");

        let no_csrf = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/load_state")
                    .header("content-type", "application/json")
                    .header("cookie", &cookie)
                    .body(Body::from("{}"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(no_csrf.status(), StatusCode::FORBIDDEN);

        let bad_origin = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/load_state")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("origin", "https://evil.example.com")
                    .header("cookie", &cookie)
                    .body(Body::from("{}"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bad_origin.status(), StatusCode::FORBIDDEN);

        let no_auth = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/load_state")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .body(Body::from("{}"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(no_auth.status(), StatusCode::UNAUTHORIZED);

        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn google_sso_per_user_sqlcipher_isolation_and_backup_roundtrip() {
        let (state, app, kp, root) = test_server("isolation");
        let alice_cookie = issue_sso_cookie(&kp, "google-alice-123", "alice@gmail.com", "Alice");
        let bob_cookie = issue_sso_cookie(&kp, "google-bob-456", "bob@gmail.com", "Bob");

        // 1. Alice crée un compte bancaire
        let create_acc = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/save_account")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("origin", "https://sillage.daedalforge.fr")
                    .header("cookie", &alice_cookie)
                    .body(Body::from(
                        r#"{"input":{"id":null,"name":"Compte Courant Alice","kind":"checking","provider":"Boursorama","initialBalance":2450.5,"note":""}}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(create_acc.status(), StatusCode::OK);

        // 2. Bob ouvre son espace -> 0 compte (isolation physique 1 fichier .db par compte Google)
        let bob_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/load_state")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("cookie", &bob_cookie)
                    .body(Body::from("{}"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bob_res.status(), StatusCode::OK);
        let bob_body = to_bytes(bob_res.into_body(), 1024 * 1024).await.unwrap();
        let bob_json: Value = serde_json::from_slice(&bob_body).unwrap();
        assert_eq!(bob_json["accounts"].as_array().unwrap().len(), 0);

        // 3. Les fichiers SQLite sur disque /data/users/*.db sont chiffrés AES-256 (pas d'en-tête SQLite clair)
        let mut count_files = 0;
        for entry in fs::read_dir(state.config.data_dir.join("users")).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().and_then(|e| e.to_str()) == Some("db") {
                count_files += 1;
                let raw = fs::read(&path).unwrap();
                assert!(!raw.starts_with(b"SQLite format 3\0"));
            }
        }
        assert_eq!(count_files, 2);

        // 4. Export SQLite standard par Alice -> fichier SQLite portable valide, puis restauration
        let export_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/backup/export")
                    .header("x-requested-with", "sillage")
                    .header("cookie", &alice_cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(export_res.status(), StatusCode::OK);
        let exported_bytes = to_bytes(export_res.into_body(), 10 * 1024 * 1024)
            .await
            .unwrap();
        assert!(exported_bytes.starts_with(b"SQLite format 3\0"));

        // Réinitialisation refusée sans phrase de confirmation explicite
        let unconfirmed_reset = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/reset_data")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("cookie", &alice_cookie)
                    .body(Body::from(r#"{"input":{"mode":"blank"}}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(unconfirmed_reset.status(), StatusCode::BAD_REQUEST);

        let reset_ok = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/reset_data")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("cookie", &alice_cookie)
                    .body(Body::from(
                        r#"{"input":{"mode":"blank","confirmPhrase":"TOUT EFFACER"}}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(reset_ok.status(), StatusCode::OK);

        let restore_payload = serde_json::json!({
            "data": BASE64.encode(&exported_bytes)
        });
        let restore_res = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/restore_backup")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("cookie", &alice_cookie)
                    .body(Body::from(restore_payload.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        let restore_status = restore_res.status();
        let restore_body = to_bytes(restore_res.into_body(), 4 * 1024 * 1024)
            .await
            .unwrap();
        assert_eq!(
            restore_status,
            StatusCode::OK,
            "restore failed: {}",
            String::from_utf8_lossy(&restore_body)
        );
        let restored_json: Value = serde_json::from_slice(&restore_body).unwrap();
        let accounts = restored_json["state"]["accounts"].as_array().unwrap();
        assert_eq!(accounts.len(), 1);
        assert_eq!(accounts[0]["name"], "Compte Courant Alice");

        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn account_linking_shares_db_and_deletes_invitee_db() {
        let (state, app, kp, root) = test_server("linking");
        let alice_cookie = issue_sso_cookie(&kp, "google-alice-111", "alice@gmail.com", "Alice");
        let bob_cookie = issue_sso_cookie(&kp, "google-bob-222", "bob@gmail.com", "Bob");

        // 1. Alice crée un compte bancaire
        let r = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/save_account")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("origin", "https://sillage.daedalforge.fr")
                    .header("cookie", &alice_cookie)
                    .body(Body::from(
                        r#"{"input":{"id":null,"name":"Compte Alice","kind":"checking","provider":"Boursorama","initialBalance":1000,"note":""}}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r.status(), StatusCode::OK);

        // 2. Bob crée son propre compte bancaire (sa propre DB existe sur le disque)
        let r = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/save_account")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("origin", "https://sillage.daedalforge.fr")
                    .header("cookie", &bob_cookie)
                    .body(Body::from(
                        r#"{"input":{"id":null,"name":"Compte Bob","kind":"checking","provider":"Revolut","initialBalance":500,"note":""}}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r.status(), StatusCode::OK);

        let db_count = |dir: &Path| {
            fs::read_dir(dir)
                .unwrap()
                .filter_map(Result::ok)
                .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("db"))
                .count()
        };
        assert_eq!(db_count(&state.config.data_dir.join("users")), 2);

        // 3. Alice invite Bob
        let r = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/create_account_invite")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("origin", "https://sillage.daedalforge.fr")
                    .header("cookie", &alice_cookie)
                    .body(Body::from(r#"{"email":"Bob@Gmail.com"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r.status(), StatusCode::OK);
        let body: Value =
            serde_json::from_slice(&to_bytes(r.into_body(), 1024 * 1024).await.unwrap()).unwrap();
        assert_eq!(body["outgoingInvites"].as_array().unwrap().len(), 1);
        assert_eq!(body["myMenuPersonId"], "default");

        // 4. Bob consulte son espace et voit l'invitation entrante
        let r = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/get_space_info")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("cookie", &bob_cookie)
                    .body(Body::from("{}"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r.status(), StatusCode::OK);
        let bob_space: Value =
            serde_json::from_slice(&to_bytes(r.into_body(), 1024 * 1024).await.unwrap()).unwrap();
        let invite_id = bob_space["incomingInvites"][0]["id"].as_i64().unwrap();

        // 5. Bob accepte l'invitation -> sa DB est supprimée, il bascule sur celle d'Alice
        let r = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/accept_account_invite")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("origin", "https://sillage.daedalforge.fr")
                    .header("cookie", &bob_cookie)
                    .body(Body::from(format!(r#"{{"inviteId":{invite_id}}}"#)))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r.status(), StatusCode::OK);
        let accept_json: Value =
            serde_json::from_slice(&to_bytes(r.into_body(), 2 * 1024 * 1024).await.unwrap())
                .unwrap();
        assert_eq!(accept_json["state"]["accounts"][0]["name"], "Compte Alice");
        assert_eq!(
            accept_json["state"]["accounts"].as_array().unwrap().len(),
            1
        );
        assert_eq!(accept_json["space"]["isShared"], true);
        assert_eq!(accept_json["space"]["isOwner"], false);
        assert_ne!(accept_json["space"]["myMenuPersonId"], "default");
        assert_eq!(accept_json["space"]["members"].as_array().unwrap().len(), 2);

        // L'ancienne base de Bob a définitivement disparu du disque
        assert_eq!(db_count(&state.config.data_dir.join("users")), 1);

        // 5b. Bob (invité) ne peut modifier ni les réglages compte ni les réglages courses
        for (uri, payload) in [
            (
                "/api/rpc/save_settings",
                r#"{"input":{"profileName":"Piraté"}}"#,
            ),
            (
                "/api/rpc/save_goals",
                r#"{"input":{"emergencySavingsMonths":1,"emergencySavingsRate":1,"investmentRate":1}}"#,
            ),
            ("/api/rpc/reset_data", r#"{"input":{"mode":"blank"}}"#),
            (
                "/api/rpc/create_account_invite",
                r#"{"email":"charlie@gmail.com"}"#,
            ),
        ] {
            let denied = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri(uri)
                        .header("content-type", "application/json")
                        .header("x-requested-with", "sillage")
                        .header("origin", "https://sillage.daedalforge.fr")
                        .header("cookie", &bob_cookie)
                        .body(Body::from(payload))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(
                denied.status(),
                StatusCode::FORBIDDEN,
                "expected 403 for {uri}"
            );
        }

        let denied_export = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/backup/export")
                    .header("x-requested-with", "sillage")
                    .header("cookie", &bob_cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(denied_export.status(), StatusCode::FORBIDDEN);

        // Bob ne peut pas modifier les catégories globales de courses via save_shopping
        let mut modified_shopping = accept_json["state"]["shopping"].clone();
        modified_shopping["defaultOrderAccountId"] = serde_json::json!(999);
        let denied_shopping = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/save_shopping")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("origin", "https://sillage.daedalforge.fr")
                    .header("cookie", &bob_cookie)
                    .body(Body::from(
                        serde_json::json!({ "shopping": modified_shopping }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(denied_shopping.status(), StatusCode::FORBIDDEN);

        // 6. Alice retire Bob -> Bob ne voit plus le compte d'Alice
        let r = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/remove_space_member")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("origin", "https://sillage.daedalforge.fr")
                    .header("cookie", &alice_cookie)
                    .body(Body::from(r#"{"sub":"google-bob-222"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r.status(), StatusCode::OK);

        let r = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/rpc/load_state")
                    .header("content-type", "application/json")
                    .header("x-requested-with", "sillage")
                    .header("cookie", &bob_cookie)
                    .body(Body::from("{}"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r.status(), StatusCode::OK);
        let bob_after: Value =
            serde_json::from_slice(&to_bytes(r.into_body(), 1024 * 1024).await.unwrap()).unwrap();
        assert_eq!(bob_after["accounts"].as_array().unwrap().len(), 0);

        let _ = fs::remove_dir_all(root);
    }
}
