use anyhow::{Context, Result};
use sillage_lib::{auth::SsoVerifier, build_router, crypto::MasterKey, ServerConfig, ServerState};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::net::TcpListener;

fn env_or(key: &str, default: &str) -> String {
    std::env::var(key)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| default.to_string())
}

#[tokio::main]
async fn main() -> Result<()> {
    let env_mode = env_or("SILLAGE_ENV", &env_or("NODE_ENV", "development"));
    let is_production = env_mode.eq_ignore_ascii_case("production");

    let default_data_dir = if is_production { "/data" } else { "../.data" };
    let default_web_dist = if is_production {
        "/app/dist"
    } else {
        "../dist"
    };
    let data_dir = PathBuf::from(env_or("DATA_DIR", default_data_dir));
    let web_dist = PathBuf::from(env_or("WEB_DIST", default_web_dist));
    let app_origin = std::env::var("APP_ORIGIN")
        .ok()
        .map(|v| v.trim().trim_end_matches('/').to_string())
        .filter(|v| !v.is_empty());

    let auth_base_url = env_or(
        "AUTH_BASE_URL",
        if is_production {
            "https://auth.daedalforge.fr"
        } else {
            "http://localhost:3005"
        },
    );
    let auth_public_key = std::env::var("AUTH_PUBLIC_KEY").ok();
    let auth_issuer = std::env::var("AUTH_ISSUER")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            if is_production {
                Some("https://auth.daedalforge.fr".to_string())
            } else {
                None
            }
        });
    let dev_bypass_email = std::env::var("DEV_BYPASS_EMAIL").ok();

    let sso_verifier = SsoVerifier::new(
        auth_public_key.as_deref(),
        auth_issuer,
        dev_bypass_email.as_deref(),
        is_production,
    )?;

    let master_key = MasterKey::from_env_or_dir(&data_dir, is_production)?;
    let quote_base_url = std::env::var("YAHOO_FINANCE_BASE_URL")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());
    let state = Arc::new(ServerState::new(ServerConfig {
        data_dir: data_dir.clone(),
        web_dist,
        is_production,
        app_origin,
        auth_base_url,
        sso_verifier,
        master_key,
        quote_base_url,
    })?);

    let host = env_or(
        "HOST",
        if is_production {
            "0.0.0.0"
        } else {
            "127.0.0.1"
        },
    );
    let port: u16 = env_or("PORT", "3000")
        .parse()
        .context("PORT invalide (entier attendu)")?;
    let addr: SocketAddr = format!("{host}:{port}")
        .parse()
        .with_context(|| format!("adresse d’écoute invalide : {host}:{port}"))?;

    let listener = TcpListener::bind(addr)
        .await
        .with_context(|| format!("impossible d’écouter sur {addr}"))?;

    println!(
        "sillage-server v{} prêt sur http://{} (env={}, data={})",
        env!("CARGO_PKG_VERSION"),
        listener.local_addr()?,
        env_mode,
        data_dir.display()
    );

    let app = build_router(state);
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .context("erreur d’exécution du serveur HTTP")?;

    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sigterm) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sigterm.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }
}
