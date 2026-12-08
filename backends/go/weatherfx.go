// SPDX-License-Identifier: AGPL-3.0-only

// Package weatherfx implements a reusable runtime release puller, policy engine,
// SHA-256 verifier, atomic installer/rollback manager, HMAC-SHA256 GitHub webhook
// receiver, and HTTP runtime asset server for @falcontechnix/weather-fx.
package weatherfx

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type MaintenanceWindow struct {
	Enabled      bool  `json:"enabled"`
	StartHourUTC int   `json:"startHourUtc"`
	EndHourUTC   int   `json:"endHourUtc"`
	DaysOfWeek   []int `json:"daysOfWeek"`
}

type Policy struct {
	Enabled                 bool              `json:"enabled"`
	Mode                    string            `json:"mode"`
	Trigger                 string            `json:"trigger"`
	Channel                 string            `json:"channel"`
	Branch                  string            `json:"branch"`
	PollIntervalMinutes     int               `json:"pollIntervalMinutes"`
	PinnedRef               string            `json:"pinnedRef"`
	AllowPrerelease         bool              `json:"allowPrerelease"`
	RequireVerifiedChecksum bool              `json:"requireVerifiedChecksum"`
	AutoRollback            bool              `json:"autoRollback"`
	MaintenanceWindow       MaintenanceWindow `json:"maintenanceWindow"`
	HolidayDisplay          string            `json:"holidayDisplay"`
	Repo                    string            `json:"repo"`
	UpdatedBy               string            `json:"updatedBy,omitempty"`
	UpdatedAt               int64             `json:"updatedAt,omitempty"`
}

type Manifest struct {
	Version    string `json:"version"`
	CommitSHA  string `json:"commitSha"`
	ShortSHA   string `json:"shortSha"`
	Branch     string `json:"branch"`
	BuiltAt    string `json:"builtAt"`
	Prerelease bool   `json:"prerelease"`
	Assets     struct {
		JS  string `json:"js"`
		CSS string `json:"css"`
	} `json:"assets"`
	SHA256 struct {
		JS  string `json:"js"`
		CSS string `json:"css"`
	} `json:"sha256"`
}

type State struct {
	Policy            Policy `json:"policy"`
	ActiveVersion     string `json:"activeVersion"`
	ActiveSHA         string `json:"activeSha"`
	PreviousVersion   string `json:"previousVersion"`
	PreviousSHA       string `json:"previousSha"`
	RemoteVersion     string `json:"remoteVersion"`
	RemoteSHA         string `json:"remoteSha"`
	LastCheckAt       int64  `json:"lastCheckAt"`
	LastUpdateAt      int64  `json:"lastUpdateAt"`
	LastCheckStatus   string `json:"lastCheckStatus"`
	LastReason        string `json:"lastReason"`
	LastTrigger       string `json:"lastTrigger"`
	WebhookConfigured bool   `json:"webhookConfigured"`
	TokenConfigured   bool   `json:"tokenConfigured"`
}

type Decision struct {
	HasUpdate    bool   `json:"hasUpdate"`
	ShouldNotify bool   `json:"shouldNotify"`
	ShouldApply  bool   `json:"shouldApply"`
	Bump         string `json:"bump"`
	Reason       string `json:"reason"`
}

type Config struct {
	DataDir       string
	Repo          string
	GitHubAPIBase string
	GitHubToken   string
	WebhookSecret string
	HTTPClient    *http.Client
	DefaultPolicy *Policy
}

type Manager struct {
	mu            sync.Mutex
	baseDir       string
	httpClient    *http.Client
	githubAPIBase string
	githubToken   string
	webhookSecret string
	state         State
}

var (
	hexSHARe            = regexp.MustCompile(`^[a-f0-9]{7,64}$`)
	semverRe            = regexp.MustCompile(`^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?`)
	validModes          = map[string]bool{"off": true, "notify": true, "auto-patch": true, "auto-minor": true, "auto-major": true, "auto-latest": true, "pinned": true}
	validTriggers       = map[string]bool{"manual": true, "poll": true, "webhook": true, "both": true}
	validChannels       = map[string]bool{"main": true, "stable": true, "beta": true, "custom": true}
	validHolidayDisplay = map[string]bool{"ephemeral": true, "pill": true, "both": true, "off": true}
)

