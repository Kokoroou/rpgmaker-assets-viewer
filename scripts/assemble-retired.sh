#!/usr/bin/env bash
# Build the retired legacy copy (GitHub Pages, kokoroou.github.io/rpgmaker-assets-viewer/) into $1:
# retired.html becomes every page the old site had (index, faq, privacy) and the 404 page. GitHub Pages
# cannot send a 301, so each old page moves its search ranking the closest way it allows:
#  - a canonical to the same page on the new home (index → /assets/, faq.html → /assets/faq.html,
#    privacy.html → /privacy.html, where /assets/privacy.html redirects) instead of noindex;
#  - an instant <meta http-equiv="refresh"> to that page (Google treats it like a permanent redirect),
#    placed AFTER js/retired.js, which redirects first and keeps the query and the #hash (game links
#    carry #game=…&t=…; a meta refresh would drop them);
#  - the notice with its two cards stays as the fallback when a browser blocks the redirect.
# 404.html keeps noindex, no canonical and no redirect: it is the notice only.
# Only the files that page needs are copied: the app itself is no longer published there.
# Used by .github/workflows/deploy.yml.
set -euo pipefail
out=${1:?usage: scripts/assemble-retired.sh <out-dir>}
cd "$(dirname "$0")/.."
HOME_URL=https://makerlens.kokoroou.com
ROBOTS='<meta name="robots" content="noindex, follow">'
SCRIPT='<script src="js/retired.js"></script>'
grep -qF "$ROBOTS" retired.html
grep -qF "$SCRIPT" retired.html
grep -qF 'id="go-assets" href="https://makerlens.kokoroou.com/assets/"' retired.html

mkdir -p "$out/css" "$out/js"
cp css/tokens.css css/family-chrome.css css/retired.css "$out/css/"
cp js/retired.js "$out/js/"
cp LICENSE "$out/"

# page  assets-target  events-target (the same mapping as targets() in js/retired.js)
while read -r page assets events; do
  url="$HOME_URL$assets"
  sed -e "s|$ROBOTS|<link rel=\"canonical\" href=\"$url\">|" \
      -e "s|$SCRIPT|$SCRIPT\n<meta http-equiv=\"refresh\" content=\"0; url=$url\">|" \
      -e "s|id=\"go-assets\" href=\"$HOME_URL/assets/\"|id=\"go-assets\" href=\"$url\"|" \
      -e "s|id=\"go-events\" href=\"$HOME_URL/events/\"|id=\"go-events\" href=\"$HOME_URL$events\"|" \
      retired.html > "$out/$page"
  grep -qF "<link rel=\"canonical\" href=\"$url\">" "$out/$page"
  grep -qF "<meta http-equiv=\"refresh\" content=\"0; url=$url\">" "$out/$page"
  ! grep -q 'noindex' "$out/$page"
done <<'EOF'
index.html /assets/ /events/
faq.html /assets/faq.html /events/faq.html
privacy.html /privacy.html /privacy.html
EOF

# GitHub Pages serves 404.html for any missing path, at any depth: its files need absolute paths.
sed -e 's|href="css/|href="/rpgmaker-assets-viewer/css/|g' \
    -e 's|src="js/|src="/rpgmaker-assets-viewer/js/|g' retired.html > "$out/404.html"
grep -q 'href="/rpgmaker-assets-viewer/css/retired.css"' "$out/404.html"
grep -qF "$ROBOTS" "$out/404.html"
! grep -q 'rel="canonical"\|http-equiv="refresh"' "$out/404.html"
