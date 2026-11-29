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
// Events: countEvent(name) (sent as 'as-' + name: the page code comes first) counts one of the fixed names in EVENTS: how a game was opened and
// whether that worked, the engine family, which features were used, the feedback card and the
// switch to MakerLens Events. Only the name is sent (no rating, no comment, nothing about files
// or games). Opening a game (the open-* and engine-* names in EACH) is counted every time, up to
// MAX_EACH per page load, so open-ok counts games opened; every other name at most ONCE per page
// load ("page loads where this happened"), never how much one person did. It returns a Promise
// that resolves once the request has been answered (or after 400 ms), so a page that navigates
// right after can wait. A script error of this page counts as js-error (the name only, never
// the message: it can hold a file name).
//
// The Content-Security-Policy in index.html only allows this host (and the
// feedback endpoint, called only when the user presses Send).
var countEvent = function () { return Promise.resolve(); };
(function () {
  var GC_ENDPOINT = 'https://makerlens.goatcounter.com/count';
  // Every name goes out with the page code in front, so the counter tells the tools apart:
  // 'as-' = MakerLens Assets, 'ev-' = MakerLens Events (e.g. as-open-ok, ev-open-ok).
  var PAGE = 'as-';
  var EVENTS = [
    // How a game was opened (the way, never what): folder picker, folder drop, <input webkitdirectory>,
    // archive, single files, game link, handed over from MakerLens Events.
    'open-picker', 'open-drop', 'open-input', 'open-archive', 'open-files', 'open-link', 'open-handoff',
    // How it ended. nomedia = the picked folder holds no image or audio (wrong folder picked); the
    // other fail kinds are Report.kind() (js/report.js), the word the error box shows the user.
    'open-ok', 'open-cancel', 'open-fail-nomedia', 'open-fail-permission', 'open-fail-read', 'open-fail-memory',
    'open-fail-network', 'open-fail-format', 'open-fail-other',
    // The folder picker is missing in this browser (Firefox, Safari, Android): the fallback runs.
    'picker-unsupported',
    // Engine family of an opened game: which formats are worth supporting (mvmz: MV or MZ, 2k: 2000 or 2003, not told apart).
    'engine-mv', 'engine-mz', 'engine-mvmz', 'engine-xp', 'engine-vx', 'engine-vxace', 'engine-2k', 'engine-2000', 'engine-2003', 'engine-other',
    // Features used.
    'lightbox-image', 'lightbox-audio', 'sprite-anim', 'filter-used', 'dupes-on', 'search-used',
    'feedback-shown', 'feedback-skipped', 'feedback-sent', 'switch-to-events',
    // A script error in this page (not in a browser extension): that one happened, nothing more.
    'js-error'
  ];
  // Counted each time (opening a game), up to MAX_EACH per name and page load; the rest once.
  var EACH = /^(open|engine)-/, MAX_EACH = 30;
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
    if (EVENTS.indexOf(name) < 0 || (sent[name] || 0) >= (EACH.test(name) ? MAX_EACH : 1)) return Promise.resolve();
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
