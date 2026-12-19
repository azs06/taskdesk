#!/usr/bin/env bash
# The Google Antigravity CLI (agy) for the Antigravity engine (server/antigravity.ts): one pinned version, its SHA-512
# checked, installed root-owned to /usr/local/bin/agy, so agy's own background updater cannot replace it (CLAUDE.md
# "Supply chain"). Run as root; install-server.sh calls it. Safe to run again (a no-op when that version is there).
# A newer version: it must be out for 3 days. The list is at <UPDATER>/releases (version + execution_id); the files are
# https://storage.googleapis.com/antigravity-public/antigravity-cli/<version>-<execution_id>/linux-x64/cli_linux_x64.tar.gz
# and .../linux-arm/cli_linux_arm64.tar.gz (their Last-Modified header is the release date). Change AGY_VERSION,
# AGY_BUILD and the sums (sha512sum of each file).
set -euo pipefail
AGY_VERSION=1.5.32
AGY_BUILD=6473668667244544
DEST=${AGY_DEST:-/usr/local/bin/agy}
RAW_ARCH="$(uname -m)"
case "$RAW_ARCH" in
  x86_64|amd64)
    ARCH=x64
    DIR=linux-x64
    SUM=f6ad9a71eaedf44327e9923336b5997566d2c42a960871b7dc900b38fd6a8087b37f5d2a69d155ef885292c76de655cd70d0c4c29c9e0f5592bb7f6895125545
    ;;
  aarch64|arm64)
    ARCH=arm64
    DIR=linux-arm
    SUM=b70c88fcc428517080a2b3978b517a85bcbded6ce90d72feb7b377ee3561536fcb58a18e4a250cc853ca2ee06a338a592541c940ae51c905bf6beec41232ee16
    ;;
  *)
    echo "No pinned Antigravity CLI for $RAW_ARCH: the Antigravity engine stays off." >&2
    exit 1
    ;;
esac
if [ -x "$DEST" ] && [ "$("$DEST" --version 2>/dev/null)" = "$AGY_VERSION" ]; then
  echo "Antigravity CLI $AGY_VERSION"
  exit 0
fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl -fsSL "https://storage.googleapis.com/antigravity-public/antigravity-cli/${AGY_VERSION}-${AGY_BUILD}/${DIR}/cli_linux_${ARCH}.tar.gz" -o "$tmp/agy.tar.gz"
echo "${SUM}  $tmp/agy.tar.gz" | sha512sum -c --quiet -
tar -xzf "$tmp/agy.tar.gz" -C "$tmp" antigravity
install -m 0755 -o root -g root "$tmp/antigravity" "$DEST"
echo "Antigravity CLI $("$DEST" --version) installed"