func DefaultPolicy() Policy {
	return Policy{
		Enabled:                 true,
		Mode:                    "auto-latest",
		Trigger:                 "both",
		Channel:                 "main",
		Branch:                  "main",
		PollIntervalMinutes:     30,
		PinnedRef:               "",
		AllowPrerelease:         false,
		RequireVerifiedChecksum: true,
		AutoRollback:            true,
		MaintenanceWindow: MaintenanceWindow{
			Enabled:      false,
			StartHourUTC: 2,
			EndHourUTC:   6,
			DaysOfWeek:   []int{0, 1, 2, 3, 4, 5, 6},
		},
		HolidayDisplay: "ephemeral",
		Repo:           "sworrl/weather-fx",
	}
}

func NormalizePolicy(in Policy) Policy {
	def := DefaultPolicy()
	if !validModes[in.Mode] {
		in.Mode = def.Mode
	}
	if !validTriggers[in.Trigger] {
		in.Trigger = def.Trigger
	}
	if !validChannels[in.Channel] {
		in.Channel = def.Channel
	}
	if !validHolidayDisplay[in.HolidayDisplay] {
		in.HolidayDisplay = def.HolidayDisplay
	}
	in.Branch = strings.TrimSpace(in.Branch)
	if in.Branch == "" {
		in.Branch = def.Branch
	}
	in.PinnedRef = strings.TrimSpace(in.PinnedRef)
	in.Repo = strings.TrimSpace(in.Repo)
	if in.Repo == "" || !strings.Contains(in.Repo, "/") {
		in.Repo = def.Repo
	}
	if in.PollIntervalMinutes < 1 {
		in.PollIntervalMinutes = 1
	} else if in.PollIntervalMinutes > 10080 {
		in.PollIntervalMinutes = 10080
	}
	in.MaintenanceWindow.StartHourUTC = ((in.MaintenanceWindow.StartHourUTC % 24) + 24) % 24
	in.MaintenanceWindow.EndHourUTC = ((in.MaintenanceWindow.EndHourUTC % 24) + 24) % 24
	seen := map[int]bool{}
	var days []int
	for _, d := range in.MaintenanceWindow.DaysOfWeek {
		if d >= 0 && d <= 6 && !seen[d] {
			seen[d] = true
			days = append(days, d)
		}
	}
	sort.Ints(days)
	if len(days) == 0 {
		days = []int{0, 1, 2, 3, 4, 5, 6}
	}
	in.MaintenanceWindow.DaysOfWeek = days
	return in
}

func NewManager(cfg Config) (*Manager, error) {
	if strings.TrimSpace(cfg.DataDir) == "" {
		cfg.DataDir = "./weather-fx-data"
	}
	baseDir := filepath.Clean(cfg.DataDir)
	if err := os.MkdirAll(filepath.Join(baseDir, "releases"), 0o750); err != nil {
		return nil, err
	}
	client := cfg.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 15 * time.Second}
	}
	apiBase := strings.TrimSpace(cfg.GitHubAPIBase)
	if apiBase == "" {
		apiBase = envOr("WEATHER_FX_GITHUB_API_URL", "https://api.github.com")
	}
	token := strings.TrimSpace(cfg.GitHubToken)
	if token == "" {
		token = strings.TrimSpace(os.Getenv("WEATHER_FX_GITHUB_TOKEN"))
	}
	secret := strings.TrimSpace(cfg.WebhookSecret)
	if secret == "" {
		secret = strings.TrimSpace(os.Getenv("WEATHER_FX_WEBHOOK_SECRET"))
	}
	defPolicy := DefaultPolicy()
	if cfg.DefaultPolicy != nil {
		defPolicy = NormalizePolicy(*cfg.DefaultPolicy)
	}
	if strings.TrimSpace(cfg.Repo) != "" {
		defPolicy.Repo = strings.TrimSpace(cfg.Repo)
		defPolicy = NormalizePolicy(defPolicy)
	}

	m := &Manager{
		baseDir:       baseDir,
		httpClient:    client,
		githubAPIBase: strings.TrimRight(apiBase, "/"),
		githubToken:   token,
		webhookSecret: secret,
		state: State{
			Policy:            defPolicy,
			WebhookConfigured: secret != "",
			TokenConfigured:   token != "",
		},
	}
	m.loadState()
	return m, nil
}

func envOr(k, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return fallback
}

