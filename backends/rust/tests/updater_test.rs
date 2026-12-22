// SPDX-License-Identifier: AGPL-3.0-only

use axum::extract::State;
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use chrono::{TimeZone, Utc};
use flate2::write::GzEncoder;
use flate2::Compression;
use hmac::{Hmac, Mac};
use sha2::Sha256;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::Arc;
use tar::{Builder, Header};
use tempfile::TempDir;
use tokio::net::TcpListener;
use weather_fx_updater::{
    build_router, evaluate_decision, extract_holidays_tar_gz, is_within_maintenance_window,
    sha256_hex, MaintenanceWindow, ManagerConfig, Manifest, Policy, WeatherFxManager,
};

#[derive(Clone)]
struct MockGhState {
    base_url: String,
    active_release: Arc<AtomicU8>,
    tamper_sha: Arc<AtomicBool>,
    omit_sha: Arc<AtomicBool>,
    saw_etag: Arc<AtomicBool>,
    js_v1: Vec<u8>,
    css_v1: Vec<u8>,
    js_v2: Vec<u8>,
    css_v2: Vec<u8>,
}

#[test]
fn default_policy_polls_inside_ten_minute_cycle() {
    let p = Policy::default();
    assert_eq!(p.poll_interval_minutes, 10);
    assert_eq!(p.trigger, "both");

    let normalized = weather_fx_updater::normalize_policy(Policy {
        poll_interval_minutes: 0,
        ..Policy::default()
    });
    assert_eq!(normalized.poll_interval_minutes, 1);
}

#[test]
fn policy_modes_and_maintenance_windows() {
    let mut p = Policy::default();
    p.mode = "auto-minor".to_string();
    let patch_remote = Manifest {
        version: "1.1.1".to_string(),
        commit_sha: "bbbb1111cccc2222".to_string(),
        ..Manifest::default()
    };
    let major_remote = Manifest {
        version: "2.0.0".to_string(),
        commit_sha: "dddd3333eeee4444".to_string(),
        ..Manifest::default()
    };

    let d_patch = evaluate_decision(&p, "1.1.0", "aaaa000011112222", &patch_remote, "v1.1.1", Utc::now());
    assert!(d_patch.should_apply);

    let d_major = evaluate_decision(&p, "1.1.0", "aaaa000011112222", &major_remote, "v2.0.0", Utc::now());
    assert!(!d_major.should_apply && d_major.has_update);

    p.maintenance_window = MaintenanceWindow {
        enabled: true,
        start_hour_utc: 2,
        end_hour_utc: 5,
        days_of_week: vec![0, 1, 2, 3, 4, 5, 6],
    };
    let outside = Utc.with_ymd_and_hms(2026, 12, 8, 15, 0, 0).unwrap();
    assert!(!is_within_maintenance_window(&p.maintenance_window, outside));
    let d_def = evaluate_decision(&p, "1.1.0", "aaaa000011112222", &patch_remote, "v1.1.1", outside);
    assert!(!d_def.should_apply && d_def.has_update);
}

