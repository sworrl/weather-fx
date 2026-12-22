// SPDX-License-Identifier: AGPL-3.0-only

package weatherfx

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestEvaluateDecisionModesAndMaintenance(t *testing.T) {
	p := DefaultPolicy()
	p.Mode = "auto-minor"
	patchRemote := Manifest{Version: "1.1.1", CommitSHA: "bbbb1111cccc2222"}
	majorRemote := Manifest{Version: "2.0.0", CommitSHA: "dddd3333eeee4444"}

	dPatch := EvaluateDecision(p, "1.1.0", "aaaa000011112222", patchRemote, "v1.1.1", time.Now())
	if !dPatch.ShouldApply {
		t.Fatalf("expected auto-minor to apply patch, got: %+v", dPatch)
	}
	dMajor := EvaluateDecision(p, "1.1.0", "aaaa000011112222", majorRemote, "v2.0.0", time.Now())
	if dMajor.ShouldApply || !dMajor.HasUpdate {
		t.Fatalf("expected auto-minor to defer major, got: %+v", dMajor)
	}

	p.MaintenanceWindow = MaintenanceWindow{
		Enabled:      true,
		StartHourUTC: 2,
		EndHourUTC:   5,
		DaysOfWeek:   []int{0, 1, 2, 3, 4, 5, 6},
	}
	outside := time.Date(2026, 12, 8, 15, 0, 0, 0, time.UTC)
	if IsWithinMaintenanceWindow(p.MaintenanceWindow, outside) {
		t.Fatal("expected 15:00 UTC outside 02-05 window")
	}
	dDeferred := EvaluateDecision(p, "1.1.0", "aaaa000011112222", patchRemote, "v1.1.1", outside)
	if dDeferred.ShouldApply || !dDeferred.HasUpdate {
		t.Fatalf("expected deferred update outside window, got: %+v", dDeferred)
	}
}

func TestDefaultPolicyPollsInsideTenMinuteCycle(t *testing.T) {
	p := DefaultPolicy()
	if p.PollIntervalMinutes != 10 {
		t.Fatalf("expected default poll interval 10 minutes, got %d", p.PollIntervalMinutes)
	}
	if p.Trigger != "both" {
		t.Fatalf("expected default trigger both, got %q", p.Trigger)
	}
	normalized := NormalizePolicy(Policy{PollIntervalMinutes: 0, Trigger: "both"})
	if normalized.PollIntervalMinutes != 1 {
		t.Fatalf("expected normalized poll interval 1, got %d", normalized.PollIntervalMinutes)
	}
}

