// SPDX-License-Identifier: AGPL-3.0-only

use crate::policy::{
    evaluate_decision, is_trigger_permitted, normalize_policy, Manifest, Policy,
};
use chrono::Utc;
use flate2::read::GzDecoder;
use hmac::{Hmac, Mac};
use reqwest::header::{ACCEPT, AUTHORIZATION, IF_NONE_MATCH, USER_AGENT};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use subtle::ConstantTimeEq;
use tar::Archive;
use tokio::sync::Mutex;

type HmacSha256 = Hmac<Sha256>;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub policy: Policy,
    #[serde(default)]
    pub active_version: String,
    #[serde(default)]
    pub active_sha: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub active_js_sha256: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub active_css_sha256: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub active_holidays_sha256: String,
    #[serde(default)]
    pub previous_version: String,
    #[serde(default)]
    pub previous_sha: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub previous_js_sha256: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub previous_css_sha256: String,
    #[serde(default)]
    pub remote_version: String,
    #[serde(default)]
    pub remote_sha: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub quarantined_shas: Vec<String>,
    #[serde(default)]
    pub rate_limit_reset_at: i64,
    #[serde(default)]
    pub last_check_at: i64,
    #[serde(default)]
    pub last_update_at: i64,
    #[serde(default)]
    pub last_check_status: String,
    #[serde(default)]
    pub last_reason: String,
    #[serde(default)]
    pub last_trigger: String,
    #[serde(default)]
    pub webhook_configured: bool,
    #[serde(default)]
    pub token_configured: bool,
}

#[derive(Debug, Clone)]
pub struct ManagerConfig {
    pub data_dir: PathBuf,
    pub repo: Option<String>,
    pub github_api_base: Option<String>,
    pub github_download_base: Option<String>,
    pub base_path: Option<String>,
    pub github_token: Option<String>,
    pub webhook_secret: Option<String>,
    pub notify_webhook_url: Option<String>,
    pub pulse_url: Option<String>,
    pub site_host: Option<String>,
    pub policy_file_path: Option<PathBuf>,
    pub failure_threshold: Option<usize>,
    pub default_policy: Option<Policy>,
}

impl Default for ManagerConfig {
    fn default() -> Self {
        Self {
            data_dir: PathBuf::from("./weather-fx-data"),
            repo: None,
            github_api_base: None,
            github_download_base: None,
            base_path: None,
            github_token: None,
            webhook_secret: None,
            notify_webhook_url: None,
            pulse_url: None,
            site_host: None,
            policy_file_path: None,
            failure_threshold: None,
            default_policy: None,
        }
    }
}

#[derive(Debug, Deserialize)]
struct GhReleaseAsset {
    name: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    browser_download_url: String,
}

#[derive(Debug, Deserialize)]
struct GhRelease {
    tag_name: String,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    assets: Vec<GhReleaseAsset>,
}

#[derive(Debug, Clone)]
struct ClientFailureHit {
    client_key: String,
    at: i64,
}

#[derive(Clone)]
pub struct WeatherFxManager {
    base_dir: PathBuf,
    client: reqwest::Client,
    github_api_base: String,
    github_download_base: String,
    base_path: String,
    github_token: String,
    webhook_secret: String,
    notify_webhook_url: String,
    pulse_url: String,
    site_host: String,
    last_pulse_at: Arc<AtomicI64>,
    policy_file_path: Option<PathBuf>,
    failure_threshold: usize,
    etags: Arc<Mutex<HashMap<String, String>>>,
    failure_hits: Arc<Mutex<HashMap<String, Vec<ClientFailureHit>>>>,
    apply_lock: Arc<Mutex<()>>,
    state: Arc<Mutex<State>>,
}

pub fn is_valid_hex_sha(s: &str) -> bool {
    let n = s.len();
    (7..=64).contains(&n) && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

pub fn verify_webhook_signature(secret: &str, body: &[u8], header_sig: &str) -> bool {
    if secret.is_empty() || !header_sig.starts_with("sha256=") {
        return false;
    }
    let Ok(got) = hex::decode(header_sig.trim_start_matches("sha256=")) else {
        return false;
    };
    let Ok(mut mac) = HmacSha256::new_from_slice(secret.as_bytes()) else {
        return false;
    };
    mac.update(body);
    let want = mac.finalize().into_bytes();
    want.as_slice().ct_eq(&got).into()
}

fn normalize_base_path(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "/" {
        return "/weather-fx-runtime".to_string();
    }
    let with_lead = if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        format!("/{trimmed}")
    };
    let clean = with_lead.trim_end_matches('/');
    if clean.is_empty() {
        "/weather-fx-runtime".to_string()
    } else {
        clean.to_string()
    }
}

fn contains_sha(list: &[String], sha: &str) -> bool {
    list.iter().any(|s| s.eq_ignore_ascii_case(sha))
}

fn resolve_relative_url(base_file_url: &str, rel: &str) -> String {
    if rel.starts_with("http://") || rel.starts_with("https://") {
        return rel.to_string();
    }
    if let Ok(base) = reqwest::Url::parse(base_file_url) {
        if let Ok(joined) = base.join(rel) {
            return joined.to_string();
        }
    }
    rel.to_string()
}

pub fn is_valid_holiday_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 40
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

pub fn is_valid_holiday_file(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 7
        && b[0].is_ascii_digit()
        && b[1].is_ascii_digit()
        && &b[2..] == b".webp"
}

struct TempDirGuard(Option<PathBuf>);
impl Drop for TempDirGuard {
    fn drop(&mut self) {
        if let Some(p) = self.0.take() {
            let _ = fs::remove_dir_all(p);
        }
    }
}

