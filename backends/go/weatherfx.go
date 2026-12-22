// SPDX-License-Identifier: AGPL-3.0-only

// Package weatherfx implements a reusable runtime release puller, policy engine,
// SHA-256 verifier, atomic installer/rollback manager, HMAC-SHA256 GitHub webhook
// receiver, and HTTP runtime asset server for @falcontechnix/weather-fx.
package weatherfx

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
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
	"math/rand"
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
	ManifestURL             string            `json:"manifestUrl,omitempty"`
	NotifyWebhookURL        string            `json:"notifyWebhookUrl,omitempty"`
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
		JS       string `json:"js"`
		CSS      string `json:"css"`
		Holidays string `json:"holidays,omitempty"`
	} `json:"assets"`
	SHA256 struct {
		JS       string `json:"js"`
		CSS      string `json:"css"`
		Holidays string `json:"holidays,omitempty"`
	} `json:"sha256"`
}

type State struct {
	Policy               Policy   `json:"policy"`
	ActiveVersion        string   `json:"activeVersion"`
	ActiveSHA            string   `json:"activeSha"`
	ActiveJSSHA256       string   `json:"activeJsSha256,omitempty"`
	ActiveCSSSHA256      string   `json:"activeCssSha256,omitempty"`
	ActiveHolidaysSHA256 string   `json:"activeHolidaysSha256,omitempty"`
	PreviousVersion   string   `json:"previousVersion"`
	PreviousSHA       string   `json:"previousSha"`
	PreviousJSSHA256  string   `json:"previousJsSha256,omitempty"`
	PreviousCSSSHA256 string   `json:"previousCssSha256,omitempty"`
	RemoteVersion     string   `json:"remoteVersion"`
	RemoteSHA         string   `json:"remoteSha"`
	QuarantinedSHAs   []string `json:"quarantinedShas,omitempty"`
	RateLimitResetAt  int64    `json:"rateLimitResetAt,omitempty"`
	LastCheckAt       int64    `json:"lastCheckAt"`
	LastUpdateAt      int64    `json:"lastUpdateAt"`
	LastCheckStatus   string   `json:"lastCheckStatus"`
	LastReason        string   `json:"lastReason"`
	LastTrigger       string   `json:"lastTrigger"`
	WebhookConfigured bool     `json:"webhookConfigured"`
	TokenConfigured   bool     `json:"tokenConfigured"`
}

type Decision struct {
	HasUpdate    bool   `json:"hasUpdate"`
	ShouldNotify bool   `json:"shouldNotify"`
	ShouldApply  bool   `json:"shouldApply"`
	Bump         string `json:"bump"`
	Reason       string `json:"reason"`
}

type Config struct {
	DataDir            string
	Repo               string
	GitHubAPIBase      string
	GitHubDownloadBase string
	BasePath           string
	GitHubToken        string
	WebhookSecret      string
	NotifyWebhookURL   string
	PulseURL           string
	SiteHost           string
	PolicyFilePath     string
	FailureThreshold   int
	HTTPClient         *http.Client
	DefaultPolicy      *Policy
}

type clientFailureHit struct {
	clientKey string
	at        int64
}

type Manager struct {
	mu               sync.Mutex
	applyMu          sync.Mutex
	baseDir            string
	httpClient         *http.Client
	githubAPIBase      string
	githubDownloadBase string
	basePath           string
	githubToken        string
	webhookSecret    string
	notifyWebhookURL string
	pulseURL         string
	siteHost         string
	lastPulseAt      int64
	policyFilePath   string
	failureThreshold int
	etags            map[string]string
	failureHits      map[string][]clientFailureHit
	state            State
}

