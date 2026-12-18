#!/usr/bin/env bash
# Export the approved Apex vector with librsvg. The public site and the
# launch images have their own artwork.
set -euo pipefail
cd "$(dirname "$0")/.."

src=docs/design/research-app/assets/apex.svg
out=public/app-icons
mkdir -p "$out"

rsvg-convert -w 180 -h 180 "$src" -o "$out/apple-touch-icon.png"
rsvg-convert -w 192 -h 192 "$src" -o "$out/icon-192.png"
rsvg-convert -w 512 -h 512 "$src" -o "$out/icon-512.png"

# Apex already fits the maskable safe circle at the approved scale.
cp "$out/icon-512.png" "$out/icon-maskable-512.png"
