// retired.html: the page that replaces the legacy GitHub Pages copy once it is retired.
// Loaded in <head> (no defer) so the theme is set before the first paint; the rest waits for the DOM.
//  - theme: the same rule and key ('theme') as the MakerLens pages (light/dark, removed when it
//    equals the system theme);
//  - the two choices keep the visitor's path, query and #hash, so an old game link
//    (#game=…&t=…) still opens: the token stays in the # part and is never sent to a server;
//  - the two screens of each choice swap front and back every few seconds.
(function () {
  var root = document.documentElement;
  var mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  function sys() { return mq && mq.matches ? 'dark' : 'light'; }
  try {
    var saved = localStorage.getItem('theme');
    if (saved === 'light' || saved === 'dark') root.setAttribute('data-theme', saved);
  } catch (e) { /* storage blocked: follow the system */ }

  var HOME = 'https://makerlens.kokoroou.com';
  var LEGACY_BASE = '/rpgmaker-assets-viewer/';

  // Where each choice leads for a given legacy path: the FAQ keeps its page, Privacy has one
  // page for the family, anything else goes to the tool's start page.
  function targets(pathname) {
    var rest = pathname.indexOf(LEGACY_BASE) === 0 ? pathname.slice(LEGACY_BASE.length) : '';
    if (rest === 'faq.html') return { assets: '/assets/faq.html', events: '/events/faq.html' };
    if (rest === 'privacy.html') return { assets: '/privacy.html', events: '/privacy.html' };
    return { assets: '/assets/', events: '/events/' };
  }

  // The published index/faq/privacy pages carry a canonical (scripts/assemble-retired.sh): go to
  // the same page on the new home at once, keeping the query and the #hash (a game link's token
  // stays in the # part). This runs before the <meta http-equiv="refresh"> that follows this
  // script, which would drop them. 404.html has no canonical: it stays on the notice.
  if (document.querySelector('link[rel="canonical"]')) {
    try {
      location.replace(HOME + targets(location.pathname).assets + location.search + location.hash);
      return;
    } catch (e) { /* blocked: the meta refresh, then the notice, take over */ }
  }

  function theme() {
    var btn = document.querySelector('[data-lens-theme]');
    if (!btn) return;
    function cur() { return root.getAttribute('data-theme') || sys(); }
    function sync() {
      btn.setAttribute('aria-pressed', String(cur() === 'dark'));
      var bg = getComputedStyle(root).getPropertyValue('--bg').trim();
      var metas = document.querySelectorAll('meta[name="theme-color"]');
      for (var i = 0; i < metas.length; i++) if (bg) metas[i].setAttribute('content', bg);
    }
    btn.addEventListener('click', function () {
      var next = cur() === 'dark' ? 'light' : 'dark';
      try {
        if (next === sys()) { root.removeAttribute('data-theme'); localStorage.removeItem('theme'); }
        else { root.setAttribute('data-theme', next); localStorage.setItem('theme', next); }
      } catch (e) { root.setAttribute('data-theme', next); }
      sync();
    });
    if (mq && mq.addEventListener) mq.addEventListener('change', sync);
    sync();
  }

  function links() {
    var t = targets(location.pathname);
    var tail = location.search + location.hash;
    var a = document.getElementById('go-assets');
    var e = document.getElementById('go-events');
    if (a) a.href = HOME + t.assets + tail;
    if (e) e.href = HOME + t.events + tail;
    var note = document.getElementById('game-note');
    if (note && /^#game=/.test(location.hash)) note.hidden = false;
  }

  // Each stack swaps on its own beat (the second one half a period later), pauses while the
  // pointer or keyboard focus is on its card and while the tab is hidden.
  var PERIOD = 4000;
  var OUT_MS = 280;
  function swapper(stack, delay) {
    var card = stack.closest('.card');
    var paused = false;
    function swap() {
      if (paused || document.hidden) return;
      var front = stack.querySelector('[data-pos="front"]');
      var back = stack.querySelector('[data-pos="back"]');
      if (!front || !back) return;
      front.classList.add('out');
      setTimeout(function () {
        front.setAttribute('data-pos', 'back');
        back.setAttribute('data-pos', 'front');
        front.classList.remove('out');
      }, OUT_MS);
    }
    if (card) {
      card.addEventListener('mouseenter', function () { paused = true; });
      card.addEventListener('mouseleave', function () { paused = false; });
      card.addEventListener('focus', function () { paused = true; });
      card.addEventListener('blur', function () { paused = false; });
    }
    setTimeout(function () { swap(); setInterval(swap, PERIOD); }, delay);
  }

  function start() {
    theme();
    links();
    var stacks = document.querySelectorAll('.stack');
    for (var i = 0; i < stacks.length; i++) swapper(stacks[i], PERIOD + i * PERIOD / 2);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}());