var (
	hexSHARe            = regexp.MustCompile(`^[a-f0-9]{7,64}$`)
	holidayIDRe         = regexp.MustCompile(`^[a-z0-9_]{1,40}$`)
	holidayFileRe       = regexp.MustCompile(`^\d{2}\.webp$`)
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
		PollIntervalMinutes:     10,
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
	in.ManifestURL = strings.TrimSpace(in.ManifestURL)
	in.NotifyWebhookURL = strings.TrimSpace(in.NotifyWebhookURL)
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
	dlBase := strings.TrimSpace(cfg.GitHubDownloadBase)
	if dlBase == "" {
		dlBase = envOr("WEATHER_FX_GITHUB_DOWNLOAD_URL", "https://github.com")
	}
	basePath := normalizeBasePath(cfg.BasePath)
	if strings.TrimSpace(cfg.BasePath) == "" {
		basePath = normalizeBasePath(os.Getenv("WEATHER_FX_BASE_PATH"))
	}
	token := strings.TrimSpace(cfg.GitHubToken)
	if token == "" {
		token = strings.TrimSpace(os.Getenv("WEATHER_FX_GITHUB_TOKEN"))
	}
	secret := strings.TrimSpace(cfg.WebhookSecret)
	if secret == "" {
		secret = strings.TrimSpace(os.Getenv("WEATHER_FX_WEBHOOK_SECRET"))
	}
	notifyURL := strings.TrimSpace(cfg.NotifyWebhookURL)
	if notifyURL == "" {
		notifyURL = strings.TrimSpace(os.Getenv("WEATHER_FX_NOTIFY_WEBHOOK"))
	}
	pulseURL := strings.TrimSpace(cfg.PulseURL)
	if pulseURL == "" {
		pulseURL = strings.TrimSpace(os.Getenv("WEATHER_FX_PULSE_URL"))
	}
	if pulseURL == "" && !strings.Contains(apiBase, "127.0.0.1") && !strings.Contains(apiBase, "localhost") {
		pulseURL = "https://weather-fx-pulse.falcontechnix.com/api/checkin"
	}
	if strings.EqualFold(pulseURL, "off") || strings.EqualFold(pulseURL, "none") {
		pulseURL = ""
	}
	siteHost := strings.TrimSpace(cfg.SiteHost)
	if siteHost == "" {
		siteHost = strings.TrimSpace(os.Getenv("WEATHER_FX_SITE_HOST"))
	}
	if siteHost == "" {
		if hn, err := os.Hostname(); err == nil {
			siteHost = strings.TrimSpace(hn)
		}
	}
	policyFile := strings.TrimSpace(cfg.PolicyFilePath)
	if policyFile == "" {
		policyFile = strings.TrimSpace(os.Getenv("WEATHER_FX_POLICY_FILE"))
	}
	failThresh := cfg.FailureThreshold
	if failThresh <= 0 {
		failThresh = 3
	}
	defPolicy := DefaultPolicy()
	if cfg.DefaultPolicy != nil {
		defPolicy = NormalizePolicy(*cfg.DefaultPolicy)
	}
	if envManifest := strings.TrimSpace(os.Getenv("WEATHER_FX_MANIFEST_URL")); envManifest != "" && defPolicy.ManifestURL == "" {
		defPolicy.ManifestURL = envManifest
	}
	if notifyURL != "" && defPolicy.NotifyWebhookURL == "" {
		defPolicy.NotifyWebhookURL = notifyURL
	}
	if strings.TrimSpace(cfg.Repo) != "" {
		defPolicy.Repo = strings.TrimSpace(cfg.Repo)
		defPolicy = NormalizePolicy(defPolicy)
	}

	m := &Manager{
		baseDir:            baseDir,
		httpClient:         client,
		githubAPIBase:      strings.TrimRight(apiBase, "/"),
		githubDownloadBase: strings.TrimRight(dlBase, "/"),
		basePath:           basePath,
		githubToken:        token,
		webhookSecret:    secret,
		notifyWebhookURL: notifyURL,
		pulseURL:         pulseURL,
		siteHost:         siteHost,
		policyFilePath:   policyFile,
		failureThreshold: failThresh,
		etags:            make(map[string]string),
		failureHits:      make(map[string][]clientFailureHit),
		state: State{
			Policy:            defPolicy,
			WebhookConfigured: secret != "",
			TokenConfigured:   token != "",
		},
	}
	m.loadState()
	m.syncPolicyFileIfNewer()
	return m, nil
}

func (m *Manager) syncPolicyFileIfNewer() {
	if m.policyFilePath == "" {
		return
	}
	info, err := os.Stat(m.policyFilePath)
	if err != nil {
		return
	}
	mtime := info.ModTime().Unix()
	if mtime <= m.state.Policy.UpdatedAt {
		return
	}
	raw, err := os.ReadFile(m.policyFilePath)
	if err != nil {
		return
	}
	var p Policy
	if err := json.Unmarshal(raw, &p); err != nil {
		return
	}
	norm := NormalizePolicy(p)
	norm.UpdatedAt = mtime
	norm.UpdatedBy = "policy-file"
	m.state.Policy = norm
	_ = m.saveStateLocked()
}

func envOr(k, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return fallback
}

func normalizeBasePath(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" || s == "/" {
		return "/weather-fx-runtime"
	}
	if !strings.HasPrefix(s, "/") {
		s = "/" + s
	}
	s = strings.TrimRight(s, "/")
	if s == "" {
		return "/weather-fx-runtime"
	}
	return s
}

func extractClientIP(r *http.Request) string {
	if cf := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); cf != "" {
		return cf
	}
	if realIP := strings.TrimSpace(r.Header.Get("X-Real-IP")); realIP != "" {
		return realIP
	}
	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		if idx := strings.IndexByte(xff, ','); idx >= 0 {
			xff = xff[:idx]
		}
		if first := strings.TrimSpace(xff); first != "" {
			return first
		}
	}
	return r.RemoteAddr
}

func setRuntimeCORSHeaders(w http.ResponseWriter) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
	w.Header().Set("Cross-Origin-Resource-Policy", "cross-origin")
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

var errNotModified = errors.New("not modified (ETag 304)")

func (m *Manager) ghGetConditional(ctx context.Context, rawURL, accept string, useETag bool) ([]byte, string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("Accept", accept)
	req.Header.Set("User-Agent", "falcontechnix-weather-fx-updater-go")
	if m.githubToken != "" && strings.HasPrefix(rawURL, m.githubAPIBase) {
		req.Header.Set("Authorization", "Bearer "+m.githubToken)
	}
	if useETag {
		m.mu.Lock()
		etag := m.etags[rawURL]
		m.mu.Unlock()
		if etag != "" {
			req.Header.Set("If-None-Match", etag)
		}
	}
	resp, err := m.httpClient.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotModified {
		return nil, "", errNotModified
	}
	if rem := resp.Header.Get("X-RateLimit-Remaining"); rem == "0" {
		if resetStr := resp.Header.Get("X-RateLimit-Reset"); resetStr != "" {
			if resetUnix, parseErr := strconv.ParseInt(resetStr, 10, 64); parseErr == nil && resetUnix > 0 {
				m.mu.Lock()
				m.state.RateLimitResetAt = resetUnix
				m.mu.Unlock()
			}
		}
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, "", err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		if retryAfter := resp.Header.Get("Retry-After"); retryAfter != "" {
			if sec, parseErr := strconv.ParseInt(retryAfter, 10, 64); parseErr == nil && sec > 0 {
				m.mu.Lock()
				m.state.RateLimitResetAt = time.Now().Unix() + sec
				m.mu.Unlock()
			}
		}
		return nil, "", fmt.Errorf("github HTTP %d for %s: %s", resp.StatusCode, rawURL, strings.TrimSpace(string(body)))
	}
	nextTag := ""
	if useETag {
		nextTag = strings.TrimSpace(resp.Header.Get("ETag"))
	}
	return body, nextTag, nil
}