#[tokio::test]
async fn end_to_end_pull_verify_webhook_rollback_and_http() {
    let js_v1 = "console.log('wfx-rust-v1');".repeat(12).into_bytes();
    let css_v1 = ".wfx-pill{color:#fff;}".repeat(4).into_bytes();
    let js_v2 = "console.log('wfx-rust-v2');".repeat(12).into_bytes();
    let css_v2 = ".wfx-pill{color:#38bdf8;}".repeat(4).into_bytes();

    let gh_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let gh_addr = gh_listener.local_addr().unwrap();
    let gh_base = format!("http://{gh_addr}");

    let mock_state = MockGhState {
        base_url: gh_base.clone(),
        active_release: Arc::new(AtomicU8::new(1)),
        tamper_sha: Arc::new(AtomicBool::new(false)),
        omit_sha: Arc::new(AtomicBool::new(false)),
        saw_etag: Arc::new(AtomicBool::new(false)),
        js_v1: js_v1.clone(),
        css_v1: css_v1.clone(),
        js_v2: js_v2.clone(),
        css_v2: css_v2.clone(),
    };

    let gh_app = Router::new()
        .route(
            "/repos/sworrl/weather-fx/releases/tags/latest-runtime",
            get(|State(st): State<MockGhState>, headers: HeaderMap| async move {
                let rel = st.active_release.load(Ordering::SeqCst);
                let etag = format!("\"rust-etag-v{rel}\"");
                if headers
                    .get(header::IF_NONE_MATCH)
                    .and_then(|v| v.to_str().ok())
                    == Some(etag.as_str())
                {
                    st.saw_etag.store(true, Ordering::SeqCst);
                    return StatusCode::NOT_MODIFIED.into_response();
                }
                (
                    StatusCode::OK,
                    [(header::ETAG, etag)],
                    Json(serde_json::json!({
                        "tag_name": "latest-runtime",
                        "assets": [
                            {"name": "manifest.json", "url": format!("{}/assets/manifest.json", st.base_url)},
                            {"name": "weather-fx-runtime.js", "url": format!("{}/assets/weather-fx-runtime.js", st.base_url)},
                            {"name": "weather-fx-runtime.css", "url": format!("{}/assets/weather-fx-runtime.css", st.base_url)}
                        ]
                    })),
                )
                    .into_response()
            }),
        )
        .route(
            "/assets/manifest.json",
            get(|State(st): State<MockGhState>| async move {
                let rel = st.active_release.load(Ordering::SeqCst);
                let (ver, sha, short, js_h, css_h) = if rel == 1 {
                    (
                        "1.1.0",
                        "aaaa1111bbbb2222cccc3333",
                        "aaaa1111",
                        sha256_hex(&st.js_v1),
                        sha256_hex(&st.css_v1),
                    )
                } else {
                    (
                        "1.2.0",
                        "dddd4444eeee5555ffff6666",
                        "dddd4444",
                        sha256_hex(&st.js_v2),
                        sha256_hex(&st.css_v2),
                    )
                };
                let (final_js_h, final_css_h) = if st.omit_sha.load(Ordering::SeqCst) {
                    (String::new(), String::new())
                } else if st.tamper_sha.load(Ordering::SeqCst) {
                    ("0".repeat(64), css_h)
                } else {
                    (js_h, css_h)
                };
                Json(serde_json::json!({
                    "version": ver,
                    "commitSha": sha,
                    "shortSha": short,
                    "sha256": { "js": final_js_h, "css": final_css_h }
                }))
            }),
        )
        .route(
            "/assets/weather-fx-runtime.js",
            get(|State(st): State<MockGhState>| async move {
                if st.active_release.load(Ordering::SeqCst) == 1 {
                    (StatusCode::OK, st.js_v1.clone())
                } else {
                    (StatusCode::OK, st.js_v2.clone())
                }
            }),
        )
        .route(
            "/assets/weather-fx-runtime.css",
            get(|State(st): State<MockGhState>| async move {
                if st.active_release.load(Ordering::SeqCst) == 1 {
                    (StatusCode::OK, st.css_v1.clone())
                } else {
                    (StatusCode::OK, st.css_v2.clone())
                }
            }),
        )
        .with_state(mock_state.clone());

    tokio::spawn(async move {
        axum::serve(gh_listener, gh_app).await.unwrap();
    });

    let dir = TempDir::new().unwrap();
    let mgr = Arc::new(
        WeatherFxManager::new(ManagerConfig {
            data_dir: dir.path().to_path_buf(),
            github_api_base: Some(gh_base),
            webhook_secret: Some("rust-secret-123".to_string()),
            failure_threshold: Some(2),
            ..ManagerConfig::default()
        })
        .unwrap(),
    );

    // 1. Reject tampered checksum and missing checksum before write
    mock_state.tamper_sha.store(true, Ordering::SeqCst);
    let err = mgr.check_or_apply("manual", true, "").await.unwrap_err();
    assert!(err.contains("SHA-256 mismatch"), "unexpected error: {err}");
    mock_state.tamper_sha.store(false, Ordering::SeqCst);

    mock_state.omit_sha.store(true, Ordering::SeqCst);
    let err_empty = mgr.check_or_apply("manual", true, "").await.unwrap_err();
    assert!(err_empty.contains("missing required sha256"), "unexpected error: {err_empty}");
    mock_state.omit_sha.store(false, Ordering::SeqCst);

    // 2. Start HTTP router and verify webhook install + manifest + asset serving
    let app_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let app_base = format!("http://{}", app_listener.local_addr().unwrap());
    let router = build_router(mgr.clone(), Some("rust-admin-tok".to_string()));
    tokio::spawn(async move {
        axum::serve(app_listener, router).await.unwrap();
    });

    let wh_body = br#"{"action":"completed","workflow_run":{"conclusion":"success"}}"#;
    let mut mac = Hmac::<Sha256>::new_from_slice(b"rust-secret-123").unwrap();
    mac.update(wh_body);
    let sig = format!("sha256={}", hex::encode(mac.finalize().into_bytes()));

    let http = reqwest::Client::new();
    let wh_resp = http
        .post(format!("{app_base}/webhooks/weather-fx"))
        .header("X-GitHub-Event", "workflow_run")
        .header("X-Hub-Signature-256", sig)
        .body(wh_body.as_slice())
        .send()
        .await
        .unwrap();
    assert_eq!(wh_resp.status(), reqwest::StatusCode::OK);

    // Repeat poll hits ETag 304 Not Modified
    let r304 = mgr.check_or_apply("poll", false, "").await.unwrap();
    assert_eq!(r304["applied"], false);
    assert!(mock_state.saw_etag.load(Ordering::SeqCst));

    // 3. Upgrade to v2 and confirm unified manifest + immutable JS endpoint
    mock_state.active_release.store(2, Ordering::SeqCst);
    mgr.check_or_apply("poll", false, "").await.unwrap();
    let st = mgr.status().await;
    assert_eq!(st.active_version, "1.2.0");
    assert_eq!(st.previous_version, "1.1.0");

    let manifest_json: serde_json::Value = http
        .get(format!("{app_base}/weather-fx-runtime/manifest.json"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(manifest_json["version"], "1.2.0");
    assert!(manifest_json["assets"]["js"].as_str().unwrap().contains("dddd4444eeee5555ffff6666"));
    assert!(!manifest_json["sha256"]["js"].as_str().unwrap().is_empty());
    let js_url = manifest_json["jsUrl"].as_str().unwrap();
    let js_resp = http.get(format!("{app_base}{js_url}")).send().await.unwrap();
    assert_eq!(js_resp.status(), reqwest::StatusCode::OK);
    assert!(js_resp.text().await.unwrap().contains("wfx-rust-v2"));

    // 4. Client failure beacon triggers auto-rollback + quarantine of v2
    for ip in ["10.0.0.1", "10.0.0.2"] {
        let fb = http
            .post(format!("{app_base}/weather-fx-runtime/report-failure"))
            .header("x-forwarded-for", ip)
            .json(&serde_json::json!({
                "commitSha": "dddd4444eeee5555ffff6666",
                "reason": "smoke check failed"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(fb.status(), reqwest::StatusCode::OK);
    }
    let st_after_rb = mgr.status().await;
    assert_eq!(st_after_rb.active_version, "1.1.0");
    assert!(st_after_rb
        .quarantined_shas
        .iter()
        .any(|s| s == "dddd4444eeee5555ffff6666"));

    let skip_304 = mgr.check_or_apply("poll", false, "").await.unwrap();
    assert_eq!(skip_304["applied"], false);

    // Restarted manager (empty ETag cache, persisted quarantined_shas) explicitly skips quarantined SHA
    let restarted = WeatherFxManager::new(ManagerConfig {
        data_dir: dir.path().to_path_buf(),
        github_api_base: Some(mock_state.base_url.clone()),
        webhook_secret: Some("rust-secret-123".to_string()),
        ..ManagerConfig::default()
    })
    .unwrap();
    let skip_res = restarted.check_or_apply("poll", false, "").await.unwrap();
    assert_eq!(skip_res["applied"], false);
    assert!(skip_res["reason"].as_str().unwrap().contains("quarantined"));

    // 5. Force apply v2 un-quarantines and re-activates, then manual rollback returns to v1
    mgr.check_or_apply("manual", true, "").await.unwrap();
    assert_eq!(mgr.status().await.active_version, "1.2.0");

    let rb_resp = http
        .post(format!("{app_base}/api/weather-fx/rollback"))
        .bearer_auth("rust-admin-tok")
        .send()
        .await
        .unwrap();
    assert_eq!(rb_resp.status(), reqwest::StatusCode::OK);
    assert_eq!(mgr.status().await.active_version, "1.1.0");
}

#[tokio::test]
async fn holidays_tar_extracts_valid_sprites_ignores_traversal_and_serves_webp() {
    let dir = TempDir::new().unwrap();
    let mgr = Arc::new(
        WeatherFxManager::new(ManagerConfig {
            data_dir: dir.path().to_path_buf(),
            github_api_base: Some("http://127.0.0.1:1".to_string()),
            ..ManagerConfig::default()
        })
        .unwrap(),
    );

    let fake_webp = b"RIFF\x1a\x00\x00\x00WEBPVP8 \x0e\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00".to_vec();
    let mut gz = GzEncoder::new(Vec::new(), Compression::default());
    {
        let mut tar = Builder::new(&mut gz);

        // Valid sprite entry
        let mut h1 = Header::new_gnu();
        h1.set_size(fake_webp.len() as u64);
        h1.set_mode(0o644);
        tar.append_data(&mut h1, "holidays/hanukkah/01.webp", fake_webp.as_slice())
            .unwrap();

        // Entry with parent traversal written directly into ustar name field
        let mut h_evil = Header::new_gnu();
        let evil_name = b"../evil/01.webp";
        let name_slot = &mut h_evil.as_old_mut().name;
        name_slot[..evil_name.len()].copy_from_slice(evil_name);
        h_evil.set_size(fake_webp.len() as u64);
        h_evil.set_mode(0o644);
        h_evil.set_cksum();
        tar.append(&h_evil, fake_webp.as_slice()).unwrap();

        tar.finish().unwrap();
    }
    let tar_gz_bytes = gz.finish().unwrap();

    let dest_holidays = mgr.base_dir().join("holidays");
    extract_holidays_tar_gz(&tar_gz_bytes, &dest_holidays).unwrap();

    assert!(dest_holidays.join("hanukkah").join("01.webp").is_file());
    assert!(!mgr.base_dir().join("evil").exists());
    assert!(!dest_holidays.join("evil").exists());

    let router = build_router(mgr.clone(), None);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    let client = reqwest::Client::new();
    let ok_resp = client
        .get(format!("http://{addr}/weather-fx-runtime/holidays/hanukkah/01.webp"))
        .send()
        .await
        .unwrap();
    assert_eq!(ok_resp.status(), reqwest::StatusCode::OK);
    assert_eq!(
        ok_resp.headers().get(reqwest::header::CONTENT_TYPE).unwrap(),
        "image/webp"
    );
    assert_eq!(ok_resp.bytes().await.unwrap().as_ref(), fake_webp.as_slice());

    let bad_resp = client
        .get(format!("http://{addr}/weather-fx-runtime/holidays/hanukkah/bad.png"))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_resp.status(), reqwest::StatusCode::NOT_FOUND);

    let mf_resp = client
        .get(format!("http://{addr}/weather-fx-runtime/manifest.json"))
        .send()
        .await
        .unwrap();
    assert_eq!(mf_resp.status(), reqwest::StatusCode::OK);
    let mf_json: serde_json::Value = mf_resp.json().await.unwrap();
    assert_eq!(mf_json["holidaysUrl"], "/weather-fx-runtime/holidays");
    assert_eq!(mf_json["assets"]["holidays"], "/weather-fx-runtime/holidays");
}

#[tokio::test]
async fn direct_cdn_fallback_and_custom_base_path() {
    use axum::{http::StatusCode, routing::get, Router};
    use std::net::SocketAddr;

    let js_body = format!(
        "export const AtmosphereProvider=()=>{{}};export const AtmosphereLayer=()=>{{}};{}",
        " ".repeat(128)
    );
    let css_body = format!(".wfx-layer{{pointer-events:none;}}{}", " ".repeat(32));
    let js_hash = sha256_hex(js_body.as_bytes());
    let css_hash = sha256_hex(css_body.as_bytes());
    let sha = "abcdef1234567890abcdef1234567890abcdef12";
    let manifest_json = format!(
        r#"{{"version":"1.18.0","commitSha":"{sha}","shortSha":"abcdef12","branch":"main","assets":{{"js":"weather-fx-runtime.js","css":"weather-fx-runtime.css"}},"sha256":{{"js":"{js_hash}","css":"{css_hash}"}}}}"#
    );

    let api_app = Router::new().route(
        "/repos/sworrl/weather-fx/releases/tags/latest-runtime",
        get(|| async { (StatusCode::FORBIDDEN, "rate limited") }),
    );
    let api_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let api_addr: SocketAddr = api_listener.local_addr().unwrap();
    tokio::spawn(async move {
        let _ = axum::serve(api_listener, api_app).await;
    });

    let mf_clone = manifest_json.clone();
    let js_clone = js_body.clone();
    let css_clone = css_body.clone();
    let cdn_app = Router::new()
        .route(
            "/sworrl/weather-fx/releases/download/latest-runtime/manifest.json",
            get(move || {
                let b = mf_clone.clone();
                async move { b }
            }),
        )
        .route(
            "/sworrl/weather-fx/releases/download/latest-runtime/weather-fx-runtime.js",
            get(move || {
                let b = js_clone.clone();
                async move { b }
            }),
        )
        .route(
            "/sworrl/weather-fx/releases/download/latest-runtime/weather-fx-runtime.css",
            get(move || {
                let b = css_clone.clone();
                async move { b }
            }),
        );
    let cdn_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let cdn_addr: SocketAddr = cdn_listener.local_addr().unwrap();
    tokio::spawn(async move {
        let _ = axum::serve(cdn_listener, cdn_app).await;
    });

    let tmp = TempDir::new().unwrap();
    let manager = Arc::new(
        WeatherFxManager::new(ManagerConfig {
            data_dir: tmp.path().to_path_buf(),
            github_api_base: Some(format!("http://{api_addr}")),
            github_download_base: Some(format!("http://{cdn_addr}")),
            base_path: Some("/sub/weather-fx-runtime/".to_string()),
            ..Default::default()
        })
        .unwrap(),
    );

    let res = manager.check_or_apply("poll", false, "").await.unwrap();
    assert_eq!(res["applied"], true);

    let router = build_router(manager, None);
    let app_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let app_addr: SocketAddr = app_listener.local_addr().unwrap();
    tokio::spawn(async move {
        let _ = axum::serve(app_listener, router).await;
    });

    let resp = reqwest::Client::new()
        .get(format!("http://{app_addr}/sub/weather-fx-runtime/manifest.json"))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), reqwest::StatusCode::OK);
    assert_eq!(resp.headers().get("access-control-allow-origin").unwrap(), "*");
    assert_eq!(
        resp.headers().get("cross-origin-resource-policy").unwrap(),
        "cross-origin"
    );
    assert_eq!(
        resp.headers().get("cloudflare-cdn-cache-control").unwrap(),
        "no-store"
    );
    let body: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(
        body["jsUrl"],
        format!("/sub/weather-fx-runtime/{sha}/weather-fx-runtime.js")
    );
}
