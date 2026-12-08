// SPDX-License-Identifier: AGPL-3.0-only

use crate::policy::{
    evaluate_decision, is_trigger_permitted, normalize_policy, Manifest, Policy,
};
use chrono::Utc;
use hmac::{Hmac, Mac};
use reqwest::header::{ACCEPT, AUTHORIZATION, USER_AGENT};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use subtle::ConstantTimeEq;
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
    #[serde(default)]
    pub previous_version: String,
    #[serde(default)]
    pub previous_sha: String,
    #[serde(default)]
    pub remote_version: String,
    #[serde(default)]
    pub remote_sha: String,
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
    pub github_token: Option<String>,
    pub webhook_secret: Option<String>,
    pub default_policy: Option<Policy>,
}

impl Default for ManagerConfig {
    fn default() -> Self {
        Self {
            data_dir: PathBuf::from("./weather-fx-data"),
            repo: None,
            github_api_base: None,
            github_token: None,
            webhook_secret: None,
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

#[derive(Clone)]
pub struct WeatherFxManager {
    base_dir: PathBuf,
    client: reqwest::Client,
    github_api_base: String,
    github_token: String,
    webhook_secret: String,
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

        let mut def_policy = cfg.default_policy.map(normalize_policy).unwrap_or_default();
        if let Some(repo) = cfg.repo.filter(|r| !r.trim().is_empty()) {
            def_policy.repo = repo.trim().to_string();
            def_policy = normalize_policy(def_policy);
        }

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

        Ok(Self {
            base_dir,
            client,
            github_api_base: api_base,
            github_token,
            webhook_secret,
            state: Arc::new(Mutex::new(initial_state)),
        })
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

    async fn gh_get(&self, raw_url: &str, accept: &str) -> Result<Vec<u8>, String> {
        let mut req = self
            .client
            .get(raw_url)
            .header(ACCEPT, accept)
            .header(USER_AGENT, "falcontechnix-weather-fx-updater-rust");
        if !self.github_token.is_empty() {
            req = req.header(AUTHORIZATION, format!("Bearer {}", self.github_token));
        }
        let resp = req.send().await.map_err(|e| e.to_string())?;
        let status = resp.status();
        let body = resp.bytes().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            let snippet = String::from_utf8_lossy(&body);
            return Err(format!("github HTTP {status} for {raw_url}: {}", snippet.trim()));
        }
        Ok(body.to_vec())
    }

    async fn fetch_release_candidate(
        &self,
        policy: &Policy,
        explicit_ref: &str,
    ) -> Result<(GhRelease, Manifest, HashMap<String, GhReleaseAsset>), String> {
        let Some((owner, repo)) = policy.repo.split_once('/') else {
            return Err("invalid repo".to_string());
        };

        let mut tag = "latest-runtime".to_string();
        if !explicit_ref.is_empty() && !is_valid_hex_sha(&explicit_ref.to_ascii_lowercase()) {
            tag = explicit_ref.to_string();
        } else if policy.mode == "pinned"
            && !policy.pinned_ref.is_empty()
            && !is_valid_hex_sha(&policy.pinned_ref.to_ascii_lowercase())
        {
            tag = policy.pinned_ref.clone();
        } else if policy.channel == "stable"
            || policy.mode == "auto-patch"
            || policy.mode == "auto-minor"
            || policy.mode == "auto-major"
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

        let rel_url = format!(
            "{}/repos/{owner}/{repo}/releases/tags/{tag}",
            self.github_api_base
        );
        let rel_bytes = self.gh_get(&rel_url, "application/vnd.github+json").await?;
        let rel: GhRelease = serde_json::from_slice(&rel_bytes).map_err(|e| e.to_string())?;

        let mut asset_map = HashMap::new();
        for a in &rel.assets {
            asset_map.insert(
                a.name.clone(),
                GhReleaseAsset {
                    name: a.name.clone(),
                    url: a.url.clone(),
                    browser_download_url: a.browser_download_url.clone(),
                },
            );
        }

        let m_asset = asset_map
            .get("manifest.json")
            .ok_or_else(|| "release missing manifest.json asset".to_string())?;
        let m_url = if !m_asset.url.is_empty() {
            m_asset.url.as_str()
        } else {
            m_asset.browser_download_url.as_str()
        };
        let mb = self.gh_get(m_url, "application/octet-stream").await?;
        let manifest: Manifest =
            serde_json::from_slice(&mb).map_err(|e| format!("invalid manifest.json: {e}"))?;

        Ok((rel, manifest, asset_map))
    }

    pub async fn check_or_apply(
        &self,
        trigger: &str,
        force_apply: bool,
        explicit_ref: &str,
    ) -> Result<serde_json::Value, String> {
        let (policy, active_ver, active_sha) = {
            let st = self.state.lock().await;
            (
                st.policy.clone(),
                st.active_version.clone(),
                st.active_sha.clone(),
            )
        };

        if !force_apply && !is_trigger_permitted(&policy, trigger) {
            return Ok(serde_json::json!({
                "ok": true,
                "applied": false,
                "reason": "trigger disabled by policy",
            }));
        }

        let candidate = self.fetch_release_candidate(&policy, explicit_ref).await;
        let (rel, manifest, asset_map) = match candidate {
            Ok(v) => v,
            Err(err) => {
                let mut st = self.state.lock().await;
                st.last_check_at = Utc::now().timestamp();
                st.last_check_status = "error".to_string();
                st.last_reason = err.clone();
                st.last_trigger = trigger.to_string();
                let _ = self.save_state(&mut st);
                return Err(err);
            }
        };

        let decision = evaluate_decision(
            &policy,
            &active_ver,
            &active_sha,
            &manifest,
            &rel.tag_name,
            Utc::now(),
        );
        if !force_apply && !decision.should_apply {
            let mut st = self.state.lock().await;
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
            return Ok(serde_json::json!({
                "ok": true,
                "applied": false,
                "hasUpdate": decision.has_update,
                "version": manifest.version,
                "commitSha": manifest.commit_sha,
                "reason": decision.reason,
            }));
        }

        let sha_key = manifest.commit_sha.trim().to_ascii_lowercase();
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

        if policy.require_verified_checksum {
            let got_js = sha256_hex(&js_bytes);
            let got_css = sha256_hex(&css_bytes);
            if !manifest.sha256.js.is_empty() && !got_js.eq_ignore_ascii_case(&manifest.sha256.js) {
                return Err(format!(
                    "JS SHA-256 mismatch: got {got_js} want {}",
                    manifest.sha256.js
                ));
            }
            if !manifest.sha256.css.is_empty() && !got_css.eq_ignore_ascii_case(&manifest.sha256.css)
            {
                return Err(format!(
                    "CSS SHA-256 mismatch: got {got_css} want {}",
                    manifest.sha256.css
                ));
            }
        }

        let rel_dir = self.base_dir.join("releases").join(&sha_key);
        fs::create_dir_all(&rel_dir).map_err(|e| e.to_string())?;
        let mb = serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
        fs::write(rel_dir.join("manifest.json"), mb).map_err(|e| e.to_string())?;
        fs::write(rel_dir.join("weather-fx-runtime.js"), js_bytes).map_err(|e| e.to_string())?;
        fs::write(rel_dir.join("weather-fx-runtime.css"), css_bytes).map_err(|e| e.to_string())?;

        let now = Utc::now().timestamp();
        let short = &sha_key[..sha_key.len().min(7)];
        let prev_keep = {
            let mut st = self.state.lock().await;
            if !st.active_sha.is_empty() && st.active_sha != sha_key {
                st.previous_sha = st.active_sha.clone();
                st.previous_version = st.active_version.clone();
            }
            st.active_sha = sha_key.clone();
            st.active_version = manifest.version.clone();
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
        Ok(serde_json::json!({
            "ok": true,
            "applied": true,
            "version": manifest.version,
            "commitSha": sha_key,
            "reason": format!("activated {short}"),
        }))
    }

    pub async fn rollback(&self) -> Result<serde_json::Value, String> {
        let mut st = self.state.lock().await;
        if st.previous_sha.is_empty() {
            return Err("no previous release available for rollback".to_string());
        }
        let prev_dir = self.base_dir.join("releases").join(&st.previous_sha);
        if !prev_dir.join("weather-fx-runtime.js").exists() {
            return Err("previous release files missing on disk".to_string());
        }
        let cur_sha = st.active_sha.clone();
        let cur_ver = st.active_version.clone();
        st.active_sha = st.previous_sha.clone();
        st.active_version = st.previous_version.clone();
        st.previous_sha = cur_sha;
        st.previous_version = cur_ver;
        st.last_update_at = Utc::now().timestamp();
        st.last_check_status = "rolled_back".to_string();
        let short = &st.active_sha[..st.active_sha.len().min(7)];
        st.last_reason = format!("rolled back to {short}");
        self.save_state(&mut st)?;
        Ok(serde_json::json!({
            "ok": true,
            "version": st.active_version,
            "commitSha": st.active_sha,
            "reason": st.last_reason,
        }))
    }

    fn prune_releases(&self, keep_a: &str, keep_b: &str, max_keep: usize) {
        let Ok(entries) = fs::read_dir(self.base_dir.join("releases")) else {
            return;
        };
        let mut dirs: Vec<(PathBuf, std::time::SystemTime)> = Vec::new();
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name == keep_a || name == keep_b {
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
            let mut ticker = tokio::time::interval(std::time::Duration::from_secs(60));
            loop {
                ticker.tick().await;
                let st = self.status().await;
                if !st.policy.enabled
                    || (st.policy.trigger != "poll" && st.policy.trigger != "both")
                {
                    continue;
                }
                let interval_secs = (st.policy.poll_interval_minutes as i64) * 60;
                let now = Utc::now().timestamp();
                if st.last_check_at == 0 || (now - st.last_check_at) >= interval_secs {
                    if let Err(err) = self.check_or_apply("poll", false, "").await {
                        tracing::warn!(%err, "weather-fx scheduled poll failed");
                    }
                }
            }
        })
    }
}
