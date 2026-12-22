// SPDX-License-Identifier: AGPL-3.0-only

use crate::manager::{is_valid_hex_sha, verify_webhook_signature, WeatherFxManager};
use crate::policy::Policy;
use axum::body::Bytes;
use axum::extract::{Path as AxumPath, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde::Deserialize;
use std::fs;
use std::sync::Arc;
use subtle::ConstantTimeEq;

#[derive(Clone)]
struct AppState {
    manager: Arc<WeatherFxManager>,
    admin_token: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApplyBody {
    #[serde(default)]
    r#ref: String,
    force: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReportFailureBody {
    #[serde(default)]
    commit_sha: String,
    #[serde(default)]
    reason: String,
}

#[derive(Debug, Deserialize)]
struct WorkflowRunEvent {
    #[serde(default)]
    action: String,
    workflow_run: Option<WorkflowRunInfo>,
}

#[derive(Debug, Deserialize)]
struct WorkflowRunInfo {
    #[serde(default)]
    conclusion: String,
}

fn check_bearer(headers: &HeaderMap, admin_token: &str) -> bool {
    if admin_token.is_empty() {
        return false;
    }
    let Some(val) = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) else {
        return false;
    };
    let Some(token) = val.trim().strip_prefix("Bearer ") else {
        return false;
    };
    token.as_bytes().ct_eq(admin_token.as_bytes()).into()
}

fn add_runtime_cors(mut resp: Response) -> Response {
    let h = resp.headers_mut();
    h.insert(
        header::ACCESS_CONTROL_ALLOW_ORIGIN,
        header::HeaderValue::from_static("*"),
    );
    h.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        header::HeaderValue::from_static("GET, HEAD, POST, OPTIONS"),
    );
    h.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        header::HeaderValue::from_static("Content-Type"),
    );
    h.insert(
        header::HeaderName::from_static("cross-origin-resource-policy"),
        header::HeaderValue::from_static("cross-origin"),
    );
    resp
}

async fn handle_options() -> Response {
    add_runtime_cors(StatusCode::NO_CONTENT.into_response())
}

fn extract_client_ip(headers: &HeaderMap) -> String {
    if let Some(cf) = headers.get("cf-connecting-ip").and_then(|v| v.to_str().ok()) {
        let s = cf.trim();
        if !s.is_empty() {
            return s.to_string();
        }
    }
    if let Some(real_ip) = headers.get("x-real-ip").and_then(|v| v.to_str().ok()) {
        let s = real_ip.trim();
        if !s.is_empty() {
            return s.to_string();
        }
    }
    if let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
        if let Some(first) = xff.split(',').next().map(str::trim).filter(|s| !s.is_empty()) {
            return first.to_string();
        }
    }
    "client".to_string()
}

pub fn build_router(manager: Arc<WeatherFxManager>, admin_token: Option<String>) -> Router {
    let tok = admin_token.unwrap_or_default();
    let bp = manager.base_path().to_string();
    let state = AppState {
        manager,
        admin_token: tok.clone(),
    };

    let mut router = Router::new()
        .route(
            &format!("{bp}/manifest.json"),
            get(handle_manifest).options(handle_options),
        )
        .route(
            &format!("{bp}/report-failure"),
            post(handle_report_failure).options(handle_options),
        )
        .route(
            &format!("{bp}/holidays/:id/:file"),
            get(handle_holiday_sprite).options(handle_options),
        )
        .route(
            &format!("{bp}/:sha/:file"),
            get(handle_asset).options(handle_options),
        )
        .route("/webhooks/weather-fx", post(handle_webhook))
        .route("/healthz", get(|| async { (StatusCode::OK, "ok\n") }));

    if bp != "/weather-fx-runtime" {
        router = router
            .route(
                "/weather-fx-runtime/manifest.json",
                get(handle_manifest).options(handle_options),
            )
            .route(
                "/weather-fx-runtime/report-failure",
                post(handle_report_failure).options(handle_options),
            )
            .route(
                "/weather-fx-runtime/holidays/:id/:file",
                get(handle_holiday_sprite).options(handle_options),
            )
            .route(
                "/weather-fx-runtime/:sha/:file",
                get(handle_asset).options(handle_options),
            );
    }

    if !tok.is_empty() {
        router = router
            .route("/api/weather-fx/status", get(handle_admin_status))
            .route("/api/weather-fx/policy", put(handle_admin_policy).post(handle_admin_policy))
            .route("/api/weather-fx/check", post(handle_admin_check))
            .route("/api/weather-fx/apply", post(handle_admin_apply))
            .route("/api/weather-fx/rollback", post(handle_admin_rollback));
    }

    router.with_state(state)
}

