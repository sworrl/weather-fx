#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
#
# Self-updater for the standalone weather-fx-server sidecar.
#
# The runtime bundle (JS/CSS/sprites) already auto-propagates; this closes the
# remaining gap by keeping the backend binary itself on the latest published
# release. It downloads the sidecar asset from the GitHub release, verifies it
# against `sidecars.sha256`, atomically installs it, and restarts the unit.
#
# Install with the matching systemd timer (`weather-fx-selfupdate.{service,timer}`)
# so it runs every ~15 minutes with a randomized delay.
set -euo pipefail

: "${WEATHER_FX_SELFUPDATE_REPO:=sworrl/weather-fx}"
: "${WEATHER_FX_SELFUPDATE_TAG:=latest-runtime}"
: "${WEATHER_FX_SELFUPDATE_BIN:=/usr/local/bin/weather-fx-server}"
: "${WEATHER_FX_SELFUPDATE_UNIT:=weather-fx-server.service}"

GH_DL="https://github.com/${WEATHER_FX_SELFUPDATE_REPO}/releases/download/${WEATHER_FX_SELFUPDATE_TAG}"

case "$(uname -m)" in
  x86_64) ASSET="weather-fx-server-linux-amd64" ;;
  aarch64 | arm64) ASSET="weather-fx-server-linux-arm64" ;;
  *) echo "[selfupdate] unsupported arch $(uname -m)" >&2; exit 2 ;;
esac

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

curl -fsSL --retry 3 --connect-timeout 10 -o "$TMP/sidecars.sha256" "$GH_DL/sidecars.sha256"
WANT="$(awk -v a="$ASSET" '$2 == a { print $1 }' "$TMP/sidecars.sha256")"
if [ -z "$WANT" ]; then
  echo "[selfupdate] no checksum published for $ASSET" >&2
  exit 2
fi

HAVE="$(sha256sum "$WEATHER_FX_SELFUPDATE_BIN" 2>/dev/null | awk '{print $1}' || true)"
if [ "$HAVE" = "$WANT" ]; then
  echo "[selfupdate] weather-fx-server already at $WANT"
  exit 0
fi

curl -fsSL --retry 3 --connect-timeout 10 -o "$TMP/$ASSET" "$GH_DL/$ASSET"
GOT="$(sha256sum "$TMP/$ASSET" | awk '{print $1}')"
if [ "$GOT" != "$WANT" ]; then
  echo "[selfupdate] checksum mismatch: got $GOT want $WANT" >&2
  exit 1
fi

install -m 0755 "$TMP/$ASSET" "$WEATHER_FX_SELFUPDATE_BIN"
if systemctl list-unit-files 2>/dev/null | grep -q "^${WEATHER_FX_SELFUPDATE_UNIT}[[:space:]]"; then
  systemctl restart "$WEATHER_FX_SELFUPDATE_UNIT" || true
fi
echo "[selfupdate] weather-fx-server updated to $WANT"