func TestPullVerifyInstallRollbackAndHTTP(t *testing.T) {
	jsV1 := []byte(strings.Repeat("console.log('wfx-v1');", 10))
	cssV1 := []byte(strings.Repeat(".wfx-pill{color:#fff;}", 4))
	jsV2 := []byte(strings.Repeat("console.log('wfx-v2');", 10))
	cssV2 := []byte(strings.Repeat(".wfx-pill{color:#0ff;}", 4))

	activeTag := 1
	tamperSHA := false

	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/sworrl/weather-fx/releases/tags/latest-runtime":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(ghRelease{
				TagName: "latest-runtime",
				Assets: []ghReleaseAsset{
					{Name: "manifest.json", URL: srv.URL + "/assets/manifest.json"},
					{Name: "weather-fx-runtime.js", URL: srv.URL + "/assets/weather-fx-runtime.js"},
					{Name: "weather-fx-runtime.css", URL: srv.URL + "/assets/weather-fx-runtime.css"},
				},
			})
		case "/assets/manifest.json":
			var m Manifest
			if activeTag == 1 {
				m.Version = "1.1.0"
				m.CommitSHA = "aaaa1111bbbb2222cccc3333"
				m.ShortSHA = "aaaa1111"
				m.SHA256.JS = sha256Hex(jsV1)
				m.SHA256.CSS = sha256Hex(cssV1)
			} else {
				m.Version = "1.2.0"
				m.CommitSHA = "dddd4444eeee5555ffff6666"
				m.ShortSHA = "dddd4444"
				m.SHA256.JS = sha256Hex(jsV2)
				m.SHA256.CSS = sha256Hex(cssV2)
			}
			if tamperSHA {
				m.SHA256.JS = strings.Repeat("0", 64)
			}
			_ = json.NewEncoder(w).Encode(m)
		case "/assets/weather-fx-runtime.js":
			if activeTag == 1 {
				_, _ = w.Write(jsV1)
			} else {
				_, _ = w.Write(jsV2)
			}
		case "/assets/weather-fx-runtime.css":
			if activeTag == 1 {
				_, _ = w.Write(cssV1)
			} else {
				_, _ = w.Write(cssV2)
			}
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	mgr, err := NewManager(Config{
		DataDir:       t.TempDir(),
		GitHubAPIBase: srv.URL,
		WebhookSecret: "test-secret-123",
	})
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	// Reject tampered SHA-256 before installing
	tamperSHA = true
	if _, err := mgr.CheckOrApply(context.Background(), "manual", true, ""); err == nil {
		t.Fatal("expected SHA-256 mismatch error")
	}
	tamperSHA = false

	// Install v1 via HMAC-verified GitHub webhook
	body := []byte(`{"action":"completed","workflow_run":{"conclusion":"success"}}`)
	mac := hmac.New(sha256.New, []byte("test-secret-123"))
	mac.Write(body)
	sig := "sha256=" + hex.EncodeToString(mac.Sum(nil))

	mux := http.NewServeMux()
	mgr.RegisterRoutes(mux, "admin-tok")

	whReq := httptest.NewRequest(http.MethodPost, "/webhooks/weather-fx", bytes.NewReader(body))
	whReq.Header.Set("X-GitHub-Event", "workflow_run")
	whReq.Header.Set("X-Hub-Signature-256", sig)
	whRec := httptest.NewRecorder()
	mux.ServeHTTP(whRec, whReq)
	if whRec.Code != http.StatusOK {
		t.Fatalf("webhook failed (%d): %s", whRec.Code, whRec.Body.String())
	}

	// Install v2 via CheckOrApply
	activeTag = 2
	if _, err := mgr.CheckOrApply(context.Background(), "poll", false, ""); err != nil {
		t.Fatalf("v2 install failed: %v", err)
	}
	if st := mgr.Status(); st.ActiveVersion != "1.2.0" || st.PreviousVersion != "1.1.0" {
		t.Fatalf("unexpected state after v2 install: %+v", st)
	}

	// Serve manifest + asset cleanly
	mRec := httptest.NewRecorder()
	mux.ServeHTTP(mRec, httptest.NewRequest(http.MethodGet, "/weather-fx-runtime/manifest.json", nil))
	if mRec.Code != http.StatusOK || !strings.Contains(mRec.Body.String(), `"1.2.0"`) {
		t.Fatalf("unexpected manifest response: %s", mRec.Body.String())
	}

	// Rollback back to v1
	if _, err := mgr.Rollback(); err != nil {
		t.Fatalf("rollback failed: %v", err)
	}
	if st := mgr.Status(); st.ActiveVersion != "1.1.0" {
		t.Fatalf("expected rollback to 1.1.0, got %s", st.ActiveVersion)
	}
}

