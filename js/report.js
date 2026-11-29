// ─── Report: what a failed open shows, for a bug report ───────────────────
// Same file in MakerLens Assets and MakerLens Events (copy it over after editing).
// When a game does not open, the loader shows these lines under the error, with a Copy button and
// links to GitHub Issues and Discussions. They are built and kept ON THIS DEVICE ONLY: nothing
// here is sent anywhere. The person reads them, and pastes them into an issue if they want to.
// The anonymous counter (js/analytics.js) gets only the fixed kind: the last code of …-fail-<kind>.
//
// No DOM: tested in node (tests/report.test.mjs).
var Report = (function () {
  'use strict';

  // Fixed kinds of failure. The same word shows in the box ("Error kind: read") and is counted,
  // so a report and the counter speak of the same thing. Never built from the message.
  var KINDS = ['nomedia', 'permission', 'read', 'memory', 'network', 'format', 'unknown'];

  function kind(e) {
    if (!e) return 'unknown';
    if (e.noMedia) return 'nomedia';
    if (e.kind && KINDS.indexOf(e.kind) >= 0) return e.kind;   // set by the loader that threw it
    var n = e.name || '', m = String(e.message || '');
    if (n === 'RemoteError') return e.code === 'access' || e.code === 'expired' ? 'permission' : e.code === 'link' ? 'format' : 'network';
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'permission';
    if (n === 'NotReadableError' || n === 'NotFoundError' || n === 'NoModificationAllowedError' || n === 'InvalidStateError') return 'read';
    if (n === 'QuotaExceededError' || n === 'RangeError' || /out of memory|allocation failed/i.test(m)) return 'memory';
    if (n === 'TypeError' && /fetch|network|load failed/i.test(m)) return 'network';
    if (n === 'SyntaxError') return 'format';
    return 'unknown';
  }

  // Browser and system in words ("Chrome 131 on Windows"), from the user agent. Shown in the box
  // only; the person can delete it before sharing.
  function browser(ua) {
    ua = String(ua || '');
    var m, b = 'Unknown browser';
    if ((m = ua.match(/Edg(?:A|iOS)?\/(\d+)/))) b = 'Edge ' + m[1];
    else if ((m = ua.match(/OPR\/(\d+)/))) b = 'Opera ' + m[1];
    else if ((m = ua.match(/SamsungBrowser\/(\d+)/))) b = 'Samsung Internet ' + m[1];
    else if ((m = ua.match(/(?:Firefox|FxiOS)\/(\d+)/))) b = 'Firefox ' + m[1];
    else if ((m = ua.match(/(?:Chrome|CriOS)\/(\d+)/))) b = 'Chrome ' + m[1];
    else if ((m = ua.match(/Version\/(\d+)[.\d]* .*Safari/))) b = 'Safari ' + m[1];
    var os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /CrOS/.test(ua) ? 'ChromeOS'
      : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'an unknown system';
    return b + ' on ' + os;
  }

  // How the game was opened, in words (the way codes of OPEN in js/analytics.js).
  var WAYS = {
    dir_pick: 'Folder, picked with a button', dir_drop: 'Folder, dropped on the page',
    archive_pick: 'Archive (.rgssad, .rgss2a, .rgss3a), picked with a button', archive_drop: 'Archive, dropped on the page',
    files_pick: 'Individual files, picked with a button', files_drop: 'Individual files, dropped on the page',
    link_enter: 'Game link', handoff_auto: 'Handed over from the other MakerLens tool'
  };

  // Where the page runs: host and path on the web ("makerlens.kokoroou.com/assets/"); a copy opened
  // from the disk says only that, since its path can hold the person's user name.
  function where(loc) {
    if (!loc || !/^https?:$/.test(loc.protocol || '')) return 'local copy';
    return loc.host + loc.pathname;
  }

  // The name the person picked (folder, archive, game link host) often IS the game's title. The box
  // links to public GitHub issues, so the name is replaced by [folder] wherever it appears; the
  // error message above the box still shows it. A count like "3 files" is not a name: kept.
  function redact(str, name) {
    str = String(str);
    name = String(name || '').trim();
    if (name.length < 2 || /^\d[\d,.]* files?$/.test(name)) return str;
    return str.split(name).join('[folder]');
  }

  // info: { tool, location, way, engine, step, name, error, message, ua, date }. Returns plain text lines.
  function text(info) {
    info = info || {};
    var e = info.error, k = kind(e);
    var lines = [
      (info.tool || 'MakerLens') + ' (' + where(info.location) + ')',
      'Date: ' + (info.date || new Date()).toISOString().slice(0, 10),
      'Browser: ' + browser(info.ua),
      'Opened with: ' + (WAYS[info.way] || 'not recorded'),
      'Engine: ' + (info.engine || 'not detected'),
      'Step: ' + (info.step || 'not recorded'),
      'Error kind: ' + k + (e && e.name && e.name !== 'Error' ? ' (' + e.name + ')' : ''),
      'Message: ' + redact(info.message || (e && e.message) || e || '', info.name)
    ];
    return lines.join('\n');
  }

  return { KINDS: KINDS, kind: kind, browser: browser, where: where, redact: redact, text: text };
}());