func (m *Manager) statePath() string {
	return filepath.Join(m.baseDir, "state.json")
}

func (m *Manager) loadState() {
	b, err := os.ReadFile(m.statePath())
	if err != nil {
		return
	}
	var st State
	if err := json.Unmarshal(b, &st); err != nil {
		return
	}
	st.Policy = NormalizePolicy(st.Policy)
	st.WebhookConfigured = m.webhookSecret != ""
	st.TokenConfigured = m.githubToken != ""
	m.state = st
}

func (m *Manager) saveStateLocked() error {
	m.state.WebhookConfigured = m.webhookSecret != ""
	m.state.TokenConfigured = m.githubToken != ""
	b, err := json.MarshalIndent(m.state, "", "  ")
	if err != nil {
		return err
	}
	tmp := m.statePath() + ".tmp"
	if err := os.WriteFile(tmp, b, 0o640); err != nil {
		return err
	}
	return os.Rename(tmp, m.statePath())
}

func parseSemver(raw string) (major, minor, patch int, pre string, ok bool) {
	m := semverRe.FindStringSubmatch(strings.TrimSpace(raw))
	if m == nil {
		return 0, 0, 0, "", false
	}
	maj, _ := strconv.Atoi(m[1])
	min, _ := strconv.Atoi(m[2])
	pat, _ := strconv.Atoi(m[3])
	return maj, min, pat, m[4], true
}

func compareSemver(a, b string) int {
	aMaj, aMin, aPat, aPre, aOk := parseSemver(a)
	bMaj, bMin, bPat, bPre, bOk := parseSemver(b)
	if !aOk || !bOk {
		return strings.Compare(a, b)
	}
	if aMaj != bMaj {
		if aMaj > bMaj {
			return 1
		}
		return -1
	}
	if aMin != bMin {
		if aMin > bMin {
			return 1
		}
		return -1
	}
	if aPat != bPat {
		if aPat > bPat {
			return 1
		}
		return -1
	}
	if aPre == "" && bPre != "" {
		return 1
	}
	if aPre != "" && bPre == "" {
		return -1
	}
	return strings.Compare(aPre, bPre)
}

func ClassifySemverBump(fromVer, toVer string) string {
	fMaj, fMin, _, _, fOk := parseSemver(fromVer)
	tMaj, tMin, _, _, tOk := parseSemver(toVer)
	if !fOk || !tOk {
		if fromVer == toVer {
			return "none"
		}
		return "patch"
	}
	cmp := compareSemver(toVer, fromVer)
	if cmp == 0 {
		return "none"
	}
	if cmp < 0 {
		return "downgrade"
	}
	if tMaj > fMaj {
		return "major"
	}
	if tMin > fMin {
		return "minor"
	}
	return "patch"
}

func IsWithinMaintenanceWindow(win MaintenanceWindow, now time.Time) bool {
	if !win.Enabled {
		return true
	}
	u := now.UTC()
	dow := int(u.Weekday())
	allowedDay := false
	for _, d := range win.DaysOfWeek {
		if d == dow {
			allowedDay = true
			break
		}
	}
	if !allowedDay {
		return false
	}
	h := u.Hour()
	if win.StartHourUTC == win.EndHourUTC {
		return true
	}
	if win.StartHourUTC < win.EndHourUTC {
		return h >= win.StartHourUTC && h < win.EndHourUTC
	}
	return h >= win.StartHourUTC || h < win.EndHourUTC
}

func IsTriggerPermitted(policy Policy, source string) bool {
	if source == "manual" {
		return true
	}
	if !policy.Enabled || policy.Mode == "off" {
		return false
	}
	if policy.Trigger == "both" {
		return true
	}
	return policy.Trigger == source
}