pub fn extract_holidays_tar_gz(bytes: &[u8], dest_holidays_dir: &Path) -> Result<(), String> {
    const MAX_SPRITE_BYTES: u64 = 2 << 20;
    const MAX_TOTAL_BYTES: u64 = 80 << 20;

    let parent_dir = dest_holidays_dir
        .parent()
        .ok_or_else(|| "invalid destination holidays path".to_string())?;
    fs::create_dir_all(parent_dir).map_err(|e| e.to_string())?;

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let stage_dir = parent_dir.join(format!(".staging-holidays-{nanos}"));
    fs::create_dir_all(&stage_dir).map_err(|e| e.to_string())?;
    let mut guard = TempDirGuard(Some(stage_dir.clone()));

    let gz = GzDecoder::new(bytes);
    let mut archive = Archive::new(gz);
    let entries = archive
        .entries()
        .map_err(|e| format!("open holiday tar.gz: {e}"))?;

    let mut total_bytes: u64 = 0;
    let mut extracted_count: usize = 0;
    for entry_res in entries {
        let mut entry = entry_res.map_err(|e| format!("read holiday tar: {e}"))?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let raw_path = entry
            .path()
            .map_err(|e| format!("read holiday entry path: {e}"))?;
        let raw_str = raw_path.to_string_lossy().replace('\\', "/");
        if raw_str.contains("..") {
            continue;
        }
        let clean = raw_str.trim_start_matches("./").trim_start_matches('/');
        let parts: Vec<&str> = clean.split('/').collect();
        if parts.len() != 3 || parts[0] != "holidays" {
            continue;
        }
        let (hol_id, file_name) = (parts[1], parts[2]);
        if !is_valid_holiday_id(hol_id) || !is_valid_holiday_file(file_name) {
            continue;
        }
        let size = entry.header().size().map_err(|e| e.to_string())?;
        if size == 0 || size > MAX_SPRITE_BYTES {
            return Err(format!("invalid holiday sprite size for {clean}: {size}"));
        }
        total_bytes = total_bytes.saturating_add(size);
        if total_bytes > MAX_TOTAL_BYTES {
            return Err("holiday archive exceeds maximum allowed unpacked size".to_string());
        }
        let mut buf = Vec::with_capacity(size as usize);
        entry
            .by_ref()
            .take(MAX_SPRITE_BYTES + 1)
            .read_to_end(&mut buf)
            .map_err(|e| format!("read holiday entry {clean}: {e}"))?;
        if buf.len() as u64 != size {
            return Err(format!("truncated holiday entry {clean}"));
        }
        let sub_dir = stage_dir.join(hol_id);
        fs::create_dir_all(&sub_dir).map_err(|e| e.to_string())?;
        fs::write(sub_dir.join(file_name), buf).map_err(|e| e.to_string())?;
        extracted_count += 1;
    }

    if extracted_count == 0 {
        return Err("holiday archive contained no valid webp sprites".to_string());
    }
    if dest_holidays_dir.exists() {
        fs::remove_dir_all(dest_holidays_dir).map_err(|e| e.to_string())?;
    }
    fs::rename(&stage_dir, dest_holidays_dir).map_err(|e| e.to_string())?;
    guard.0 = None;
    Ok(())
}

impl WeatherFxManager {
    pub fn new(cfg: ManagerConfig) -> Result<Self, String> {
        let base_dir = cfg.data_dir;
        fs::create_dir_all(base_dir.join("releases")).map_err(|e| e.to_string())?;

        let api_base = cfg
            .github_api_base
            .or_else(|| std::env::var("WEATHER_FX_GITHUB_API_URL").ok())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "https://api.github.com".to_string())
            .trim_end_matches('/')
            .to_string();

