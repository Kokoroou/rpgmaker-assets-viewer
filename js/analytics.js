// ─── Anonymous page-view counter (GoatCounter) ────────
// Sends ONE request per page load to GoatCounter's documented /count
// endpoint (https://www.goatcounter.com/help/pixel). No cookies, no
// localStorage, no fingerprinting. GoatCounter does not store IP addresses.
//
// Sent:     page path, referrer (the site the visitor came from), and the
//           traffic-source query params below (e.g. ChatGPT links carry
//           ?utm_source=chatgpt.com and often no Referer header)
// NEVER sent: file names, folder names, game titles, keys, file contents.
// Do not add any of those here — see "Legal constraints" in CLAUDE.md.
//
// Events: countEvent(name) (sent as 'as-' + name: the page code comes first) counts one of the
// fixed names in EVENTS. Opening a game sends ONE name at its end, built by openEvent() from the
// code table OPEN below: <way>-<step>-<status>[-<error>], e.g. dir_pick-mz-ok, dir_drop-open-fail-nomedia
// (as-dir_pick-mz-ok on the counter). Totals are added up from these names (opened = names ending
// in -ok, tries = ok + fail + cancel), so no separate open/engine/outcome name is sent. The other
// names are features, the feedback card, the switch to MakerLens Events and js-error. Only the
// name is sent (no rating, no comment, nothing about files or games). An open name is counted every
// time, up to MAX_EACH per page load, so -ok names count games opened; every other name at most ONCE
// per page load ("page loads where this happened"), never how much one person did. It returns a
// Promise that resolves once the request has been answered (or after 400 ms), so a page that
// navigates right after can wait. A script error of this page counts as js-error (the name only,
// never the message: it can hold a file name).
//
// The Content-Security-Policy in index.html only allows this host (and the
// feedback endpoint, called only when the user presses Send).
var countEvent = function () { return Promise.resolve(); };

// ─── Code table of an open (the one source of every open name) ───
// Same table in MakerLens Assets and MakerLens Events (copy it over after editing).
// Codes hold only a-z, 0-9 and _ (never -), no code contains ok/fail/cancel, and no code is used at two positions, so a filter like "-mz-" or "-fail-" never
// mixes them up (always filter with the dashes: "-mv-" is not "-mvmz-"). A code says what the
// person did, never the API behind it, so a failure can be reproduced from the name alone.
var OPEN = {
  // <kind>_<method>. kind: dir (a folder), archive (.rgssad/.rgss2a/.rgss3a), files (single files),
  // link (a game link), handoff (from the other MakerLens tool). method: pick (a button, then the
  // browser's dialog), drop (dragged onto the page), enter (a full address), auto (opened by the tool).
  way: ['dir_pick', 'dir_drop', 'archive_pick', 'archive_drop', 'files_pick', 'files_drop', 'link_enter', 'handoff_auto'],
  // Where it stopped: open = while reading the files, before the engine was known; else the engine
  // (engineCode() in constants.js): mvmz = MV or MZ not told apart, 2k = 2000 or 2003 not told apart.
  step: ['open', 'mv', 'mz', 'mvmz', 'xp', 'vx', 'vxace', '2000', '2003', '2k', 'other'],
  status: ['ok', 'fail', 'cancel'],
  // Only with fail: Report.KINDS (js/report.js), from the browser's error name, never the message.
  error: ['nomedia', 'permission', 'read', 'memory', 'network', 'format', 'unknown']
};
// The name of an open, or '' if a code is not in the table (countEvent then sends nothing).
function openEvent(way, step, status, error) {
  var ok = OPEN.way.indexOf(way) >= 0 && OPEN.step.indexOf(step) >= 0 && OPEN.status.indexOf(status) >= 0
    && (status === 'fail' ? OPEN.error.indexOf(error) >= 0 : !error);
  return ok ? [way, step, status].concat(status === 'fail' ? [error] : []).join('-') : '';
}
var OPEN_EVENTS = (function () {
  var out = [];
  OPEN.way.forEach(function (w) {
    OPEN.step.forEach(function (st) {
      out.push(openEvent(w, st, 'ok'), openEvent(w, st, 'cancel'));
      OPEN.error.forEach(function (er) { out.push(openEvent(w, st, 'fail', er)); });
    });
  });
  return out;
}());
(function () {
  var GC_ENDPOINT = 'https://makerlens.goatcounter.com/count';
  // Every name goes out with the page code in front, so the counter tells the tools apart:
  // 'as-' = MakerLens Assets, 'ev-' = MakerLens Events (e.g. as-dir_pick-mz-ok, ev-dir_pick-mz-ok).
  var PAGE = 'as-';
  var EVENTS = OPEN_EVENTS.concat([
    // The folder picker is missing in this browser (Firefox, Safari, Android): the fallback runs.
    'picker-unsupported',
    // Features used.
    'lightbox-image', 'lightbox-audio', 'sprite-anim', 'filter-used', 'dupes-on', 'search-used',
    'feedback-shown', 'feedback-skipped', 'feedback-sent', 'switch-to-events',
    // A script error in this page (not in a browser extension): that one happened, nothing more.
    'js-error'
  ]);
  // Open names are counted each time, up to MAX_EACH per name and page load; the rest once.
  var MAX_EACH = 30;
  var sent = {};
  // Query params GoatCounter reads as traffic source / campaign.
  // Anything else in the URL is not sent.
  var SOURCE_PARAMS = ['utm_source', 'ref', 'src', 'source', 'utm_campaign', 'campaign'];

  // Only count the public site (js/site.js), not local copies or previews.
  if (!SITE.isPublic) return;
  // Respect Do Not Track / Global Privacy Control.
  if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl) return;

  var here = new URLSearchParams(location.search), q = new URLSearchParams();
  SOURCE_PARAMS.forEach(function (k) { if (here.get(k)) q.set(k, here.get(k)); });

  var params = new URLSearchParams({
    p: location.pathname,
    r: document.referrer,
    rnd: Math.random().toString(36).slice(2)
  });
  if (q.toString()) params.set('q', '?' + q.toString());
  new Image().src = GC_ENDPOINT + '?' + params.toString();

  countEvent = function (name) {
    if (EVENTS.indexOf(name) < 0 || (sent[name] || 0) >= (OPEN_EVENTS.indexOf(name) >= 0 ? MAX_EACH : 1)) return Promise.resolve();
    sent[name] = (sent[name] || 0) + 1;
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = img.onerror = function () { resolve(); };
      setTimeout(resolve, 400);
      img.src = GC_ENDPOINT + '?' + new URLSearchParams({
        p: PAGE + name, t: PAGE + name, e: 'true', rnd: Math.random().toString(36).slice(2)
      }).toString();
    });
  };

  // Script errors of this page only (an extension's errors come from another file or origin).
  if (typeof addEventListener === 'function') {
    var mine = function (file) { return !file || String(file).indexOf(location.origin) === 0; };
    addEventListener('error', function (e) { if (e && !(e.target && e.target.tagName) && mine(e.filename)) countEvent('js-error'); });
    addEventListener('unhandledrejection', function () { countEvent('js-error'); });
  }
}());
