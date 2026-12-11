// Used by scripts/assemble-retired.sh: give a published retired page ($2) the title and description
// of the live page it stands for ($1: index.html or faq.html of this repo, or privacy.html, which
// lives in Kokoroou/makerlens as site/privacy.html: its title and description are kept below), so
// a search result for the old address reads like the working tool's page. The visitor who clicks
// it is sent on to the new home (canonical, meta refresh, js/retired.js).
import { readFileSync, writeFileSync } from 'node:fs';
const [src, out] = process.argv.slice(2);
// https://makerlens.kokoroou.com/privacy.html (makerlens site/privacy.html): keep in step with it.
const LIVE = {
  'privacy.html': '<title>Privacy — Anonymous Stats, No Uploads | MakerLens</title>\n' +
    '<meta name="description" content="Your files never leave your device. What the anonymous counter and the optional feedback form do, and who hosts MakerLens Assets and MakerLens Events.">',
};
const from = LIVE[src] || readFileSync(src, 'utf8');
const pick = (re, what) => {
  const m = from.match(re);
  if (!m) throw new Error(`retired-meta: no ${what} in ${src}`);
  return m[1];
};
const title = pick(/<title>([^<]+)<\/title>/, 'title');
const desc = pick(/<meta name="description" content="([^"]+)">/, 'description');
let html = readFileSync(out, 'utf8');
const swaps = [
  [/<title>[^<]*<\/title>/, `<title>${title}</title>`],
  [/<meta name="description" content="[^"]*">/, `<meta name="description" content="${desc}">`],
  [/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${title}">`],
  [/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${desc}">`],
  [/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${title}">`],
];
for (const [re, rep] of swaps) {
  if (!re.test(html)) throw new Error(`retired-meta: ${re} not found in ${out}`);
  html = html.replace(re, () => rep);
}
writeFileSync(out, html);
