#!/usr/bin/env bash
# Build the retired legacy copy (GitHub Pages, kokoroou.github.io/rpgmaker-assets-viewer/) into $1:
# retired.html becomes every page the old site had (index, faq, privacy) and the 404 page. GitHub Pages
# cannot send a 301, so each old page moves its search ranking the closest way it allows:
#  - a canonical to the same page on the new home (index → /assets/, faq.html → /assets/faq.html,
#    privacy.html → /privacy.html, where /assets/privacy.html redirects), put in place of the
#    <!-- retired:head --> marker of retired.html;
#  - an instant <meta http-equiv="refresh"> to that page (Google treats it like a permanent redirect),
#    placed AFTER js/retired.js, which redirects first and keeps the query and the #hash (game links
#    carry #game=…&t=…; a meta refresh would drop them);
#  - the title and description of the live page it stands for (scripts/retired-meta.mjs), so the old
#    address still shows in search results like the working tool, and the redirect happens on the click;
#  - the notice with its two cards stays as the fallback when a browser blocks the redirect.
# 404.html drops the marker: no canonical and no redirect, the notice only (GitHub Pages serves it
# with status 404, so it needs no robots meta). No page carries noindex: Bing flags it.
# Only the files that page needs are copied: the app itself is no longer published there.
# Used by .github/workflows/deploy.yml.
set -euo pipefail
out=${1:?usage: scripts/assemble-retired.sh <out-dir>}
cd "$(dirname "$0")/.."
# `! grep` does not stop a `set -e` script (bash ignores errexit for negated commands): use this.
none() { if grep -q "$@"; then echo "assemble-retired: unexpected $1 in ${*: -1}" >&2; exit 1; fi; }
HOME_URL=https://makerlens.kokoroou.com
MARK='<!-- retired:head -->'
SCRIPT='<script src="js/retired.js"></script>'
grep -qF "$MARK" retired.html
none 'noindex' retired.html
grep -qF "$SCRIPT" retired.html
grep -qF 'id="go-assets" href="https://makerlens.kokoroou.com/assets/"' retired.html

mkdir -p "$out/css" "$out/js"
cp css/tokens.css css/family-chrome.css css/retired.css "$out/css/"
cp js/retired.js "$out/js/"
cp LICENSE "$out/"

# page  assets-target  events-target (the same mapping as targets() in js/retired.js)
while read -r page assets events; do
  url="$HOME_URL$assets"
  sed -e "s|$MARK|<link rel=\"canonical\" href=\"$url\">|" \
      -e "s|$SCRIPT|$SCRIPT\n<meta http-equiv=\"refresh\" content=\"0; url=$url\">|" \
      -e "s|id=\"go-assets\" href=\"$HOME_URL/assets/\"|id=\"go-assets\" href=\"$url\"|" \
      -e "s|id=\"go-events\" href=\"$HOME_URL/events/\"|id=\"go-events\" href=\"$HOME_URL$events\"|" \
      retired.html > "$out/$page"
  node scripts/retired-meta.mjs "$page" "$out/$page"
  grep -qF "<title>$(grep -o '<title>[^<]*' "$page" | cut -c8-)</title>" "$out/$page"
  grep -qF "<link rel=\"canonical\" href=\"$url\">" "$out/$page"
  grep -qF "<meta http-equiv=\"refresh\" content=\"0; url=$url\">" "$out/$page"
  none 'noindex' "$out/$page"
done <<'EOF'
index.html /assets/ /events/
faq.html /assets/faq.html /events/faq.html
privacy.html /privacy.html /privacy.html
EOF

# GitHub Pages serves 404.html for any missing path, at any depth: its files need absolute paths.
sed -e 's|href="css/|href="/rpgmaker-assets-viewer/css/|g' \
    -e 's|src="js/|src="/rpgmaker-assets-viewer/js/|g' -e "\\|$MARK|d" retired.html > "$out/404.html"
grep -q 'href="/rpgmaker-assets-viewer/css/retired.css"' "$out/404.html"
none 'noindex' "$out/404.html"
none -F "$MARK" "$out/404.html"
none 'rel="canonical"\|http-equiv="refresh"' "$out/404.html"