async fn handle_manifest(State(state): State<AppState>) -> Response {
    let st = state.manager.status().await;
    let bp = state.manager.base_path();
    let short = &st.active_sha[..st.active_sha.len().min(8)];
    let (js_url, css_url) = if !st.active_sha.is_empty() {
        (
            format!("{bp}/{}/weather-fx-runtime.js", st.active_sha),
            format!("{bp}/{}/weather-fx-runtime.css", st.active_sha),
        )
    } else {
        (String::new(), String::new())
    };
    let holidays_ready = state.manager.base_dir().join("holidays").is_dir();
    let mut payload = serde_json::json!({
        "active": !st.active_sha.is_empty(),
        "version": st.active_version,
        "commitSha": st.active_sha,
        "shortSha": short,
        "holidayDisplay": st.policy.holiday_display,
        "updatedAt": st.last_update_at,
        "assets": {
            "js": js_url,
            "css": css_url,
        },
        "sha256": {
            "js": st.active_js_sha256,
            "css": st.active_css_sha256,
        },
    });
    if !st.active_sha.is_empty() {
        payload["jsUrl"] = serde_json::json!(js_url);
        payload["cssUrl"] = serde_json::json!(css_url);
    }
    if holidays_ready {
        let hol_url = format!("{bp}/holidays");
        payload["assets"]["holidays"] = serde_json::json!(hol_url);
        payload["holidaysUrl"] = serde_json::json!(hol_url);
    }
    if !st.active_holidays_sha256.is_empty() {
        payload["sha256"]["holidays"] = serde_json::json!(st.active_holidays_sha256);
    }
    add_runtime_cors(
        (
            StatusCode::OK,
            [
                (header::CACHE_CONTROL, "no-store, no-cache, must-revalidate, max-age=0"),
                (header::PRAGMA, "no-cache"),
                (header::HeaderName::from_static("cdn-cache-control"), "no-store"),
                (header::HeaderName::from_static("cloudflare-cdn-cache-control"), "no-store"),
                (header::HeaderName::from_static("surrogate-control"), "no-store"),
            ],
            Json(payload),
        )
            .into_response(),
    )
}

async fn handle_report_failure(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<ReportFailureBody>,
) -> Response {
    let client_key = extract_client_ip(&headers);
    let res = state
        .manager
        .report_client_failure(&body.commit_sha, &body.reason, &client_key)
        .await;
    add_runtime_cors((StatusCode::OK, Json(res)).into_response())
}

async fn handle_asset(
    State(state): State<AppState>,
    AxumPath((sha, file)): AxumPath<(String, String)>,
) -> Response {
    let sha_lower = sha.to_ascii_lowercase();
    if !is_valid_hex_sha(&sha_lower) {
        return add_runtime_cors(StatusCode::NOT_FOUND.into_response());
    }
    let content_type = match file.as_str() {
        "weather-fx-runtime.js" => "application/javascript; charset=utf-8",
        "weather-fx-runtime.css" => "text/css; charset=utf-8",
        _ => return add_runtime_cors(StatusCode::NOT_FOUND.into_response()),
    };
    let disk_path = state.manager.base_dir().join("releases").join(sha_lower).join(file);
    let Ok(bytes) = fs::read(disk_path) else {
        return add_runtime_cors(StatusCode::NOT_FOUND.into_response());
    };
    add_runtime_cors(
        (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, content_type),
                (header::CACHE_CONTROL, "public, max-age=31536000, immutable"),
            ],
            bytes,
        )
            .into_response(),
    )
}

