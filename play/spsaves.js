// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// SINGLE-PLAYER SAVES (OT3-293): where single player keeps its files, the one-time move out of
// the shared path, and reading/writing saves straight from IndexedDB so the front page can list,
// export and import them without booting the engine.
//
// STORAGE LAYOUT. Every Emscripten IDBFS mount is its own IndexedDB database, named after its
// mount point, holding one object store (FILE_DATA) keyed by absolute path. Online mounts
// /userdata, as it always has. Single player mounts /omwsp/<source> instead: a DIFFERENT
// database, so an online session cannot list, load or write a single-player file (it never
// opens that database) and single player never mounts /userdata. <source> is where saves stop
// being interchangeable: 'demo' (the free example suite) and 'mw' (retail Morrowind, from the
// player's own folder or the hosted copy: the same game files, so the same saves).
//
//   /omwsp/<source>/saves/<character>/<n>.omwsave   user-data= (StateManager: <user-data>/saves)
//   /omwsp/<source>/config/openmw/                  XDG_CONFIG_HOME + config= (settings.cfg,
//                                                   input_v3.xml, Lua storage)
//   /omwsp/<source>/data-home/openmw/               XDG_DATA_HOME (screenshots)
//   /omwsp/<source>/data                            data-local=
//
// Plain script, no DOM: loaded by index.html and launcher.html as window.OmwSpSaves, and by
// server/test/spsaves.test.ts in a VM.
(function(root){
  'use strict';
  var DB_VERSION = 21, STORE = 'FILE_DATA';       // play/openmw.js IDBFS: DB_VERSION / DB_STORE_NAME
  var DIR_MODE = 16895, FILE_MODE = 33206;        // 0o40777 / 0o100666, what FS.mkdir/writeFile give
  var SOURCES = ['demo', 'mw'];
  var LEGACY = '/userdata';
  var MIGRATED_KEY = 'opentes3.sp.migrated.v1';

  function sourceOf(search){ return /[?&]nomw\b/.test(String(search || '')) ? 'demo' : 'mw'; }
  function sourceLabel(s){ return s === 'demo' ? 'Free demo' : 'Morrowind'; }

  function spPaths(source){
    if (SOURCES.indexOf(source) < 0) throw new Error('unknown single-player source: ' + source);
    var r = '/omwsp/' + source;
    return { root: r, db: r, config: r + '/config', configOpenmw: r + '/config/openmw',
             dataHome: r + '/data-home', saves: r + '/saves', dataLocal: r + '/data' };
  }
  // Online's paths, unchanged since before single player had its own (never moved or renamed).
  var ONLINE = { root: LEGACY, db: LEGACY, config: LEGACY + '/config', configOpenmw: LEGACY + '/config/openmw',
                 dataHome: LEGACY + '/data-home', saves: LEGACY + '/saves', dataLocal: LEGACY + '/data' };

  // The baked demo cfg and the retail rewrites point user-data=, data-local= and config= at
  // /userdata. Single player points them at its own subtree; everything else is left alone.
  function rewriteCfg(lines, source){
    var p = spPaths(source);
    return lines.map(function(l){
      if (/^user-data=/.test(l)) return 'user-data=' + p.root;
      if (/^data-local=/.test(l)) return 'data-local=' + p.dataLocal;
      if (/^config=/.test(l) && l.indexOf(LEGACY) >= 0) return 'config="' + p.configOpenmw + '"';
      return l;
    });
  }

  // ---- the save file itself ---------------------------------------------------------------
  // An OpenMW save is an ESM file: a TES3 record (OpenMW's FORM sub-record first, then HEDR and
  // MAST/DATA pairs) followed by a SAVE record (PLNA player name, PLLE level, PLCE cell, TIME,
  // DESC, DEPE content files...). Morrowind's own .ess has no FORM and cannot be loaded, and
  // anything that is not this shape is refused.
  function tag(b, o){ return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]); }
  function u32(b, o){ return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 16777216; }
  function cstr(b, o, n){
    var s = '';
    for (var i = 0; i < n; i++) { var c = b[o + i]; if (c === 0) break; s += String.fromCharCode(c); }
    try { return decodeURIComponent(escape(s)); } catch (e) { return s; }   // UTF-8 when it is
  }
  function subs(b, from, to, fn){
    for (var o = from; o + 8 <= to;) {
      var t = tag(b, o), n = u32(b, o + 4);
      if (o + 8 + n > to) return false;
      if (fn(t, o + 8, n) === false) return true;
      o += 8 + n;
    }
    return true;
  }
  function parseSave(bytes){
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (b.length < 32 || tag(b, 0) !== 'TES3') return { ok: false, why: 'not an OpenMW save (no TES3 header)' };
    var hsize = u32(b, 4), hend = 16 + hsize;
    if (hend + 16 > b.length) return { ok: false, why: 'the file is cut short' };
    var masters = [], first = null;
    if (!subs(b, 16, hend, function(t, o, n){ if (first === null) first = t; if (t === 'MAST') masters.push(cstr(b, o, n)); }))
      return { ok: false, why: 'the header is damaged' };
    if (first !== 'FORM') return { ok: false, why: 'not an OpenMW save (a Morrowind .ess cannot be loaded)' };
    if (tag(b, hend) !== 'SAVE') return { ok: false, why: 'not a saved game (no SAVE record)' };
    var send = Math.min(b.length, hend + 16 + u32(b, hend + 4));
    var out = { ok: true, masters: masters, player: '', level: 0, cell: '', depends: [] };
    subs(b, hend + 16, send, function(t, o, n){
      if (t === 'PLNA') out.player = cstr(b, o, n);
      else if (t === 'PLLE' && n >= 4) out.level = u32(b, o);
      else if (t === 'PLCE') { var c = cstr(b, o, n); if (/^[\x20-\x7e -￿]+$/.test(c)) out.cell = c; }
      else if (t === 'DESC') out.desc = cstr(b, o, n);
      else if (t === 'DEPE') out.depends.push(cstr(b, o, n));
      else if (t === 'SCRN') return false;     // the screenshot: nothing after it is listed
    });
    return out;
  }
  // Finding 2821: who the hero of a save is: race, class, head, hair and sex of the game's "player" record, as written.
  // '' when the save has none that can be read.
  function heroOf(b){
    for (var o = 0, n; o + 16 <= b.length; o += 16 + n) {
      n = u32(b, o + 4);
      if (tag(b, o) !== 'NPC_' || o + 16 + n > b.length) continue;
      var id = '', who = '';
      subs(b, o + 16, o + 16 + n, function(t, at, len){
        if (t !== 'NAME' && t !== 'RNAM' && t !== 'CNAM' && t !== 'BNAM' && t !== 'KNAM' && t !== 'FLAG') return;
        var s = '';
        for (var i = 0; i < len; i++) s += String.fromCharCode(b[at + i]);
        if (t === 'NAME') id = s; else who += t + s + '|';
      });
      if (/(^|[^\w ])player\0?$/i.test(id)) return who.toLowerCase();
    }
    return '';
  }
  // Which game a save belongs to: retail if it names Morrowind.esm, the demo otherwise.
  function sourceOfSave(info){
    var all = (info.masters || []).concat(info.depends || []).map(function(s){ return String(s).toLowerCase(); });
    return all.indexOf('morrowind.esm') >= 0 ? 'mw' : 'demo';
  }

  // A file or folder name that is safe as one path segment and readable.
  function safeSegment(s, dflt){
    var t = String(s || '').replace(/[\u0000-\u001f/\\:*?"<>|]+/g, '').replace(/^\.+/, '').trim().slice(0, 80);
    return t || dflt;
  }
  // "name.omwsave" -> "name (2).omwsave" ... the first not in `taken` (lower-cased keys).
  function uniqueName(name, taken){
    var has = function(n){ return taken.has ? taken.has(n.toLowerCase()) : taken.indexOf(n.toLowerCase()) >= 0; };
    if (!has(name)) return name;
    var dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
    for (var i = 2; ; i++) { var c = stem + ' (' + i + ')' + ext; if (!has(c)) return c; }
  }
  // Where an imported save goes: never over an existing key, and never into the folder of somebody else.
  // Finding 2821: the game takes a folder for one hero and keeps one quick save and one autosave in it, writing over the
  // oldest. In the folder of a hero of the same name the next F5 was the end of the other's save. So: a folder nobody
  // uses, or one that holds nothing but what this visit of the page imported for the same hero (`mine`: folder ->
  // { dir, hero, files, quick }), as long as neither the file's name nor a second quick save or autosave is in the way.
  function quick(info){ return /^(quick|auto)save$/i.test(info.desc || '') ? info.desc.toLowerCase() : ''; }
  function importTarget(source, info, fileName, existingKeys, hero, mine){
    var saves = spPaths(source).saves, base = safeSegment(info.player, 'Imported');
    var name = safeSegment(String(fileName || '').replace(/\.omwsave$/i, ''), 'Imported save') + '.omwsave';
    var used = new Map(); // folder -> its files, all in small letters
    (existingKeys || []).forEach(function(k){
      var at = k.lastIndexOf('/'), dir = k.slice(0, at).toLowerCase();
      if (k.indexOf(saves + '/') === 0 && at > saves.length) used.set(dir, (used.get(dir) || []).concat(k.slice(at + 1).toLowerCase()));
    });
    for (var i = 1; ; i++) {
      var to = saves + '/' + base + (i > 1 ? ' (' + i + ')' : ''), low = to.toLowerCase(), m = mine && mine.get(low), has = used.get(low);
      if (!has) { if (m) mine.delete(low); return to + '/' + name; }
      if (m && hero && m.hero === hero && has.every(function(f){ return m.files.has(f); })
          && !m.files.has(name.toLowerCase()) && !(quick(info) && m.quick.has(quick(info)))) return m.dir + '/' + name;
    }
  }

  // ---- the one-time move out of the shared path --------------------------------------------
  // Before OT3-293 a single-player boot (the ?nomw demo, v1-era retail single player) kept its
  // saves in the SAME database online uses, under /userdata/saves (and, from a short-lived
  // layout, /userdata/data-home/openmw/saves). Online never had a client save path, so every
  // save there is a single-player one. Pure: the legacy entries in, the plan out.
  //   legacy:  [{ key, isDir, source? }]  (source from sourceOfSave for files; absent = unreadable)
  //   existing: { demo: [keys], mw: [keys] }  already in each target
  // Unreadable files go to 'mw' (never lost; the engine just will not list a file it cannot read).
  var LEGACY_SAVES = /^\/userdata\/(?:data-home\/openmw\/)?saves\/(.+)$/;
  function planMigration(legacy, existing){
    var taken = { demo: new Set((existing && existing.demo) || []), mw: new Set((existing && existing.mw) || []) };
    var lower = { demo: new Set(), mw: new Set() };
    ['demo', 'mw'].forEach(function(s){ taken[s].forEach(function(k){ lower[s].add(k.toLowerCase()); }); });
    var copies = [], deletes = [], dirs = { demo: new Set(), mw: new Set() };
    legacy.forEach(function(e){
      var m = LEGACY_SAVES.exec(e.key);
      if (!m || e.isDir) return;
      var src = e.source === 'demo' ? 'demo' : 'mw', p = spPaths(src);
      var rel = m[1], slash = rel.lastIndexOf('/');
      var dir = p.saves + (slash > 0 ? '/' + rel.slice(0, slash) : ''), name = rel.slice(slash + 1);
      var inDir = new Set();
      lower[src].forEach(function(k){ if (k.indexOf(dir.toLowerCase() + '/') === 0) inDir.add(k.slice(dir.length + 1)); });
      var to = dir + '/' + uniqueName(name, inDir);
      lower[src].add(to.toLowerCase());
      copies.push({ from: e.key, to: to, source: src });
      deletes.push(e.key);
      for (var d = dir; d.length > p.root.length; d = d.slice(0, d.lastIndexOf('/'))) dirs[src].add(d);
    });
    return { copies: copies, deletes: deletes,
             dirs: { demo: Array.from(dirs.demo).sort(), mw: Array.from(dirs.mw).sort() } };
  }
  // Shared preferences seeded ONCE into a new single-player subtree: key bindings and the
  // Options-menu settings. Copied, never moved: online keeps its own.
  var SEED = ['settings.cfg', 'input_v3.xml'];
  function planSeed(source, legacyKeys, targetKeys){
    var p = spPaths(source), have = new Set(targetKeys || []), out = [];
    SEED.forEach(function(f){
      var from = ONLINE.configOpenmw + '/' + f, to = p.configOpenmw + '/' + f;
      if ((legacyKeys || []).indexOf(from) >= 0 && !have.has(to)) out.push({ from: from, to: to });
    });
    return out;
  }

  // ---- IndexedDB, in IDBFS's own schema ------------------------------------------------------
  function req(r){ return new Promise(function(res, rej){ r.onsuccess = function(){ res(r.result); }; r.onerror = function(){ rej(r.error); }; }); }
  async function dbExists(name){
    try { if (indexedDB.databases) return (await indexedDB.databases()).some(function(d){ return d.name === name; }); }
    catch (e) {}
    return null;    // unknown (older browser): callers open it, which is harmless
  }
  function openDb(name){
    return new Promise(function(res, rej){
      var r = indexedDB.open(name, DB_VERSION);
      r.onupgradeneeded = function(e){     // exactly IDBFS.getDB's upgrade
        var db = e.target.result, tx = e.target.transaction;
        var st = db.objectStoreNames.contains(STORE) ? tx.objectStore(STORE) : db.createObjectStore(STORE);
        if (!st.indexNames.contains('timestamp')) st.createIndex('timestamp', 'timestamp', { unique: false });
      };
      r.onsuccess = function(){ res(r.result); };
      r.onerror = function(){ rej(r.error); };
      r.onblocked = function(){ rej(new Error('the store is busy in another tab')); };
    });
  }
  async function withDb(name, fn, mustExist){
    if (mustExist && (await dbExists(name)) === false) return fn(null);
    var db = await openDb(name);
    try { return await fn(db); } finally { db.close(); }
  }
  function keys(db){ return db ? req(db.transaction(STORE, 'readonly').objectStore(STORE).getAllKeys()) : Promise.resolve([]); }
  function get(db, key){ return req(db.transaction(STORE, 'readonly').objectStore(STORE).get(key)); }
  // A request that fails tells the transaction before tx.error is set, and the abort always follows: that one says why,
  // and only then is everything as it was.
  function txDone(tx){ return new Promise(function(res, rej){ tx.oncomplete = function(){ res(); }; tx.onabort = function(){ rej(tx.error || new Error('aborted')); }; }); }
  function put(db, entries){
    var tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE);
    entries.forEach(function(e){ st.put(e.value, e.key); });
    return txDone(tx);
  }
  function del(db, ks){
    var tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE);
    ks.forEach(function(k){ st.delete(k); });
    return txDone(tx);
  }
  function dirEntry(){ return { timestamp: new Date(), mode: DIR_MODE }; }
  // time: when the file was written (finding 2825); the present when nobody knows, and never the future.
  function fileEntry(bytes, time){ var now = Date.now(); return { timestamp: new Date(time > 0 && time < now ? time : now), mode: FILE_MODE, contents: bytes }; }

  // Run before single player mounts its subtree (index.html) and before the front page lists
  // saves. Copies first, deletes the legacy copy only after the copy committed, records the
  // marker last. Touches nothing in /userdata but single-player save files.
  async function migrate(storage){
    var ls = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    try { if (ls && ls.getItem(MIGRATED_KEY)) return { moved: 0, skipped: true }; } catch (e) {}
    var moved = 0, unread = 0;
    await withDb(LEGACY, async function(legacyDb){
      if (!legacyDb) return;
      var all = (await keys(legacyDb)).filter(function(k){ return LEGACY_SAVES.test(k); });
      var legacy = [];
      for (var i = 0; i < all.length; i++) {
        var v;
        try { v = await get(legacyDb, all[i]); } catch (e) { unread++; continue; }   // finding 1081: it stays, and is tried again next time
        if (!v || !v.contents) { legacy.push({ key: all[i], isDir: true }); continue; }
        var info = parseSave(v.contents);
        legacy.push({ key: all[i], isDir: false, source: info.ok ? sourceOfSave(info) : undefined, value: v });
      }
      if (!legacy.some(function(e){ return !e.isDir; })) return;
      var existing = {};
      for (var s of SOURCES) existing[s] = await withDb(spPaths(s).db, keys);
      var plan = planMigration(legacy, existing);
      var byKey = new Map(legacy.map(function(e){ return [e.key, e]; }));
      for (var src of SOURCES) {
        var cs = plan.copies.filter(function(c){ return c.source === src; });
        if (!cs.length) continue;
        await withDb(spPaths(src).db, function(db){
          return put(db, plan.dirs[src].map(function(d){ return { key: d, value: dirEntry() }; })
            .concat(cs.map(function(c){ var v = byKey.get(c.from).value; return { key: c.to, value: fileEntry(v.contents) }; })));
        });
      }
      // Copies committed: now, and only now, the legacy files (and their emptied folders) go.
      var emptied = unread ? [] : all.filter(function(k){ return byKey.get(k).isDir; });
      await del(legacyDb, plan.deletes.concat(emptied));
      moved = plan.copies.length;
    }, true);
    try { if (ls && !unread) ls.setItem(MIGRATED_KEY, String(Date.now())); } catch (e) {}
    return { moved: moved, skipped: false };
  }
  async function seed(source, storage){
    var ls = storage || (typeof localStorage !== 'undefined' ? localStorage : null), mk = 'opentes3.sp.seeded.' + source;
    try { if (ls && ls.getItem(mk)) return []; } catch (e) {}
    var done = [];
    await withDb(LEGACY, async function(legacyDb){
      if (!legacyDb) return;
      var lk = await keys(legacyDb);
      await withDb(spPaths(source).db, async function(db){
        var plan = planSeed(source, lk, await keys(db));
        if (!plan.length) return;
        var p = spPaths(source), ents = [p.config, p.configOpenmw].map(function(d){ return { key: d, value: dirEntry() }; });
        for (var c of plan) { var v = await get(legacyDb, c.from); if (v && v.contents) { ents.push({ key: c.to, value: fileEntry(v.contents) }); done.push(c.to); } }
        await put(db, ents);
      });
    }, true);
    try { if (ls) ls.setItem(mk, String(Date.now())); } catch (e) {}
    return done;
  }

  // Every save of one source, read straight from the database: no engine, no mount.
  async function listSaves(source){
    var p = spPaths(source);
    return withDb(p.db, async function(db){
      if (!db) return [];
      var out = [];
      var ks = (await keys(db)).filter(function(k){ return k.indexOf(p.saves + '/') === 0 && /\.omwsave$/i.test(k); });
      for (var k of ks) {
        var v;
        try { v = await get(db, k); } catch (e) { continue; }   // finding 1081: one unreadable save hides only itself
        if (!v || !v.contents) continue;
        var info = parseSave(v.contents);
        out.push({ key: k, source: source, file: k.slice(k.lastIndexOf('/') + 1),
                   character: k.slice(p.saves.length + 1, k.lastIndexOf('/')),
                   player: info.ok ? info.player : '', level: info.ok ? info.level : 0, cell: info.ok ? info.cell : '',
                   depends: info.ok ? info.depends : [],
                   size: v.contents.byteLength, time: v.timestamp instanceof Date ? v.timestamp.getTime() : +v.timestamp || 0 });
      }
      return out.sort(function(a, b){ return b.time - a.time; });
    }, true);
  }
  async function readSave(source, key){
    return withDb(spPaths(source).db, async function(db){ var v = db && await get(db, key); return v && v.contents ? v.contents : null; }, true);
  }
  // Finding 2824: the names of the rooms the saves of a game know: where the hero stands, and every room visited (a cell
  // state, CSTA, begins with its name; a place outside has none). Loading drops a room whose name the game does not have.
  function roomsOf(b){
    var out = [], info = parseSave(b);
    if (info.ok && info.cell) out.push(info.cell);
    for (var o = 0, n; o + 16 <= b.length; o += 16 + n) {
      n = u32(b, o + 4);
      if (tag(b, o) !== 'CSTA' || o + 16 + n > b.length) continue;
      subs(b, o + 16, o + 16 + n, function(t, at, len){
        if (b[at] === 2) out.push(cstr(b, at + 1, len - 1));   // esm3 RefIdType::UnsizedString
        else if (b[at] >= 32) out.push(cstr(b, at, len));      // the older formats
        return false;
      });
    }
    return out;
  }
  async function savedRooms(source){
    var p = spPaths(source);
    return withDb(p.db, async function(db){
      var out = new Set();
      for (var k of db ? await keys(db) : []) {
        if (k.indexOf(p.saves + '/') !== 0 || !/\.omwsave$/i.test(k)) continue;
        var v;
        try { v = await get(db, k); } catch (e) { continue; }   // the game cannot load it either
        if (v && v.contents) roomsOf(v.contents).forEach(function(r){ out.add(r); });
      }
      return Array.from(out);
    }, true);
  }
  // ---- "single player running": a Web Lock per game -----------------------------------------
  // A running game tab keeps the whole save tree in memory and writes it back on every save
  // (IDBFS syncfs), deleting from IndexedDB whatever its memory copy lacks. A save imported
  // from another tab while it runs would be erased by that tab's next save, and telling the
  // tab to re-read first cannot close the gap (its sync may already be under way). So the game
  // tab holds this lock from before it mounts the store until it closes, and an import into
  // that game refuses while the lock is held, saying why. The import holds the lock itself
  // while it writes, so a game starting meanwhile mounts only after the write.
  function runningLock(source){ return 'omw-sp-running-' + source; }
  function locksApi(){ return root.navigator && root.navigator.locks ? root.navigator.locks : null; }
  // Game tab: resolves (true) once the lock is held, false where Web Locks do not exist. Held
  // until the tab goes away.
  // Finding 1080: another tab that already runs this game makes this one wait, for as long as it is
  // open. onWait is called once when the wait has lasted a second (an import holds the lock for less).
  function holdRunning(source, locks, onWait){
    locks = locks || locksApi();
    if (!locks) return Promise.resolve(false);
    return new Promise(function(granted){
      var tell = onWait ? setTimeout(onWait, 1000) : 0;
      var done = function(v){ if (tell) clearTimeout(tell); granted(v); };
      locks.request(runningLock(source), function(){ done(true); return new Promise(function(){}); })
        .catch(function(){ done(false); });
    });
  }
  // The decision, given whether the lock could be taken now (lock: null when a game holds it)
  // and whether the browser has Web Locks at all (none: nothing can be checked; allowed).
  function importDecision(supported, lock, source){
    if (!supported || lock) return { ok: true };
    return { ok: false, running: true, why: sourceLabel(source) + ' is running in another tab. Close that tab first, then import: '
      + 'the running game keeps its own copy of your saves and would erase the imported one the next time it saves.' };
  }
  // Import: validated, routed to the game it belongs to, never over an existing file, never
  // while that game runs in another tab (see above). `locks` is for tests (navigator.locks).
  // Finding 2825: `of.time` is the file's own time. F9 at the title takes the newest save, the lists go by it, and the
  // oldest quick save is the one written over: with the hour of the import on all of them the order was the picker's.
  async function importSave(bytes, fileName, locks, of){
    var b = new Uint8Array(bytes);
    var info = parseSave(b);
    if (!info.ok) return { ok: false, why: info.why };
    var source = sourceOfSave(info);
    locks = locks || locksApi();
    if (!locks) { var d0 = importDecision(false, null, source); return d0.ok ? writeImport(b, info, fileName, source, of) : d0; }
    return locks.request(runningLock(source), { ifAvailable: true }, function(lock){
      var d = importDecision(true, lock, source);
      return d.ok ? writeImport(b, info, fileName, source, of) : d;
    });
  }
  // Finding 2822: what a picked or dropped file holds: itself, or every save of a zip ("Download all" writes one). `from`
  // says which folder of which zip: one hero, whatever the saves themselves say, and never the same as another folder's.
  // -> { ok: true, saves: [{ name, from, time, bytes() }] } or { ok: false, why }
  async function savesIn(file){
    var head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    if (!(head[0] === 0x50 && head[1] === 0x4b))
      return { ok: true, saves: [{ name: file.name, from: '', time: file.lastModified, bytes: function(){ return file.arrayBuffer(); } }] };
    var M = root.OmwSpMods, z = await M.zipEntries(file);
    if (!z.ok) return z;
    var saves = z.entries.filter(function(e){ return !e.isDir && /\.omwsave$/i.test(e.path) && !/^__MACOSX\//i.test(e.path); });
    if (!saves.length) return { ok: false, why: 'there is no .omwsave file in it' };
    return { ok: true, saves: saves.map(function(e){
      var at = e.path.lastIndexOf('/');
      return { name: e.path.slice(at + 1), from: at < 0 ? '' : [file.name, file.size, file.lastModified, e.path.slice(0, at)].join('/'), time: e.time,
        bytes: async function(){
          var b = new Uint8Array(await new Response(await M.zipStream(file, e)).arrayBuffer());
          if (b.length !== e.size || crc32(b) !== e.crc) throw new Error('the zip is damaged here');
          return b;
        } };
    }) };
  }
  // Finding 2821: what this visit of the page has imported, and how long the saves already here are, so that a second
  // look at them reads only one of the same length.
  var MINE = new Map(), LENGTH = new Map();
  // The key of a save that is this file to the byte, among the folders the hero of that name can have: ours, and the
  // game's own way to write a name (CharacterManager::createCharacter).
  async function alreadyHere(db, all, b, info, source){
    var saves = spPaths(source).saves + '/', base = safeSegment(info.player, 'Imported');
    var names = [base, Array.from(String(info.player || '')).map(function(c){ return /[a-z0-9]/i.test(c) ? c : '_'; }).join('')]
      .map(function(s){ return s.toLowerCase(); });
    for (var k of all) {
      if (k.indexOf(saves) !== 0 || !/\.omwsave$/i.test(k)) continue;
      var dir = k.slice(saves.length, k.lastIndexOf('/')).toLowerCase();
      if (!names.some(function(n){ return dir === n || dir.indexOf(n + ' ') === 0; })) continue;
      if (LENGTH.has(k) && LENGTH.get(k) !== b.length) continue;
      var v;
      try { v = await get(db, k); } catch (e) { continue; }   // finding 1081: one that cannot be read is not in the way
      if (!v || !v.contents) continue;
      var c = v.contents;
      LENGTH.set(k, c.length);
      if (c.length === b.length && c.every(function(x, i){ return x === b[i]; })) return k;
    }
    return '';
  }
  async function writeImport(b, info, fileName, source, of){
    var p = spPaths(source), hero = (of && of.from ? of.from + '|' : '') + heroOf(b);
    var key = '', here = '';
    try { await withDb(p.db, async function(db){
      var all = await keys(db);
      here = await alreadyHere(db, all, b, info, source);
      if (here) return;
      var k = importTarget(source, info, fileName, all, hero, MINE);
      var ents = [];
      for (var d = k.slice(0, k.lastIndexOf('/')); d.length > p.root.length; d = d.slice(0, d.lastIndexOf('/'))) ents.push({ key: d, value: dirEntry() });
      ents.push({ key: k, value: fileEntry(b, of && of.time) });
      await put(db, ents); // one transaction: all of it, or nothing and every other save as it was
      key = k;
    }); } catch (e) {
      if (!e || e.name !== 'QuotaExceededError') throw e;
      return { ok: false, why: 'there is no room left for it in this browser. Your other saves are as they were' };
    }
    if (here) return { ok: false, already: true, source: source, key: here, why: 'this save is here already' };
    var dir = key.slice(0, key.lastIndexOf('/')), m = MINE.get(dir.toLowerCase());
    if (!m) MINE.set(dir.toLowerCase(), m = { dir: dir, hero: hero, files: new Set(), quick: new Set() });
    m.files.add(key.slice(dir.length + 1).toLowerCase());
    if (quick(info)) m.quick.add(quick(info));
    return { ok: true, source: source, key: key, player: info.player };
  }
  // Run fn only while none of these games is running in another tab: each game's lock is
  // taken (ifAvailable) and held while fn runs, so a game starting meanwhile waits. Returns
  // fn's result, or { ok: false, running: true, why } naming the first game that runs.
  // Without Web Locks nothing can be checked and fn runs (as importDecision).
  function whenNotRunning(sources, fn, locks){
    locks = locks || locksApi();
    if (!locks) return Promise.resolve().then(fn);
    var list = [].concat(sources);
    function step(i){
      if (i >= list.length) return Promise.resolve().then(fn);
      return locks.request(runningLock(list[i]), { ifAvailable: true }, function(lock){
        if (!lock) return { ok: false, running: true, source: list[i], why: sourceLabel(list[i]) + ' is running in another tab. Close that tab first: '
          + 'the running game is using these files and keeps its own copy of your saves.' };
        return step(i + 1);
      });
    }
    return step(0);
  }
  // Delete one save: never while its game runs (that tab would write it back, or lose track).
  async function deleteSave(source, key, locks){
    return whenNotRunning([source], async function(){
      await withDb(spPaths(source).db, function(db){ return db ? del(db, [key]) : null; }, true);
      return { ok: true };
    }, locks);
  }

  // ---- "Download save" from inside the running game -----------------------------------------
  // The running tab's in-memory FS is the truth (IndexedDB lags it until the next sync), so the
  // export reads the newest .omwsave under <root>/saves from the FS the engine writes. `fs` is
  // Emscripten's FS (or a test double with readdir/stat/isDir/readFile/analyzePath). Returns
  // { name, bytes, key, character, info } or null when there is no save yet; refuses a file
  // that does not parse as an OpenMW save ({ ok: false, why }).
  function newestInFs(fs, root){
    var sv = root + '/saves', best = null;
    try { if (!fs.analyzePath(sv).exists) return null; } catch (e) { return null; }
    fs.readdir(sv).forEach(function(d){
      if (d === '.' || d === '..') return;
      var dir = sv + '/' + d, st;
      try { st = fs.stat(dir); } catch (e) { return; }
      if (!fs.isDir(st.mode)) return;
      fs.readdir(dir).forEach(function(f){
        if (!/\.omwsave$/i.test(f)) return;
        var fst; try { fst = fs.stat(dir + '/' + f); } catch (e) { return; }
        var t = fst.mtime instanceof Date ? fst.mtime.getTime() : +fst.mtime || 0;
        if (!best || t > best.time) best = { key: dir + '/' + f, file: f, character: d, time: t };
      });
    });
    return best;
  }
  function exportFromFs(fs, root){
    var n = newestInFs(fs, root);
    if (!n) return null;
    var bytes = fs.readFile(n.key);
    var info = parseSave(bytes);
    if (!info.ok) return { ok: false, why: info.why, key: n.key };
    return { ok: true, name: safeSegment(n.file, 'save.omwsave'), bytes: bytes, key: n.key, character: n.character, info: info };
  }

  // ---- a store-only zip, for "download all" ------------------------------------------------
  var CRC = null;
  function crc32(b){
    if (!CRC) { CRC = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
    var x = 0xffffffff;
    for (var i = 0; i < b.length; i++) x = CRC[(x ^ b[i]) & 255] ^ (x >>> 8);
    return (x ^ 0xffffffff) >>> 0;
  }
  // files: [{ name, data: Uint8Array, time?: ms }] -> Uint8Array (no compression: saves are
  // already dense, and this needs no library). Names are UTF-8 (flag bit 11).
  function zipStore(files){
    var enc = new TextEncoder(), parts = [], central = [], off = 0;
    files.forEach(function(f){
      var name = enc.encode(f.name), d = new Date(f.time || Date.now());
      var dt = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
      var tm = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
      var crc = crc32(f.data), sz = f.data.length;
      var lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true); lh.setUint16(10, tm, true); lh.setUint16(12, dt, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, sz, true); lh.setUint32(22, sz, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      var ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, tm, true); ch.setUint16(14, dt, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, sz, true); ch.setUint32(24, sz, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
      parts.push(new Uint8Array(lh.buffer), name, f.data);
      central.push(new Uint8Array(ch.buffer), name);
      off += 30 + name.length + sz;
    });
    var csize = central.reduce(function(n, p){ return n + p.length; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, csize, true); end.setUint32(16, off, true);
    var all = parts.concat(central, [new Uint8Array(end.buffer)]);
    var out = new Uint8Array(all.reduce(function(n, p){ return n + p.length; }, 0)), o = 0;
    all.forEach(function(p){ out.set(p, o); o += p.length; });
    return out;
  }

  // ---- durable storage ----------------------------------------------------------------------
  // Finding 1341: FIREFOX SHOWS A QUESTION for this, at the address bar, and gives no page the mouse until it is
  // answered. So nothing asks it inside the game (`playing`): the front page does, before the game starts, and the
  // question is gone with that page. Chrome and Safari decide without a question and are asked as ever.
  function asksPlayer(){ return typeof navigator !== 'undefined' && /\bFirefox\//.test(navigator.userAgent || ''); }
  // On the way from the front page into the game: null (nothing to ask, go on now) or a promise that ends with the
  // answer, after `ms` at the latest. Asked at every start until it is answered for good, as the game did.
  function askBeforePlay(ms){
    if (!asksPlayer() || !navigator.storage || !navigator.storage.persist || !navigator.permissions) return null;
    return new Promise(function(done){
      setTimeout(done, ms);
      navigator.permissions.query({ name: 'persistent-storage' })
        .then(function(p){ return p.state === 'prompt' ? navigator.storage.persist() : null; }).then(done, done);
    });
  }
  // Asked on the first save or import (a browser may prompt), remembered so it is asked once.
  async function askPersist(storage, playing){
    var ls = storage || (typeof localStorage !== 'undefined' ? localStorage : null), r = { persisted: null, asked: false };
    if (typeof navigator === 'undefined' || !navigator.storage) return r;
    try { r.persisted = navigator.storage.persisted ? await navigator.storage.persisted() : null; } catch (e) {}
    if (r.persisted) return r;
    try { if (navigator.storage.persist && !(playing && asksPlayer())) { r.persisted = await navigator.storage.persist(); r.asked = true; } } catch (e) {}
    var warn = false;
    try { if (!r.persisted && ls && !ls.getItem('opentes3.sp.persistWarned')) { ls.setItem('opentes3.sp.persistWarned', '1'); warn = true; } } catch (e) {}
    r.warnOnce = warn;
    return r;
  }
  async function usage(){
    try { var e = await navigator.storage.estimate(); return { usage: e.usage || 0, quota: e.quota || 0 }; } catch (e) { return null; }
  }
  function fmtBytes(n){
    if (!(n >= 0)) return '?';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(0) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
    return (n / 1073741824).toFixed(1) + ' GB';
  }

  root.OmwSpSaves = {
    SOURCES: SOURCES, ONLINE: ONLINE, MIGRATED_KEY: MIGRATED_KEY,
    sourceOf: sourceOf, sourceLabel: sourceLabel, spPaths: spPaths, rewriteCfg: rewriteCfg,
    parseSave: parseSave, sourceOfSave: sourceOfSave, uniqueName: uniqueName, importTarget: importTarget, heroOf: heroOf, savesIn: savesIn,
    planMigration: planMigration, planSeed: planSeed, crc32: crc32, zipStore: zipStore, fmtBytes: fmtBytes,
    migrate: migrate, seed: seed, listSaves: listSaves, savedRooms: savedRooms, readSave: readSave, importSave: importSave,
    deleteSave: deleteSave, newestInFs: newestInFs, exportFromFs: exportFromFs, askPersist: askPersist, askBeforePlay: askBeforePlay, asksPlayer: asksPlayer, usage: usage,
    runningLock: runningLock, holdRunning: holdRunning, whenNotRunning: whenNotRunning, importDecision: importDecision,
  };
})(typeof window !== 'undefined' ? window : globalThis);