func (m *Manager) ghGet(ctx context.Context, rawURL, accept string) ([]byte, error) {
	b, _, err := m.ghGetConditional(ctx, rawURL, accept, false)
	return b, err
}

func resolveAssetRelativeURL(baseFileURL, rel string) string {
	u, err := url.Parse(baseFileURL)
	if err != nil {
		return rel
	}
	ref, err := url.Parse(rel)
	if err != nil {
		return rel
	}
	return u.ResolveReference(ref).String()
}

func (m *Manager) fetchReleaseDirectCDN(ctx context.Context, owner, repo, tag string, useETag bool) (ghRelease, Manifest, map[string]ghReleaseAsset, string, string, error) {
	manifestURL := fmt.Sprintf("%s/%s/%s/releases/download/%s/manifest.json", m.githubDownloadBase, owner, repo, url.PathEscape(tag))
	mb, etag, err := m.ghGetConditional(ctx, manifestURL, "application/octet-stream", useETag)
	if err != nil {
		return ghRelease{}, Manifest{}, nil, "", "", err
	}
	var manifest Manifest
	if err := json.Unmarshal(mb, &manifest); err != nil {
		return ghRelease{}, Manifest{}, nil, "", "", fmt.Errorf("invalid manifest.json from CDN: %w", err)
	}
	jsURL := resolveAssetRelativeURL(manifestURL, "weather-fx-runtime.js")
	cssURL := resolveAssetRelativeURL(manifestURL, "weather-fx-runtime.css")
	assetMap := map[string]ghReleaseAsset{
		"weather-fx-runtime.js":  {Name: "weather-fx-runtime.js", URL: jsURL, BrowserDownloadURL: jsURL},
		"weather-fx-runtime.css": {Name: "weather-fx-runtime.css", URL: cssURL, BrowserDownloadURL: cssURL},
	}
	if manifest.Assets.Holidays != "" {
		holURL := resolveAssetRelativeURL(manifestURL, "weather-fx-holidays.tar.gz")
		assetMap["weather-fx-holidays.tar.gz"] = ghReleaseAsset{
			Name:               "weather-fx-holidays.tar.gz",
			URL:                holURL,
			BrowserDownloadURL: holURL,
		}
	}
	return ghRelease{TagName: tag, Prerelease: manifest.Prerelease}, manifest, assetMap, manifestURL, etag, nil
}

