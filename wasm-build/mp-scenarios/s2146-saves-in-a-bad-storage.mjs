// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2146 (OT3-2375): SINGLE PLAYER, AND A BROWSER THAT LETS THE SAVES DOWN. One player, the free demo, real F5 and F9.
// Findings 1081, 1087, 1088, 1089 and 1211, and OT3-2514, one VERDICT line each (_verdicts.mjs). What the build before each fix shows:
//   1089  The browser refuses the memory in the middle of a second quicksave, and the engine stops there. The first
//         quicksave is still stored, byte for byte, and loads. Before: 28 KB of 90 are stored in its place.
//   1081  The store does not open once at the next start; at the start after that one save cannot be read. Nothing is
//         deleted, and the player is told about the one. Before: every save is gone, or the unreadable one is.
//   1211  The first page is reloaded, the second is killed. The next start says "end=player", then "end=killed".
//   1087  The storage is full and a quicksave does not fit; two old saves are deleted and F5 pressed again: the deletes
//         and the new save are stored. Before: nothing of the session is, for ever.
//   1088  The storage is full with the game's own files: the next quicksave takes its room from them and is stored.
//         Before: it never is.
//   251401, 251402  (OT3-2514, the ticket) The relief the page makes of the textures is kept for the next visit: it is stored in the first one, and the second (the reload with the store that does
//         not open) takes it before the first picture. It is the first to make room for a save: with the storage full, a quicksave is stored, the kept relief is gone and the game's files are all still there.
//         Before: "kept from an earlier visit" is never said; made again every time. With ?gennormals=2, so that every graphics card makes it. NOT JUDGED when the demo made none in
//         RELIEF_MS. Before 1087 the kept relief is taken away (SEAM), or it would give the first save the room that 1087 needs to be missing.
// THE FAULTS are put in from outside the page's code (FAULTS below; the quota is Chrome's own, over CDP), and each one
// counts how often it struck: a fault that never struck is a FAIL ("nothing was tested").
// SEAMS (logged): four old saves of 5 MB are written into the store before the first start; deleting a save in the menu
// is its FS.unlink (what the engine's remove() ends in); the game files of 1088 are 100 MB written by a worker.
// NOT HERE: a save cut short by a browser that dies (1089's leftover half: spsavewhole.test.ts); Firefox and Safari.
// NEEDS an engine with OT3-2330 (1089) and the page of the same build. No retail data, no peer. About 9 minutes.
import assert from 'node:assert/strict';
import { verdicts } from './_verdicts.mjs';

export const bootTimeoutMs = 300_000;
export const timeoutMs = 18 * 60_000;
export const CLAIMS = {
  1081: 'a store that does not open at once, or one save that cannot be read, costs no save',
  1087: 'with the storage full, deleting old saves makes room for the next one',
  1088: 'a save takes its room from the game files kept for the next visit',
  1089: 'a save that stops half way leaves the one it was to replace',
  1211: 'the next start says whether the last page was closed or killed',
  251401: 'the relief of the last visit is there at the next one',
  251402: 'the kept relief gives its room to a save',
};
const STEP = 60_000;
export const SAVES = '/omwsp/demo/saves', OLD = [1, 2, 3, 4].map((n) => `${SAVES}/hero/old${n}.omwsave`);
export const UNREADABLE = OLD[0], DELETED = [OLD[1], OLD[2]];
// RELIEF_BYTES: more than the 64 MB (2^26) the page wants free before it leaves the game's files alone (streamfs.js, giveRoom); with 40 MB they had to give as well (26 December).
export const RELIEF_MS = 90_000, RELIEF = 'genmaps-v1', RELIEF_BYTES = 70_000_000;
export const REFUSE_AT = 30_000, OLD_BYTES = 5_000_000, PIECES = 50, PIECE = 2_097_152;
/** "Full" is this much under what is used: Chrome frees the last versions of a save late, and a room of 20 KB was filled by that. */
const OVER = 2_000_000, REMEMBERED = 32_000; // for 30 s Chrome's IndexedDB goes by the room it last asked for
const F5 = { key: 'F5', code: 'F5', keyCode: 116, text: '' };
const F9 = { key: 'F9', code: 'F9', keyCode: 120, text: '' };
const SPACE = { key: ' ', code: 'Space', keyCode: 32, text: ' ' };