func EvaluateDecision(policy Policy, activeVer, activeSHA string, remote Manifest, tagName string, now time.Time) Decision {
	policy = NormalizePolicy(policy)
	bump := ClassifySemverBump(activeVer, remote.Version)
	if activeVer == "" {
		bump = "minor"
	}
	sameCommit := activeSHA != "" && remote.CommitSHA != "" && strings.EqualFold(activeSHA, remote.CommitSHA)

	if policy.Mode == "pinned" {
		pin := strings.ToLower(strings.TrimSpace(policy.PinnedRef))
		if pin == "" {
			return Decision{Bump: "none", Reason: "pinned mode without target ref"}
		}
		remoteMatches := (remote.CommitSHA != "" && strings.HasPrefix(strings.ToLower(remote.CommitSHA), pin)) ||
			(tagName != "" && strings.EqualFold(tagName, pin)) ||
			strings.EqualFold(remote.Version, pin)
		alreadyOnPin := (activeSHA != "" && strings.HasPrefix(strings.ToLower(activeSHA), pin)) ||
			(activeVer != "" && strings.EqualFold(activeVer, pin)) ||
			sameCommit
		if alreadyOnPin {
			return Decision{Bump: "none", Reason: "installed build already matches pinned ref"}
		}
		if !remoteMatches {
			return Decision{Bump: "none", Reason: "remote release does not match pinned ref"}
		}
		if !policy.Enabled {
			return Decision{HasUpdate: true, ShouldNotify: true, Bump: bump, Reason: "updater disabled"}
		}
		if !IsWithinMaintenanceWindow(policy.MaintenanceWindow, now) {
			return Decision{HasUpdate: true, ShouldNotify: true, Bump: bump, Reason: "deferred outside maintenance window"}
		}
		return Decision{HasUpdate: true, ShouldNotify: true, ShouldApply: true, Bump: bump, Reason: "applying pinned ref"}
	}

	_, _, _, pre, _ := parseSemver(remote.Version)
	isPre := remote.Prerelease || pre != ""
	if isPre && !policy.AllowPrerelease && policy.Channel != "beta" {
		return Decision{Bump: "none", Reason: "prerelease ignored by policy"}
	}

	changed := !sameCommit && (remote.CommitSHA != activeSHA || bump != "none")
	if !changed {
		return Decision{Bump: "none", Reason: "already up to date"}
	}
	if !policy.Enabled || policy.Mode == "off" {
		return Decision{HasUpdate: true, Bump: bump, Reason: "updates disabled by policy"}
	}
	if policy.Mode == "notify" {
		return Decision{HasUpdate: true, ShouldNotify: true, Bump: bump, Reason: "notify-only policy"}
	}
	if !IsWithinMaintenanceWindow(policy.MaintenanceWindow, now) {
		return Decision{HasUpdate: true, ShouldNotify: true, Bump: bump, Reason: "deferred outside maintenance window"}
	}
	if policy.Mode == "auto-latest" {
		short := remote.ShortSHA
		if short == "" && len(remote.CommitSHA) >= 7 {
			short = remote.CommitSHA[:7]
		}
		return Decision{HasUpdate: true, ShouldNotify: true, ShouldApply: true, Bump: bump, Reason: "auto-latest applying " + short}
	}
	if bump == "downgrade" || bump == "none" {
		return Decision{Bump: bump, Reason: "remote semver is not newer"}
	}
	allowed := (policy.Mode == "auto-patch" && bump == "patch") ||
		(policy.Mode == "auto-minor" && (bump == "patch" || bump == "minor")) ||
		(policy.Mode == "auto-major" && (bump == "patch" || bump == "minor" || bump == "major"))
	if !allowed {
		return Decision{HasUpdate: true, ShouldNotify: true, Bump: bump, Reason: bump + " update exceeds " + policy.Mode}
	}
	return Decision{HasUpdate: true, ShouldNotify: true, ShouldApply: true, Bump: bump, Reason: policy.Mode + " allows " + bump}
}

type ghReleaseAsset struct {
	Name               string `json:"name"`
	URL                string `json:"url"`
	BrowserDownloadURL string `json:"browser_download_url"`
}

type ghRelease struct {
	TagName    string           `json:"tag_name"`
	Prerelease bool             `json:"prerelease"`
	Draft      bool             `json:"draft"`
	Assets     []ghReleaseAsset `json:"assets"`
}

func (m *Manager) ghGet(ctx context.Context, rawURL, accept string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", accept)
	req.Header.Set("User-Agent", "falcontechnix-weather-fx-updater-go")
	if m.githubToken != "" {
		req.Header.Set("Authorization", "Bearer "+m.githubToken)
	}
	resp, err := m.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("github HTTP %d for %s: %s", resp.StatusCode, rawURL, strings.TrimSpace(string(body)))
	}
	return body, nil
}