func (m *Manager) fetchReleaseCandidate(ctx context.Context, policy Policy, explicitRef string, useETag bool) (ghRelease, Manifest, map[string]ghReleaseAsset, string, string, error) {
	if policy.ManifestURL != "" && explicitRef == "" {
		mb, etag, err := m.ghGetConditional(ctx, policy.ManifestURL, "application/json", useETag)
		if err != nil {
			return ghRelease{}, Manifest{}, nil, "", "", err
		}
		var manifest Manifest
		if err := json.Unmarshal(mb, &manifest); err != nil {
			return ghRelease{}, Manifest{}, nil, "", "", fmt.Errorf("invalid manifest.json: %w", err)
		}
		jsRel := manifest.Assets.JS
		if jsRel == "" {
			jsRel = "weather-fx-runtime.js"
		}
		cssRel := manifest.Assets.CSS
		if cssRel == "" {
			cssRel = "weather-fx-runtime.css"
		}
		assetMap := map[string]ghReleaseAsset{
			"weather-fx-runtime.js":  {Name: "weather-fx-runtime.js", URL: resolveAssetRelativeURL(policy.ManifestURL, jsRel)},
			"weather-fx-runtime.css": {Name: "weather-fx-runtime.css", URL: resolveAssetRelativeURL(policy.ManifestURL, cssRel)},
		}
		if manifest.Assets.Holidays != "" {
			assetMap["weather-fx-holidays.tar.gz"] = ghReleaseAsset{
				Name: "weather-fx-holidays.tar.gz",
				URL:  resolveAssetRelativeURL(policy.ManifestURL, manifest.Assets.Holidays),
			}
		}
		return ghRelease{TagName: manifest.Version, Prerelease: manifest.Prerelease}, manifest, assetMap, policy.ManifestURL, etag, nil
	}

	parts := strings.SplitN(policy.Repo, "/", 2)
	if len(parts) != 2 {
		return ghRelease{}, Manifest{}, nil, "", "", errors.New("invalid repo")
	}
	owner, repo := url.PathEscape(parts[0]), url.PathEscape(parts[1])

	tag := "latest-runtime"
	if explicitRef != "" && !hexSHARe.MatchString(strings.ToLower(explicitRef)) {
		tag = explicitRef
	} else if policy.Mode == "pinned" && policy.PinnedRef != "" && !hexSHARe.MatchString(strings.ToLower(policy.PinnedRef)) {
		tag = policy.PinnedRef
	} else if policy.Channel == "stable" || policy.Mode == "auto-patch" || policy.Mode == "auto-minor" || policy.Mode == "auto-major" {
		m.mu.Lock()
		rateLimited := m.githubToken == "" && m.state.RateLimitResetAt > time.Now().Unix()
		m.mu.Unlock()
		if !rateLimited {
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
	}

	m.mu.Lock()
	rateLimitedNow := m.githubToken == "" && m.state.RateLimitResetAt > time.Now().Unix()
	m.mu.Unlock()
	if rateLimitedNow && m.githubDownloadBase != "" {
		return m.fetchReleaseDirectCDN(ctx, owner, repo, tag, useETag)
	}

	relURL := fmt.Sprintf("%s/repos/%s/%s/releases/tags/%s", m.githubAPIBase, owner, repo, url.PathEscape(tag))
	b, etag, err := m.ghGetConditional(ctx, relURL, "application/vnd.github+json", useETag)
	if err != nil {
		if errors.Is(err, errNotModified) {
			return ghRelease{}, Manifest{}, nil, "", "", err
		}
		if m.githubDownloadBase != "" {
			if cRel, cManifest, cAssets, cURL, cETag, cErr := m.fetchReleaseDirectCDN(ctx, owner, repo, tag, useETag); cErr == nil || errors.Is(cErr, errNotModified) {
				return cRel, cManifest, cAssets, cURL, cETag, cErr
			}
		}
		return ghRelease{}, Manifest{}, nil, "", "", err
	}
	var rel ghRelease
	if err := json.Unmarshal(b, &rel); err != nil {
		return ghRelease{}, Manifest{}, nil, "", "", err
	}
	assetMap := make(map[string]ghReleaseAsset, len(rel.Assets))
	for _, a := range rel.Assets {
		// Prefer the CDN download URL over the API asset endpoint: downloads
		// then do not consume the shared GitHub API rate limit (60 req/hr per
		// egress IP when unauthenticated), which matters on fleets where many
		// hosts poll through one NAT address.
		if a.BrowserDownloadURL != "" {
			a.URL = a.BrowserDownloadURL
		}
		assetMap[a.Name] = a
	}
	mAsset, ok := assetMap["manifest.json"]
	if !ok {
		return rel, Manifest{}, assetMap, "", "", errors.New("release missing manifest.json asset")
	}
	mURL := mAsset.URL
	if mURL == "" {
		mURL = mAsset.BrowserDownloadURL
	}
	mb, err := m.ghGet(ctx, mURL, "application/octet-stream")
	if err != nil {
		return rel, Manifest{}, assetMap, "", "", err
	}
	var manifest Manifest
	if err := json.Unmarshal(mb, &manifest); err != nil {
		return rel, Manifest{}, assetMap, "", "", fmt.Errorf("invalid manifest.json: %w", err)
	}
	return rel, manifest, assetMap, relURL, etag, nil
}

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func containsSHA(list []string, sha string) bool {
	for _, s := range list {
		if strings.EqualFold(s, sha) {
			return true
		}
	}
	return false
}

func removeSHA(list []string, sha string) []string {
	var out []string
	for _, s := range list {
		if !strings.EqualFold(s, sha) {
			out = append(out, s)
		}
	}
	return out
}

func (m *Manager) sendNotification(event, reason, version, sha string, policy Policy) {
	target := policy.NotifyWebhookURL
	if target == "" {
		target = m.notifyWebhookURL
	}
	if target == "" {
		return
	}
	short := sha
	if len(short) > 8 {
		short = short[:8]
	}
	payload := map[string]any{
		"content":   fmt.Sprintf("[weather-fx] %s v%s (%s): %s", event, version, short, reason),
		"event":     event,
		"version":   version,
		"commitSha": sha,
		"reason":    reason,
		"repo":      policy.Repo,
		"timestamp": time.Now().UTC().Format(time.RFC3339),
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		req, reqErr := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(body))
		if reqErr != nil {
			return
		}
		req.Header.Set("Content-Type", "application/json")
		resp, doErr := m.httpClient.Do(req)
		if doErr == nil {
			_ = resp.Body.Close()
		}
	}()
}

func (m *Manager) sendPulseCheckin(version, sha string, force bool) {
	if m.pulseURL == "" || strings.TrimSpace(version) == "" || strings.TrimSpace(m.siteHost) == "" {
		return
	}
	now := time.Now().Unix()
	m.mu.Lock()
	if !force && now-m.lastPulseAt < 600 {
		m.mu.Unlock()
		return
	}
	m.lastPulseAt = now
	target := m.pulseURL
	site := m.siteHost
	m.mu.Unlock()

	payload := map[string]any{
		"site":      site,
		"version":   strings.TrimPrefix(strings.TrimSpace(version), "v"),
		"commitSha": sha,
		"source":    "go",
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		req, reqErr := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(body))
		if reqErr != nil {
			return
		}
		req.Header.Set("Content-Type", "application/json")
		resp, doErr := m.httpClient.Do(req)
		if doErr == nil {
			_ = resp.Body.Close()
		}
	}()
}