// ---------------------------------------------------------------- the judges: what was seen, in; an error, out
const names = (l) => l.map((x) => x.key.split('/').pop()).sort().join(', ') || 'none';
/** A save of the list `was` that is missing or changed in `is`; '' when all are there. */
export const lostOf = (was, is) => was.filter((w) => !is.some((i) => i.key === w.key && i.sum === w.sum)).map((w) => w.key.split('/').pop()).join(', ');
export const JUDGE = {
  1089({ first, struck, after }) {
    assert.ok(first && first.size > 2 * REFUSE_AT, `the first quicksave is too small to be cut (${first?.size})`);
    assert.ok(struck > 0, 'nothing was tested: the browser never refused the memory');
    const now = after.find((x) => x.key === first.key);
    assert.ok(now, `the quicksave is gone after a save that stopped half way (left: ${names(after)})`);
    assert.equal(`${now.size} ${now.sum}`, `${first.size} ${first.sum}`, 'half a save took the place of the last good one (bytes, sum)');
  },
  1081({ was, struck, is, fault, told }) {
    assert.ok(was.length >= 5, `only ${was.length} saves before the start: nothing to lose`);
    assert.ok(struck > 0, `nothing was tested: the fault "${fault}" never struck`);
    assert.equal(lostOf(was, is), '', `"${fault}" cost saves (left: ${names(is)})`);
    if (fault === 'unread') assert.ok(told.some((t) => /could not be read/.test(t)), `the player was not told: ${JSON.stringify(told)}`);
  },
  1211({ lines, end }) {
    assert.ok(lines.length > 0, 'the start said nothing about the page before it');
    assert.ok(lines.some((l) => l.includes(` end=${end} `)), `the page before was ${end}, the start says: ${lines.join(' | ')}`);
  },
  1087({ refused, before, game, stored }) {
    assert.ok(refused, 'nothing was tested: the first save fitted into the full storage');
    for (const k of DELETED) assert.ok(!stored.some((x) => x.key === k), `${k.split('/').pop()}, deleted by the player, is still stored`);
    const quick = stored.find((x) => x.key === game.key);
    assert.ok(quick && quick.sum === game.sum, `the save made after the deletes is not stored (${quick ? 'the old one is' : 'none is'})`);
    assert.notEqual(game.sum, before.sum, 'nothing was tested: the game wrote the same save again');
  },
  1088({ before, game, stored, had, left }) {
    assert.ok(had >= PIECES * PIECE, `nothing was tested: ${had} bytes of game files were stored`);
    assert.notEqual(game.sum, before.sum, 'nothing was tested: the game wrote the same save again');
    const quick = stored.find((x) => x.key === game.key);
    assert.ok(quick && quick.sum === game.sum, `the save is not stored; the game files still hold ${left} of ${had} bytes`);
    assert.ok(left < had, 'nothing was tested: the save fitted without room from the game files');
  },
  251401({ packed, taken }) { assert.ok(taken > 0, `${packed} bytes were kept and the next start took none of them`); },
  251402({ before, game, stored, had, left, files, filesLeft }) {
    assert.ok(had >= RELIEF_BYTES, `nothing was tested: ${had} bytes of relief were stored`);
    assert.notEqual(game.sum, before.sum, 'nothing was tested: the game wrote the same save again');
    const quick = stored.find((x) => x.key === game.key);
    assert.ok(quick && quick.sum === game.sum, `the save is not stored; the kept relief still holds ${left} of ${had} bytes`);
    assert.equal(left, 0, 'the save was stored and the relief did not give way first');
    assert.ok(files > 0, 'nothing was tested: no game files were stored beside the relief');
    assert.equal(filesLeft, files, 'the game files gave way although the relief was there to go first');
  },
};