func TestHardenedChecksEtagQuarantineAndPolicyFileReload(t *testing.T) {
	jsV1 := []byte(strings.Repeat("console.log('wfx-go-v1');", 10))
	cssV1 := []byte(strings.Repeat(".wfx-pill{color:#fff;}", 4))
	jsV2 := []byte(strings.Repeat("console.log('wfx-go-v2');", 10))
	cssV2 := []byte(strings.Repeat(".wfx-pill{color:#0ff;}", 4))

	activeTag := 1
	omitChecksum := false
	sawETag := false

	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/sworrl/weather-fx/releases/tags/latest-runtime":
			etag := `"etag-v1"`
			if activeTag == 2 {
				etag = `"etag-v2"`
			}
			if r.Header.Get("If-None-Match") == etag {
				sawETag = true
				w.WriteHeader(http.StatusNotModified)
				return
			}
			w.Header().Set("ETag", etag)
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(ghRelease{
				TagName: "latest-runtime",
				Assets: []ghReleaseAsset{
					{Name: "manifest.json", URL: srv.URL + "/assets/manifest.json"},
					{Name: "weather-fx-runtime.js", URL: srv.URL + "/assets/weather-fx-runtime.js"},
					{Name: "weather-fx-runtime.css", URL: srv.URL + "/assets/weather-fx-runtime.css"},
				},
			})
		case "/assets/manifest.json":
			var m Manifest
			if activeTag == 1 {
				m.Version = "1.1.0"
				m.CommitSHA = "1111222233334444aaaa5555"
				m.ShortSHA = "11112222"
				m.SHA256.JS = sha256Hex(jsV1)
				m.SHA256.CSS = sha256Hex(cssV1)
			} else {
				m.Version = "1.2.0"
				m.CommitSHA = "6666777788889999bbbb0000"
				m.ShortSHA = "66667777"
				if !omitChecksum {
					m.SHA256.JS = sha256Hex(jsV2)
					m.SHA256.CSS = sha256Hex(cssV2)
				}
			}
			_ = json.NewEncoder(w).Encode(m)
		case "/assets/weather-fx-runtime.js":
			if activeTag == 1 {
				_, _ = w.Write(jsV1)
			} else {
				_, _ = w.Write(jsV2)
			}
		case "/assets/weather-fx-runtime.css":
			if activeTag == 1 {
				_, _ = w.Write(cssV1)
			} else {
				_, _ = w.Write(cssV2)
			}
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	tmpDir := t.TempDir()
	policyPath := filepath.Join(tmpDir, "policy.json")
	_ = os.WriteFile(policyPath, []byte(`{"enabled":true,"mode":"auto-latest","trigger":"both","channel":"main","branch":"main","pollIntervalMinutes":15,"requireVerifiedChecksum":true,"autoRollback":true,"holidayDisplay":"pill","repo":"sworrl/weather-fx"}`), 0o644)

	mgr, err := NewManager(Config{
		DataDir:          filepath.Join(tmpDir, "data"),
		GitHubAPIBase:    srv.URL,
		PolicyFilePath:   policyPath,
		FailureThreshold: 2,
	})
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}
	if mgr.Status().Policy.HolidayDisplay != "pill" {
		t.Fatalf("expected policy file sync on startup, got %s", mgr.Status().Policy.HolidayDisplay)
	}

	// Install v1
	if _, err := mgr.CheckOrApply(context.Background(), "poll", false, ""); err != nil {
		t.Fatalf("v1 install failed: %v", err)
	}
	// Repeat poll sends If-None-Match and receives 304 Not Modified
	res304, err := mgr.CheckOrApply(context.Background(), "poll", false, "")
	if err != nil || !sawETag || res304["applied"] != false {
		t.Fatalf("expected ETag 304 short-circuit, got res=%v err=%v sawETag=%v", res304, err, sawETag)
	}

	// Empty checksum must fail closed when RequireVerifiedChecksum is true
	activeTag = 2
	omitChecksum = true
	if _, err := mgr.CheckOrApply(context.Background(), "manual", true, ""); err == nil {
		t.Fatal("expected fail-closed error when manifest checksums are missing")
	}
	omitChecksum = false

	// Install v2, then trigger 2 client failures via HTTP beacon to auto-rollback & quarantine v2
	if _, err := mgr.CheckOrApply(context.Background(), "poll", false, ""); err != nil {
		t.Fatalf("v2 install failed: %v", err)
	}
	mux := http.NewServeMux()
	mgr.RegisterRoutes(mux, "tok")

	mRec := httptest.NewRecorder()
	mux.ServeHTTP(mRec, httptest.NewRequest(http.MethodGet, "/weather-fx-runtime/manifest.json", nil))
	if !strings.Contains(mRec.Body.String(), `"assets"`) || !strings.Contains(mRec.Body.String(), `"sha256"`) {
		t.Fatalf("expected unified manifest schema with assets and sha256, got: %s", mRec.Body.String())
	}

	for _, ip := range []string{"10.0.0.1", "10.0.0.2"} {
		req := httptest.NewRequest(http.MethodPost, "/weather-fx-runtime/report-failure", strings.NewReader(`{"commitSha":"6666777788889999bbbb0000","reason":"smoke fail"}`))
		req.Header.Set("X-Forwarded-For", ip)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("report-failure returned %d", rec.Code)
		}
	}

	st := mgr.Status()
	if st.ActiveVersion != "1.1.0" || !containsSHA(st.QuarantinedSHAs, "6666777788889999bbbb0000") {
		t.Fatalf("expected auto-rollback to 1.1.0 and quarantine of v2, got: %+v", st)
	}

	// Subsequent poll returns ETag 304 (does not re-install v2); restarted manager without ETag skips quarantined SHA
	res304Again, err := mgr.CheckOrApply(context.Background(), "poll", false, "")
	if err != nil || res304Again["applied"] != false {
		t.Fatalf("expected non-apply on quarantined ETag 304, got: %v err=%v", res304Again, err)
	}
	restarted, err := NewManager(Config{
		DataDir:        filepath.Join(tmpDir, "data"),
		GitHubAPIBase:  srv.URL,
		PolicyFilePath: policyPath,
	})
	if err != nil {
		t.Fatalf("restart NewManager failed: %v", err)
	}
	resSkip, err := restarted.CheckOrApply(context.Background(), "poll", false, "")
	if err != nil || resSkip["applied"] != false || !strings.Contains(resSkip["reason"].(string), "quarantined") {
		t.Fatalf("expected quarantined SHA to be skipped after restart, got: %v err=%v", resSkip, err)
	}
}