func (m *Manager) fetchReleaseCandidate(ctx context.Context, policy Policy, explicitRef string) (ghRelease, Manifest, map[string]ghReleaseAsset, error) {
	parts := strings.SplitN(policy.Repo, "/", 2)
	if len(parts) != 2 {
		return ghRelease{}, Manifest{}, nil, errors.New("invalid repo")
	}
	owner, repo := url.PathEscape(parts[0]), url.PathEscape(parts[1])

	tag := "latest-runtime"
	if explicitRef != "" && !hexSHARe.MatchString(strings.ToLower(explicitRef)) {
		tag = explicitRef
	} else if policy.Mode == "pinned" && policy.PinnedRef != "" && !hexSHARe.MatchString(strings.ToLower(policy.PinnedRef)) {
		tag = policy.PinnedRef
	} else if policy.Channel == "stable" || policy.Mode == "auto-patch" || policy.Mode == "auto-minor" || policy.Mode == "auto-major" {
		listURL := fmt.Sprintf("%s/repos/%s/%s/releases?per_page=15", m.githubAPIBase, owner, repo)
		if b, err := m.ghGet(ctx, listURL, "application/vnd.github+json"); err == nil {
			var rels []ghRelease
			if json.Unmarshal(b, &rels) == nil {
				for _, r := range rels {
					if r.Draft || r.TagName == "latest-runtime" {
						continue
					}
					if r.Prerelease && !policy.AllowPrerelease && policy.Channel != "beta" {
						continue
					}
					tag = r.TagName
					break
				}
			}
		}
	}

	relURL := fmt.Sprintf("%s/repos/%s/%s/releases/tags/%s", m.githubAPIBase, owner, repo, url.PathEscape(tag))
	b, err := m.ghGet(ctx, relURL, "application/vnd.github+json")
	if err != nil {
		return ghRelease{}, Manifest{}, nil, err
	}
	var rel ghRelease
	if err := json.Unmarshal(b, &rel); err != nil {
		return ghRelease{}, Manifest{}, nil, err
	}
	assetMap := make(map[string]ghReleaseAsset, len(rel.Assets))
	for _, a := range rel.Assets {
		assetMap[a.Name] = a
	}
	mAsset, ok := assetMap["manifest.json"]
	if !ok {
		return rel, Manifest{}, assetMap, errors.New("release missing manifest.json asset")
	}
	mURL := mAsset.URL
	if mURL == "" {
		mURL = mAsset.BrowserDownloadURL
	}
	mb, err := m.ghGet(ctx, mURL, "application/octet-stream")
	if err != nil {
		return rel, Manifest{}, assetMap, err
	}
	var manifest Manifest
	if err := json.Unmarshal(mb, &manifest); err != nil {
		return rel, Manifest{}, assetMap, fmt.Errorf("invalid manifest.json: %w", err)
	}
	return rel, manifest, assetMap, nil
}

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func (m *Manager) CheckOrApply(ctx context.Context, trigger string, forceApply bool, explicitRef string) (map[string]any, error) {
	m.mu.Lock()
	policy := m.state.Policy
	activeVer := m.state.ActiveVersion
	activeSHA := m.state.ActiveSHA
	m.mu.Unlock()

	if !forceApply && !IsTriggerPermitted(policy, trigger) {
		return map[string]any{
			"ok":      true,
			"applied": false,
			"reason":  "trigger disabled by policy",
		}, nil
	}

	rel, manifest, assetMap, err := m.fetchReleaseCandidate(ctx, policy, explicitRef)
	if err != nil {
		m.mu.Lock()
		m.state.LastCheckAt = time.Now().Unix()
		m.state.LastCheckStatus = "error"
		m.state.LastReason = err.Error()
		m.state.LastTrigger = trigger
		_ = m.saveStateLocked()
		m.mu.Unlock()
		return nil, err
	}

	decision := EvaluateDecision(policy, activeVer, activeSHA, manifest, rel.TagName, time.Now())
	if !forceApply && !decision.ShouldApply {
		m.mu.Lock()
		m.state.RemoteVersion = manifest.Version
		m.state.RemoteSHA = manifest.CommitSHA
		m.state.LastCheckAt = time.Now().Unix()
		if decision.HasUpdate {
			m.state.LastCheckStatus = "update_available"
		} else {
			m.state.LastCheckStatus = "up_to_date"
		}
		m.state.LastReason = decision.Reason
		m.state.LastTrigger = trigger
		_ = m.saveStateLocked()
		m.mu.Unlock()
		return map[string]any{
			"ok":        true,
			"applied":   false,
			"hasUpdate": decision.HasUpdate,
			"version":   manifest.Version,
			"commitSha": manifest.CommitSHA,
			"reason":    decision.Reason,
		}, nil
	}

	shaKey := strings.ToLower(strings.TrimSpace(manifest.CommitSHA))
	if !hexSHARe.MatchString(shaKey) {
		return nil, fmt.Errorf("invalid manifest commitSha %q", manifest.CommitSHA)
	}
	jsAsset, okJS := assetMap["weather-fx-runtime.js"]
	cssAsset, okCSS := assetMap["weather-fx-runtime.css"]
	if !okJS || !okCSS {
		return nil, errors.New("release missing weather-fx-runtime.js or .css")
	}
	jsURL := jsAsset.URL
	if jsURL == "" {
		jsURL = jsAsset.BrowserDownloadURL
	}
	cssURL := cssAsset.URL
	if cssURL == "" {
		cssURL = cssAsset.BrowserDownloadURL
	}
	jsBytes, err := m.ghGet(ctx, jsURL, "application/octet-stream")
	if err != nil {
		return nil, err
	}
	cssBytes, err := m.ghGet(ctx, cssURL, "application/octet-stream")
	if err != nil {
		return nil, err
	}
	if len(jsBytes) < 128 || len(cssBytes) < 32 {
		return nil, errors.New("downloaded bundle failed minimum size check")
	}

	if policy.RequireVerifiedChecksum {
		gotJS := sha256Hex(jsBytes)
		gotCSS := sha256Hex(cssBytes)
		if manifest.SHA256.JS != "" && !strings.EqualFold(gotJS, manifest.SHA256.JS) {
			return nil, fmt.Errorf("JS SHA-256 mismatch: got %s want %s", gotJS, manifest.SHA256.JS)
		}
		if manifest.SHA256.CSS != "" && !strings.EqualFold(gotCSS, manifest.SHA256.CSS) {
			return nil, fmt.Errorf("CSS SHA-256 mismatch: got %s want %s", gotCSS, manifest.SHA256.CSS)
		}
	}

	relDir := filepath.Join(m.baseDir, "releases", shaKey)
	if err := os.MkdirAll(relDir, 0o750); err != nil {
		return nil, err
	}
	mb, _ := json.MarshalIndent(manifest, "", "  ")
	if err := os.WriteFile(filepath.Join(relDir, "manifest.json"), mb, 0o644); err != nil {
		return nil, err
	}
	if err := os.WriteFile(filepath.Join(relDir, "weather-fx-runtime.js"), jsBytes, 0o644); err != nil {
		return nil, err
	}
	if err := os.WriteFile(filepath.Join(relDir, "weather-fx-runtime.css"), cssBytes, 0o644); err != nil {
		return nil, err
	}

	now := time.Now().Unix()
	m.mu.Lock()
	if m.state.ActiveSHA != "" && m.state.ActiveSHA != shaKey {
		m.state.PreviousSHA = m.state.ActiveSHA
		m.state.PreviousVersion = m.state.ActiveVersion
	}
	m.state.ActiveSHA = shaKey
	m.state.ActiveVersion = manifest.Version
	m.state.RemoteSHA = shaKey
	m.state.RemoteVersion = manifest.Version
	m.state.LastCheckAt = now
	m.state.LastUpdateAt = now
	m.state.LastCheckStatus = "updated"
	m.state.LastReason = "activated " + shaKey[:min(7, len(shaKey))]
	m.state.LastTrigger = trigger
	_ = m.saveStateLocked()
	prevKeep := m.state.PreviousSHA
	m.mu.Unlock()

	m.pruneReleases(shaKey, prevKeep, 5)
	return map[string]any{
		"ok":        true,
		"applied":   true,
		"version":   manifest.Version,
		"commitSha": shaKey,
		"reason":    "activated " + shaKey[:min(7, len(shaKey))],
	}, nil
}

