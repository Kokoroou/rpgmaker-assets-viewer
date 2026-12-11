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
// fixed names in EVENTS, all built from the code table below (eventName()): how a game was opened
// and how that ended, which features were used, the feedback card and script errors of the page.
// Only the name is sent (no rating, no comment, nothing about files or games). Every name is
// counted each time it happens, up to MAX_EACH per name and page load. It returns a Promise that
// resolves once the request has been answered (or after 400 ms), so a page that navigates right
// after can wait. Call it through trackOpen() / trackUse() (constants.js), never with a name of
// your own.
//
// The Content-Security-Policy in index.html only allows this host (and the
// feedback endpoint, called only when the user presses Send).
var countEvent = function () { return Promise.resolve(); };

// This tool's features, counted each time one is used (<feature>-<engine>): the image or the
// audio viewer opened, a sprite animation started, a filter applied, the duplicate filter turned
// on, a search run (typing stopped on a new query).
var FEATURES = ['image_view', 'audio_play', 'sprite_play', 'filter_set', 'dupes_on', 'search_run'];

// ─── Code table (the one source of every counted name) ───
// Same block in MakerLens Assets and MakerLens Events (copy it over after editing); each tool
// lists its own features in FEATURES just above. Every name is
//   <use>[-<step>][-<status>[-<error>]]       (sent with the page code first: as-…, ev-…)
// e.g. dir_pick-mz-ok, dir_drop-open-fail-nomedia, image_view-mz, feedback_show,
// page-open-fail-script. The use is a verb that says what happened, so a feature has no status
// (image_view-mz) and the feedback card has neither step nor status (feedback_show). One name per
// action, at its end, every time it happens (capped per page load in countEvent); never a second
// name whose count can be added up from these.
// Codes hold only a-z, 0-9 and _ (never -), no code contains ok/fail/cancel unless it is that status,
// and no code is used at two positions, so a filter like "-mz-" or "-fail-" never mixes them up
// (always filter with the dashes: "-mv-" is not "-mvmz-"; a feature name ends with its engine, so
// filter it whole: image_view-mz). A code says what the person did, never the API behind it, so a
// failure can be reproduced from the name alone.
var CODES = {
  // Opening a game, <kind>_<method>. kind: dir (a folder), archive (.rgssad/.rgss2a/.rgss3a),
  // files (single files), link (a game link), handoff (from the other MakerLens tool, folder or
  // link). method: pick (a button, then the browser's dialog), drop (dragged onto the page),
  // enter (a full address), auto (opened by the tool).
  way: ['dir_pick', 'dir_drop', 'archive_pick', 'archive_drop', 'files_pick', 'files_drop', 'link_enter', 'handoff_auto'],
  // The engine: of the game being opened (open = stopped before it was known), or of the game on
  // screen for a feature or a page error (open = no game yet). engineCode() in constants.js;
  // mvmz = MV or MZ not told apart, rgss = XP, VX or VX Ace not told apart, 2k = 2000 or 2003 not
  // told apart; engines other than RPG Maker, told from listed names only (foreignEngine() in
  // constants.js): wolf = WOLF RPG Editor, unite = RPG Maker Unite, unity = Unity, renpy = Ren'Py;
  // other = nothing in the names tells the engine (loose .png/.ogg, a non-game folder).
  step: ['open', 'mv', 'mz', 'mvmz', 'xp', 'vx', 'vxace', 'rgss', '2000', '2003', '2k', 'wolf', 'unite', 'unity', 'renpy', 'other'],
  // Only with fail: Report.KINDS (js/report.js), from the browser's error name, never the message.
  error: ['nomedia', 'permission', 'read', 'memory', 'network', 'format', 'unknown']
};
// use code → { step: has the engine, status: its statuses (none: the use is the whole event),
// error: for fail }.
var USES = (function () {
  var u = {};
  CODES.way.forEach(function (w) { u[w] = { step: true, status: ['ok', 'fail', 'cancel'], error: CODES.error }; });
  FEATURES.forEach(function (f) { u[f] = { step: true, status: [] }; });
  // The feedback card (js/feedback.js): shown (the Yes/No step), skipped (closed or slipped away
  // before anything was sent) or sent (its first answer: a star, or a comment without one).
  // Its engine would not tell anything about a bug, so it has none.
  ['feedback_show', 'feedback_skip', 'feedback_send'].forEach(function (f) { u[f] = { step: false, status: [] }; });
  // A script error of this page (js-error before): the name only, never the message.
  u.page = { step: true, status: ['fail'], error: ['script'] };
  return u;
}());
// The name, or '' if a code is not in the table (countEvent then sends nothing).
function eventName(use, step, status, error) {
  var r = Object.prototype.hasOwnProperty.call(USES, use) ? USES[use] : null;
  if (!r) return '';
  var parts = [use];
  if (r.step) { if (CODES.step.indexOf(step) < 0) return ''; parts.push(step); } else if (step) return '';
  if (r.status.length) {
    if (r.status.indexOf(status) < 0) return '';
    parts.push(status);
    if (status === 'fail') { if (r.error.indexOf(error) < 0) return ''; parts.push(error); } else if (error) return '';
  } else if (status || error) return '';
  return parts.join('-');
}
var EVENTS = (function () {
  var out = [];
  Object.keys(USES).forEach(function (use) {
    var r = USES[use];
    (r.step ? CODES.step : ['']).forEach(function (st) {
      if (!r.status.length) { out.push(eventName(use, st)); return; }
      r.status.forEach(function (stt) {
        if (stt === 'fail') r.error.forEach(function (er) { out.push(eventName(use, st, stt, er)); });
        else out.push(eventName(use, st, stt));
      });
    });
  });
  return out;
}());
(function () {
  var GC_ENDPOINT = 'https://makerlens.goatcounter.com/count';
  // Every name goes out with the page code in front, so the counter tells the tools apart:
  // 'as-' = MakerLens Assets, 'ev-' = MakerLens Events (e.g. as-dir_pick-mz-ok, ev-graph_view-mv).
  var PAGE = 'as-';
  // Every name is counted each time, up to MAX_EACH per name and page load (a loop can never flood it).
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
    if (EVENTS.indexOf(name) < 0 || (sent[name] || 0) >= MAX_EACH) return Promise.resolve();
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
    var pageError = function () { if (typeof trackUse === 'function') trackUse('page', 'fail', 'script'); };
    addEventListener('error', function (e) { if (e && !(e.target && e.target.tagName) && mine(e.filename)) pageError(); });
    addEventListener('unhandledrejection', pageError);
  }
}());
