// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-482: A WAITING OVERLAY FOR GAME DATA THAT STALLS AND A NETWORK THAT DROPS.
//
// A streamed read the engine needs and does not have is fetched synchronously (streamfs.js
// fetchChunkSync): on a slow link the game just froze, and offline it ended in an I/O error with
// no word to the player. The streaming worker keeps its in-flight state in shared counters
// (StreamFS.waiting()), which this page-side poller reads from its own timer, so it can show
//   waiting  - a read has been in flight a few seconds: "Waiting for game data...", with the retry count
//   offline  - the browser says there is no network: said so, and it clears itself on return
//   failing  - reads were given up on: the player is offered a reload (a character rejoins where it was)
// `decide` is a pure function (wasm-build/waitoverlay.test.mjs); `install` is the DOM part.
(function (g) {
  'use strict';
  var WAIT_MS = 3000;      // a read this old is worth saying something about
  var FAIL_SHOW_MS = 20000; // how long "failing" stays after the last given-up read
  var OFFLINE_RELOAD_MS = 90000; // offline this long: offer the reload as well
  var HIDE_AFTER_MS = 1000; // a calm moment before the overlay goes away (no flicker)

  /** One poll. prev = the last state ({kind, since, lastBad, readErrors}), obs = {online, sinceMs, n, retries,
   *  readErrors, single}, now = ms. single (finding 1083): a single-player game, which needs the network only
   *  while a read of the hosted copy is waiting, and which a reload takes back to the last save. Returns the next state: {kind: 'ok'|'waiting'|'offline'|'failing', ...}. */
  function decide(prev, obs, now) {
    prev = prev || { kind: 'ok', since: now, lastBad: 0, readErrors: obs.readErrors || 0, retriesAtStart: 0 };
    var next = { kind: 'ok', since: prev.since, lastBad: prev.lastBad, readErrors: obs.readErrors || 0, retriesAtStart: prev.retriesAtStart };
    var errorsUp = (obs.readErrors || 0) > prev.readErrors;
    var bad = null;
    if (obs.online === false && (!obs.single || (obs.n || 0) > 0 || errorsUp)) bad = 'offline';
    else if (errorsUp || (prev.kind === 'failing' && now - prev.since < FAIL_SHOW_MS)) bad = 'failing';
    else if ((obs.n || 0) > 0 && (obs.sinceMs || 0) >= WAIT_MS) bad = 'waiting';
    if (bad) {
      next.kind = bad;
      next.lastBad = now;
      next.since = prev.kind === bad ? prev.since : now;
      if (bad === 'waiting' && prev.kind !== 'waiting') next.retriesAtStart = obs.retries || 0;
      if (bad === 'failing' && errorsUp && prev.kind === 'failing') next.since = now; // another failure: show it again
      next.retries = Math.max(0, (obs.retries || 0) - (next.retriesAtStart || 0));
      next.single = !!obs.single;
      next.reload = bad === 'failing' || (bad === 'offline' && !obs.single && now - next.since >= OFFLINE_RELOAD_MS);
      return next;
    }
    // Nothing wrong now: the overlay lingers a moment, then goes.
    if (prev.kind !== 'ok' && now - prev.lastBad < HIDE_AFTER_MS) { next.kind = prev.kind; next.since = prev.since; next.retries = prev.retries; next.reload = prev.reload; next.single = prev.single; return next; }
    next.since = prev.kind === 'ok' ? prev.since : now;
    return next;
  }

  var TEXT = {
    waiting: function (s) { return 'Waiting for game data' + (s.retries > 0 ? ' (retrying, attempt ' + (s.retries + 1) + ')' : '') + '...'; },
    offline: function () { return 'You are offline. The game will carry on when your connection returns.'; },
    failing: function (s) { return s.single ? 'Some game data did not arrive. Check your connection. Save your game, then reload the page.'
      : 'Some game data did not arrive. Check your connection and reload: your character is saved and you rejoin where you were.'; },
  };

  function install() {
    if (typeof document === 'undefined' || g.__omwWaitOverlay) return;
    g.__omwWaitOverlay = true;
    var el = null, btn = null, msg = null, state = null;
    function build() {
      el = document.createElement('div');
      el.id = 'omw-wait';
      el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
      // OT3-691: the look is the game page's notice (.omw-note, the Morrowind theme); layout stays here.
      el.className = 'mw omw-note';
      el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:9000;display:none;'
        + 'max-width:min(560px,92vw);padding:10px 18px;text-align:center';
      msg = document.createElement('div');
      btn = document.createElement('button');
      btn.type = 'button'; btn.textContent = 'Reload';
      btn.className = 'mw-button mw-button-primary';
      btn.style.cssText = 'display:none;margin:10px auto 0';
      // Online the character is on the server. In single player the page's own question about unsaved progress stays.
      btn.addEventListener('click', function () { if (!g.__omwSpSource) g.__omwAllowLeave = true; location.reload(); });
      el.appendChild(msg); el.appendChild(btn);
      document.body.appendChild(el);
    }
    function poll() {
      var w = null;
      try { w = g.StreamFS && g.StreamFS.waiting ? g.StreamFS.waiting() : null; } catch (e) { w = null; }
      var obs = { online: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
        single: !!g.__omwSpSource, n: w ? w.n : 0, sinceMs: w ? w.sinceMs : 0, retries: w ? w.retries : 0, readErrors: w ? w.readErrors : 0 };
      state = decide(state, obs, Date.now());
      if (state.kind === 'ok') { if (el) el.style.display = 'none'; return; }
      if (!el) build();
      msg.textContent = TEXT[state.kind](state);
      btn.style.display = state.reload ? 'inline-block' : 'none';
      el.style.display = 'block';
    }
    setInterval(poll, 500);
    var stallGo = function () { if (!g.__omwStall) g.__omwStall = installStall(document, g.requestAnimationFrame ? g.requestAnimationFrame.bind(g) : null); };
    if (document.body) stallGo(); else document.addEventListener('DOMContentLoaded', stallGo);
    if (g.addEventListener) { g.addEventListener('online', poll); g.addEventListener('offline', poll); }
  }

  // OT3-482: A NOTICE THAT PAINTS WHILE THE GAME IS BLOCKED. The engine runs on the page's main
  // thread and a streamed read the store does not have holds that thread until the bytes arrive
  // (streamfs.js fetchChunkSync spins: Atomics.wait is not allowed there). The poller above is a
  // timer on that same thread, so during the read itself it never runs and its DOM never paints:
  // the overlay could only say "waiting" after the wait was over. This one needs no JS while the
  // thread is stuck: a compositor animation (opacity: the compositor runs it on its own thread)
  // fades the notice in after STALL_MS, and every frame the page DOES draw starts it over. A
  // frame that never comes is what lets it finish. Not under the boot's own loading screen
  // (#loading), not in a hidden tab (no frames there), and paused, not running, while either holds.
  var STALL_MS = 3000;
  var STALL_RESET_MS = 200;
  var STALL_TEXT = 'Still loading, please wait...';
  function stallArmed(doc) {
    if (doc.visibilityState === 'hidden') return false;
    var ld = doc.getElementById('loading');
    return !ld || (ld.classList && ld.classList.contains('hide')) || (ld.style && ld.style.display === 'none');
  }
  /** Builds the notice and its animation; returns {el, anim, frame}: frame() is one drawn frame. */
  function installStall(doc, raf) {
    if (!doc || !doc.body || typeof doc.createElement !== 'function') return null;
    var el = doc.createElement('div');
    el.id = 'omw-stall';
    el.setAttribute('role', 'status');
    el.className = 'mw omw-note';
    // Top centre: the status overlay above has the bottom. will-change keeps it its own layer.
    el.style.cssText = 'position:fixed;left:50%;top:28px;transform:translateX(-50%);z-index:9001;opacity:0;'
      + 'pointer-events:none;will-change:opacity;max-width:min(560px,92vw);padding:10px 18px;text-align:center';
    el.textContent = STALL_TEXT;
    doc.body.appendChild(el);
    if (typeof el.animate !== 'function') return null; // no Web Animations: no blind notice
    // Finding 1329: started over five times a second, not with every frame: each start had the page's styles worked out again.
    // The delay is longer by as much, so the notice still never comes before STALL_MS without a frame.
    var anim = el.animate([{ opacity: 0 }, { opacity: 1 }], { delay: STALL_MS + STALL_RESET_MS, duration: 250, fill: 'both' });
    anim.pause();
    var resetAt = -Infinity, was = null;
    var frame = function (t) {
      var now = typeof t === 'number' ? t : performance.now(), armed = stallArmed(doc);
      if (armed === was && now - resetAt < STALL_RESET_MS) { if (raf) raf(frame); return; }
      resetAt = now; was = armed;
      try {
        if (armed) { anim.currentTime = 0; if (anim.playState !== 'running') anim.play(); }
        else { anim.pause(); anim.currentTime = 0; }
      } catch (e) { /* never let the notice break a frame */ }
      if (raf) raf(frame);
    };
    if (raf) raf(frame);
    return { el: el, anim: anim, frame: frame };
  }

  var api = { decide: decide, install: install, installStall: installStall, stallArmed: stallArmed, STALL_MS: STALL_MS, STALL_RESET_MS: STALL_RESET_MS, STALL_TEXT: STALL_TEXT, WAIT_MS: WAIT_MS, FAIL_SHOW_MS: FAIL_SHOW_MS, OFFLINE_RELOAD_MS: OFFLINE_RELOAD_MS, HIDE_AFTER_MS: HIDE_AFTER_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { g.OmwWait = api; install(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