func (m *Manager) Rollback() (map[string]any, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.state.PreviousSHA == "" {
		return nil, errors.New("no previous release available for rollback")
	}
	prevDir := filepath.Join(m.baseDir, "releases", m.state.PreviousSHA)
	if _, err := os.Stat(filepath.Join(prevDir, "weather-fx-runtime.js")); err != nil {
		return nil, errors.New("previous release files missing on disk")
	}
	curSHA := m.state.ActiveSHA
	curVer := m.state.ActiveVersion
	m.state.ActiveSHA = m.state.PreviousSHA
	m.state.ActiveVersion = m.state.PreviousVersion
	m.state.PreviousSHA = curSHA
	m.state.PreviousVersion = curVer
	m.state.LastUpdateAt = time.Now().Unix()
	m.state.LastCheckStatus = "rolled_back"
	m.state.LastReason = "rolled back to " + m.state.ActiveSHA[:min(7, len(m.state.ActiveSHA))]
	if err := m.saveStateLocked(); err != nil {
		return nil, err
	}
	return map[string]any{
		"ok":        true,
		"version":   m.state.ActiveVersion,
		"commitSha": m.state.ActiveSHA,
		"reason":    m.state.LastReason,
	}, nil
}

func (m *Manager) pruneReleases(keepA, keepB string, maxKeep int) {
	entries, err := os.ReadDir(filepath.Join(m.baseDir, "releases"))
	if err != nil || len(entries) <= maxKeep {
		return
	}
	type item struct {
		name string
		mod  time.Time
	}
	var dirs []item
	for _, e := range entries {
		if !e.IsDir() || e.Name() == keepA || e.Name() == keepB {
			continue
		}
		info, err := e.Info()
		if err == nil {
			dirs = append(dirs, item{name: e.Name(), mod: info.ModTime()})
		}
	}
	sort.Slice(dirs, func(i, j int) bool { return dirs[i].mod.After(dirs[j].mod) })
	keepExtras := maxKeep - 2
	if keepExtras < 0 {
		keepExtras = 0
	}
	for i := keepExtras; i < len(dirs); i++ {
		_ = os.RemoveAll(filepath.Join(m.baseDir, "releases", dirs[i].name))
	}
}

