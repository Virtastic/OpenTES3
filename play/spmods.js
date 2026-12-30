// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// SINGLE-PLAYER MODS (OT3-293): the player's own mods, kept in this browser and never sent
// anywhere. The rules about what a mod IS (plugin kinds, groundcover, masters, load order,
// conflicts, where the data folder is inside an archive) are the server's own, from the shared
// module server/src/modlib built to modlib.mjs; this file is storage, the zip reader, profiles,
// the boot cfg and the safe-mode bookkeeping around it.
//
// STORE (Origin Private File System, single player only; online never opens it):
//   omw-sp-mods/<slug>/meta.json    the InstalledMod record + its file list [{p, s}]
//   omw-sp-mods/<slug>/data/...     the mod's data folder, as the engine will see it
//   omw-sp-mods/profiles.json       { version: 2, active, profiles: [{ id, name, doc, operator }] }
//                                   doc = a modlib ModDoc (version 2): this profile's order and
//                                   switches, every mod tagged origin 'player'; operator =
//                                   { slug: on/off } for the server's mods
//                                   (version 1, before mod origins: untagged mods; read and
//                                   migrated by parseProfiles, see migrateProfiles)
//   (omw-sp-mods/.tmp-<slug>/ while a copy is in progress; removed on cancel or failure)
//
// Plain script, no DOM: window.OmwSpMods for index.html and mods.html; run in a VM by
// server/test/spmods.test.ts. Functions that need modlib take it as an argument.
(function(root){
  'use strict';
  var ROOT_DIR = 'omw-sp-mods';
  var VANILLA = 'vanilla';
  // The enabled set above which the manager warns: everything a mod adds that the engine keeps
  // resident (plugins are read whole into memory; archives and loose files stream) competes for
  // the tab's WebAssembly memory, which the browser caps.
  var LARGE_BYTES = 2 * 1073741824, LARGE_PLUGIN_BYTES = 256 * 1048576;

  // ---- zip: the central directory, store + deflate, no ZIP64 or encryption (as the server) ---
  function u16(b, o){ return b[o] | (b[o + 1] << 8); }
  function u32(b, o){ return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 16777216; }
  async function bytesOf(blob, start, end){ return new Uint8Array(await blob.slice(start, end).arrayBuffer()); }
  function latin1(b){ var s = ''; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; }
  // A path inside the archive that is safe to write under the mod's folder, or null.
  function safeRel(name){
    var p = String(name).replace(/\\/g, '/');
    if (/^\//.test(p) || /^[a-z]:/i.test(p)) return null;
    var parts = p.split('/').filter(function(s){ return s !== '' && s !== '.'; });
    if (parts.some(function(s){ return s === '..'; })) return null;
    return parts.join('/');
  }
  // -> { ok: true, entries: [{ path, isDir, size, csize, method, offset, crc, time }] } or { ok: false, why }
  async function zipEntries(blob){
    var size = blob.size;
    if (size < 22) return { ok: false, why: 'not a zip file' };
    var tailLen = Math.min(size, 65557), tail = await bytesOf(blob, size - tailLen, size), e = -1;
    for (var i = tail.length - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { e = i; break; }
    if (e < 0) return { ok: false, why: 'not a zip file (no central directory)' };
    if (e >= 20 && u32(tail, e - 20) === 0x07064b50) return { ok: false, why: 'ZIP64 archives are not supported (re-pack it as a normal zip, or add the folder)' };
    var count = u16(tail, e + 10), cdSize = u32(tail, e + 12), cdOff = u32(tail, e + 16);
    if (count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) return { ok: false, why: 'ZIP64 archives are not supported' };
    if (cdOff + cdSize > size) return { ok: false, why: 'the zip file is damaged or cut short' };
    var cd = await bytesOf(blob, cdOff, cdOff + cdSize), out = [], o = 0, dec = new TextDecoder();
    for (var n = 0; n < count; n++) {
      if (o + 46 > cd.length || u32(cd, o) !== 0x02014b50) return { ok: false, why: 'the zip file is damaged' };
      var flags = u16(cd, o + 8), method = u16(cd, o + 10), csize = u32(cd, o + 20), usize = u32(cd, o + 24);
      var nl = u16(cd, o + 28), xl = u16(cd, o + 30), cl = u16(cd, o + 32), off = u32(cd, o + 42);
      var raw = cd.subarray(o + 46, o + 46 + nl), name = flags & 0x800 ? dec.decode(raw) : latin1(raw);
      var at = o;
      o += 46 + nl + xl + cl;
      if (flags & 1) return { ok: false, why: 'encrypted zip files are not supported' };
      if (csize === 0xffffffff || usize === 0xffffffff || off === 0xffffffff) return { ok: false, why: 'ZIP64 archives are not supported' };
      var isDir = /\/$/.test(name);
      var rel = safeRel(name);
      if (rel === null) return { ok: false, why: 'the zip names a file outside its own folder (' + name + ')' };
      if (rel === '') continue;
      if (!isDir && method !== 0 && method !== 8) return { ok: false, why: rel + ' uses a compression this page cannot read (only stored and deflate)' };
      var tm = u16(cd, at + 12), dt = u16(cd, at + 14); // DOS time: local, to two seconds
      out.push({ path: rel, isDir: isDir, size: usize, csize: csize, method: method, offset: off, crc: u32(cd, at + 16),
                 time: dt ? new Date(1980 + (dt >> 9), ((dt >> 5) & 15) - 1, dt & 31, tm >> 11, (tm >> 5) & 63, (tm & 31) * 2).getTime() : 0 });
    }
    return { ok: true, entries: out };
  }
  // One entry's bytes as a stream (deflate through the browser's own DecompressionStream).
  async function zipStream(blob, ent){
    var lh = await bytesOf(blob, ent.offset, ent.offset + 30);
    if (u32(lh, 0) !== 0x04034b50) throw new Error('damaged zip entry ' + ent.path);
    var start = ent.offset + 30 + u16(lh, 26) + u16(lh, 28);
    var body = blob.slice(start, start + ent.csize).stream();
    return ent.method === 8 ? body.pipeThrough(new DecompressionStream('deflate-raw')) : body;
  }

  // ---- what to install ---------------------------------------------------------------------
  // A listing (zip entries or a picked folder) -> the data folder to install, via modlib's own
  // findDataFolders. More than one candidate (e.g. "00 Core" + "01 Options") -> all returned,
  // most likely first; the manager installs the first and says what else was there.
  function pickRoot(modlib, listing){
    var cands = modlib.findDataFolders(listing.map(function(e){ return { path: e.path, size: e.size || 0, isDir: !!e.isDir }; }), { deterministic: true });
    listing = listing.filter(function(e){ return !e.isDir; });
    if (!cands.length) return { ok: false, why: 'no game data found inside (no plugin, archive, or Meshes/Textures-style folder)' };
    var c = cands[0], prefix = c.path === '' ? '' : c.path + '/';
    var files = listing.filter(function(e){ return !e.isDir && (prefix === '' || e.path.indexOf(prefix) === 0); })
      .map(function(e){ return { src: e, rel: e.path.slice(prefix.length) }; })
      .filter(function(f){ return f.rel && !f.rel.split('/').some(function(s){ return /^(fomod|__macosx|\.)/i.test(s); }); });
    return { ok: true, root: c.path, candidates: cands, files: files,
             bytes: files.reduce(function(n, f){ return n + (f.src.size || 0); }, 0) };
  }
  // Top-level plugins and archives of the installed folder (the engine only sees those).
  // Plugins keep the order they were found in: the player orders them in the manager, and the
  // boot honours that order (resolveMods honourPluginOrder; masters still load first).
  function describe(modlib, slug, name, archiveName, files){
    var plugins = [], archives = [];
    files.forEach(function(f){
      if (f.p.indexOf('/') >= 0) return;
      var k = modlib.classifyFile(f.p);
      if (k === 'archive') archives.push(f.p);
      else if (k) plugins.push({ file: f.p, enabled: true });
    });
    archives.sort();
    return { slug: slug, origin: 'player', name: name, archive: archiveName || '', source: '', installedAt: new Date().toISOString(), enabled: true,
             plugins: plugins, archives: archives, files: files.length,
             bytes: files.reduce(function(n, f){ return n + f.s; }, 0) };
  }
  function uniqueSlug(modlib, name, taken){
    var base = modlib.slugify(name), s = base, i = 2;
    while (taken.indexOf(s) >= 0) s = (base.slice(0, 60) + '-' + i++);
    return s;
  }
  // Will `need` bytes fit? estimate = navigator.storage.estimate(). A margin is kept so a full
  // disk never leaves a half-copied mod (and the engine's own cache some room).
  function fits(need, estimate){
    if (!estimate || !estimate.quota) return { ok: true };
    var free = estimate.quota - (estimate.usage || 0), margin = Math.max(64 * 1048576, estimate.quota * 0.05);
    return need + margin <= free ? { ok: true, free: free } : { ok: false, free: free, need: need, margin: margin };
  }

  // ---- profiles ----------------------------------------------------------------------------
  var PROFILES_VERSION = 2;
  function emptyProfiles(){
    return { version: PROFILES_VERSION, active: 'custom', profiles: [
      { id: VANILLA, name: 'Vanilla', doc: { version: 2, entries: [], mods: [] }, operator: {} },
      { id: 'custom', name: 'My mods', doc: { version: 2, entries: [], mods: [] }, operator: {} },
    ] };
  }
  // THE STORED-LIST MIGRATION. Version 1 (before mod origins) stored the player's mods
  // untagged; the boot alone prefixed them 'my-' and the operator's 'op-'. Version 2 tags each
  // stored mod origin 'player' and keys operator switches by the bare slug. A version-1 file is
  // migrated on load (and written back by state()); nothing in it is dropped: a mod keeps its
  // place, switch and per-plugin choices. Slugs carrying a boot-time prefix (a hand-copied or
  // debug-dumped list) are put right by reconcile, which knows what is installed.
  function migrateProfiles(raw){
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.profiles)) return null;
    if (raw.version === PROFILES_VERSION) return raw;
    if (raw.version !== 1) return null;
    return Object.assign({}, raw, { version: PROFILES_VERSION, profiles: raw.profiles.map(function(x){
      if (!x || typeof x !== 'object') return x;
      var doc = x.doc && typeof x.doc === 'object' ? x.doc : { version: 2 };
      var op = {};
      Object.keys(x.operator && typeof x.operator === 'object' ? x.operator : {}).forEach(function(k){
        op[k.indexOf('op-') === 0 ? k.slice(3) : k] = x.operator[k];
      });
      return Object.assign({}, x, { operator: op, doc: Object.assign({}, doc, {
        mods: (Array.isArray(doc.mods) ? doc.mods : []).map(function(m){ return m && typeof m === 'object' ? Object.assign({}, m, { origin: 'player' }) : m; }) }) });
    }) });
  }
  function parseProfiles(modlib, raw){
    var p = migrateProfiles(raw) || emptyProfiles();
    var out = { version: PROFILES_VERSION, active: String(p.active || 'custom'), profiles: [] };
    p.profiles.forEach(function(x){
      if (!x || typeof x.id !== 'string') return;
      var doc = modlib.parseModDoc(x.doc || { version: 2 });
      doc.mods = doc.mods.map(function(m){ return Object.assign({}, m, { origin: 'player' }); });
      out.profiles.push({ id: x.id, name: String(x.name || x.id), doc: doc,
                          operator: x.operator && typeof x.operator === 'object' ? x.operator : {} });
    });
    if (!out.profiles.some(function(x){ return x.id === VANILLA; })) out.profiles.unshift(emptyProfiles().profiles[0]);
    if (!out.profiles.some(function(x){ return x.id === out.active; })) out.active = out.profiles[out.profiles.length - 1].id;
    return out;
  }
  function activeProfile(ps){ return ps.profiles.filter(function(x){ return x.id === ps.active; })[0] || ps.profiles[0]; }
  // A profile's doc against what is actually installed: gone mods drop out, new ones are added
  // at the end (on in the profile they were added to, off elsewhere and always off in Vanilla),
  // plugin lists follow the install while each plugin keeps its switch and groundcover choice.
  function reconcile(profile, installed, addedTo){
    var have = new Map(installed.map(function(m){ return [m.slug, m]; }));
    // A slug saved with the old boot-time prefix ('my-x') whose bare form is installed and not
    // listed on its own is that mod (see migrateProfiles).
    var named = new Set(profile.doc.mods.map(function(m){ return m.slug; }));
    var mods = profile.doc.mods.map(function(m){
      if (have.has(m.slug) || m.slug.indexOf('my-') !== 0) return m;
      var bare = m.slug.slice(3);
      return have.has(bare) && !named.has(bare) ? Object.assign({}, m, { slug: bare }) : m;
    }).filter(function(m){ return have.has(m.slug); }).map(function(m){
      var cur = have.get(m.slug), prev = new Map(m.plugins.map(function(p){ return [p.file.toLowerCase(), p]; }));
      return Object.assign({}, cur, { origin: 'player', name: cur.name, enabled: profile.id === VANILLA ? false : m.enabled,
        plugins: inPlayerOrder(cur.plugins, m.plugins).map(function(p){
          var o = prev.get(p.file.toLowerCase());
          var q = Object.assign({}, p, { enabled: o ? o.enabled : true });
          if (o && o.groundcover !== undefined) q.groundcover = o.groundcover; else delete q.groundcover;
          return q;
        }) });
    });
    var listed = new Set(mods.map(function(m){ return m.slug; }));
    installed.forEach(function(m){
      if (listed.has(m.slug)) return;
      mods.push(Object.assign({}, m, { origin: 'player', enabled: profile.id !== VANILLA && addedTo === profile.id }));
    });
    return Object.assign({}, profile, { doc: { version: 2, entries: profile.doc.entries || [], mods: mods } });
  }
  // The installed plugin list in the order the profile put them (new ones at the end).
  function inPlayerOrder(installed, listed){
    var rank = new Map(listed.map(function(p, i){ return [p.file.toLowerCase(), i]; }));
    var known = installed.filter(function(p){ return rank.has(p.file.toLowerCase()); })
      .sort(function(a, b){ return rank.get(a.file.toLowerCase()) - rank.get(b.file.toLowerCase()); });
    return known.concat(installed.filter(function(p){ return !rank.has(p.file.toLowerCase()); }));
  }
  function newProfileId(ps){ var i = 1; while (ps.profiles.some(function(x){ return x.id === 'p' + i; })) i++; return 'p' + i; }
  function duplicateProfile(ps, id, name){
    var src = ps.profiles.filter(function(x){ return x.id === id; })[0];
    if (!src) return ps;
    var copy = JSON.parse(JSON.stringify(src));
    copy.id = newProfileId(ps); copy.name = name || (src.name + ' (copy)');
    return Object.assign({}, ps, { profiles: ps.profiles.concat([copy]), active: copy.id });
  }
  function deleteProfile(ps, id){
    if (id === VANILLA) return ps;
    var rest = ps.profiles.filter(function(x){ return x.id !== id; });
    if (rest.filter(function(x){ return x.id !== VANILLA; }).length === 0) rest.push({ id: newProfileId({ profiles: rest }), name: 'My mods', doc: { version: 2, entries: [], mods: [] }, operator: {} });
    return Object.assign({}, ps, { profiles: rest, active: ps.active === id ? rest[rest.length - 1].id : ps.active });
  }
  function switchProfile(ps, id){
    return ps.profiles.some(function(x){ return x.id === id; }) ? Object.assign({}, ps, { active: id }) : ps;
  }
  // Move the mod at `from` to `to` (keyboard up/down and drag both end here).
  function moveMod(doc, from, to){
    var mods = doc.mods.slice();
    if (from < 0 || from >= mods.length) return doc;
    to = Math.max(0, Math.min(mods.length - 1, to));
    var m = mods.splice(from, 1)[0];
    mods.splice(to, 0, m);
    return Object.assign({}, doc, { mods: mods });
  }
  // Move plugin `from` to `to` inside the mod at index `mi` (the per-plugin Up/Down buttons).
  function movePlugin(doc, mi, from, to){
    var m = doc.mods[mi];
    if (!m || from < 0 || from >= m.plugins.length) return doc;
    to = Math.max(0, Math.min(m.plugins.length - 1, to));
    var plugins = m.plugins.slice(), p = plugins.splice(from, 1)[0];
    plugins.splice(to, 0, p);
    var mods = doc.mods.slice();
    mods[mi] = Object.assign({}, m, { plugins: plugins });
    return Object.assign({}, doc, { mods: mods });
  }

  // ---- the boot: which mods load, and the cfg lines ----------------------------------------
  // operatorMods: the server's mods as mounted (index.html mountServerMods perMod):
  //   [{ slug, name, root, plugins: [names], masters: { lower: [needs] }, groundcover: [names],
  //      archives: [names], singlePlayerDefault }]
  // playerMods: the active profile's doc.mods (InstalledMod, in order).
  // safe: Play without mods: no player mod, the operator's defaults.
  // Two docs merged by modlib (mergeDocs): every mod carries its origin, so the same slug from
  // the server and from the player are two mods, and each loads from defaultModDir
  // (mods/operator/<slug>, mods/player/<slug>), which `paths` maps to where it is mounted.
  function stackDoc(modlib, o){
    var opDoc = { version: 2, entries: [], mods: (o.operatorMods || []).map(function(m){
      // The server already decided which of its plugins are grass (its own groundcover flags,
      // true or false, else the name): that answer rides along explicitly.
      var gc = new Set((m.groundcover || []).map(function(g){ return g.toLowerCase(); }));
      return { slug: m.slug, name: m.name, archive: '', source: '', installedAt: '', enabled: m.singlePlayerDefault !== false,
        archives: m.archives || [], files: 0, bytes: 0,
        plugins: (m.plugins || []).map(function(f){
          return { file: f, enabled: true, masters: (m.masters && m.masters[f.toLowerCase()]) || [], groundcover: gc.has(f.toLowerCase()) };
        }) };
    }) };
    var playerDoc = { version: 2, entries: (o.baseContent || []).map(function(f){ return { file: f, enabled: true }; }),
                      mods: o.safe ? [] : (o.playerMods || []) };
    var r = modlib.mergeDocs(opDoc, playerDoc, { operatorEnabled: o.safe ? {} : (o.operator || {}) });
    var roots = new Map((o.operatorMods || []).map(function(m){ return [m.slug, m.root]; }));
    var paths = {};
    r.doc.mods.forEach(function(m){
      paths[modlib.defaultModDir(m)] = m.origin === 'operator' ? roots.get(m.slug) : o.playerRoot + '/' + m.slug;
    });
    return { doc: r.doc, paths: paths };
  }
  // The lines single player appends for its mods, through modlib (resolveMods + cfgLines).
  // `lines` = the cfg as the data path wrote it. Everything mod-shaped in it (content=,
  // groundcover=, fallback-archive=, the asset pack's and the operator mods' data= dirs) is
  // rebuilt from modlib; every other line is kept where it was.
  //   o.base = { dataDir, content: [...], archives: [...] }, o.pack = asset pack name or null
  function buildCfg(modlib, lines, o){
    var sd = stackDoc(modlib, o);
    var warn = o.warn || function(){};
    // Groundcover is modlib's own tri-state (an explicit false wins over a "grass" name), and
    // each mod's plugins load in the order the player gave them (masters still first).
    var stack = modlib.resolveMods(sd.doc, { honourPluginOrder: true }, warn);
    var paths = Object.assign({ __pack: '/mods' }, sd.paths);
    var dirs = (o.pack ? ['__pack'] : []).concat(stack.dataDirs);
    var cfg = modlib.cfgLines({ dataDirs: dirs, content: stack.content, groundcover: stack.groundcover, archives: stack.archives },
      { dataDir: o.base.dataDir, baseContent: o.base.content, baseArchives: o.base.archives.concat(o.pack ? [o.pack] : []),
        join: function(a, d){ return paths[d] || (a + '/' + d); } });
    var modDirs = new Set(Object.keys(paths).map(function(k){ return 'data=' + paths[k]; }));
    var kept = lines.filter(function(l){
      return !/^(content|groundcover|fallback-archive)=/.test(l) && !modDirs.has(l) && !/^data=\/mwmods\//.test(l);
    });
    var haveBase = kept.indexOf('data=' + o.base.dataDir) >= 0;
    return { lines: kept.concat(haveBase ? cfg.slice(1) : cfg), stack: stack };
  }
  // Top-level names + the server's switched-off expansions -> the base game's order (modlib),
  // or null when the folder is not a playable retail copy (the data path then keeps its own).
  function retailBase(modlib, names, disabled){
    var r = modlib.baseLoadOrder(names, (disabled || []).map(function(f){ return { file: f, enabled: false }; }));
    return r.ok ? { content: r.contentFiles, archives: r.archives } : null;
  }

  // OT3-1495: loose plugins in a picked Data Files folder whose masters are not there.
  // plugins: [{ file, masters: [names] }] (the folder's top-level plugins, headers read);
  // present: every top-level file name. A plugin is dropped when a master is absent, and so is
  // whatever needs a dropped plugin (repeated until nothing changes). -> [{ file, missing: [..] }]
  // in the order given. The official masters are judged like any other name: a folder without
  // Tribunal.esm cannot satisfy a plugin that needs it.
  function looseMasterGaps(plugins, present){
    var have = new Set((present || []).map(function(n){ return String(n).toLowerCase(); }));
    var out = new Map(), changed = true;
    while (changed) {
      changed = false;
      (plugins || []).forEach(function(p){
        var k = String(p.file).toLowerCase();
        if (out.has(k)) return;
        var miss = (p.masters || []).filter(function(m){ return !have.has(String(m).toLowerCase()); });
        if (!miss.length) return;
        out.set(k, { file: p.file, missing: miss });
        have.delete(k); changed = true;
      });
    }
    return (plugins || []).filter(function(p){ return out.has(String(p.file).toLowerCase()); })
      .map(function(p){ return out.get(String(p.file).toLowerCase()); });
  }
  // OT3-3574: a plugin of the folder after every master it declares. By name alone 'Better Heads
  // Bloodmoon.esm' came before the 'Better Heads.esm' it needs, and the engine stopped with a fatal
  // error (live, 2026-12-25). Nothing else moves; without the shared module the order stays as it was.
  function looseOrder(modlib, content, plugins){
    if (!modlib || !modlib.orderByMasters || !plugins || !plugins.length) return content;
    return modlib.orderByMasters(content, new Map(plugins.map(function(p){
      return [String(p.file).toLowerCase(), (p.masters || []).map(function(m){ return String(m).toLowerCase(); })]; })));
  }
  // The words the folder page shows for those gaps.
  function looseMasterMessage(gaps){
    return gaps.map(function(g){ return g.file + ' needs ' + g.missing.join(' and ') + ', which ' + (g.missing.length > 1 ? 'are' : 'is') + ' not in this folder'; }).join('; ') + '.';
  }

  // OT3-1496: the browser gives this site no private storage at all (navigator.storage.getDirectory
  // throws SecurityError: a Firefox private window, or site data blocked or cleared on exit).
  // Nothing can have been installed there; it is the browser's setting, not a fault.
  function storeBlocked(e){
    return !!e && (e.name === 'SecurityError' || /security error/i.test(String(e.message || e)));
  }
  var STORE_BLOCKED_TEXT = 'This browser window does not let the site keep files (a private window, or site data blocked or cleared when the browser closes), so it cannot keep mods. Use a normal window, or allow this site to store data.';

  // ---- safe mode and boot records ----------------------------------------------------------
  // What a boot loaded, as one comparable string, and the names behind it.
  function listHash(names){
    var s = names.map(function(n){ return String(n).toLowerCase(); }).join('\n'), h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + '.' + names.length;
  }
  function bootRecord(stack, modNames, profile, source){
    var content = stack.content.concat(stack.groundcover);
    return { hash: listHash(content.concat(stack.archives)), content: content, mods: modNames, profile: profile, source: source, at: Date.now() };
  }
  // pending: the last boot that had not reached its first frame (null once it did).
  // good: the last boot that did, for that source. -> whether the chooser offers safe mode,
  // naming the mods that changed since the last good boot.
  function safeModeDecision(pending, good){
    if (!pending || !pending.mods || !pending.mods.length) return { offer: false };
    if (good && good.hash === pending.hash) return { offer: false };
    var before = new Set(((good && good.mods) || []).map(function(n){ return n.toLowerCase(); }));
    var now = new Set(pending.mods.map(function(n){ return n.toLowerCase(); }));
    var added = pending.mods.filter(function(n){ return !before.has(n.toLowerCase()); });
    var removed = ((good && good.mods) || []).filter(function(n){ return !now.has(n.toLowerCase()); });
    return { offer: true, source: pending.source, added: added, removed: removed,
             changed: added.length || removed.length ? added.concat(removed) : pending.mods.slice(), error: pending.error || '' };
  }

  // ---- which profile made a save -----------------------------------------------------------
  // map: { [saveKey]: { profile, profileName, hash, content, at } }. A save gets an entry the
  // first time it is seen after a boot, with that boot's record; the file itself is untouched.
  function recordSaves(map, saveKeys, rec){
    var out = Object.assign({}, map), added = [];
    saveKeys.forEach(function(k){
      if (out[k]) return;
      out[k] = { profile: rec.profile, profileName: rec.profileName || rec.profile, hash: rec.hash, content: rec.content, at: rec.at };
      added.push(k);
    });
    Object.keys(out).forEach(function(k){ if (saveKeys.indexOf(k) < 0 && rec.prune) delete out[k]; });
    return { map: out, added: added };
  }
  // A save's recorded plugins against what the active profile would load now.
  // OT3-310: the same three cases the engine's load prompt names. Missing or reordered flags the
  // save; added plugins alone do not (OpenMW tolerates them), they are only listed alongside.
  function saveMismatch(entry, activeContent, profiles){
    if (!entry || !Array.isArray(entry.content)) return null;
    var lc = function(f){ return String(f).toLowerCase(); };
    var saved = entry.content, was = new Set(saved.map(lc)), now = new Set(activeContent.map(lc));
    var missing = saved.filter(function(f){ return !now.has(lc(f)); });
    var added = activeContent.filter(function(f){ return !was.has(lc(f)); });
    var reordered = null;
    if (!missing.length) {
      var common = activeContent.filter(function(f){ return was.has(lc(f)); });
      for (var i = 0; i < saved.length && i < common.length; i++)
        if (lc(saved[i]) !== lc(common[i])) { reordered = { at: i + 1, was: saved[i], now: common[i] }; break; }
    }
    if (!missing.length && !reordered) return null;
    var still = profiles && profiles.profiles.some(function(p){ return p.id === entry.profile; });
    return { missing: missing, added: added, reordered: reordered, profile: entry.profile, profileName: entry.profileName, canSwitch: !!still };
  }

  // "Mods differ: reordered, added, missing" -- the wording the engine prompt uses.
  function mismatchLabel(mm){
    if (!mm) return '';
    var k = [];
    if (mm.reordered) k.push('reordered');
    if (mm.added && mm.added.length) k.push('added');
    if (mm.missing && mm.missing.length) k.push('missing');
    return 'Mods differ: ' + k.join(', ');
  }

  // One sentence per kind, for the line under the badge.
  function mismatchDetail(mm, activeName){
    if (!mm) return '';
    var out = [];
    if (mm.missing && mm.missing.length) out.push('Missing from "' + activeName + '": ' + mm.missing.join(', ') + '.');
    if (mm.reordered) out.push('Reordered: position ' + mm.reordered.at + ' was ' + mm.reordered.was + ', now ' + mm.reordered.now + '.');
    if (mm.added && mm.added.length) out.push('Added since: ' + mm.added.join(', ') + '.');
    return 'Made with "' + (mm.profileName || 'another profile') + '". ' + out.join(' ');
  }

  // The size warning for an enabled set (state the threshold; browser memory is the limit).
  function sizeWarning(mods){
    var bytes = 0, plugins = 0;
    mods.forEach(function(m){ if (m.enabled) { bytes += m.bytes || 0; plugins += m.pluginBytes || 0; } });
    if (bytes > LARGE_BYTES || plugins > LARGE_PLUGIN_BYTES)
      return { bytes: bytes, pluginBytes: plugins, limit: LARGE_BYTES, pluginLimit: LARGE_PLUGIN_BYTES };
    return null;
  }

  // ---- OPFS ---------------------------------------------------------------------------------
  async function storeDir(create){
    var r = await navigator.storage.getDirectory();
    try { return await r.getDirectoryHandle(ROOT_DIR, { create: !!create }); }
    catch (e) { if (create) throw e; return null; }
  }
  async function readJson(dir, name){
    try { var f = await (await dir.getFileHandle(name)).getFile(); return JSON.parse(await f.text()); } catch (e) { return null; }
  }
  async function writeJson(dir, name, v){
    var w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(JSON.stringify(v)); await w.close();
  }
  async function listInstalled(){
    var d = await storeDir(false), out = [];
    if (!d) return out;
    for await (var ent of d.entries()) {
      if (ent[1].kind !== 'directory' || ent[0].indexOf('.tmp-') === 0) continue;
      var meta = await readJson(ent[1], 'meta.json');
      if (meta && meta.slug === ent[0]) out.push(meta);
    }
    return out.sort(function(a, b){ return String(a.installedAt).localeCompare(String(b.installedAt)); });
  }
  async function loadProfiles(modlib){
    var d = await storeDir(false);
    return parseProfiles(modlib, d ? await readJson(d, 'profiles.json') : null);
  }
  // A profile stores choices, not the install: the file list stays in meta.json.
  function lean(ps){ return JSON.parse(JSON.stringify(ps, function(k, v){ return k === 'fileList' ? undefined : v; })); }
  async function saveProfiles(ps){ await writeJson(await storeDir(true), 'profiles.json', lean(ps)); }
  // Installed mods + the active profile, reconciled (and written back when that changed it).
  async function state(modlib){
    var installed = await listInstalled(), ps = await loadProfiles(modlib);
    var next = Object.assign({}, ps, { profiles: ps.profiles.map(function(p){ return reconcile(p, installed, null); }) });
    if (JSON.stringify(lean(next)) !== JSON.stringify(lean(ps))) { try { await saveProfiles(next); } catch (e) {} }
    return { installed: installed, profiles: next, active: activeProfile(next) };
  }
  async function dirFor(base, rel, create){
    var parts = rel.split('/'), d = base;
    for (var i = 0; i < parts.length - 1; i++) d = await d.getDirectoryHandle(parts[i], { create: create });
    return { dir: d, name: parts[parts.length - 1] };
  }
  // Copy a picked folder or zip into the store. files: [{ rel, size, open: () => Promise<ReadableStream> }]
  // (rel already relative to the chosen data folder). onProgress({ done, total, bytes, totalBytes, file }).
  async function install(modlib, o){
    var installed = await listInstalled();
    var slug = uniqueSlug(modlib, o.name, installed.map(function(m){ return m.slug; }));
    var total = o.files.reduce(function(n, f){ return n + f.size; }, 0);
    var est = null;
    try { est = await navigator.storage.estimate(); } catch (e) {}
    var fit = fits(total, est);
    if (!fit.ok) return { ok: false, why: 'not enough space: this mod needs ' + fmt(total) + ' and the browser has ' + fmt(fit.free) + ' free for this site (' + fmt(fit.margin) + ' is kept in reserve)' };
    var store = await storeDir(true), tmp = '.tmp-' + slug;
    var dir = await store.getDirectoryHandle(tmp, { create: true }), data = await dir.getDirectoryHandle('data', { create: true });
    var bytes = 0, list = [];
    try {
      // Several files in flight: each OPFS createWritable() commits through its own swap file,
      // and one at a time cost ~40 ms per small file (Chromium, measured: 4000 files, 155 s).
      var next = 0, done = 0, POOL = 8;
      var worker = async function(){
        while (next < o.files.length) {
          if (o.signal && o.signal.aborted) throw new DOMException('cancelled', 'AbortError');
          var f = o.files[next++], at = await dirFor(data, f.rel, true);
          var w = await (await at.dir.getFileHandle(at.name, { create: true })).createWritable();
          await (await f.open()).pipeTo(w, { signal: o.signal });
          bytes += f.size; list.push({ p: f.rel, s: f.size }); done++;
          if (o.onProgress) o.onProgress({ done: done, total: o.files.length, bytes: bytes, totalBytes: total, file: f.rel });
        }
      };
      var pool = [];
      for (var k = 0; k < Math.min(POOL, o.files.length); k++) pool.push(worker());
      await Promise.all(pool);
      var order = new Map(o.files.map(function(f, i){ return [f.rel, i]; }));
      list.sort(function(a, b){ return order.get(a.p) - order.get(b.p); });
      var meta = describe(modlib, slug, o.name, o.archiveName, list);
      // Masters from each plugin's header (the first bytes only), through modlib.
      var mfs = opfsModFs(data);
      var pluginBytes = 0;
      for (var p of meta.plugins) {
        if (!/\.(esm|esp|omwaddon|omwgame)$/i.test(p.file)) continue;
        p.masters = await modlib.readPluginMasters(mfs, p.file);
        pluginBytes += (list.filter(function(x){ return x.p === p.file; })[0] || { s: 0 }).s;
      }
      meta.pluginBytes = pluginBytes;
      meta.fileList = list;
      await writeJson(dir, 'meta.json', meta);
      // Done: give it its real name (OPFS has no rename for directories everywhere, so the
      // finished copy is moved when move() exists, and otherwise stays under its final name
      // by being copied there in the first place on the next attempt).
      if (dir.move) await dir.move(store, slug);
      else { await copyDir(dir, await store.getDirectoryHandle(slug, { create: true })); await store.removeEntry(tmp, { recursive: true }); }
      var ps = await loadProfiles(modlib);
      var added = Object.assign({}, ps, { profiles: ps.profiles.map(function(x){ return reconcile(x, installed.concat([meta]), ps.active); }) });
      await saveProfiles(added);
      markChanged([o.name]);
      return { ok: true, mod: meta };
    } catch (e) {
      try { await store.removeEntry(tmp, { recursive: true }); } catch (_) {}
      if (e && e.name === 'AbortError') return { ok: false, cancelled: true, why: 'cancelled' };
      return { ok: false, why: String(e && e.message || e) };
    }
  }
  // Add a dropped .zip: read its directory, find the data folder (modlib), copy that folder.
  async function addZip(modlib, file, o){
    var z = await zipEntries(file);
    if (!z.ok) return z;
    var pick = pickRoot(modlib, z.entries);
    if (!pick.ok) return pick;
    var name = (o && o.name) || String(file.name || 'Mod').replace(/\.zip$/i, '');
    var r = await install(modlib, Object.assign({}, o, { name: name, archiveName: file.name || '',
      files: pick.files.map(function(f){ return { rel: f.rel, size: f.src.size, open: function(){ return zipStream(file, f.src); } }; }) }));
    if (r.ok && pick.candidates.length > 1) r.otherFolders = pick.candidates.slice(1).map(function(c){ return c.path; });
    return r;
  }
  // Add a picked folder. list: [{ path (relative to the picked folder), size, blob: () => Promise<Blob> }]
  // (a FileSystemFileHandle's getFile, or a webkitdirectory File).
  async function addFolder(modlib, list, name, o){
    var pick = pickRoot(modlib, list.map(function(e){ return { path: e.path, size: e.size, isDir: false, blob: e.blob }; }));
    if (!pick.ok) return pick;
    var r = await install(modlib, Object.assign({}, o, { name: name || 'Mod', archiveName: '',
      files: pick.files.map(function(f){ return { rel: f.rel, size: f.src.size, open: async function(){ return (await f.src.blob()).stream(); } }; }) }));
    if (r.ok && pick.candidates.length > 1) r.otherFolders = pick.candidates.slice(1).map(function(c){ return c.path; });
    return r;
  }
  async function copyDir(from, to){
    for await (var ent of from.entries()) {
      if (ent[1].kind === 'directory') await copyDir(ent[1], await to.getDirectoryHandle(ent[0], { create: true }));
      else { var w = await (await to.getFileHandle(ent[0], { create: true })).createWritable(); await (await ent[1].getFile()).stream().pipeTo(w); }
    }
  }
  function opfsModFs(base){
    return {
      list: async function(dir){
        var d = base;
        if (dir) for (var s of dir.split('/')) d = await d.getDirectoryHandle(s);
        var out = [];
        for await (var ent of d.entries()) out.push({ name: ent[0], isDir: ent[1].kind === 'directory', size: ent[1].kind === 'file' ? (await ent[1].getFile()).size : 0 });
        return out;
      },
      read: async function(path, start, len){
        var at = await dirFor(base, path, false), f = await (await at.dir.getFileHandle(at.name)).getFile();
        var s = start || 0;
        return new Uint8Array(await f.slice(s, len === undefined ? f.size : s + len).arrayBuffer());
      },
    };
  }
  async function removeMod(slug){
    var d = await storeDir(false);
    if (d) await d.removeEntry(slug, { recursive: true });
    markChanged([slug]);
  }
  async function removeAll(){
    var r = await navigator.storage.getDirectory();
    try { await r.removeEntry(ROOT_DIR, { recursive: true }); } catch (e) {}
    markChanged(['all mods removed']);
  }
  async function renameMod(slug, name){
    var d = await storeDir(false), m = d && await d.getDirectoryHandle(slug);
    var meta = await readJson(m, 'meta.json');
    meta.name = String(name).slice(0, 120) || meta.name;
    await writeJson(m, 'meta.json', meta);
  }
  // Boot: StreamFS-mount each enabled mod's files at <root>/<slug>/..., lazily (mountLocal on
  // the OPFS file handle: the worker calls getFile() on the first read). Directory handles are
  // walked once per directory; yields every 500 files so the page keeps painting.
  async function mountMods(mods, mount, mkdir, rootPath, log){
    var d = await storeDir(false), n = 0, t0 = Date.now();
    if (!d) return [];
    var ok = [];
    for (var m of mods) {
      try {
        var data = await (await d.getDirectoryHandle(m.slug)).getDirectoryHandle('data');
        var sizes = new Map((m.fileList || []).map(function(f){ return [f.p, f.s]; }));
        var base = rootPath + '/' + m.slug;
        mkdir(base);
        var walk = async function(h, rel){
          for await (var ent of h.entries()) {
            var r = rel ? rel + '/' + ent[0] : ent[0];
            if (ent[1].kind === 'directory') { mkdir(base + '/' + r); await walk(ent[1], r); continue; }
            var sz = sizes.has(r) ? sizes.get(r) : (await ent[1].getFile()).size;
            mount(base + '/' + r, ent[1], sz, m.installedAt);
            if (++n % 500 === 0) await new Promise(function(res){ setTimeout(res, 0); });
          }
        };
        await walk(data, '');
        ok.push(m.slug);
      } catch (e) { if (log) log('[sp-mods] ' + m.name + ' could not be mounted (' + (e && e.message || e) + '): left out', 'err'); }
    }
    if (log) log('[sp-mods] mounted ' + n + ' files from ' + ok.length + ' mod(s) in ' + (Date.now() - t0) + ' ms');
    return ok;
  }

  // ---- localStorage bookkeeping (every access in try/catch: a blocked store never blocks play)
  function lsGet(k){ try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function lsSet(k, v){ try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function markChanged(names){
    var c = lsGet('opentes3.sp.modsChanged') || { at: 0, names: [] };
    lsSet('opentes3.sp.modsChanged', { at: Date.now(), names: c.names.concat(names).slice(-20) });
  }
  function fmt(n){ return root.OmwSpSaves ? root.OmwSpSaves.fmtBytes(n) : Math.round(n / 1048576) + ' MB'; }

  root.OmwSpMods = {
    ROOT_DIR: ROOT_DIR, VANILLA: VANILLA, LARGE_BYTES: LARGE_BYTES, LARGE_PLUGIN_BYTES: LARGE_PLUGIN_BYTES,
    safeRel: safeRel, zipEntries: zipEntries, zipStream: zipStream, pickRoot: pickRoot, describe: describe,
    uniqueSlug: uniqueSlug, fits: fits, emptyProfiles: emptyProfiles, parseProfiles: parseProfiles,
    activeProfile: activeProfile, reconcile: reconcile, duplicateProfile: duplicateProfile, deleteProfile: deleteProfile,
    switchProfile: switchProfile, moveMod: moveMod, movePlugin: movePlugin, migrateProfiles: migrateProfiles,
    PROFILES_VERSION: PROFILES_VERSION, stackDoc: stackDoc, buildCfg: buildCfg, retailBase: retailBase,
    looseMasterGaps: looseMasterGaps, looseOrder: looseOrder, storeBlocked: storeBlocked, STORE_BLOCKED_TEXT: STORE_BLOCKED_TEXT, looseMasterMessage: looseMasterMessage,
    listHash: listHash, bootRecord: bootRecord, safeModeDecision: safeModeDecision, recordSaves: recordSaves,
    saveMismatch: saveMismatch, mismatchLabel: mismatchLabel, mismatchDetail: mismatchDetail, sizeWarning: sizeWarning,
    listInstalled: listInstalled, loadProfiles: loadProfiles, saveProfiles: saveProfiles, state: state,
    install: install, addZip: addZip, addFolder: addFolder, removeMod: removeMod, removeAll: removeAll, renameMod: renameMod, mountMods: mountMods,
    lsGet: lsGet, lsSet: lsSet, markChanged: markChanged, lean: lean,
  };
})(typeof window !== 'undefined' ? window : globalThis);