func TestHolidayArchiveExtractAndServe(t *testing.T) {
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)

	payload := []byte("RIFF\x00\x00\x00\x00WEBPVP8 ")
	_ = tw.WriteHeader(&tar.Header{
		Name: "holidays/hanukkah/01.webp",
		Mode: 0o644,
		Size: int64(len(payload)),
	})
	_, _ = tw.Write(payload)
	// Path traversal attempt must be ignored safely
	_ = tw.WriteHeader(&tar.Header{
		Name: "../evil/01.webp",
		Mode: 0o644,
		Size: int64(len(payload)),
	})
	_, _ = tw.Write(payload)
	_ = tw.Close()
	_ = gz.Close()

	baseDir := filepath.Join(t.TempDir(), "data")
	if err := extractHolidaysTarGz(buf.Bytes(), filepath.Join(baseDir, "holidays")); err != nil {
		t.Fatalf("extractHolidaysTarGz failed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(baseDir, "evil", "01.webp")); !os.IsNotExist(err) {
		t.Fatal("path traversal entry must not be written")
	}

	mgr, err := NewManager(Config{DataDir: baseDir, GitHubAPIBase: "http://127.0.0.1:0"})
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}
	mux := http.NewServeMux()
	mgr.RegisterRoutes(mux, "tok")

	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/weather-fx-runtime/holidays/hanukkah/01.webp", nil))
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "image/webp" {
		t.Fatalf("expected 200 image/webp, got %d %s", rec.Code, rec.Header().Get("Content-Type"))
	}
	badRec := httptest.NewRecorder()
	mgr.HandleRuntime(badRec, httptest.NewRequest(http.MethodGet, "/weather-fx-runtime/holidays/../evil/01.webp", nil))
	if badRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for traversal path, got %d", badRec.Code)
	}
}

func TestDirectCDNFallbackAndCustomBasePath(t *testing.T) {
	jsBody := append([]byte("export const AtmosphereProvider=()=>{};export const AtmosphereLayer=()=>{};"), bytes.Repeat([]byte(" "), 128)...)
	cssBody := append([]byte(".wfx-layer{pointer-events:none;}"), bytes.Repeat([]byte(" "), 32)...)
	jsHash := sha256Hex(jsBody)
	cssHash := sha256Hex(cssBody)
	sha := "abcdef1234567890abcdef1234567890abcdef12"

	apiSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-RateLimit-Remaining", "0")
		w.Header().Set("X-RateLimit-Reset", strconv.FormatInt(time.Now().Add(time.Hour).Unix(), 10))
		w.WriteHeader(http.StatusForbidden)
		_, _ = w.Write([]byte(`{"message":"API rate limit exceeded"}`))
	}))
	defer apiSrv.Close()

	cdnSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/sworrl/weather-fx/releases/download/latest-runtime/manifest.json":
			w.Header().Set("Content-Type", "application/json")
			_, _ = fmt.Fprintf(w, `{"version":"1.18.0","commitSha":"%s","shortSha":"abcdef12","branch":"main","assets":{"js":"weather-fx-runtime.js","css":"weather-fx-runtime.css"},"sha256":{"js":"%s","css":"%s"}}`, sha, jsHash, cssHash)
		case "/sworrl/weather-fx/releases/download/latest-runtime/weather-fx-runtime.js":
			_, _ = w.Write(jsBody)
		case "/sworrl/weather-fx/releases/download/latest-runtime/weather-fx-runtime.css":
			_, _ = w.Write(cssBody)
		default:
			http.NotFound(w, r)
		}
	}))
	defer cdnSrv.Close()

	mgr, err := NewManager(Config{
		DataDir:            filepath.Join(t.TempDir(), "data"),
		GitHubAPIBase:      apiSrv.URL,
		GitHubDownloadBase: cdnSrv.URL,
		BasePath:           "/sub/weather-fx-runtime/",
	})
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}
	res, err := mgr.CheckOrApply(context.Background(), "poll", false, "")
	if err != nil {
		t.Fatalf("expected CDN fallback to succeed on API 403, got err: %v", err)
	}
	if res["applied"] != true {
		t.Fatalf("expected applied=true, got %v", res)
	}

	mux := http.NewServeMux()
	mgr.RegisterRoutes(mux, "")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/sub/weather-fx-runtime/manifest.json", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on custom basePath manifest, got %d", rec.Code)
	}
	if rec.Header().Get("Access-Control-Allow-Origin") != "*" ||
		rec.Header().Get("Cross-Origin-Resource-Policy") != "cross-origin" ||
		rec.Header().Get("Cloudflare-CDN-Cache-Control") != "no-store" {
		t.Fatalf("missing expected CORS/CORP/CDN headers: %v", rec.Header())
	}
	if !strings.Contains(rec.Body.String(), "/sub/weather-fx-runtime/"+sha+"/weather-fx-runtime.js") {
		t.Fatalf("expected custom basePath in manifest jsUrl, got %s", rec.Body.String())
	}
}