// ---------------------------------------------------------------- in the page
/** Runs before every page of the tab: writes down what the page says, and strikes once with the fault named in localStorage. */
export const FAULTS = `(() => {
  const S = window.__s2146 = { struck: 0, told: [], lines: [] }, K = 's2146.fault', fault = localStorage.getItem(K);
  localStorage.removeItem(K);
  const send = window.fetch;
  window.fetch = function (u, o) { try { if (/\\/clientlog/.test(String(u))) for (const l of JSON.parse(o.body).lines) if (/last run/.test(l)) S.lines.push(l); } catch (e) {} return send.apply(this, arguments); };
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.className === 'omw-note') S.told.push(n.textContent); }).observe(document, { childList: true, subtree: true });
  const failing = (what) => { const r = {}; queueMicrotask(() => { r.error = new DOMException(what, 'UnknownError'); if (r.onerror) r.onerror({ target: r, preventDefault() {} }); }); return r; };
  const engine = () => /openmw\\.js/.test(new Error().stack); // the engine's own store, not the page's look into it
  if (fault === 'open') {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name) { if (name === '/omwsp/demo' && !S.struck && engine()) { S.struck++; return failing('Internal error opening backing store for indexedDB.open.'); } return open.apply(this, arguments); };
  }
  if (fault === 'unread') {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (k) { if (k === ${JSON.stringify(UNREADABLE)} && engine()) { S.struck++; return failing('Failed to read large IndexedDB value'); } return get.apply(this, arguments); };
  }
})();`;
const SUM = `(b) => { let h = 2166136261; for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619) >>> 0; return h.toString(16); }`;
const STORED = `(async () => { const sum = ${SUM}, db = await new Promise((res, rej) => { const r = indexedDB.open('/omwsp/demo'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const get = (q) => new Promise((res, rej) => { q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  try { const s = db.transaction('FILE_DATA').objectStore('FILE_DATA'), out = [];
    for (const key of (await get(s.getAllKeys())).filter((k) => /\\.omwsave$/i.test(k))) { const v = await get(s.get(key)); out.push({ key, size: v.contents.length, sum: sum(v.contents) }); }
    return JSON.stringify(out); } finally { db.close(); } })()`;
/** The newest save the game holds, whoever's it is: a new game after a lost one saves under another character. */
const NEWEST = `(() => { const sum = ${SUM}, all = []; const walk = (d) => { for (const n of FS.readdir(d)) if (n[0] !== '.') { const p = d + '/' + n, s = FS.stat(p); if (FS.isDir(s.mode)) walk(p); else if (/\\.omwsave$/i.test(n)) all.push([+s.mtime, p]); } };
  walk('${SAVES}'); all.sort((a, b) => b[0] - a[0]); const key = all[0][1], b = FS.readFile(key); return JSON.stringify({ key, size: b.length, sum: sum(b) }); })()`;
const SEED = `(async () => { const db = await new Promise((res, rej) => { const r = indexedDB.open('/omwsp/demo', 21); r.onupgradeneeded = () => r.result.createObjectStore('FILE_DATA').createIndex('timestamp', 'timestamp', { unique: false }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const t = db.transaction('FILE_DATA', 'readwrite'), s = t.objectStore('FILE_DATA'), at = new Date(1.7e12);
  for (const k of ['${SAVES}', '${SAVES}/hero']) s.put({ timestamp: at, mode: 16877 }, k);
  for (const k of ${JSON.stringify(OLD)}) { const c = new Uint8Array(${OLD_BYTES}); for (let i = 0; i < c.length; i += 65536) crypto.getRandomValues(c.subarray(i, Math.min(c.length, i + 65536))); s.put({ timestamp: at, mode: 33206, contents: c }, k); }
  await new Promise((res, rej) => { t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error); }); db.close(); return 1; })()`;
