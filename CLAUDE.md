# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Running the app

No build step. Open `index.html` directly in a browser:

```
# Windows
start index.html

# Or drag index.html into Chrome / Edge / Firefox
```

The app uses the browser File API (`webkitdirectory`, `arrayBuffer`, `Blob URL`) — these only work in a browser context, not Node.js. There are no dependencies, no package manager, no bundler.

## Checks and CI/CD

Node (22+) runs the checks; still no dependencies:

```
node scripts/check-site.mjs        # JS syntax, CSP hashes + hosts, local links, FAQ JSON-LD vs page
node --test "tests/*.test.mjs"     # decrypt-mvmz / decrypt-rgssad / constants on synthetic bytes
```

Run both before pushing. Tests load `js/*.js` into a `node:vm` context (shared global scope, like the browser); fixtures are built in the test, never real game assets.

- `.github/workflows/ci.yml` — calls `kokoroou/agent-toolkit/.github/workflows/quality.yml@v0` (lint = `check-site.mjs`, test = `node --test`, plus Gitleaks + Semgrep) on PRs and pushes to `main`.
- **Public home:** `https://makerlens.kokoroou.com/assets/` (one Cloudflare Worker for the whole MakerLens family, built and deployed by the `Kokoroou/makerlens` repo, which runs `scripts/assemble-site.sh` from this repo into `/assets/`). Canonical, `og:*`, JSON-LD and `llms.txt` use that URL. There is no `sitemap.xml` here: search engines only read the root domain's, so this tool's URLs live in `makerlens/site/sitemap.xml` (add new pages and bump `lastmod` there).
- `scripts/assemble-site.sh <dir>` — copies the public files (pages, `css/`, `js/`, images, `llms.txt`, `screenshots/`, LICENSE/LEGAL/README). A new top-level file the site serves must be added there.
- `.github/workflows/deploy.yml` — on a push to `main`, reruns the two checks above, then publishes the **retired** legacy copy to GitHub Pages (`kokoroou.github.io/rpgmaker-assets-viewer/`, retired on 30 November 2026): `scripts/assemble-retired.sh` publishes only `retired.html` (as `index.html`, `faq.html`, `privacy.html` and `404.html`, with `css/retired.css` + `js/retired.js`). GitHub Pages cannot send a 301, so the script builds each of the three pages to pass its ranking on: the source's `<!-- retired:head -->` marker becomes a canonical to the same page on the new home (`index.html` → `/assets/`, `faq.html` → `/assets/faq.html`, `privacy.html` → `/privacy.html`), an instant `<meta http-equiv="refresh" content="0; url=…">` to it goes right AFTER the `js/retired.js` tag, `scripts/retired-meta.mjs` gives each of the three the title and description (and `og:`/`twitter:` copies) of the live page it stands for (this repo's `index.html` and `faq.html`; for `privacy.html` the fixed title and description of `/privacy.html`, in the script), so the old address still shows in search results like the working tool and the redirect happens on the click, and `js/retired.js` (which sees the canonical) redirects first with `location.replace`, keeping the query and `#hash` (game links carry `#game=…&t=…`; the meta refresh alone would drop them). `404.html` drops the marker: no canonical and no redirect. No page carries `noindex` (Bing Webmaster flags it; GitHub Pages sends `404.html` with status 404 anyway). The page body stays the fallback when a browser blocks the redirect: a retirement notice with two cards, MakerLens Assets and MakerLens Events, each with two illustrated screens that swap front and back every 4 s. Header and footer are the family's (`.top` / `.foot`, the same markup as `faq.html`; keep them in step). The cards point to the same page as the canonical and keep the path, query and `#hash`, so old game links still open. Self-contained: no analytics or feedback there. Requires Settings → Pages → Source = "GitHub Actions".
- `.github/workflows/notify-makerlens.yml` — after a push to `main`, sends `repository_dispatch` (`tool-updated`) to `Kokoroou/makerlens` so the new home redeploys; needs the secret `MAKERLENS_DISPATCH_TOKEN` (skips with a notice without it).
- `.github/dependabot.yml` — weekly updates of the pinned actions.

## Architecture

