#!/usr/bin/env bash
# Build the retired legacy copy (GitHub Pages, kokoroou.github.io/rpgmaker-assets-viewer/) into $1:
# retired.html becomes every page the old site had (index, faq, privacy) and the 404 page, so any
# old link lands on the retirement notice with its two ways to the new home. Only the files that
# page needs are copied: the app itself is no longer published there.
# Used by .github/workflows/deploy.yml.
set -euo pipefail
out=${1:?usage: scripts/assemble-retired.sh <out-dir>}
cd "$(dirname "$0")/.."
mkdir -p "$out/css" "$out/js"
cp css/tokens.css css/family-chrome.css css/retired.css "$out/css/"
cp js/retired.js "$out/js/"
cp LICENSE "$out/"
for page in index.html faq.html privacy.html; do cp retired.html "$out/$page"; done
# GitHub Pages serves 404.html for any missing path, at any depth: its files need absolute paths.
sed -e 's|href="css/|href="/rpgmaker-assets-viewer/css/|g' \
    -e 's|src="js/|src="/rpgmaker-assets-viewer/js/|g' retired.html > "$out/404.html"
grep -q 'href="/rpgmaker-assets-viewer/css/retired.css"' "$out/404.html"