/** The game's files as the page keeps them (streamfs.js: one file and one flag file), or how much of them is left. */
const KEPT = (write) => `(async () => { const w = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(`onmessage = async () => {
  const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('sfs-chunks-v1', { create: true });
  if (${write}) { const h = await (await d.getFileHandle('s2146.dat', { create: true })).createSyncAccessHandle(), b = new Uint8Array(${PIECE}).fill(7);
    for (let i = 0; i < ${PIECES}; i++) h.write(b, { at: i * b.length }); h.flush(); h.close();
    const m = await (await d.getFileHandle('s2146.map', { create: true })).createSyncAccessHandle(); m.write(new Uint8Array(${PIECES}).fill(1), { at: 0 }); m.flush(); m.close(); }
  let n = 0; for await (const [k, f] of d.entries()) if (k.endsWith('.dat')) try { n += (await f.getFile()).size; } catch (e) {}
  postMessage(n); };`)}]))); w.postMessage(1); const n = await new Promise((r, j) => { w.onmessage = (e) => r(e.data); w.onerror = (e) => j(new Error(e.message)); }); w.terminate(); return n; })()`;

/** Bytes of relief kept for the next visit (streamfs.js maps), after one more pack of `add` bytes when that is more than 0. */
const KEPT_RELIEF = (add) => `(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('${RELIEF}', { create: true });
  if (${add}) { const w = await (await d.getFileHandle('s2146-seed', { create: true })).createWritable(); await w.write(new Uint8Array(${add}).fill(7)); await w.close(); }
  let n = 0; for await (const [, f] of d.entries()) try { n += (await f.getFile()).size; } catch (e) {} return n; })()`;