async fn handle_holiday_sprite(
    State(state): State<AppState>,
    AxumPath((id, file)): AxumPath<(String, String)>,
) -> Response {
    if !crate::manager::is_valid_holiday_id(&id) || !crate::manager::is_valid_holiday_file(&file) {
        return add_runtime_cors(StatusCode::NOT_FOUND.into_response());
    }
    let disk_path = state
        .manager
        .base_dir()
        .join("holidays")
        .join(&id)
        .join(&file);
    let Ok(bytes) = fs::read(disk_path) else {
        return add_runtime_cors(StatusCode::NOT_FOUND.into_response());
    };
    add_runtime_cors(
        (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "image/webp"),
                (header::CACHE_CONTROL, "public, max-age=86400"),
            ],
            bytes,
        )
            .into_response(),
    )
}

async fn handle_webhook(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    if state.manager.webhook_secret().is_empty() {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(serde_json::json!({"error": "webhook secret not configured"})),
        )
            .into_response();
    }
    let sig = headers
        .get("X-Hub-Signature-256")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if !verify_webhook_signature(state.manager.webhook_secret(), &body, sig) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({"error": "invalid signature"})),
        )
            .into_response();
    }

    let evt = headers
        .get("X-GitHub-Event")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if evt == "ping" {
        return (StatusCode::OK, Json(serde_json::json!({"ok": true, "event": "ping"}))).into_response();
    }
    if evt != "push" && evt != "release" && evt != "workflow_run" {
        return (StatusCode::OK, Json(serde_json::json!({"ok": true, "ignored": evt}))).into_response();
    }
    if evt == "workflow_run" {
        if let Ok(wr) = serde_json::from_slice::<WorkflowRunEvent>(&body) {
            let conclusion = wr.workflow_run.map(|w| w.conclusion).unwrap_or_default();
            if wr.action != "completed" || conclusion != "success" {
                return (
                    StatusCode::OK,
                    Json(serde_json::json!({"ok": true, "ignored": "workflow_run not completed/success"})),
                )
                    .into_response();
            }
        }
    }

    match state.manager.check_or_apply("webhook", false, "").await {
        Ok(res) => {
            if evt == "push" && !res["applied"].as_bool().unwrap_or(false) {
                let mgr = state.manager.clone();
                tokio::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(45)).await;
                    let _ = mgr.check_or_apply("webhook", false, "").await;
                });
            }
            (StatusCode::OK, Json(res)).into_response()
        }
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({"error": err})),
        )
            .into_response(),
    }
}

async fn handle_admin_status(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if !check_bearer(&headers, &state.admin_token) {
        return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error": "unauthorized"}))).into_response();
    }
    let st = state.manager.status().await;
    (StatusCode::OK, Json(serde_json::json!({"ok": true, "status": st}))).into_response()
}

async fn handle_admin_policy(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(policy): Json<Policy>,
) -> Response {
    if !check_bearer(&headers, &state.admin_token) {
        return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error": "unauthorized"}))).into_response();
    }
    let norm = state.manager.set_policy(policy).await;
    (StatusCode::OK, Json(serde_json::json!({"ok": true, "policy": norm}))).into_response()
}

async fn handle_admin_check(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if !check_bearer(&headers, &state.admin_token) {
        return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error": "unauthorized"}))).into_response();
    }
    match state.manager.check_or_apply("manual", false, "").await {
        Ok(res) => (StatusCode::OK, Json(res)).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(serde_json::json!({"error": err}))).into_response(),
    }
}

async fn handle_admin_apply(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Option<Json<ApplyBody>>,
) -> Response {
    if !check_bearer(&headers, &state.admin_token) {
        return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error": "unauthorized"}))).into_response();
    }
    let (target_ref, force) = match body {
        Some(Json(b)) => (b.r#ref.trim().to_string(), b.force.unwrap_or(true)),
        None => (String::new(), true),
    };
    match state.manager.check_or_apply("manual", force, &target_ref).await {
        Ok(res) => (StatusCode::OK, Json(res)).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(serde_json::json!({"error": err}))).into_response(),
    }
}

async fn handle_admin_rollback(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if !check_bearer(&headers, &state.admin_token) {
        return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error": "unauthorized"}))).into_response();
    }
    match state.manager.rollback().await {
        Ok(res) => (StatusCode::OK, Json(res)).into_response(),
        Err(err) => (StatusCode::BAD_REQUEST, Json(serde_json::json!({"error": err}))).into_response(),
    }
}