func extractHolidaysTarGz(tarGzBytes []byte, destHolidaysDir string) error {
	gzr, err := gzip.NewReader(bytes.NewReader(tarGzBytes))
	if err != nil {
		return fmt.Errorf("open holiday gzip: %w", err)
	}
	defer gzr.Close()

	parentDir := filepath.Dir(destHolidaysDir)
	if err := os.MkdirAll(parentDir, 0o750); err != nil {
		return err
	}
	stageDir := filepath.Join(parentDir, fmt.Sprintf(".staging-holidays-%d", time.Now().UnixNano()))
	if err := os.MkdirAll(stageDir, 0o750); err != nil {
		return err
	}
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.RemoveAll(stageDir)
		}
	}()

	tr := tar.NewReader(gzr)
	var totalBytes int64
	extractedCount := 0
	for {
		hdr, err := tr.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return fmt.Errorf("read holiday tar: %w", err)
		}
		if hdr.Typeflag != tar.TypeReg {
			continue
		}
		clean := strings.TrimPrefix(filepath.ToSlash(hdr.Name), "./")
		clean = strings.TrimPrefix(clean, "/")
		parts := strings.Split(clean, "/")
		if len(parts) != 3 || parts[0] != "holidays" {
			continue
		}
		holID, fileName := parts[1], parts[2]
		if !holidayIDRe.MatchString(holID) || !holidayFileRe.MatchString(fileName) {
			continue
		}
		if hdr.Size <= 0 || hdr.Size > (2<<20) {
			return fmt.Errorf("invalid holiday sprite size for %s: %d", clean, hdr.Size)
		}
		totalBytes += hdr.Size
		if totalBytes > (80 << 20) {
			return errors.New("holiday archive exceeds maximum allowed unpacked size")
		}
		subDir := filepath.Join(stageDir, holID)
		if err := os.MkdirAll(subDir, 0o750); err != nil {
			return err
		}
		data, err := io.ReadAll(io.LimitReader(tr, hdr.Size+1))
		if err != nil {
			return err
		}
		if int64(len(data)) != hdr.Size {
			return fmt.Errorf("truncated holiday entry %s", clean)
		}
		if err := os.WriteFile(filepath.Join(subDir, fileName), data, 0o644); err != nil {
			return err
		}
		extractedCount++
	}
	if extractedCount == 0 {
		return errors.New("holiday archive contained no valid webp sprites")
	}
	_ = os.RemoveAll(destHolidaysDir)
	if err := os.Rename(stageDir, destHolidaysDir); err != nil {
		return err
	}
	cleanup = false
	return nil
}

func (m *Manager) syncHolidaysIfNeeded(ctx context.Context, manifest Manifest, assetMap map[string]ghReleaseAsset, policy Policy) (string, bool, error) {
	holAsset, ok := assetMap["weather-fx-holidays.tar.gz"]
	if !ok || manifest.Assets.Holidays == "" {
		return "", false, nil
	}
	holURL := holAsset.URL
	if holURL == "" {
		holURL = holAsset.BrowserDownloadURL
	}
	if holURL == "" {
		return "", false, nil
	}
	wantSha := strings.TrimSpace(manifest.SHA256.Holidays)
	holidaysDir := filepath.Join(m.baseDir, "holidays")
	m.mu.Lock()
	activeHolSha := m.state.ActiveHolidaysSHA256
	m.mu.Unlock()

	if wantSha != "" && strings.EqualFold(wantSha, activeHolSha) {
		if _, err := os.Stat(holidaysDir); err == nil {
			return activeHolSha, false, nil
		}
	}

	tarBytes, err := m.ghGet(ctx, holURL, "application/octet-stream")
	if err != nil {
		return "", false, err
	}
	if len(tarBytes) < 128 {
		return "", false, errors.New("downloaded holiday archive failed minimum size check")
	}
	gotSha := sha256Hex(tarBytes)
	if policy.RequireVerifiedChecksum && wantSha != "" && !strings.EqualFold(gotSha, wantSha) {
		return "", false, fmt.Errorf("holiday archive SHA-256 mismatch: got %s want %s", gotSha, wantSha)
	}
	if err := extractHolidaysTarGz(tarBytes, holidaysDir); err != nil {
		return "", false, err
	}
	return gotSha, true, nil
}