func (m *Manager) SetPolicy(p Policy) Policy {
	norm := NormalizePolicy(p)
	m.mu.Lock()
	m.state.Policy = norm
	_ = m.saveStateLocked()
	m.mu.Unlock()
	return norm
}

func (m *Manager) Status() State {
	m.mu.Lock()
	defer m.mu.Unlock()
	st := m.state
	st.WebhookConfigured = m.webhookSecret != ""
	st.TokenConfigured = m.githubToken != ""
	return st
}

func VerifyWebhookSignature(secret string, body []byte, headerSig string) bool {
	if secret == "" || !strings.HasPrefix(headerSig, "sha256=") {
		return false
	}
	gotHex := strings.TrimPrefix(headerSig, "sha256=")
	gotBytes, err := hex.DecodeString(gotHex)
	if err != nil {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write(body)
	want := mac.Sum(nil)
	return subtle.ConstantTimeCompare(gotBytes, want) == 1
}

func (m *Manager) StartPoller(ctx context.Context) {
	ticker := time.NewTicker(1 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			st := m.Status()
			if !st.Policy.Enabled || (st.Policy.Trigger != "poll" && st.Policy.Trigger != "both") {
				continue
			}
			interval := time.Duration(st.Policy.PollIntervalMinutes) * time.Minute
			if st.LastCheckAt == 0 || time.Since(time.Unix(st.LastCheckAt, 0)) >= interval {
				if _, err := m.CheckOrApply(ctx, "poll", false, ""); err != nil {
					slog.Warn("weather-fx scheduled poll failed", "err", err)
				}
			}
		}
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func checkBearerToken(r *http.Request, adminToken string) bool {
	if adminToken == "" {
		return false
	}
	auth := strings.TrimSpace(r.Header.Get("Authorization"))
	if !strings.HasPrefix(auth, "Bearer ") {
		return false
	}
	got := strings.TrimPrefix(auth, "Bearer ")
	return subtle.ConstantTimeCompare([]byte(got), []byte(adminToken)) == 1
}

// RegisterRoutes attaches runtime serving, GitHub webhook, and optional admin routes.
func (m *Manager) RegisterRoutes(mux *http.ServeMux, adminToken string) {
	mux.HandleFunc("/weather-fx-runtime/", m.HandleRuntime)
	mux.HandleFunc("/webhooks/weather-fx", m.HandleWebhook)
	if adminToken != "" {
		mux.HandleFunc("/api/weather-fx/status", func(w http.ResponseWriter, r *http.Request) {
			if !checkBearerToken(r, adminToken) {
				writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": m.Status()})
		})
		mux.HandleFunc("/api/weather-fx/policy", func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodPut && r.Method != http.MethodPost {
				writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
				return
			}
			if !checkBearerToken(r, adminToken) {
				writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
				return
			}
			var p Policy
			if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&p); err != nil {
				writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid policy JSON"})
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "policy": m.SetPolicy(p)})
		})
		mux.HandleFunc("/api/weather-fx/check", func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodPost {
				writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
				return
			}
			if !checkBearerToken(r, adminToken) {
				writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
				return
			}
			res, err := m.CheckOrApply(r.Context(), "manual", false, "")
			if err != nil {
				writeJSON(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, res)
		})
		mux.HandleFunc("/api/weather-fx/apply", func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodPost {
				writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
				return
			}
			if !checkBearerToken(r, adminToken) {
				writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
				return
			}
			var body struct {
				Ref   string `json:"ref"`
				Force *bool  `json:"force"`
			}
			_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body)
			force := true
			if body.Force != nil {
				force = *body.Force
			}
			res, err := m.CheckOrApply(r.Context(), "manual", force, strings.TrimSpace(body.Ref))
			if err != nil {
				writeJSON(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, res)
		})
		mux.HandleFunc("/api/weather-fx/rollback", func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodPost {
				writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
				return
			}
			if !checkBearerToken(r, adminToken) {
				writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
				return
			}
			res, err := m.Rollback()
			if err != nil {
				writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, res)
		})
	}
}

