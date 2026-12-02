// Used by scripts/assemble-retired.sh: give a published retired page ($2) the title and description
// of the live page it stands for ($1: index.html, faq.html or privacy.html of this repo), so a
// search result for the old address reads like the working tool's page. The visitor who clicks
// it is sent on to the new home (canonical, meta refresh, js/retired.js).
import { readFileSync, writeFileSync } from 'node:fs';
const [src, out] = process.argv.slice(2);
const from = readFileSync(src, 'utf8');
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