`index.html` contains the HTML structure and `faq.html` is a static FAQ page (keep long explanations there, the main UI stays terse). The FAQ's `FAQPage` JSON-LD must match its visible questions and answers. CSS is split into modules under `css/`; `css/tokens.css` is the MakerLens family's design system (Events keeps a verbatim copy and the makerlens build checks they match, so after editing it, copy it to `rpgmaker-events-viewer/css/tokens.css`). `index.html` links each stylesheet itself (no `@import`: one more round trip before the first paint; `scripts/check-site.mjs` fails on it). Logic is split into seventeen JS files loaded in order:

```
js/preboot.js        — first script: Select Game Folder, folder input, drops and the View another way dialog work before the rest has loaded; Preboot.attach() at the end of app.js takes over what was picked
js/constants.js      — regexes, EXT_REMAP, getMimeType(), canonicalExt(), sniffMime()/mimeFor() (type by bytes: some games ship WebP as .png_), savedName() (download name from the real type); NEW_FEATURES (false on the legacy copy) gates mp3/wav/mid listing, typing by bytes and WAV lengths; mvmzEngine() tells MV from MZ (System.json's `advanced`, else the encrypted extensions) so the engine is counted exactly; layoutEngine(paths) names the engine from listed file and folder names when nothing else did (unpacked XP/VX/VX Ace, an inner folder like img/ or Graphics/ picked alone, a nested game, 2000/2003 .xyz)
js/xyz.js            — RPG Maker 2000/2003 .xyz images: xyzSize(), xyzToPng() (zlib palette + indices → indexed PNG with DecompressionStream/CompressionStream); used by entryToURL()/entryBytes() and the size filter; rm2kEdition(ldb, names) tells 2000 from 2003 by RPG_RT.ldb's top-level chunk ids (0x1D/0x1E/0x20 exist in 2003 only) or 2003-only RTP folders, for the label and the step codes 2000/2003 of an open name (2k = not told apart); same file in MakerLens Events
js/state.js          — global S object
js/decrypt-mvmz.js   — decryptMVMZ(buffer, hexKey)
js/decrypt-rgssad.js — parseRGSSAD(buffer) → [{name, getData}]
js/audio-loop.js    — parseOggLoop(buffer) → {rate,start,length,end}|null (LOOPSTART/LOOPLENGTH Vorbis comments)
js/sprite.js         — spriteLayout()/spriteFrame(): character sheet grid (`$` = 3×4, else 12×8) and walk cycle
js/ui.js             — DOM refs (EL), rendering, sidebar tree, lightbox (mouse wheel/drag zoom; touch: swipe prev/next/close, pinch, double-tap; one history entry so Back closes it), entryFile()/entryToURL(), showEmptyState(), Loader (loading overlay)
js/scan.js           — lazy folder scan: FS_HANDLE/FS_ENTRY adapters, FolderScan, detectLazy(), background-loading chip (Bg)
js/dupes.js          — Dupes: opt-in SHA-256 (crypto.subtle) of decrypted bytes in the background (yields to Fg.active), "Unique only" filter, ×N badges, virtual "Duplicates" folder (DUPES_KEY); pure helpers dupeGroups()/uniquePaths()/dupeList(). MakerLens look: the Duplicates row is always in the sidebar with the "Unique only" switch (`.row-switch`, `toggleUnique()` in app.js), and clicking the row hashes without hiding; the toolbar `#dupe-btn` is `lens-hide` (legacy copy only)
js/filters.js        — Filter: toolbar filter panel (#filter-panel: type, image width/height, audio length); reads only headers of the folder on screen in the background (yields to Fg.active); pure helpers imageSize()/oggDuration()/mp4Duration()/parseDuration()/filterMatch(); showFolder() and downloadFolder() go through Filter.apply()
js/handoff.js        — Handoff: carries the open folder's directory handle to MakerLens Events through IndexedDB (send/receive/permission/peerURL, no DOM, tested in node; same file as in MakerLens Events). Used by the Assets | Events switch (`#switch-tool`, css/switch.css) and `openHandoff()` at the end of app.js
js/report.js         — Report (same file as in MakerLens Events, no DOM, tested in node): kind(e) → one fixed failure kind (nomedia/permission/read/memory/network/format/unknown), text() → the "Details for a bug report" box under a loader error (tool, browser, way, engine, step, kind, message with the picked name shown as [folder]). Built and kept on the device only; `Loader.fail(message, details)` shows it (lens-only, so the legacy copy is unchanged) with Copy details and links to Issues/Discussions. Only the kind is counted (the last code of `…-fail-<kind>`)
js/remote.js         — Remote: game links made inside the game (⚙ → Share → MakerLens link) (Kokoroou/rpgmaker-web-toolkit): parseLink()/fromLocation()/client(); no DOM, tested in node; same file as in MakerLens Events
js/app.js            — event handlers, runLoad()/loadGameFolder()/loadMVMZFolder()/loadRGSSAD(), ZIP writer (crc32, buildZip, downloadFolder)
js/site.js           — SITE: public hosts (isPublic/isLegacy), homeURL() mapping legacy GitHub Pages URLs to /assets/ on the new home; on the legacy host inserts the "moved" banner (#moved, css/moved.css). Loaded first thing in <body> on both pages (before app scripts, so the banner shows at once; moved.css is linked in <head>, never @imported)
js/feedback.js       — Feedback: a one-time card from the 2nd opened game (commitLibrary → noteOpen arms it), shown only after two uses of a main feature on that game (noteUse: the viewer closed in _lbClose(), a ZIP downloaded): step 1 a one-tap Yes/No ("Did MakerLens show you what you were looking for?", kept in the tab, never sent), step 2 the stars plus an optional comment whose question follows that answer (ASKS); and the About bug/idea form (#feedback). Same card, CSS and behaviour in Events
js/analytics.js      — anonymous GoatCounter page-view ping (path, referrer, traffic-source params) + countEvent() for the fixed names in EVENTS, all built from one code table (CODES/USES, eventName(); the same block in MakerLens Events, FEATURES lists this tool's features): `<use>[-<step>][-<status>[-<error>]]`, every name each time it happens (cap 30 per name and page load); sent only through trackOpen() / trackUse() (constants.js)
js/lens-gate.js      — tiny, loaded synchronously in <head> BEFORE the CSS on both pages: sets <html data-lens> on every host except kokoroou.github.io (legacy), and keeps <meta name="theme-color"> in step with the theme toggle.
js/lens-static.js    — theme toggle (same rule/key as app.js) for the lens-only header of faq.html; does nothing without data-lens
```

All files share a single global scope — no modules.

The header brand (`#brand`) holds two links: "MakerLens" (`#logo`) goes to the MakerLens home page (`https://makerlens.kokoroou.com/`), the "Assets" chip (`#logo-tool`, `href` set to `location.pathname` by preboot.js) to this tool's start screen; the open game is not kept (everything is in memory). The header count (`#count-badge`, `syncCount()`: "N images · N audio", like Events' "maps · events") sits left of the switch, is cut with an ellipsis once the search box (`flex: 0 100 320px`, the part that gives way so the buttons on the right never move) is down to 160px, and hides under 900px. `/` focuses the search box (the overlay on phones), Esc clears it, as in MakerLens Events. On phones (<= 640px) the chip stands where "Maker" starts on a wide screen; under 380px with a game open it hides.

**State object `S`** (global, in-memory):
- `S.key` — fallback hex encryption key (single game at the root, loose files, or a key the user entered); in memory only (never persisted)
- `S.noKey` — an encrypted file failed for want of a key and none can still come (`keyMayCome()`: while the background scan may still read a nested game's `data/System.json`, listed early, thumbnails keep the skeleton in `Thumbs.waiting` and `Thumbs.retry()` loads them again when the scan is sure): the toolbar shows **Enter key** (`#key-btn`, `syncKeyBtn()`), which opens the key panel of `#alt-dialog` (`askKey()` in app.js)
- `S.keys` — `Map<game folder path, key>`, one per `data/System.json` found, so a folder holding several games (different keys) works; `keyFor(path)` (ui.js) picks the deepest matching game folder, `decryptWithKey(buf, path)` uses it
- `S.userNav` — true once the user clicked a folder; until then the grid auto-selects the start folder (`pickStartFolder()` in app.js: `img/pictures` at any depth, or a `pictures` folder when `img/` itself was picked, else the first media folder). A pick with no image or audio (`data/`, a non-game folder) fails in the loader with `noMediaMessage()` (constants.js), which names the folder and says to pick the one above it, so the start screen and the open game stay. The lazy scan lists `img/pictures` ahead of everything else
- `S.files` — `Map<path, entry>` for all media entries
- `S.folders` — `Map<folderKey, path[]>` grouping for the sidebar
- `S.currentFolder` / `S.currentMedia` — active folder key and filtered path list; `folderPaths()` (ui.js) returns a folder in natural name order (`byName()`, constants.js: Actor2 before Actor10), the Duplicates folder in its own order

**Sidebar on phones** (≤ 600px): a drawer over the grid, closed after a game opens; `setSidebar(open)` (app.js) also drives the backdrop `#sidebar-scrim`. Picking a folder without subfolders closes it. Desktop keeps the column and its remembered state (`localStorage['sidebarHidden']`).
- `S.blobCache` — `Map<path, objectURL>` to avoid re-decrypting on every render

**Entry model** (unified for both MV/MZ and RGSSAD):
```js
// From <input webkitdirectory> (File list already in hand)
{ name, path, isAudio, isImage, _file: File }

// From directory picker / drag & drop (lazy scan; File fetched on demand)
{ name, path, isAudio, isImage, _resolve: () => Promise<File> }

// From RGSSAD archive
{ name, path, isAudio, isImage, _getData: () => ArrayBuffer }
```

`entryFile(entry)` resolves the File once (shared promise); `entryToURL(entry)` handles all types with blob cache; `entryBytes(entry)` returns the decrypted bytes uncached (ZIP export, duplicate hashing).

**Loading flows:**
1. **Folder via directory handle/entry** (picker, drag & drop) — `openFolderLazy(name, sources)` lists only the root, runs `detectLazy()` (archive at root → RGSSAD flow; else `data/System.json` key, engine), then starts a `FolderScan` and closes the overlay as soon as the first media folder is listed. The scan keeps listing directories (media dirs first) and resolving `getFile()` ("indexing": metadata only, no content read) in the background, the folder on screen first (`showFolder()` calls `Bg.scan.prioritize()`). While a thumbnail or the lightbox reads a file (`Fg.active`, `fgStart()` in `ui.js`) indexing pauses and listing drops to 1 request, so slow disks serve the user first; the `getFile()` pool starts at 4 and grows to 16 only when measured latency shows a fast disk. The status view's "Thumbnails on screen" row counts `Thumbs` (cards scrolled into view / decoded), not the whole folder. It fills the committed `S.files`/`S.folders` Maps in place; `S.folderStats` holds per-folder `{total, ready}` for the sidebar fill. The header chip `#bg-load` shows progress and reopens the loader as a status view (`Loader.open({view: true})`, button = Hide).
2. **Folder via `<input webkitdirectory>`** — `loadGameFolder(files)` auto-detects RGSSAD or calls `loadMVMZFolder(files)` (eager; the browser already resolved every File)
3. **RGSSAD** — `loadRGSSAD(file)` → `parseRGSSAD(buffer)` → populate S → `showGrid()`

4. **Game link** — "View another way" (one button on the start screen, `#alt-dialog`: Archive, Individual files, Game link). The link `…/assets/#game=<https://site.workers.dev>&t=<token>` comes from the game itself (⚙ → Share → MakerLens link, rpgmaker-web-toolkit); the token is in the `#` part so no server (MakerLens included) receives it, and `openFromAddress()` removes it from the address bar at once. `openRemote(link)` pings `<site>/_lens/ping`, reads `/_lens/manifest` (file names and sizes) and `data/System.json` (the key), then builds lazy entries (`_resolve: () => api.file(rel)`) like a folder scan; each file is fetched with `Authorization: Bearer` (no cookies) when first shown. Only `https://*.workers.dev` is accepted, which is also the only host added to `connect-src`. The token lives in memory only. `scripts/check-site.mjs` allows `*.workers.dev` in `index.html`'s CSP only.
5. **Individual files** — the same dialog: any image or audio file(s) (`.png_`, `.ogg_`, `.rpgmvp`, `.png`…) go through `openPickedFiles()` to `openLooseFiles()`: the key comes from a `System.json` picked or dropped with them, else the user enters it (`askKey()`, checked with `keyOpens()` against the first encrypted file).

**Keys are never computed.** An MV/MZ key comes from the game's `data/System.json` or from the user (`parseKeyInput()`); `keyOpens()` only checks a given key. Recovering a key from the files (known-plaintext on the PNG header, OggS or `ftyp`) was removed on purpose for legal reasons (see `LEGAL.md`): do not add it back. `tests/hardening.test.mjs` fails if `deriveKey` / `PNG_PREFIX` reappear.
6. **Switch to Events** — the header's Assets | Events control (`#switch-tool`, `css/switch.css`, same file as Events; phones show only the way out as one icon) is always in the header (except on the legacy copy); `syncSwitch()` (app.js) only sets its label. With nothing that can move (no game, or one without a handle) the button simply goes to Events' start page; it carries the game for a game link (`S.remoteLink`, moves as the same link, `Remote.switchURL`) or a game folder behind a directory handle (`S.folderHandle` via `offerSwitch()`, set after the lazy scan commits when `fs === FS_HANDLE`: picker, or a drop that gave `getAsFileSystemHandle()`). `eventsReads()` mirrors what Events opens: MV/MZ `data/` or `www/`, XP/VX/VX Ace `Data/` or `Game.ini`, 2000/2003 `RPG_RT` files, an archive at the root; a game nested below the picked folder is offered once the scan reads its `data/System.json` (`scan.onGame`), since Events searches down to it. The handle goes through IndexedDB (`Handoff.send`), Events takes it out and deletes it at once; the tab is flagged in `sessionStorage['ml-handoff']`, so normal visits never open IndexedDB. If the receiving page cannot read without a click (`queryPermission` ≠ granted) it shows the start-screen card `#handoff`. **Never on the legacy GitHub Pages copy** (`SITE.isLegacy`, and `Handoff.peerURL` is null there); not offered without a handle (`<input webkitdirectory>`, an archive picked alone, loose files, Firefox/Safari). `openHandoff()` is the receiving side (Events can hand a folder back). The click itself is not counted: Events counts the game it opens as `handoff_auto` (a game link sets `sessionStorage['ml-switch']` for that, removed by the receiving `openFromAddress()`).

**Loading overlay:** every open action goes through `runLoad(task)` in `app.js`, which drives `Loader` (`#loader`, `css/loader.css`): named steps (`detect`/`scan`/`load`/`current` for lazy folders, `scan`/`detect`/`index` for file lists, `read`/`table`/`index` for archives), a determinate or sweeping progress bar, Cancel and an error state. Loaders build into new Maps and only `commitLibrary()` swaps them into `S` (and aborts the previous background scan), so Cancel or a failure keeps the previously open game. Long loops call `Loader.check()` (throws `AbortError` after Cancel) at their yield points.

**Feedback:** `js/feedback.js` POSTs to the shared feedback inbox `https://feedback.kokoroou.workers.dev/api/submit` (a separate private project, project key `makerlens-assets`; MakerLens Events sends as `makerlens-events`) only when the user taps a star in step 2 of the card (the Yes/No of step 1 is never sent) (the rating is sent at once and the Worker answers with a signed `ref` to that entry; the optional follow-up comment goes as kind `idea` with the same stars plus that `ref`, so both become one entry and ratings are not counted twice; a comment without a star is an `idea` with no rating; `ref` lives in a variable only) or presses Send. The inbox's project settings allow-list this site's origins (`https://makerlens.kokoroou.com` and the legacy `https://kokoroou.github.io`) and the `meta` fields (`opens`, `browser`); a new field or origin must be added there too, or every submit gets 403. The answered state lives in `localStorage['feedback']` (`{opens, done, skips, nextAt}`), never sent.

**ZIP download:** the toolbar's **Download ZIP** button (`#dl-folder-btn`, icon only on phones) runs `downloadFolder()` in `app.js`, which reads raw data for each entry in `S.currentFolder`, applies decryption if needed, then calls `buildZip(items)` (uncompressed/store method, pure JS CRC32 via `_CRC32` table). Output is a Blob downloaded directly in-browser.

**Supported formats:**

| Engine | Extensions | Decryption |
|--------|-----------|------------|
| MZ images | `.png_` | 16-byte header + XOR 16 bytes with key |
| MV images | `.rpgmvp` | same as above |
| MZ audio | `.ogg_`, `.m4a_` | same as above |
| MV audio | `.rpgmvo`, `.rpgmvm` | same as above |
| XP/VX | `.rgssad`, `.rgss2a` | RGSSAD v1: key `0xDEADCAFE`, cycles per entry |
| VX Ace | `.rgss3a` | RGSSAD v3: master key from archive header |
| 2000 / 2003 | `.xyz` (+ plain `.png`/`.bmp`/`.wav`/`.mid`/`.mp3`) | none; `RPG_RT.ldb`/`.lmt` at the root names the engine; `.xyz` → PNG (`js/xyz.js`); `CharSet/` gets the walk animation (rows up, right, down, left: `RM2K_SPRITE_ROWS`). Off on the legacy copy (`NEW_FEATURES`) |

**RGSSAD algorithms** (documented from `references/RPGMakerDecrypter`):
- v1 key evolution per name byte and per int: `key = (key * 7 + 3) >>> 0`
- v3 master key: `((uint32(header[8..11]) * 9) + 3) >>> 0`; file keys stored in directory
- Data decryption (both versions): XOR with key bytes, key advances every 4 bytes

**Key constants:**
- `RPG_HEADER` — `[0x52,0x50,0x47,0x4d,0x56,0,0,0,0,3,1,0,0,0,0,0]`
- `EXT_REMAP` — maps encrypted extensions to real ones (e.g. `png_` → `png`)

## References directory

`references/RPGMakerDecrypter/` contains a local clone of [uuksu/RPGMakerDecrypter](https://github.com/uuksu/RPGMakerDecrypter) (MIT, C#) kept for offline reference. It is excluded from git via `.gitignore`. Do not commit files from it; cite it in comments or docs instead.

## MakerLens redesign layer (`css/lens.css`) — legacy stays untouched

`css/lens.css` (linked after the existing CSS on both pages) is the family's "skin": serif titles, mono labels/file names, 1px frame, the lens mark with three green pixels, 44px touch targets on phones, no text under 12px. `tokens.css` is NOT touched; layout, IDs and JS flows stay as they were. It is copied verbatim to `rpgmaker-events-viewer/css/lens.css` (like `tokens.css`), so keep it generic (shared classes `.btn-*`, `.logo-mark`, `#setup`, `#drop-zone`, toolbar, `.about-*`, `.tool-switch`), never named after one tool; edit it here and copy it over.

- **The GitHub Pages copy (`kokoroou.github.io`) deploys from these same files and must look exactly as before.** Every rule in `lens.css` sits under `:root[data-lens]` (set by `js/lens-gate.js`); only `.lens-only` / `.lens-sr` are defined outside it (both `display:none`). Never add a rule outside the gate, and never touch `js/site.js`'s banner or `deploy.yml` for the redesign. `tests/lens.test.mjs` checks the gate and that nothing else sits outside it.
- Every page has exactly one `<h1>` in its HTML, hidden or not (crawlers count the markup; `check-site.mjs` fails otherwise): the app's is the start title `View RPG Maker assets`, shared by both looks.
- New markup is `lens-only` (hidden on legacy): the second logo SVG (`#i-lens`), the static pages' header/footer and the faq's "How to use" (outside the `<details>`, so the FAQPage JSON-LD still matches).
- To check legacy is unchanged: screenshot a page with `js/lens-gate.js` routed to an empty body and compare with the same page at the base commit; pixels must match.

- **The app header (`#header`) matches the family bar** (`.top` of the MakerLens home): 56px with a 2px ink rule, the lens mark in ink at 24px with no box, the 20px serif wordmark; on phones (<= 640px) the mark only, plus the tool's name chip (the legacy "ML" abbreviation is hidden under the gate).
- **Header and footer of `faq.html` are the family's** (the same as the MakerLens home, Privacy and Legal pages): markup with `.top` / `.foot`, styled by `css/family-chrome.css` (gated by `:root[data-lens]`, like `lens.css`). It is a verbatim copy in `rpgmaker-events-viewer/css/` and mirrors `.top` / `.foot` of `Kokoroou/makerlens` `site/css/landing.css`: edit all three together. The theme button keeps `data-lens-theme` (`js/lens-static.js`).

## Which site to build for

New features target only the Cloudflare home (`https://makerlens.kokoroou.com/assets/`). The legacy GitHub Pages copy (`kokoroou.github.io/rpgmaker-assets-viewer/`) is changed only when the owner asks for it by name: no legacy-specific code, banners or workflow edits (`deploy.yml`, `js/site.js`) on our own initiative. The code is shared, so the legacy copy still receives common `js/`/`css/` changes on deploy; a feature that should not run there is gated with `SITE.isLegacy`.

## Legal constraints

- **Do not add server-side upload functionality.** All processing must stay client-side (File API only). This is a hard constraint (see `LEGAL.md`): the tool must never receive or store user game files on a server.
- **Do not distribute or embed actual game assets** (images, audio, scripts from any RPG Maker game) in this repository, even as test fixtures, without explicit rights.
- When extending decryption to new formats, document the format source (spec, reference implementation) in a code comment.
- **The privacy page states principles, not mechanisms** (one page for both tools: `site/privacy.html` in `Kokoroou/makerlens`, served at `/privacy.html`; the old `/assets/privacy.html` redirects there) (files stay on the device, what the counter and the feedback form may send, how to reach the owner). Keep it short and do not list fields, storage keys or timings there: they live in the code and in this file. Update the page only when a principle changes (a new kind of data leaves the device, a new third party); the anchors `#files`, `#analytics`, `#feedback`, `#hosting` are linked from both tools.
- **Analytics must never include user file data.** `js/analytics.js` may send only the page path, referrer and the traffic-source query params listed in `SOURCE_PARAMS`, plus the fixed event names in `EVENTS` through `countEvent()`. **Every name is built from the one code table** in `analytics.js` (`CODES` and `USES`, `eventName()`; the same block in MakerLens Events, each tool lists its features in `FEATURES` above it) and sent only through `trackOpen(way, engine, status, kind)` or `trackUse(use, status, error)` in constants.js, never with a name written by hand (`tests/analytics.test.mjs` fails otherwise): `<use>[-<step>][-<status>[-<error>]]`, one name per action at its end, every time it happens (up to 30 per name and page load, a cap against loops). Use = what the person did: an open way `<kind>_<method>` (`dir_pick`: Select Game Folder, picker or `<input webkitdirectory>`; `dir_drop`, `archive_pick`, `archive_drop`, `files_pick`, `files_drop`, `link_enter`, `handoff_auto`: from MakerLens Events, folder or link), a feature (`image_view`, `audio_play`: the lightbox opened; `sprite_play`; `filter_set`: a different filter applied; `dupes_on`; `search_run`: typing stopped 1.5 s on a new query — the filter and query are compared locally only), `feedback_show` / `feedback_skip` / `feedback_send` (the feedback card: no engine, it would tell nothing about a bug), or `page` (a script error). Step = the engine (`engineCode()`: `mv`, `mz`, `mvmz`, `xp`, `vx`, `vxace`, `rgss` (XP, VX or VX Ace not told apart), `2000`, `2003`, `2k`, `wolf` (WOLF RPG Editor), `unite` (RPG Maker Unite), `unity`, `renpy` (Ren'Py): games of other engines, told by `foreignEngine()` (constants.js, a block shared verbatim with MakerLens Events, compared by `tests/analytics.test.mjs`) from the names the scan keeps (`ENGINE_MARK` in scan.js: `Data.wolf`, `UnityPlayer.dll`, `<Game>_Data/…`, `Assets/RPGMaker/`, `renpy/`, `.rpa`…), noted before a folder with no media fails and for another engine's archive picked by mistake (`archiveEngine()`, `loadRGSSAD()` fails with `format`), `other` (nothing in the names tells: loose `.png`/`.ogg`, a folder of plain media, games of two families side by side); when no System.json, RPG_RT file, core script or archive names it, `layoutEngine()` (constants.js) tells it from the names already listed, never a file's content: Data/*.rxdata|rvdata|rvdata2, project files, RGSS dlls, `img/<sub>` / `audio/se` (MV/MZ, lowercase) vs `Graphics/<sub>` / `Audio/SE`, `.xyz` / CharSet…; the lazy scan keeps those names in `scan.layout`): of the game being opened (`open` = stopped before it was known; noted with `noteEngine()`), or for the other uses of the game on screen (`gameEngine`, set when an open ends with ok; `open` = no game yet). Status only for opens (`ok`/`fail`/`cancel`; `cancel` also when the folder dialog is closed) and `page` (`fail`): the verb of a feature or card code says what happened, so they have none (`image_view-mz`, `feedback_show`). Error (fail only): `Report.kind(e)` of js/report.js (`nomedia` via `noMediaError()`, `permission`, `read`, `memory`, `network`, `format`, `unknown`; a loader can set `e.kind`), `script` for `page`. Codes use only `a-z0-9_`, none contains `ok`/`fail`/`cancel` and none is used at two positions (tested), so filters like `-mz-` or `-fail-` stay exact (a feature name ends with its engine: filter it whole, `image_view-mz`). Never send a name whose count adds up from others (no separate way, engine, outcome or switch name; a browser without the folder picker shows in the Browsers of `dir_pick-*`). No code about keys (entering or missing one is not counted; a bad decryption is `format`). Each name goes out with the page code first (`as-dir_pick-mz-ok`; MakerLens Events sends `ev-…`), set once as `PAGE` in `analytics.js`. A new name must be a fixed code about a way, an outcome or a feature, never built from a file, a game or what was typed: add it to `CODES`/`USES` (shared block, both tools) or to `FEATURES`. No download counts (Download ZIP, single files): the counter covers ways, outcomes and features, not output. Never send file/folder names, game titles, keys, or contents — the tool must not know what users open (`LEGAL.md`, privacy page). No cookies or storage-based identifiers (they would require a consent banner). `/privacy.html#analytics` describes these kinds of actions in words; change it only for a new kind. The error box (js/report.js) is never sent: it may name the user's folder, so it stays on the device until the user copies it; never add it to a request or a prefilled issue URL.
- **Feedback must never include user file data.** `js/feedback.js` may send only `project`, `kind`, `rating`, `comment`, `lang` and `ref` (the opaque pointer the Worker returned for the star just sent, memory only), `meta.opens` (bucket) / `meta.browser` (bug reports only, shown as a chip the user can remove); the inbox Worker validates exactly these and must not store IP, user agent, headers or any identifier (only the day). The automatic prompt stays off with Do Not Track / GPC and on local copies. Update `/privacy.html#feedback` only if the kind of data changes.
- **Content-Security-Policy** is set by a `<meta>` tag in `index.html` and `faq.html`. Do not add external hosts to it beyond the GoatCounter endpoint and, in `index.html`'s `connect-src` only, the feedback inbox (`feedback.kokoroou.workers.dev`) and `https://*.workers.dev` (game links); `scripts/check-site.mjs` enforces this. If you edit the inline theme script in `<head>`, recompute its `sha256` hash in the CSP of both pages or the script will be blocked.
- **Folder picker:** `pickFolder()` in `app.js` prefers `showDirectoryPicker` (Chrome/Edge prompt says "view files") and falls back to `<input webkitdirectory>` (Chrome's prompt for it says "upload", which contradicts the privacy promise).

- **Page titles** follow the family format `{Topic} — {Qualifier} | MakerLens` (about 60 chars, `og:title`/`twitter:title` identical): see the Page titles section of `Kokoroou/makerlens` CLAUDE.md.

## Releases

`.github/workflows/release.yml` (release-please, via agent-toolkit's shared `release.yml@v0`, same as rpgmaker-web-toolkit) keeps a `chore(main): release X.Y.Z` PR up to date from the Conventional Commits on `main` (`feat:` → minor, `fix:` → patch, `feat!:` → major; `docs:` `ci:` `chore:` `refactor:` `test:` alone make no release). Merging it tags `vX.Y.Z` and creates the GitHub Release; nothing is attached (the site is deployed by makerlens' `deploy.yml`). The first release is `v1.0.0` (`initial-version`). So squash-merge PRs with a Conventional Commit title, and never edit `CHANGELOG.md` or `version.txt` by hand.