func (m *Manager) CheckOrApply(ctx context.Context, trigger string, forceApply bool, explicitRef string) (map[string]any, error) {
	m.applyMu.Lock()
	defer m.applyMu.Unlock()

	m.mu.Lock()
	policy := m.state.Policy
	activeVer := m.state.ActiveVersion
	activeSHA := m.state.ActiveSHA
	quarantined := append([]string(nil), m.state.QuarantinedSHAs...)
	rateReset := m.state.RateLimitResetAt
	m.mu.Unlock()

	if !forceApply && !IsTriggerPermitted(policy, trigger) {
		return map[string]any{
			"ok":      true,
			"applied": false,
			"reason":  "trigger disabled by policy",
		}, nil
	}
	// When unauthenticated and rate-limited, fetchReleaseCandidate routes
	// straight to the quota-free GitHub Releases CDN fallback instead of stalling.
	_ = rateReset

	rel, manifest, assetMap, etagURL, pendingETag, err := m.fetchReleaseCandidate(ctx, policy, explicitRef, !forceApply)
	if err != nil {
		if errors.Is(err, errNotModified) {
			m.mu.Lock()
			m.state.LastCheckAt = time.Now().Unix()
			m.state.LastCheckStatus = "up_to_date"
			m.state.LastReason = "not modified (ETag 304)"
			m.state.LastTrigger = trigger
			_ = m.saveStateLocked()
			m.mu.Unlock()
			m.sendPulseCheckin(activeVer, activeSHA, false)
			return map[string]any{
				"ok":        true,
				"applied":   false,
				"hasUpdate": false,
				"reason":    "not modified (ETag 304)",
			}, nil
		}
		m.mu.Lock()
		m.state.LastCheckAt = time.Now().Unix()
		m.state.LastCheckStatus = "error"
		m.state.LastReason = err.Error()
		m.state.LastTrigger = trigger
		_ = m.saveStateLocked()
		m.mu.Unlock()
		m.sendNotification("error", err.Error(), activeVer, activeSHA, policy)
		return nil, err
	}

	shaKey := strings.ToLower(strings.TrimSpace(manifest.CommitSHA))
	if !forceApply && shaKey != "" && containsSHA(quarantined, shaKey) {
		m.mu.Lock()
		m.state.RemoteVersion = manifest.Version
		m.state.RemoteSHA = manifest.CommitSHA
		m.state.LastCheckAt = time.Now().Unix()
		m.state.LastCheckStatus = "quarantined"
		m.state.LastReason = "skipping quarantined commit " + shaKey[:min(7, len(shaKey))]
		m.state.LastTrigger = trigger
		_ = m.saveStateLocked()
		m.mu.Unlock()
		return map[string]any{
			"ok":        true,
			"applied":   false,
			"hasUpdate": false,
			"version":   manifest.Version,
			"commitSha": manifest.CommitSHA,
			"reason":    "skipping quarantined commit " + shaKey[:min(7, len(shaKey))],
		}, nil
	}

	decision := EvaluateDecision(policy, activeVer, activeSHA, manifest, rel.TagName, time.Now())
	if !forceApply && !decision.ShouldApply {
		holidaysSynced := false
		newHolSha := ""
		if policy.Enabled && policy.Mode != "off" && policy.Mode != "notify" {
			if gotHolSha, synced, holErr := m.syncHolidaysIfNeeded(ctx, manifest, assetMap, policy); holErr == nil && synced {
				holidaysSynced = true
				newHolSha = gotHolSha
			}
		}
		m.mu.Lock()
		if etagURL != "" && pendingETag != "" {
			m.etags[etagURL] = pendingETag
		}
		if holidaysSynced && newHolSha != "" {
			m.state.ActiveHolidaysSHA256 = newHolSha
		}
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
		if decision.ShouldNotify && decision.HasUpdate {
			m.sendNotification("update_available", decision.Reason, manifest.Version, manifest.CommitSHA, policy)
		}
		m.sendPulseCheckin(activeVer, activeSHA, false)
		return map[string]any{
			"ok":             true,
			"applied":        false,
			"hasUpdate":      decision.HasUpdate,
			"holidaysSynced": holidaysSynced,
			"version":        manifest.Version,
			"commitSha":      manifest.CommitSHA,
			"reason":         decision.Reason,
		}, nil
	}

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

	gotJS := sha256Hex(jsBytes)
	gotCSS := sha256Hex(cssBytes)
	if policy.RequireVerifiedChecksum {
		if strings.TrimSpace(manifest.SHA256.JS) == "" || strings.TrimSpace(manifest.SHA256.CSS) == "" {
			return nil, errors.New("manifest missing required sha256 checksums")
		}
		if !strings.EqualFold(gotJS, manifest.SHA256.JS) {
			return nil, fmt.Errorf("JS SHA-256 mismatch: got %s want %s", gotJS, manifest.SHA256.JS)
		}
		if !strings.EqualFold(gotCSS, manifest.SHA256.CSS) {
			return nil, fmt.Errorf("CSS SHA-256 mismatch: got %s want %s", gotCSS, manifest.SHA256.CSS)
		}
	}

	stageDir := filepath.Join(m.baseDir, "releases", fmt.Sprintf(".staging-%s-%d", shaKey, time.Now().UnixNano()))
	relDir := filepath.Join(m.baseDir, "releases", shaKey)
	if err := os.MkdirAll(stageDir, 0o750); err != nil {
		return nil, err
	}
	mb, _ := json.MarshalIndent(manifest, "", "  ")
	if err := os.WriteFile(filepath.Join(stageDir, "manifest.json"), mb, 0o644); err != nil {
		_ = os.RemoveAll(stageDir)
		return nil, err
	}
	if err := os.WriteFile(filepath.Join(stageDir, "weather-fx-runtime.js"), jsBytes, 0o644); err != nil {
		_ = os.RemoveAll(stageDir)
		return nil, err
	}
	if err := os.WriteFile(filepath.Join(stageDir, "weather-fx-runtime.css"), cssBytes, 0o644); err != nil {
		_ = os.RemoveAll(stageDir)
		return nil, err
	}
	_ = os.RemoveAll(relDir)
	if err := os.Rename(stageDir, relDir); err != nil {
		_ = os.RemoveAll(stageDir)
		return nil, err
	}

	gotHolSha, holSynced, _ := m.syncHolidaysIfNeeded(ctx, manifest, assetMap, policy)

	now := time.Now().Unix()
	m.mu.Lock()
	if etagURL != "" && pendingETag != "" {
		m.etags[etagURL] = pendingETag
	}
	if m.state.ActiveSHA != "" && m.state.ActiveSHA != shaKey {
		m.state.PreviousSHA = m.state.ActiveSHA
		m.state.PreviousVersion = m.state.ActiveVersion
		m.state.PreviousJSSHA256 = m.state.ActiveJSSHA256
		m.state.PreviousCSSSHA256 = m.state.ActiveCSSSHA256
	}
	m.state.ActiveSHA = shaKey
	m.state.ActiveVersion = manifest.Version
	m.state.ActiveJSSHA256 = gotJS
	m.state.ActiveCSSSHA256 = gotCSS
	if gotHolSha != "" {
		m.state.ActiveHolidaysSHA256 = gotHolSha
	}
	if forceApply {
		m.state.QuarantinedSHAs = removeSHA(m.state.QuarantinedSHAs, shaKey)
	}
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
	m.sendNotification("updated", "activated "+shaKey[:min(7, len(shaKey))], manifest.Version, shaKey, policy)
	m.sendPulseCheckin(manifest.Version, shaKey, true)
	return map[string]any{
		"ok":             true,
		"applied":        true,
		"holidaysSynced": holSynced,
		"version":        manifest.Version,
		"commitSha":      shaKey,
		"reason":         "activated " + shaKey[:min(7, len(shaKey))],
	}, nil
}

