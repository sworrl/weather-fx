// SPDX-License-Identifier: AGPL-3.0-only

package main

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	weatherfx "github.com/sworrl/weather-fx/backends/go"
)

func envOr(k, fallback string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return fallback
}

func main() {
	listenAddr := envOr("WEATHER_FX_LISTEN_ADDR", "127.0.0.1:8095")
	dataDir := envOr("WEATHER_FX_DATA_DIR", "/var/lib/weather-fx")
	repo := envOr("WEATHER_FX_REPO", "sworrl/weather-fx")
	policyPath := os.Getenv("WEATHER_FX_POLICY_FILE")
	adminToken := os.Getenv("WEATHER_FX_ADMIN_TOKEN")

	var defPolicy *weatherfx.Policy
	if policyPath != "" {
		if raw, err := os.ReadFile(policyPath); err == nil {
			var p weatherfx.Policy
			if json.Unmarshal(raw, &p) == nil {
				defPolicy = &p
			}
		}
	}

	mgr, err := weatherfx.NewManager(weatherfx.Config{
		DataDir:          dataDir,
		Repo:             repo,
		GitHubAPIBase:    os.Getenv("WEATHER_FX_GITHUB_API_URL"),
		GitHubToken:      os.Getenv("WEATHER_FX_GITHUB_TOKEN"),
		WebhookSecret:    os.Getenv("WEATHER_FX_WEBHOOK_SECRET"),
		NotifyWebhookURL: os.Getenv("WEATHER_FX_NOTIFY_WEBHOOK"),
		PolicyFilePath:   policyPath,
		DefaultPolicy:    defPolicy,
	})
	if err != nil {
		slog.Error("failed to initialize weather-fx manager", "err", err)
		os.Exit(1)
	}

	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()
	go mgr.StartPoller(ctx)

	mux := http.NewServeMux()
	mgr.RegisterRoutes(mux, adminToken)
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok\n"))
	})

	srv := &http.Server{
		Addr:              listenAddr,
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		<-ctx.Done()
		shutdownCtx, cancelShutdown := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancelShutdown()
		_ = srv.Shutdown(shutdownCtx)
	}()

	slog.Info("weather-fx Go sidecar listening", "addr", listenAddr, "repo", repo, "data_dir", dataDir)
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		slog.Error("server exited with error", "err", err)
		os.Exit(1)
	}
}