        let github_download_base = cfg
            .github_download_base
            .or_else(|| std::env::var("WEATHER_FX_GITHUB_DOWNLOAD_URL").ok())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "https://github.com".to_string())
            .trim_end_matches('/')
            .to_string();

        let base_path = normalize_base_path(
            cfg.base_path
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .or_else(|| None)
                .unwrap_or_else(|| ""),
        );
        let base_path = if cfg
            .base_path
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty())
        {
            base_path
        } else {
            normalize_base_path(&std::env::var("WEATHER_FX_BASE_PATH").unwrap_or_default())
        };

        let github_token = cfg
            .github_token
            .or_else(|| std::env::var("WEATHER_FX_GITHUB_TOKEN").ok())
            .unwrap_or_default()
            .trim()
            .to_string();

        let webhook_secret = cfg
            .webhook_secret
            .or_else(|| std::env::var("WEATHER_FX_WEBHOOK_SECRET").ok())
            .unwrap_or_default()
            .trim()
            .to_string();

        let notify_webhook_url = cfg
            .notify_webhook_url
            .or_else(|| std::env::var("WEATHER_FX_NOTIFY_WEBHOOK").ok())
            .unwrap_or_default()
            .trim()
            .to_string();

        let raw_pulse = cfg
            .pulse_url
            .or_else(|| std::env::var("WEATHER_FX_PULSE_URL").ok())
            .unwrap_or_default()
            .trim()
            .to_string();
        let pulse_url = if raw_pulse.eq_ignore_ascii_case("off") || raw_pulse.eq_ignore_ascii_case("none") {
            String::new()
        } else if !raw_pulse.is_empty() {
            raw_pulse
        } else if api_base.contains("127.0.0.1") || api_base.contains("localhost") {
            String::new()
        } else {
            "https://weather-fx-pulse.falcontechnix.com/api/checkin".to_string()
        };

        let site_host = cfg
            .site_host
            .or_else(|| std::env::var("WEATHER_FX_SITE_HOST").ok())
            .or_else(|| std::env::var("HOSTNAME").ok())
            .or_else(|| std::env::var("COMPUTERNAME").ok())
            .unwrap_or_default()
            .trim()
            .to_string();

        let policy_file_path = cfg.policy_file_path.or_else(|| {
            std::env::var("WEATHER_FX_POLICY_FILE")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .map(PathBuf::from)
        });

        let failure_threshold = cfg.failure_threshold.unwrap_or(3).max(1);

        let mut def_policy = cfg.default_policy.map(normalize_policy).unwrap_or_default();
        if let Ok(env_manifest) = std::env::var("WEATHER_FX_MANIFEST_URL") {
            if !env_manifest.trim().is_empty() && def_policy.manifest_url.is_empty() {
                def_policy.manifest_url = env_manifest.trim().to_string();
            }
        }
        if !notify_webhook_url.is_empty() && def_policy.notify_webhook_url.is_empty() {
            def_policy.notify_webhook_url = notify_webhook_url.clone();
        }
        if let Some(repo) = cfg.repo.filter(|r| !r.trim().is_empty()) {
            def_policy.repo = repo.trim().to_string();
        }
        def_policy = normalize_policy(def_policy);

        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(15))
            .build()
            .map_err(|e| e.to_string())?;

        let mut initial_state = State {
            policy: def_policy,
            webhook_configured: !webhook_secret.is_empty(),
            token_configured: !github_token.is_empty(),
            ..State::default()
        };

        let state_file = base_dir.join("state.json");
        if let Ok(raw) = fs::read(&state_file) {
            if let Ok(mut parsed) = serde_json::from_slice::<State>(&raw) {
                parsed.policy = normalize_policy(parsed.policy);
                parsed.webhook_configured = !webhook_secret.is_empty();
                parsed.token_configured = !github_token.is_empty();
                initial_state = parsed;
            }
        }

        let mgr = Self {
            base_dir,
            client,
            github_api_base: api_base,
            github_download_base,
            base_path,
            github_token,
            webhook_secret,
            notify_webhook_url,
            pulse_url,
            site_host,
            last_pulse_at: Arc::new(AtomicI64::new(0)),
            policy_file_path,
            failure_threshold,
            etags: Arc::new(Mutex::new(HashMap::new())),
            failure_hits: Arc::new(Mutex::new(HashMap::new())),
            apply_lock: Arc::new(Mutex::new(())),
            state: Arc::new(Mutex::new(initial_state)),
        };

        mgr.sync_policy_file_if_newer();
        Ok(mgr)
    }

    fn sync_policy_file_if_newer(&self) {
        let Some(ref path) = self.policy_file_path else {
            return;
        };
        let Ok(meta) = fs::metadata(path) else {
            return;
        };
        let Ok(modified) = meta.modified() else {
            return;
        };
        let Ok(dur) = modified.duration_since(UNIX_EPOCH) else {
            return;
        };
        let mtime = dur.as_secs() as i64;
        if let Ok(mut st) = self.state.try_lock() {
            if mtime > st.policy.updated_at.unwrap_or(0) {
                if let Ok(raw) = fs::read(path) {
                    if let Ok(parsed) = serde_json::from_slice::<Policy>(&raw) {
                        let mut norm = normalize_policy(parsed);
                        norm.updated_at = Some(mtime);
                        norm.updated_by = Some("policy-file".to_string());
                        st.policy = norm;
                        let _ = self.save_state(&mut st);
                    }
                }
            }
        }
    }

    pub fn base_dir(&self) -> &Path {
        &self.base_dir
    }

    pub fn webhook_secret(&self) -> &str {
        &self.webhook_secret
    }

    fn save_state(&self, st: &mut State) -> Result<(), String> {
        st.webhook_configured = !self.webhook_secret.is_empty();
        st.token_configured = !self.github_token.is_empty();
        let data = serde_json::to_vec_pretty(st).map_err(|e| e.to_string())?;
        let state_path = self.base_dir.join("state.json");
        let tmp_path = self.base_dir.join("state.json.tmp");
        fs::write(&tmp_path, data).map_err(|e| e.to_string())?;
        fs::rename(tmp_path, state_path).map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn status(&self) -> State {
        let mut st = self.state.lock().await.clone();
        st.webhook_configured = !self.webhook_secret.is_empty();
        st.token_configured = !self.github_token.is_empty();
        st
    }

    pub async fn set_policy(&self, policy: Policy) -> Policy {
        let norm = normalize_policy(policy);
        let mut st = self.state.lock().await;
        st.policy = norm.clone();
        let _ = self.save_state(&mut st);
        norm
    }

    async fn gh_get_conditional(
        &self,
        raw_url: &str,
        accept: &str,
        use_etag: bool,
    ) -> Result<Option<(Vec<u8>, Option<String>)>, String> {
        let mut req = self
            .client
            .get(raw_url)
            .header(ACCEPT, accept)
            .header(USER_AGENT, "falcontechnix-weather-fx-updater-rust");
        if !self.github_token.is_empty() && raw_url.starts_with(&self.github_api_base) {
            req = req.header(AUTHORIZATION, format!("Bearer {}", self.github_token));
        }
        if use_etag {
            let etags = self.etags.lock().await;
            if let Some(etag) = etags.get(raw_url) {
                req = req.header(IF_NONE_MATCH, etag.as_str());
            }
        }

        let resp = req.send().await.map_err(|e| e.to_string())?;
        let status = resp.status();
        if status == reqwest::StatusCode::NOT_MODIFIED {
            return Ok(None);
        }

        if let Some(rem) = resp.headers().get("x-ratelimit-remaining").and_then(|v| v.to_str().ok()) {
            if rem == "0" {
                if let Some(reset_val) = resp
                    .headers()
                    .get("x-ratelimit-reset")
                    .and_then(|v| v.to_str().ok())
                    .and_then(|s| s.parse::<i64>().ok())
                {
                    let mut st = self.state.lock().await;
                    st.rate_limit_reset_at = reset_val;
                }
            }
        }

        let next_etag = if use_etag {
            resp.headers()
                .get(reqwest::header::ETAG)
                .and_then(|v| v.to_str().ok())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        } else {
            None
        };

        let retry_after = resp
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<i64>().ok());

        let body = resp.bytes().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            if let Some(sec) = retry_after {
                let mut st = self.state.lock().await;
                st.rate_limit_reset_at = Utc::now().timestamp() + sec.max(1);
            }
            let snippet = String::from_utf8_lossy(&body);
            return Err(format!("github HTTP {status} for {raw_url}: {}", snippet.trim()));
        }

        Ok(Some((body.to_vec(), next_etag)))
    }

    async fn gh_get(&self, raw_url: &str, accept: &str) -> Result<Vec<u8>, String> {
        match self.gh_get_conditional(raw_url, accept, false).await? {
            Some((b, _)) => Ok(b),
            None => Err("unexpected 304 not modified".to_string()),
        }
    }

    pub fn base_path(&self) -> &str {
        &self.base_path
    }

    async fn fetch_release_direct_cdn(
        &self,
        owner: &str,
        repo: &str,
        tag: &str,
        use_etag: bool,
    ) -> Result<Option<(GhRelease, Manifest, HashMap<String, GhReleaseAsset>, String, Option<String>)>, String> {
        let manifest_url = format!(
            "{}/{owner}/{repo}/releases/download/{tag}/manifest.json",
            self.github_download_base
        );
        let Some((mb, etag)) = self
            .gh_get_conditional(&manifest_url, "application/octet-stream", use_etag)
            .await?
        else {
            return Ok(None);
        };
        let manifest: Manifest =
            serde_json::from_slice(&mb).map_err(|e| format!("invalid manifest.json from CDN: {e}"))?;
        let js_url = resolve_relative_url(&manifest_url, "weather-fx-runtime.js");
        let css_url = resolve_relative_url(&manifest_url, "weather-fx-runtime.css");
        let mut asset_map = HashMap::new();
        asset_map.insert(
            "weather-fx-runtime.js".to_string(),
            GhReleaseAsset {
                name: "weather-fx-runtime.js".to_string(),
                url: js_url.clone(),
                browser_download_url: js_url,
            },
        );
        asset_map.insert(
            "weather-fx-runtime.css".to_string(),
            GhReleaseAsset {
                name: "weather-fx-runtime.css".to_string(),
                url: css_url.clone(),
                browser_download_url: css_url,
            },
        );
        if !manifest.assets.holidays.is_empty() {
            let hol_url = resolve_relative_url(&manifest_url, "weather-fx-holidays.tar.gz");
            asset_map.insert(
                "weather-fx-holidays.tar.gz".to_string(),
                GhReleaseAsset {
                    name: "weather-fx-holidays.tar.gz".to_string(),
                    url: hol_url.clone(),
                    browser_download_url: hol_url,
                },
            );
        }
        let rel = GhRelease {
            tag_name: tag.to_string(),
            prerelease: manifest.prerelease,
            draft: false,
            assets: Vec::new(),
        };
        Ok(Some((rel, manifest, asset_map, manifest_url, etag)))
    }

    async fn fetch_release_candidate(
        &self,
        policy: &Policy,
        explicit_ref: &str,
        use_etag: bool,
    ) -> Result<Option<(GhRelease, Manifest, HashMap<String, GhReleaseAsset>, String, Option<String>)>, String> {
        if !policy.manifest_url.is_empty() && explicit_ref.is_empty() {
            let Some((mb, etag)) = self
                .gh_get_conditional(&policy.manifest_url, "application/json", use_etag)
                .await?
            else {
                return Ok(None);
            };
            let manifest: Manifest =
                serde_json::from_slice(&mb).map_err(|e| format!("invalid manifest.json: {e}"))?;
            let js_rel = if manifest.assets.js.is_empty() {
                "weather-fx-runtime.js"
            } else {
                manifest.assets.js.as_str()
            };
            let css_rel = if manifest.assets.css.is_empty() {
                "weather-fx-runtime.css"
            } else {
                manifest.assets.css.as_str()
            };
            let mut asset_map = HashMap::new();
            asset_map.insert(
                "weather-fx-runtime.js".to_string(),
                GhReleaseAsset {
                    name: "weather-fx-runtime.js".to_string(),
                    url: resolve_relative_url(&policy.manifest_url, js_rel),
                    browser_download_url: String::new(),
                },
            );
            asset_map.insert(
                "weather-fx-runtime.css".to_string(),
                GhReleaseAsset {
                    name: "weather-fx-runtime.css".to_string(),
                    url: resolve_relative_url(&policy.manifest_url, css_rel),
                    browser_download_url: String::new(),
                },
            );
            if !manifest.assets.holidays.is_empty() {
                asset_map.insert(
                    "weather-fx-holidays.tar.gz".to_string(),
                    GhReleaseAsset {
                        name: "weather-fx-holidays.tar.gz".to_string(),
                        url: resolve_relative_url(&policy.manifest_url, &manifest.assets.holidays),
                        browser_download_url: String::new(),
                    },
                );
            }
            let rel = GhRelease {
                tag_name: manifest.version.clone(),
                prerelease: manifest.prerelease,
                draft: false,
                assets: Vec::new(),
            };
            return Ok(Some((rel, manifest, asset_map, policy.manifest_url.clone(), etag)));
        }

        let Some((owner, repo)) = policy.repo.split_once('/') else {
            return Err("invalid repo".to_string());
        };

        let rate_limited_now = {
            let st = self.state.lock().await;
            self.github_token.is_empty() && st.rate_limit_reset_at > Utc::now().timestamp()
        };

        let mut tag = "latest-runtime".to_string();
        if !explicit_ref.is_empty() && !is_valid_hex_sha(&explicit_ref.to_ascii_lowercase()) {
            tag = explicit_ref.to_string();
        } else if policy.mode == "pinned"
            && !policy.pinned_ref.is_empty()
            && !is_valid_hex_sha(&policy.pinned_ref.to_ascii_lowercase())
        {
            tag = policy.pinned_ref.clone();
        } else if !rate_limited_now
            && (policy.channel == "stable"
                || policy.mode == "auto-patch"
                || policy.mode == "auto-minor"
                || policy.mode == "auto-major")
        {
            let list_url = format!("{}/repos/{owner}/{repo}/releases?per_page=15", self.github_api_base);
            if let Ok(bytes) = self.gh_get(&list_url, "application/vnd.github+json").await {
                if let Ok(rels) = serde_json::from_slice::<Vec<GhRelease>>(&bytes) {
                    for r in rels {
                        if r.draft || r.tag_name == "latest-runtime" {
                            continue;
                        }
                        if r.prerelease && !policy.allow_prerelease && policy.channel != "beta" {
                            continue;
                        }
                        tag = r.tag_name;
                        break;
                    }
                }
            }
        }

        if rate_limited_now && !self.github_download_base.is_empty() {
            return self.fetch_release_direct_cdn(owner, repo, &tag, use_etag).await;
        }

        let rel_url = format!(
            "{}/repos/{owner}/{repo}/releases/tags/{tag}",
            self.github_api_base
        );
        let rel_bytes_res = self
            .gh_get_conditional(&rel_url, "application/vnd.github+json", use_etag)
            .await;
        let Some((rel_bytes, etag)) = (match rel_bytes_res {
            Ok(v) => v,
            Err(api_err) => {
                if !self.github_download_base.is_empty() {
                    if let Ok(cdn_res) = self.fetch_release_direct_cdn(owner, repo, &tag, use_etag).await {
                        return Ok(cdn_res);
                    }
                }
                return Err(api_err);
            }
        }) else {
            return Ok(None);
        };
        let rel: GhRelease = serde_json::from_slice(&rel_bytes).map_err(|e| e.to_string())?;

        let mut asset_map = HashMap::new();
        for a in &rel.assets {
            let preferred_url = if !a.browser_download_url.is_empty() {
                a.browser_download_url.clone()
            } else {
                a.url.clone()
            };
            asset_map.insert(
                a.name.clone(),
                GhReleaseAsset {
                    name: a.name.clone(),
                    url: preferred_url,
                    browser_download_url: a.browser_download_url.clone(),
                },
            );
        }

        let m_asset = asset_map
            .get("manifest.json")
            .ok_or_else(|| "release missing manifest.json asset".to_string())?;
        let m_url = if !m_asset.browser_download_url.is_empty() {
            m_asset.browser_download_url.as_str()
        } else {
            m_asset.url.as_str()
        };
        let mb = self.gh_get(m_url, "application/octet-stream").await?;
        let manifest: Manifest =
            serde_json::from_slice(&mb).map_err(|e| format!("invalid manifest.json: {e}"))?;

        Ok(Some((rel, manifest, asset_map, rel_url, etag)))
    }

    fn send_notification(&self, event: &str, reason: &str, version: &str, sha: &str, policy: &Policy) {
        let target = if !policy.notify_webhook_url.is_empty() {
            policy.notify_webhook_url.clone()
        } else if !self.notify_webhook_url.is_empty() {
            self.notify_webhook_url.clone()
        } else {
            return;
        };
        let short = &sha[..sha.len().min(8)];
        let payload = serde_json::json!({
            "content": format!("[weather-fx] {event} v{version} ({short}): {reason}"),
            "event": event,
            "version": version,
            "commitSha": sha,
            "reason": reason,
            "repo": policy.repo,
            "timestamp": Utc::now().to_rfc3339(),
        });
        let client = self.client.clone();
        tokio::spawn(async move {
            let _ = client.post(target).json(&payload).send().await;
        });
    }

    fn send_pulse_checkin(&self, version: &str, sha: &str, force: bool) {
        if self.pulse_url.is_empty() || version.trim().is_empty() || self.site_host.trim().is_empty() {
            return;
        }
        let now = Utc::now().timestamp();
        let prev = self.last_pulse_at.load(Ordering::Relaxed);
        if !force && now - prev < 600 {
            return;
        }
        self.last_pulse_at.store(now, Ordering::Relaxed);
        let payload = serde_json::json!({
            "site": self.site_host,
            "version": version.trim().trim_start_matches('v'),
            "commitSha": sha,
            "source": "rust",
        });
        let target = self.pulse_url.clone();
        let client = self.client.clone();
        tokio::spawn(async move {
            let _ = client.post(target).json(&payload).send().await;
        });
    }

    pub async fn check_or_apply(
        &self,
        trigger: &str,
        force_apply: bool,
        explicit_ref: &str,
    ) -> Result<serde_json::Value, String> {
        let _guard = self.apply_lock.lock().await;

        let (policy, active_ver, active_sha, quarantined, rate_reset) = {
            let st = self.state.lock().await;
            (
                st.policy.clone(),
                st.active_version.clone(),
                st.active_sha.clone(),
                st.quarantined_shas.clone(),
                st.rate_limit_reset_at,
            )
        };

        if !force_apply && !is_trigger_permitted(&policy, trigger) {
            return Ok(serde_json::json!({
                "ok": true,
                "applied": false,
                "reason": "trigger disabled by policy",
            }));
        }
        // When unauthenticated and rate-limited, fetch_release_candidate routes
        // straight to the quota-free GitHub Releases CDN fallback.
        let _ = rate_reset;

        let candidate = self
            .fetch_release_candidate(&policy, explicit_ref, !force_apply)
            .await;
        let (rel, manifest, asset_map, etag_url, pending_etag) = match candidate {
            Ok(Some(v)) => v,
            Ok(None) => {
                let mut st = self.state.lock().await;
                st.last_check_at = Utc::now().timestamp();
                st.last_check_status = "up_to_date".to_string();
                st.last_reason = "not modified (ETag 304)".to_string();
                st.last_trigger = trigger.to_string();
                let _ = self.save_state(&mut st);
                drop(st);
                self.send_pulse_checkin(&active_ver, &active_sha, false);
                return Ok(serde_json::json!({
                    "ok": true,
                    "applied": false,
                    "hasUpdate": false,
                    "reason": "not modified (ETag 304)",
                }));
            }
            Err(err) => {
                let mut st = self.state.lock().await;
                st.last_check_at = Utc::now().timestamp();
                st.last_check_status = "error".to_string();
                st.last_reason = err.clone();
                st.last_trigger = trigger.to_string();
                let _ = self.save_state(&mut st);
                self.send_notification("error", &err, &active_ver, &active_sha, &policy);
                return Err(err);
            }
        };

        let sha_key = manifest.commit_sha.trim().to_ascii_lowercase();
        if !force_apply && !sha_key.is_empty() && contains_sha(&quarantined, &sha_key) {
            let short = &sha_key[..sha_key.len().min(7)];
            let reason = format!("skipping quarantined commit {short}");
            let mut st = self.state.lock().await;
            st.remote_version = manifest.version.clone();
            st.remote_sha = manifest.commit_sha.clone();
            st.last_check_at = Utc::now().timestamp();
            st.last_check_status = "quarantined".to_string();
            st.last_reason = reason.clone();
            st.last_trigger = trigger.to_string();
            let _ = self.save_state(&mut st);
            return Ok(serde_json::json!({
                "ok": true,
                "applied": false,
                "hasUpdate": false,
                "version": manifest.version,
                "commitSha": manifest.commit_sha,
                "reason": reason,
            }));
        }

        let decision = evaluate_decision(
            &policy,
            &active_ver,
            &active_sha,
            &manifest,
            &rel.tag_name,
            Utc::now(),
        );
        if !force_apply && !decision.should_apply {
            let mut holidays_synced = false;
            let mut new_hol_sha = String::new();
            if policy.enabled && policy.mode != "off" && policy.mode != "notify" {
                if let Ok((got_sha, synced)) = self
                    .sync_holidays_if_needed(&manifest, &asset_map, &policy)
                    .await
                {
                    if synced {
                        holidays_synced = true;
                        new_hol_sha = got_sha;
                    }
                }
            }
            if let Some(tag) = pending_etag {
                self.etags.lock().await.insert(etag_url.clone(), tag);
            }
            let mut st = self.state.lock().await;
            if holidays_synced && !new_hol_sha.is_empty() {
                st.active_holidays_sha256 = new_hol_sha;
            }
            st.remote_version = manifest.version.clone();
            st.remote_sha = manifest.commit_sha.clone();
            st.last_check_at = Utc::now().timestamp();
            st.last_check_status = if decision.has_update {
                "update_available".to_string()
            } else {
                "up_to_date".to_string()
            };
            st.last_reason = decision.reason.clone();
            st.last_trigger = trigger.to_string();
            let _ = self.save_state(&mut st);
            if decision.should_notify && decision.has_update {
                self.send_notification(
                    "update_available",
                    &decision.reason,
                    &manifest.version,
                    &manifest.commit_sha,
                    &policy,
                );
            }
            self.send_pulse_checkin(&active_ver, &active_sha, false);
            return Ok(serde_json::json!({
                "ok": true,
                "applied": false,
                "hasUpdate": decision.has_update,
                "holidaysSynced": holidays_synced,
                "version": manifest.version,
                "commitSha": manifest.commit_sha,
                "reason": decision.reason,
            }));
        }

        if !is_valid_hex_sha(&sha_key) {
            return Err(format!("invalid manifest commitSha {:?}", manifest.commit_sha));
        }
        let js_asset = asset_map
            .get("weather-fx-runtime.js")
            .ok_or_else(|| "release missing weather-fx-runtime.js".to_string())?;
        let css_asset = asset_map
            .get("weather-fx-runtime.css")
            .ok_or_else(|| "release missing weather-fx-runtime.css".to_string())?;

        let js_url = if !js_asset.url.is_empty() {
            &js_asset.url
        } else {
            &js_asset.browser_download_url
        };
        let css_url = if !css_asset.url.is_empty() {
            &css_asset.url
        } else {
            &css_asset.browser_download_url
        };

        let js_bytes = self.gh_get(js_url, "application/octet-stream").await?;
        let css_bytes = self.gh_get(css_url, "application/octet-stream").await?;
        if js_bytes.len() < 128 || css_bytes.len() < 32 {
            return Err("downloaded bundle failed minimum size check".to_string());
        }

        let got_js = sha256_hex(&js_bytes);
        let got_css = sha256_hex(&css_bytes);
        if policy.require_verified_checksum {
            if manifest.sha256.js.trim().is_empty() || manifest.sha256.css.trim().is_empty() {
                return Err("manifest missing required sha256 checksums".to_string());
            }
            if !got_js.eq_ignore_ascii_case(&manifest.sha256.js) {
                return Err(format!(
                    "JS SHA-256 mismatch: got {got_js} want {}",
                    manifest.sha256.js
                ));
            }
            if !got_css.eq_ignore_ascii_case(&manifest.sha256.css) {
                return Err(format!(
                    "CSS SHA-256 mismatch: got {got_css} want {}",
                    manifest.sha256.css
                ));
            }
        }

        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let stage_dir = self
            .base_dir
            .join("releases")
            .join(format!(".staging-{sha_key}-{nanos}"));
        let rel_dir = self.base_dir.join("releases").join(&sha_key);
        fs::create_dir_all(&stage_dir).map_err(|e| e.to_string())?;
        let mb = serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
        if let Err(e) = fs::write(stage_dir.join("manifest.json"), mb)
            .and_then(|_| fs::write(stage_dir.join("weather-fx-runtime.js"), js_bytes))
            .and_then(|_| fs::write(stage_dir.join("weather-fx-runtime.css"), css_bytes))
        {
            let _ = fs::remove_dir_all(&stage_dir);
            return Err(e.to_string());
        }
        if rel_dir.exists() {
            let _ = fs::remove_dir_all(&rel_dir);
        }
        if let Err(e) = fs::rename(&stage_dir, &rel_dir) {
            let _ = fs::remove_dir_all(&stage_dir);
            return Err(e.to_string());
        }

        let mut holidays_synced = false;
        let mut new_hol_sha = String::new();
        if let Ok((got_sha, synced)) = self
            .sync_holidays_if_needed(&manifest, &asset_map, &policy)
            .await
        {
            if synced {
                holidays_synced = true;
                new_hol_sha = got_sha;
            }
        }

        let now = Utc::now().timestamp();
        let short = &sha_key[..sha_key.len().min(7)];
        if let Some(tag) = pending_etag {
            self.etags.lock().await.insert(etag_url, tag);
        }
        let prev_keep = {
            let mut st = self.state.lock().await;
            if !st.active_sha.is_empty() && st.active_sha != sha_key {
                st.previous_sha = st.active_sha.clone();
                st.previous_version = st.active_version.clone();
                st.previous_js_sha256 = st.active_js_sha256.clone();
                st.previous_css_sha256 = st.active_css_sha256.clone();
            }
            st.active_sha = sha_key.clone();
            st.active_version = manifest.version.clone();
            st.active_js_sha256 = got_js;
            st.active_css_sha256 = got_css;
            if holidays_synced && !new_hol_sha.is_empty() {
                st.active_holidays_sha256 = new_hol_sha;
            }
            if force_apply {
                st.quarantined_shas.retain(|s| !s.eq_ignore_ascii_case(&sha_key));
            }
            st.remote_sha = sha_key.clone();
            st.remote_version = manifest.version.clone();
            st.last_check_at = now;
            st.last_update_at = now;
            st.last_check_status = "updated".to_string();
            st.last_reason = format!("activated {short}");
            st.last_trigger = trigger.to_string();
            let _ = self.save_state(&mut st);
            st.previous_sha.clone()
        };

        self.prune_releases(&sha_key, &prev_keep, 5);
        self.send_notification(
            "updated",
            &format!("activated {short}"),
            &manifest.version,
            &sha_key,
            &policy,
        );
        self.send_pulse_checkin(&manifest.version, &sha_key, true);
        Ok(serde_json::json!({
            "ok": true,
            "applied": true,
            "holidaysSynced": holidays_synced,
            "version": manifest.version,
            "commitSha": sha_key,
            "reason": format!("activated {short}"),
        }))
    }

    async fn sync_holidays_if_needed(
        &self,
        manifest: &Manifest,
        asset_map: &HashMap<String, GhReleaseAsset>,
        policy: &Policy,
    ) -> Result<(String, bool), String> {
        let Some(hol_asset) = asset_map.get("weather-fx-holidays.tar.gz") else {
            return Ok((String::new(), false));
        };
        if manifest.assets.holidays.is_empty() {
            return Ok((String::new(), false));
        }
        let hol_url = if !hol_asset.url.is_empty() {
            hol_asset.url.as_str()
        } else {
            hol_asset.browser_download_url.as_str()
        };
        if hol_url.is_empty() {
            return Ok((String::new(), false));
        }
        let want_sha = manifest.sha256.holidays.trim();
        let holidays_dir = self.base_dir.join("holidays");
        let active_hol_sha = {
            let st = self.state.lock().await;
            st.active_holidays_sha256.clone()
        };
        if !want_sha.is_empty()
            && want_sha.eq_ignore_ascii_case(&active_hol_sha)
            && holidays_dir.is_dir()
        {
            return Ok((active_hol_sha, false));
        }
        let tar_bytes = self.gh_get(hol_url, "application/octet-stream").await?;
        if tar_bytes.len() < 128 {
            return Err("downloaded holiday archive failed minimum size check".to_string());
        }
        let got_sha = sha256_hex(&tar_bytes);
        if policy.require_verified_checksum
            && !want_sha.is_empty()
            && !got_sha.eq_ignore_ascii_case(want_sha)
        {
            return Err(format!(
                "holiday archive SHA-256 mismatch: got {got_sha} want {want_sha}"
            ));
        }
        extract_holidays_tar_gz(&tar_bytes, &holidays_dir)?;
        Ok((got_sha, true))
    }

    fn rollback_state(&self, st: &mut State) -> Result<serde_json::Value, String> {
        if st.previous_sha.is_empty() {
            return Err("no previous release available for rollback".to_string());
        }
        let prev_dir = self.base_dir.join("releases").join(&st.previous_sha);
        if !prev_dir.join("weather-fx-runtime.js").exists() {
            return Err("previous release files missing on disk".to_string());
        }
        let cur_sha = st.active_sha.clone();
        let cur_ver = st.active_version.clone();
        let cur_js = st.active_js_sha256.clone();
        let cur_css = st.active_css_sha256.clone();
        st.active_sha = st.previous_sha.clone();
        st.active_version = st.previous_version.clone();
        st.active_js_sha256 = st.previous_js_sha256.clone();
        st.active_css_sha256 = st.previous_css_sha256.clone();
        st.previous_sha = cur_sha;
        st.previous_version = cur_ver;
        st.previous_js_sha256 = cur_js;
        st.previous_css_sha256 = cur_css;
        st.last_update_at = Utc::now().timestamp();
        st.last_check_status = "rolled_back".to_string();
        let short = &st.active_sha[..st.active_sha.len().min(7)];
        st.last_reason = format!("rolled back to {short}");
        self.save_state(st)?;
        Ok(serde_json::json!({
            "ok": true,
            "version": st.active_version,
            "commitSha": st.active_sha,
            "reason": st.last_reason,
        }))
    }

    pub async fn rollback(&self) -> Result<serde_json::Value, String> {
        let mut st = self.state.lock().await;
        let res = self.rollback_state(&mut st)?;
        let pol = st.policy.clone();
        let ver = st.active_version.clone();
        let sha = st.active_sha.clone();
        let reason = st.last_reason.clone();
        drop(st);
        self.send_notification("rolled_back", &reason, &ver, &sha, &pol);
        Ok(res)
    }

    pub async fn report_client_failure(
        &self,
        sha: &str,
        reason: &str,
        client_key: &str,
    ) -> serde_json::Value {
        let clean_sha = sha.trim().to_ascii_lowercase();
        if clean_sha.is_empty() {
            return serde_json::json!({"ok": true, "ignored": "empty sha"});
        }
        let client_id = if client_key.is_empty() { "anon" } else { client_key };
        let now = Utc::now().timestamp();

        let (is_active, auto_rb, has_prev) = {
            let st = self.state.lock().await;
            (
                st.active_sha.eq_ignore_ascii_case(&clean_sha),
                st.policy.auto_rollback,
                !st.previous_sha.is_empty(),
            )
        };
        if !is_active {
            return serde_json::json!({"ok": true, "ignored": "sha not currently active"});
        }

        let count = {
            let mut map = self.failure_hits.lock().await;
            let hits = map.entry(clean_sha.clone()).or_default();
            let cutoff = now - 300;
            hits.retain(|h| h.at >= cutoff);
            if !hits.iter().any(|h| h.client_key == client_id) {
                hits.push(ClientFailureHit {
                    client_key: client_id.to_string(),
                    at: now,
                });
            }
            hits.len()
        };

        if count >= self.failure_threshold && auto_rb && has_prev {
            let mut st = self.state.lock().await;
            if !contains_sha(&st.quarantined_shas, &clean_sha) {
                st.quarantined_shas.push(clean_sha.clone());
                if st.quarantined_shas.len() > 20 {
                    let drop_n = st.quarantined_shas.len() - 20;
                    st.quarantined_shas.drain(0..drop_n);
                }
            }
            if let Ok(rb_res) = self.rollback_state(&mut st) {
                let short = &clean_sha[..clean_sha.len().min(7)];
                st.last_reason = format!(
                    "auto-rolled back from {short} ({count} client failures: {reason})"
                );
                let _ = self.save_state(&mut st);
                let pol = st.policy.clone();
                let ver = st.active_version.clone();
                let sha_now = st.active_sha.clone();
                drop(st);
                self.failure_hits.lock().await.remove(&clean_sha);
                self.send_notification(
                    "auto_rolled_back",
                    &format!("quarantined {short}: {reason}"),
                    &ver,
                    &sha_now,
                    &pol,
                );
                return serde_json::json!({
                    "ok": true,
                    "autoRollback": true,
                    "quarantined": clean_sha,
                    "rolledBackTo": rb_res,
                });
            }
        }

        serde_json::json!({
            "ok": true,
            "autoRollback": false,
            "failures": count,
            "threshold": self.failure_threshold,
        })
    }

    fn prune_releases(&self, keep_a: &str, keep_b: &str, max_keep: usize) {
        let Ok(entries) = fs::read_dir(self.base_dir.join("releases")) else {
            return;
        };
        let mut dirs: Vec<(PathBuf, std::time::SystemTime)> = Vec::new();
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with(".staging-") || name == keep_a || name == keep_b {
                continue;
            }
            if let Ok(meta) = entry.metadata() {
                if meta.is_dir() {
                    let mod_time = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
                    dirs.push((entry.path(), mod_time));
                }
            }
        }
        dirs.sort_by(|a, b| b.1.cmp(&a.1));
        let keep_extras = max_keep.saturating_sub(2);
        for (path, _) in dirs.into_iter().skip(keep_extras) {
            let _ = fs::remove_dir_all(path);
        }
    }

    pub fn spawn_poller(self: Arc<Self>) -> tokio::task::JoinHandle<()> {
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(3)).await;
            let st0 = self.status().await;
            if st0.policy.enabled
                && (st0.policy.trigger == "poll" || st0.policy.trigger == "both")
            {
                if let Err(err) = self.check_or_apply("poll", false, "").await {
                    tracing::warn!(%err, "weather-fx startup poll failed");
                }
            }

            let mut ticker = tokio::time::interval(std::time::Duration::from_secs(60));
            let mut jitter_secs: i64 = 0;
            loop {
                ticker.tick().await;
                let st = self.status().await;
                if !st.policy.enabled
                    || (st.policy.trigger != "poll" && st.policy.trigger != "both")
                {
                    continue;
                }
                let interval_secs = (st.policy.poll_interval_minutes as i64) * 60 + jitter_secs;
                let now = Utc::now().timestamp();
                if st.last_check_at == 0 || (now - st.last_check_at) >= interval_secs {
                    jitter_secs = (Utc::now().timestamp_subsec_nanos() % 45) as i64;
                    if let Err(err) = self.check_or_apply("poll", false, "").await {
                        tracing::warn!(%err, "weather-fx scheduled poll failed");
                    }
                }
            }
        })
    }
}
