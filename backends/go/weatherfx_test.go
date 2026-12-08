// SPDX-License-Identifier: AGPL-3.0-only

package weatherfx

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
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
