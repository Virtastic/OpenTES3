// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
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
   *  readErrors}, now = ms. Returns the next state: {kind: 'ok'|'waiting'|'offline'|'failing', ...}. */
  function decide(prev, obs, now) {
    prev = prev || { kind: 'ok', since: now, lastBad: 0, readErrors: obs.readErrors || 0, retriesAtStart: 0 };
    var next = { kind: 'ok', since: prev.since, lastBad: prev.lastBad, readErrors: obs.readErrors || 0, retriesAtStart: prev.retriesAtStart };
    var errorsUp = (obs.readErrors || 0) > prev.readErrors;
    var bad = null;
    if (obs.online === false) bad = 'offline';
    else if (errorsUp || (prev.kind === 'failing' && now - prev.since < FAIL_SHOW_MS)) bad = 'failing';
    else if ((obs.n || 0) > 0 && (obs.sinceMs || 0) >= WAIT_MS) bad = 'waiting';
    if (bad) {
      next.kind = bad;
      next.lastBad = now;
      next.since = prev.kind === bad ? prev.since : now;
      if (bad === 'waiting' && prev.kind !== 'waiting') next.retriesAtStart = obs.retries || 0;
      if (bad === 'failing' && errorsUp && prev.kind === 'failing') next.since = now; // another failure: show it again
      next.retries = Math.max(0, (obs.retries || 0) - (next.retriesAtStart || 0));
      next.reload = bad === 'failing' || (bad === 'offline' && now - next.since >= OFFLINE_RELOAD_MS);
      return next;
    }
    // Nothing wrong now: the overlay lingers a moment, then goes.
    if (prev.kind !== 'ok' && now - prev.lastBad < HIDE_AFTER_MS) { next.kind = prev.kind; next.since = prev.since; next.retries = prev.retries; next.reload = prev.reload; return next; }
    next.since = prev.kind === 'ok' ? prev.since : now;
    return next;
  }

  var TEXT = {
    waiting: function (s) { return 'Waiting for game data' + (s.retries > 0 ? ' (retrying, attempt ' + (s.retries + 1) + ')' : '') + '...'; },
    offline: function () { return 'You are offline. The game will carry on when your connection returns.'; },
    failing: function () { return 'Some game data did not arrive. Check your connection and reload: your character is saved and you rejoin where you were.'; },
  };

  function install() {
    if (typeof document === 'undefined' || g.__omwWaitOverlay) return;
    g.__omwWaitOverlay = true;
    var el = null, btn = null, msg = null, state = null;
    function build() {
      el = document.createElement('div');
      el.id = 'omw-wait';
      el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
      el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:9000;display:none;'
        + 'max-width:min(560px,92vw);padding:12px 18px;border-radius:10px;font:14px/1.45 -apple-system,"Segoe UI",Roboto,sans-serif;'
        + 'color:#e9dfc9;background:rgba(18,14,8,.92);border:1px solid #6a5f4d;box-shadow:0 6px 24px rgba(0,0,0,.6);text-align:center';
      msg = document.createElement('div');
      btn = document.createElement('button');
      btn.type = 'button'; btn.textContent = 'Reload';
      btn.style.cssText = 'display:none;margin:10px auto 0;padding:6px 16px;border-radius:6px;border:1px solid #8a7a58;background:#2a2114;color:#f0e6cf;cursor:pointer;font:inherit';
      btn.addEventListener('click', function () { g.__omwAllowLeave = true; location.reload(); });
      el.appendChild(msg); el.appendChild(btn);
      document.body.appendChild(el);
    }
    function poll() {
      var w = null;
      try { w = g.StreamFS && g.StreamFS.waiting ? g.StreamFS.waiting() : null; } catch (e) { w = null; }
      var obs = { online: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
        n: w ? w.n : 0, sinceMs: w ? w.sinceMs : 0, retries: w ? w.retries : 0, readErrors: w ? w.readErrors : 0 };
      state = decide(state, obs, Date.now());
      if (state.kind === 'ok') { if (el) el.style.display = 'none'; return; }
      if (!el) build();
      msg.textContent = TEXT[state.kind](state);
      btn.style.display = state.reload ? 'inline-block' : 'none';
      el.style.display = 'block';
    }
    setInterval(poll, 500);
    if (g.addEventListener) { g.addEventListener('online', poll); g.addEventListener('offline', poll); }
  }

  var api = { decide: decide, install: install, WAIT_MS: WAIT_MS, FAIL_SHOW_MS: FAIL_SHOW_MS, OFFLINE_RELOAD_MS: OFFLINE_RELOAD_MS, HIDE_AFTER_MS: HIDE_AFTER_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { g.OmwWait = api; install(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
