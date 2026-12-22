// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-713 (rename phase 2): BROWSER STORAGE KEYS UNDER THE NEW NAME, WITHOUT LOSING THE OLD ONES.
//
// The pages now name their localStorage / sessionStorage keys opentes3* (opentes3-mp-session,
// opentes3:bootfrag, opentes3.sp.boot, ...). A browser that played before the rename holds them
// as omw* (omw-mp-session, omwmp:bootfrag, omw.sp.boot, ...), and so do three readers that are
// not the page's own code: the engine (openmw.wasm's EM_ASM reads and writes 'omwmp:resume'),
// the harness scenarios (they read 'omw-mp-session', 'omwmp:bootfrag', ... from the page), and
// a page from the previous image (a tab left open across the deploy, or a rollback to :prev).
//
// So every Storage read, write and delete of a key in either spelling goes through here:
//   read    the new key; when it is absent, the old one (a returning player's sign-in, mod
//           profile, saved choices are all found where the old build left them);
//   write   the new key AND the old one (the old one only for the alias window: an old tab, a
//           rolled-back page and the engine keep seeing the current value);
//   delete  both (a sign-out or a scrub can never be undone by the other spelling surviving).
// Whichever spelling the caller uses, it gets the same answer. Nothing is migrated in bulk and
// nothing old is deleted on load, so a rollback to the previous image finds every key.
//
// Only Storage is covered. IndexedDB (/omwsp/* single-player saves, omw-launcher), OPFS
// (omw-sp-mods), Web Locks (omw-sp-running-*) and cookies keep their names: renaming those
// moves a player's saves and mods, which no alias can make safe (docs/RENAME-OPENTES3.md 4.4).
//
// Load it FIRST, before any script that touches storage: play/index.html, launcher.html and
// mods.html do, and server/web/storagealias.js is the same file for the gateway's pages (a
// test keeps the two identical). When the old spelling can go: docs/RENAME-OPENTES3.md.
(function (g) {
  'use strict';
  // [old, new]. A key matches the first pair whose old or new spelling it starts with; the exact
  // pairs come first because 'opentes3_ss' would otherwise read as the admin family's omwmp_ss.
  var EXACT = [['omw_ss', 'opentes3_ss'], ['omw_warm', 'opentes3_warm']];
  var PREFIX = [['omwmp:', 'opentes3:'], ['omwmp_', 'opentes3_'], ['omw.', 'opentes3.'], ['omw-', 'opentes3-']];

  /** [old, new] spelling of a key, or null for a key this does not rename. */
  function pair(key) {
    var k = String(key), i, p;
    for (i = 0; i < EXACT.length; i++) {
      p = EXACT[i];
      if (k === p[0] || k === p[1]) return p;
    }
    for (i = 0; i < PREFIX.length; i++) {
      p = PREFIX[i];
      if (k.length > p[0].length && k.indexOf(p[0]) === 0) return [k, p[1] + k.slice(p[0].length)];
      if (k.length > p[1].length && k.indexOf(p[1]) === 0) return [p[0] + k.slice(p[1].length), k];
    }
    return null;
  }

  function install(S) {
    if (!S || !S.prototype || S.prototype.__opentes3Alias) return false;
    var P = S.prototype, get = P.getItem, set = P.setItem, del = P.removeItem;
    P.getItem = function (key) {
      var p = pair(key);
      if (!p) return get.call(this, key);
      var v = get.call(this, p[1]);
      return v !== null ? v : get.call(this, p[0]);
    };
    P.setItem = function (key, value) {
      var p = pair(key);
      if (!p) return set.call(this, key, value);
      set.call(this, p[1], value); // the new key is the one that counts: a quota error here throws as before
      try { set.call(this, p[0], value); } catch (e) { /* the mirror is best effort */ }
    };
    P.removeItem = function (key) {
      var p = pair(key);
      if (!p) return del.call(this, key);
      del.call(this, p[1]);
      del.call(this, p[0]);
    };
    try { Object.defineProperty(P, '__opentes3Alias', { value: true }); } catch (e) { P.__opentes3Alias = true; }
    return true;
  }

  try { install(g.Storage); } catch (e) { /* storage blocked or frozen: the pages already try/catch every access */ }
  // For tests (they install it on a fake Storage) and for a look from DevTools.
  g.__opentes3StorageAlias = { pair: pair, install: install };
})(typeof window !== 'undefined' ? window : this);