export default async function run(ctx) {
  const v = verdicts(ctx, CLAIMS);
  const seam = (what) => ctx.log(`SEAM: ${what}`);
  await v.play(async () => {
    const c = await v.need('the first page', () => ctx.launchClient('saves', '', { rawPath: '/import-save.html', noAuto: true, noJoin: true, newDocScript: FAULTS }));
    const all = c.jsErrors, struck = [0, 0]; // what the engine says as it ends on the refused memory is no error of the page
    c.jsErrors = () => all().filter((_, i) => i < struck[0] || i >= struck[1]);
    const origin = await c.eval('location.origin'), demo = `${origin}/index.html?nomw&gennormals=2`;
    const stored = async () => JSON.parse(await c.evalAsync(STORED));
    const S = async (k) => JSON.parse(await c.eval(`JSON.stringify(window.__s2146.${k})`));
    const running = '!!(window.Module && Module.__omwRunning)';
    const drawn = () => c.waitFor('window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'first frame');
    const press = async (key, what) => {
      await c.eval("document.getElementById('canvas').focus(); 1");
      for (const by = Date.now() + STEP; Date.now() < by;) { if (await c.eval(running)) return; await c.key(key); await ctx.sleep(3_000); }
      throw new Error(`the game does not run (${what})`);
    };
    const quota = (n) => c.cdp('Storage.overrideQuotaForOrigin', { origin, ...(n ? { quotaSize: Math.round(n) } : {}) });
    const usage = () => c.evalAsync('navigator.storage.estimate().then((e) => e.usage)');
    const full = async () => { const used = await usage(); await quota(used - OVER); await ctx.sleep(REMEMBERED); ctx.log(`the storage is full: ${used} bytes used, ${used - OVER} allowed`); };
    const flush = async () => { await c.eval('window.__omwSyncfs(); 1'); await c.evalAsync('window.__omwSyncIdle ? window.__omwSyncIdle(20000) : new Promise((r) => setTimeout(r, 5000))'); };
    /** F5, and what the game holds then; again until that is another save than `before`. */
    const quicksave = async (before) => {
      for (const by = Date.now() + STEP; Date.now() < by;) {
        await c.key(F5);
        await ctx.sleep(4_000);
        const is = JSON.parse(await c.eval(NEWEST));
        if (is.sum !== before.sum) return is;
      }
      throw new Error('F5 wrote no new save');
    };
    /** The stored saves once `key` is stored as `sum`, or as they are after `ms`. */
    const until = async (is, ms) => {
      let l = await stored();
      for (const by = Date.now() + ms; Date.now() < by && !l.some((x) => x.key === is.key && x.sum === is.sum);) { await ctx.sleep(2_000); l = await stored(); }
      return l;
    };

    seam(`${OLD.length} old saves of ${OLD_BYTES / 1e6} MB are written into the store`);
    await c.evalAsync(SEED);
    await v.need('the demo runs', async () => {
      await c.eval(`window.__omwAllowLeave = true; location.href = ${JSON.stringify(demo)}; 1`);
      await drawn();
      await press(SPACE, 'New Game');
    });
    await ctx.sleep(8_000);

    // ---- 1089: a second quicksave that stops half way
    const first = await v.need('a first quicksave is stored', async () => {
      await c.key(F5);
      for (const by = Date.now() + STEP; Date.now() < by; await ctx.sleep(2_000)) { const q = (await stored()).find((x) => !OLD.includes(x.key)); if (q) return q; }
      throw new Error('no quicksave reached the store');
    });
    ctx.log(`the first quicksave: ${JSON.stringify(first)}`);
    struck[0] = all().length;
    await v.beat([1089], 'the save before the one cut short', async () => {
      await c.eval(`(() => { const M = FS.filesystems.MEMFS, e = M.expandFileStorage; M.expandFileStorage = function (node, n) {
        if (/omwsave/.test(node.name) && n > ${REFUSE_AT}) { window.__s2146.struck++; throw new RangeError('s2146: Array buffer allocation failed'); } return e.apply(this, arguments); }; return 1; })()`);
      await c.key(F5);
      await c.waitFor('window.__s2146.struck > 0', 30_000, 'the memory was refused').catch(() => {});
      await ctx.sleep(2_000);
      await flush(); // the page's own 15 s timer does this in the engine's place
      JUDGE[1089]({ first, struck: await S('struck'), after: await stored() });
    }, { ms: 90_000 });
    struck[1] = all().length;

    // ---- 2514: relief is kept, and there at the next start
    const relief = async (add = 0) => Number(await c.evalAsync(KEPT_RELIEF(add)));
    let packed = 0;
    for (const by = Date.now() + RELIEF_MS; Date.now() < by && !packed; await ctx.sleep(3_000)) packed = await relief();
    const kept = () => c.logMatches(/Generated maps: [1-9]\d* kept from an earlier visit/);
    if (packed) assert.equal(kept().length, 0, 'the first visit found relief of an earlier one: the browser is not a new one');
    ctx.log(`relief kept for the next visit: ${packed} bytes`);

    // ---- 1081 and 1211: two starts with a store that fails
    const start = async (fault, end, go, drew = async () => {}) => {
      const was = await stored();
      await c.eval(`localStorage.setItem('s2146.fault', '${fault}'); 1`);
      await v.need(`the start with "${fault}"`, async () => { await go(); await c.waitFor('!!window.__s2146 && !window.__s2146gone', STEP, 'the next page'); await drawn(); });
      await drew();
      await v.beat([1081], fault === 'open' ? 'the store did not open once' : 'one save could not be read', async () => {
        await ctx.sleep(3_000); // the note comes a second after the first frame
        await flush();
        JUDGE[1081]({ was, struck: await S('struck'), is: await stored(), fault, told: await S('told') });
      }, { ms: 60_000 });
      await v.beat([1211], `after a page that was ${end === 'killed' ? 'killed' : 'reloaded'}`, async () => {
        for (const by = Date.now() + 30_000; Date.now() < by && !(await S('lines')).length;) await ctx.sleep(1_000); // it looks again after 20 s
        JUDGE[1211]({ lines: await S('lines'), end });
      });
      if ((await stored()).some((x) => x.key === first.key)) {
        if (await v.beat([1089], 'F9 loads the quicksave', () => press(F9, 'F9'))) return;
      } else ctx.log('the quicksave is gone: a new game instead');
      await v.need('a new game', () => press(SPACE, 'New Game'));
    };
    await start('open', 'player', () => c.reload(), async () => {
      if (!packed) return v.skip(251401, `nothing was kept in ${RELIEF_MS / 1000} s: the demo mounts no data files, and without them the page's store of relief stays shut (streamfs.js, maps.open); this needs a page with the real files`);
      await v.beat([251401], 'the second visit has the relief of the first at its first picture', async () => JUDGE[251401]({ packed, taken: kept().length }));
    });
    await start('unread', 'killed', async () => {
      await c.eval('window.__s2146gone = 1');
      c.cdp('Page.crash').catch(() => {}); // never answered
      await ctx.sleep(3_000);
      await c.cdp('Page.navigate', { url: demo });
    });
    await ctx.sleep(5_000);

    // ---- 1087: the storage is full, the player deletes old saves
    const one = await v.need('a quicksave to replace', async () => {
      const q = await quicksave({ sum: '' });
      await flush();
      assert.ok((await until(q, 20_000)).some((x) => x.key === q.key && x.sum === q.sum), `${q.key} is not stored, with room for it`);
      return q;
    });
    seam('the kept relief is taken away');
    await c.evalAsync('Promise.resolve(window.StreamFS && StreamFS.maps ? StreamFS.maps.drop() : 0)');
    await v.beat([1087], 'two old saves deleted in a full storage', async () => {
      await full();
      const lost = await quicksave(one);
      await flush();
      const refused = !(await until(lost, 6_000)).some((x) => x.key === lost.key && x.sum === lost.sum);
      seam('two old saves are deleted by FS.unlink, as the menu does it');
      await c.eval(`for (const k of ${JSON.stringify(DELETED)}) FS.unlink(k); 1`);
      const game = await quicksave(lost);
      await flush();
      JUDGE[1087]({ refused, before: lost, game, stored: await until(game, 20_000) });
    }, { ms: 200_000 });

    // ---- 1088: the storage is full of the game's own files
    await v.beat([1088], 'a quicksave beside 100 MB of game files', async () => {
      await quota(0);
      await flush();
      const before = JSON.parse(await c.eval(NEWEST));
      await until(before, 20_000);
      seam(`${PIECES} pieces of the game's files are stored`);
      const had = Number(await c.evalAsync(KEPT(true)));
      await full();
      const game = await quicksave(before);
      await flush();
      const l = await until(game, 40_000);
      JUDGE[1088]({ before, game, stored: l, had, left: Number(await c.evalAsync(KEPT(false))) });
    }, { ms: 200_000 });

    // ---- 2514: and so does the kept relief, before them
    await v.beat([251402], `a quicksave beside ${RELIEF_BYTES / 1e6} MB of kept relief`, async () => {
      await quota(0);
      await flush();
      const before = JSON.parse(await c.eval(NEWEST));
      await until(before, 20_000);
      seam(`${RELIEF_BYTES / 1e6} MB of relief are stored`);
      const had = await relief(RELIEF_BYTES), files = Number(await c.evalAsync(KEPT(true))); // 1088 took its room from the game's files: they are stored anew
      await full();
      const game = await quicksave(before);
      await flush();
      const l = await until(game, 40_000);
      JUDGE[251402]({ before, game, stored: l, had, left: await relief(), files, filesLeft: Number(await c.evalAsync(KEPT(false))) });
    }, { ms: 200_000 });
    await quota(0);
  });
}
