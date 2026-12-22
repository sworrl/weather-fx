// SPDX-License-Identifier: AGPL-3.0-only

use std::path::PathBuf;
use std::sync::Arc;
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;
use weather_fx_updater::{build_router, ManagerConfig, Policy, WeatherFxManager};

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")))
        .init();

    let listen_addr = std::env::var("WEATHER_FX_LISTEN_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:8095".to_string());
    let data_dir = std::env::var("WEATHER_FX_DATA_DIR")
        .unwrap_or_else(|_| "/var/lib/weather-fx".to_string());
    let repo = std::env::var("WEATHER_FX_REPO").ok();
    let admin_token = std::env::var("WEATHER_FX_ADMIN_TOKEN").ok();
    let policy_file_path = std::env::var("WEATHER_FX_POLICY_FILE")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    let default_policy = policy_file_path
        .as_ref()
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|raw| serde_json::from_slice::<Policy>(&raw).ok());

    let mgr = Arc::new(
        WeatherFxManager::new(ManagerConfig {
            data_dir: PathBuf::from(&data_dir),
            repo: repo.clone(),
            github_api_base: std::env::var("WEATHER_FX_GITHUB_API_URL").ok(),
            github_download_base: std::env::var("WEATHER_FX_GITHUB_DOWNLOAD_URL").ok(),
            base_path: std::env::var("WEATHER_FX_BASE_PATH").ok(),
            github_token: std::env::var("WEATHER_FX_GITHUB_TOKEN").ok(),
            webhook_secret: std::env::var("WEATHER_FX_WEBHOOK_SECRET").ok(),
            notify_webhook_url: std::env::var("WEATHER_FX_NOTIFY_WEBHOOK").ok(),
            pulse_url: std::env::var("WEATHER_FX_PULSE_URL").ok(),
            site_host: std::env::var("WEATHER_FX_SITE_HOST").ok(),
            policy_file_path,
            failure_threshold: None,
            default_policy,
        })
        .expect("failed to initialize weather-fx updater"),
    );

    let _poller = mgr.clone().spawn_poller();
    let app = build_router(mgr, admin_token);
    let listener = TcpListener::bind(&listen_addr)
        .await
        .expect("failed to bind WEATHER_FX_LISTEN_ADDR");

    tracing::info!(%listen_addr, %data_dir, "weather-fx Rust sidecar listening");
    axum::serve(listener, app).await.expect("server error");
}