func (m *Manager) HandleRuntime(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	sub := strings.TrimPrefix(r.URL.Path, "/weather-fx-runtime/")
	if sub == "manifest.json" {
		st := m.Status()
		resp := map[string]any{
			"active":         st.ActiveSHA != "",
			"version":        st.ActiveVersion,
			"commitSha":      st.ActiveSHA,
			"shortSha":       st.ActiveSHA[:min(8, len(st.ActiveSHA))],
			"holidayDisplay": st.Policy.HolidayDisplay,
			"updatedAt":      st.LastUpdateAt,
		}
		if st.ActiveSHA != "" {
			resp["jsUrl"] = "/weather-fx-runtime/" + st.ActiveSHA + "/weather-fx-runtime.js"
			resp["cssUrl"] = "/weather-fx-runtime/" + st.ActiveSHA + "/weather-fx-runtime.css"
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(resp)
		return
	}

	parts := strings.Split(sub, "/")
	if len(parts) != 2 {
		http.NotFound(w, r)
		return
	}
	sha := strings.ToLower(parts[0])
	file := parts[1]
	if !hexSHARe.MatchString(sha) {
		http.NotFound(w, r)
		return
	}
	var contentType string
	switch file {
	case "weather-fx-runtime.js":
		contentType = "application/javascript; charset=utf-8"
	case "weather-fx-runtime.css":
		contentType = "text/css; charset=utf-8"
	default:
		http.NotFound(w, r)
		return
	}
	diskPath := filepath.Join(m.baseDir, "releases", sha, file)
	data, err := os.ReadFile(diskPath)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	_, _ = w.Write(data)
}

func (m *Manager) HandleWebhook(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	if m.webhookSecret == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "webhook secret not configured"})
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 2<<20))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad request body"})
		return
	}
	if !VerifyWebhookSignature(m.webhookSecret, body, r.Header.Get("X-Hub-Signature-256")) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "invalid signature"})
		return
	}
	evt := r.Header.Get("X-GitHub-Event")
	if evt == "ping" {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "event": "ping"})
		return
	}
	if evt != "push" && evt != "release" && evt != "workflow_run" {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "ignored": evt})
		return
	}
	if evt == "workflow_run" {
		var wr struct {
			Action      string `json:"action"`
			WorkflowRun struct {
				Conclusion string `json:"conclusion"`
			} `json:"workflow_run"`
		}
		_ = json.Unmarshal(body, &wr)
		if wr.Action != "completed" || wr.WorkflowRun.Conclusion != "success" {
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "ignored": "workflow_run not completed/success"})
			return
		}
	}

	res, err := m.CheckOrApply(r.Context(), "webhook", false, "")
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, res)
}