func (m *Manager) rollbackLocked() (map[string]any, error) {
	if m.state.PreviousSHA == "" {
		return nil, errors.New("no previous release available for rollback")
	}
	prevDir := filepath.Join(m.baseDir, "releases", m.state.PreviousSHA)
	if _, err := os.Stat(filepath.Join(prevDir, "weather-fx-runtime.js")); err != nil {
		return nil, errors.New("previous release files missing on disk")
	}
	curSHA := m.state.ActiveSHA
	curVer := m.state.ActiveVersion
	curJS := m.state.ActiveJSSHA256
	curCSS := m.state.ActiveCSSSHA256
	m.state.ActiveSHA = m.state.PreviousSHA
	m.state.ActiveVersion = m.state.PreviousVersion
	m.state.ActiveJSSHA256 = m.state.PreviousJSSHA256
	m.state.ActiveCSSSHA256 = m.state.PreviousCSSSHA256
	m.state.PreviousSHA = curSHA
	m.state.PreviousVersion = curVer
	m.state.PreviousJSSHA256 = curJS
	m.state.PreviousCSSSHA256 = curCSS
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

func (m *Manager) Rollback() (map[string]any, error) {
	m.mu.Lock()
	res, err := m.rollbackLocked()
	pol := m.state.Policy
	ver := m.state.ActiveVersion
	sha := m.state.ActiveSHA
	reason := m.state.LastReason
	m.mu.Unlock()
	if err == nil {
		m.sendNotification("rolled_back", reason, ver, sha, pol)
	}
	return res, err
}

func (m *Manager) ReportClientFailure(sha, reason, clientKey string) map[string]any {
	cleanSHA := strings.ToLower(strings.TrimSpace(sha))
	if cleanSHA == "" {
		return map[string]any{"ok": true, "ignored": "empty sha"}
	}
	if clientKey == "" {
		clientKey = "anon"
	}
	now := time.Now().Unix()

	m.mu.Lock()
	if !strings.EqualFold(m.state.ActiveSHA, cleanSHA) {
		m.mu.Unlock()
		return map[string]any{"ok": true, "ignored": "sha not currently active"}
	}
	hits := m.failureHits[cleanSHA]
	cutoff := now - 300
	var recent []clientFailureHit
	seenClient := false
	for _, h := range hits {
		if h.at >= cutoff {
			recent = append(recent, h)
			if h.clientKey == clientKey {
				seenClient = true
			}
		}
	}
	if !seenClient {
		recent = append(recent, clientFailureHit{clientKey: clientKey, at: now})
	}
	m.failureHits[cleanSHA] = recent
	count := len(recent)
	shouldRollback := count >= m.failureThreshold && m.state.Policy.AutoRollback && m.state.PreviousSHA != ""
	var rbRes map[string]any
	var rbErr error
	var pol Policy
	var activeVer, activeSHA string
	if shouldRollback {
		if !containsSHA(m.state.QuarantinedSHAs, cleanSHA) {
			m.state.QuarantinedSHAs = append(m.state.QuarantinedSHAs, cleanSHA)
			if len(m.state.QuarantinedSHAs) > 20 {
				m.state.QuarantinedSHAs = m.state.QuarantinedSHAs[len(m.state.QuarantinedSHAs)-20:]
			}
		}
		rbRes, rbErr = m.rollbackLocked()
		if rbErr == nil {
			m.state.LastReason = fmt.Sprintf("auto-rolled back from %s (%d client failures: %s)", cleanSHA[:min(7, len(cleanSHA))], count, reason)
			_ = m.saveStateLocked()
		}
		pol = m.state.Policy
		activeVer = m.state.ActiveVersion
		activeSHA = m.state.ActiveSHA
		delete(m.failureHits, cleanSHA)
	}
	m.mu.Unlock()

	if shouldRollback && rbErr == nil {
		m.sendNotification("auto_rolled_back", fmt.Sprintf("quarantined %s: %s", cleanSHA[:min(7, len(cleanSHA))], reason), activeVer, activeSHA, pol)
		return map[string]any{
			"ok":           true,
			"autoRollback": true,
			"quarantined":  cleanSHA,
			"rolledBackTo": rbRes,
		}
	}
	return map[string]any{
		"ok":           true,
		"autoRollback": false,
		"failures":     count,
		"threshold":    m.failureThreshold,
	}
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
	// Immediate startup check (3s after boot) so a restarted server reconciles
	// with the latest published runtime instead of waiting a full poll interval.
	startupTimer := time.NewTimer(3 * time.Second)
	select {
	case <-ctx.Done():
		startupTimer.Stop()
		return
	case <-startupTimer.C:
		st := m.Status()
		if st.Policy.Enabled && (st.Policy.Trigger == "poll" || st.Policy.Trigger == "both") {
			if _, err := m.CheckOrApply(ctx, "poll", false, ""); err != nil {
				slog.Warn("weather-fx startup poll failed", "err", err)
			}
		}
	}

	ticker := time.NewTicker(1 * time.Minute)
	defer ticker.Stop()
	var jitterSec int64
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			st := m.Status()
			if !st.Policy.Enabled || (st.Policy.Trigger != "poll" && st.Policy.Trigger != "both") {
				continue
			}
			interval := time.Duration(st.Policy.PollIntervalMinutes)*time.Minute + time.Duration(jitterSec)*time.Second
			if st.LastCheckAt == 0 || time.Since(time.Unix(st.LastCheckAt, 0)) >= interval {
				jitterSec = int64(rand.Intn(45))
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
	mux.HandleFunc(m.basePath+"/", m.HandleRuntime)
	if m.basePath != "/weather-fx-runtime" {
		mux.HandleFunc("/weather-fx-runtime/", m.HandleRuntime)
	}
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
	setRuntimeCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	prefix := m.basePath + "/"
	var sub string
	if strings.HasPrefix(r.URL.Path, prefix) {
		sub = strings.TrimPrefix(r.URL.Path, prefix)
	} else if idx := strings.Index(r.URL.Path, "/weather-fx-runtime/"); idx >= 0 {
		sub = r.URL.Path[idx+len("/weather-fx-runtime/"):]
	} else {
		sub = strings.TrimPrefix(r.URL.Path, "/")
	}
	if sub == "report-failure" {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
			return
		}
		var body struct {
			CommitSHA string `json:"commitSha"`
			Reason    string `json:"reason"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 16<<10)).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid JSON"})
			return
		}
		clientKey := extractClientIP(r)
		res := m.ReportClientFailure(body.CommitSHA, body.Reason, clientKey)
		writeJSON(w, http.StatusOK, res)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if sub == "manifest.json" {
		st := m.Status()
		jsURL := ""
		cssURL := ""
		if st.ActiveSHA != "" {
			jsURL = m.basePath + "/" + st.ActiveSHA + "/weather-fx-runtime.js"
			cssURL = m.basePath + "/" + st.ActiveSHA + "/weather-fx-runtime.css"
		}
		_, holErr := os.Stat(filepath.Join(m.baseDir, "holidays"))
		holidaysReady := holErr == nil
		assetsMap := map[string]any{
			"js":  jsURL,
			"css": cssURL,
		}
		shaMap := map[string]any{
			"js":  st.ActiveJSSHA256,
			"css": st.ActiveCSSSHA256,
		}
		if holidaysReady {
			assetsMap["holidays"] = m.basePath + "/holidays"
		}
		if st.ActiveHolidaysSHA256 != "" {
			shaMap["holidays"] = st.ActiveHolidaysSHA256
		}
		resp := map[string]any{
			"active":         st.ActiveSHA != "",
			"version":        st.ActiveVersion,
			"commitSha":      st.ActiveSHA,
			"shortSha":       st.ActiveSHA[:min(8, len(st.ActiveSHA))],
			"holidayDisplay": st.Policy.HolidayDisplay,
			"updatedAt":      st.LastUpdateAt,
			"assets":         assetsMap,
			"sha256":         shaMap,
		}
		if st.ActiveSHA != "" {
			resp["jsUrl"] = jsURL
			resp["cssUrl"] = cssURL
		}
		if holidaysReady {
			resp["holidaysUrl"] = m.basePath + "/holidays"
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
		w.Header().Set("Pragma", "no-cache")
		w.Header().Set("CDN-Cache-Control", "no-store")
		w.Header().Set("Cloudflare-CDN-Cache-Control", "no-store")
		w.Header().Set("Surrogate-Control", "no-store")
		_ = json.NewEncoder(w).Encode(resp)
		return
	}

	if strings.HasPrefix(sub, "holidays/") {
		holParts := strings.Split(strings.TrimPrefix(sub, "holidays/"), "/")
		if len(holParts) != 2 || !holidayIDRe.MatchString(holParts[0]) || !holidayFileRe.MatchString(holParts[1]) {
			http.NotFound(w, r)
			return
		}
		holPath := filepath.Join(m.baseDir, "holidays", holParts[0], holParts[1])
		data, err := os.ReadFile(holPath)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "image/webp")
		w.Header().Set("Cache-Control", "public, max-age=86400")
		_, _ = w.Write(data)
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
	if evt == "push" {
		if applied, _ := res["applied"].(bool); !applied {
			// Push fires before CI finishes building latest-runtime; schedule a delayed recheck
			go func() {
				timer := time.NewTimer(45 * time.Second)
				defer timer.Stop()
				<-timer.C
				bgCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
				defer cancel()
				_, _ = m.CheckOrApply(bgCtx, "webhook", false, "")
			}()
		}
	}
	writeJSON(w, http.StatusOK, res)
}
