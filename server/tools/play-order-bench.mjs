// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2208: what the order of the files inside the archives is worth to a player, without the game: the real gateway route
// (src/net/mwdata-routes.ts) behind a line of a given speed, the real play/streamfs.js in a real Chromium, and the
// reads of a new character: what every start reads and the ship, Seyda Neen, a walk of seven cells to Balmora,
// Vivec at once. A read stops the page as it stops the game; 2 ms of engine work are added for each file.
//   node --import tsx tools/play-order-bench.mjs --data <Data Files> --pack <openmw-web-assets.bsa> --ordered <out of play-order.mjs build>
//     --mbit 50 --rtt 80 [--visits old,old,new,new] [--sfs streamfs.js] [--query bites=0] [--walk 10] [--chromium BIN]
// --visits: one browser profile, one visit after the other, each with the archives in the old or the new order.
// One JSON line a visit: seconds to the end of each part, MB sent, the waits of the walk.
// Not in it: TCP's slow start, HTTP/2, the engine and page downloads of the boot, films and sounds.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mwDataRoutes } from '../src/net/mwdata-routes.ts';
import { around, bootNames, grid, load } from './play-order.mjs';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const data = resolve(opt('data')), pack = resolve(opt('pack')), ordered = resolve(opt('ordered'));
const mbit = +opt('mbit', 50), rtt = +opt('rtt', 80), visits = opt('visits', 'old,new').split(','), walk = +opt('walk', 10);
const PLAY = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'play'), sfs = opt('sfs', join(PLAY, 'streamfs.js'));

const w = load(data, pack), route = [[-2, -8], [-2, -7], [-2, -6], [-3, -5], [-3, -4], [-3, -3], [-3, -2]];
const near = (x, y) => [...new Set(around(x, y, 1).flatMap((k) => w.world.files.get(k) || []))];
const plan = { boot: bootNames(w).n, seyda: [...grid(w.world, -2, -9)], steps: route.map(([x, y]) => ({ here: near(x, y), ahead: [...new Set(around(x, y, 2).flatMap((k) => w.world.files.get(k) || []))] })), vivec: [...grid(w.world, 3, -9)] };

// The page's own list, for the archives as they always were.
const html = readFileSync(join(PLAY, 'index.html'), 'utf8'), at = html.indexOf('if (window.__omwNewGame) [');
const list = [...html.slice(at, html.indexOf('].forEach(', at)).matchAll(/\['([^']+\.bsa)',\s*\[([\d,\s]*)\]\]/g)].map((m) => [m[1], m[2].split(',').map(Number)]);

function client({ plan, list, walk }) {
  const FS = window.FS = { createFile: () => ({ node_ops: { getattr: () => ({}) }, stream_ops: {} }), ErrnoError: class extends Error {} };
  const nodes = [], seen = new Set(), T = {}, dirs = [];
  const busy = (ms) => { const t = performance.now(); while (performance.now() - t < ms); };
  const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  let t0;
  const mark = (n) => { T[n] = Math.round((performance.now() - t0) / 100) / 10; };
  const raw = (n, at, len) => { const b = new Uint8Array(len); let d = 0; while (d < len) d += n.stream_ops.read(null, b, d, len - d, at + d); return b; };
  function open(n) { // as the engine opens an archive: the header, then the directory
    const h = new DataView(raw(n, 0, 12).buffer), size = h.getUint32(4, true), count = h.getUint32(8, true), b = raw(n, 12, size), v = new DataView(b.buffer), out = new Map(), td = new TextDecoder('latin1');
    for (let i = 0; i < count; i++) { const s = count * 12 + v.getUint32(count * 8 + 4 * i, true); out.set(td.decode(b.subarray(s, b.indexOf(0, s))).toLowerCase().replace(/\\/g, '/'), [12 + size + 8 * count + v.getUint32(8 * i + 4, true), v.getUint32(8 * i, true)]); }
    return out;
  }
  let sum = 0;
  const read = (p) => { if (seen.has(p)) return 0; seen.add(p); for (let i = dirs.length - 1; i >= 0; i--) { const f = dirs[i].get(p); if (f) { const t = performance.now(), b = f[1] ? raw(nodes[i], f[0], f[1]) : []; const ms = performance.now() - t; for (let k = 0; k < b.length; k += 997) sum = (sum * 31 + b[k]) | 0; busy(2); return ms; } } throw new Error('no file ' + p); };
  const models = (ps) => ps.filter((p) => !seen.has(p));
  return (async () => {
    const files = await (await fetch('mwdata-manifest.json')).json(), pieces = {};
    StreamFS.init(); t0 = performance.now();
    for (const n of ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa']) { // as play/index.html mounts them
      const f = files.find((e) => e.p === n), o = f.o; if (o) pieces['/mwdata/' + n] = o.b.n;
      nodes.push(StreamFS.mount('/mwdata/' + n, o ? 'mwdata/' + o.f : 'mwdata/' + n + '?v=' + f.s.toString(36) + '.' + (f.m || 0).toString(36), o ? o.s : f.s));
    }
    const o = await (await fetch('pack.json')).json(); if (o.b) pieces['/mods/openmw-web-assets.bsa'] = o.b.n;
    nodes.push(StreamFS.mount('/mods/openmw-web-assets.bsa', 'data/' + o.file, o.size));
    const dropped = StreamFS.dropOld ? await StreamFS.dropOld() : 0;
    await StreamFS.preload(list.map(([p, l]) => ({ path: p, offs: (pieces[p] || l).map((i) => i * StreamFS.chunk) })), null, 900000);
    mark('fetched');
    for (const n of nodes) dirs.push(open(n));
    plan.boot.forEach(read); mark('ship');
    await nap(0);
    StreamFS.prefetchPaths(models(plan.seyda), true, true); plan.seyda.forEach(read); mark('seyda');
    const waits = [];
    for (const s of plan.steps) { // the engine names the cells ahead, the player walks, then the next cells are read, four files a frame
      StreamFS.prefetchPaths(models(s.ahead), true, false);
      await nap(walk * 1000);
      const todo = models(s.here);
      while (todo.length) { let ms = 0; for (const p of todo.splice(0, 4)) ms += read(p); if (ms > 50) waits.push(Math.round(ms)); await nap(16); }
    }
    const v = performance.now();
    StreamFS.prefetchPaths(models(plan.vivec), true, true); plan.vivec.forEach(read);
    T.vivec = Math.round((performance.now() - v) / 100) / 10;
    const kept = await navigator.storage.estimate();
    await nap(1500); // what is still being written to the store
    return { ...T, walkWaits: waits.length, walkBlocked: waits.reduce((a, b) => a + b, 0) / 1000, walkWorst: Math.max(0, ...waits), dropped, storedMB: Math.round(kept.usage / 1e6), sum };
  })();
}

const tmp = mkdtempSync('/var/tmp/pobench-'), game = join(tmp, 'gamedata'), po = join(tmp, 'playorder');
mkdirSync(game); mkdirSync(po);
for (const f of ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa']) symlinkSync(join(data, f), join(game, f));
const on = JSON.parse(readFileSync(join(ordered, 'playorder.json'), 'utf8')), packed = JSON.parse(readFileSync(join(ordered, 'pack', 'openmw-web-assets.json'), 'utf8'));
for (const e of Object.values(on.files)) symlinkSync(join(ordered, e.file), join(po, e.file));
const packs = { [basename(pack)]: pack, [packed.file]: join(ordered, 'pack', packed.file) };
let order = 'old';
const setOrder = (o) => { order = o; if (o === 'new') { writeFileSync(join(po, 'p'), JSON.stringify(on)); renameSync(join(po, 'p'), join(po, 'playorder.json')); } else rmSync(join(po, 'playorder.json'), { force: true }); };
const files = mwDataRoutes({ gameDataDir: game, playOrderDir: po, mayServe: () => true });
const packRoute = mwDataRoutes({ gameDataDir: tmp, mayServe: () => true });
for (const [n, p] of Object.entries(packs)) symlinkSync(p, join(tmp, n));

// Behind the line: the gateway itself.
const inner = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'); void (u.pathname.startsWith('/data/') ? packRoute(q, r, new URL('/mwdata/' + u.pathname.slice(6), 'http://x')) : files(q, r, u)); });
await new Promise((r) => inner.listen(0, '127.0.0.1', r));
// The line: every answer starts one round trip later, all answers together get `mbit`, in equal shares.
const perMs = mbit * 1e6 / 8 / 1000, flows = new Set();
let last = performance.now(), sent = 0, done = () => {};
setInterval(() => {
  const t = performance.now(); let room = Math.min(t - last, 100) * perMs; last = t;
  for (let pass = 0; pass < 5 && room > 1; pass++) {
    const live = [...flows].filter((f) => f.queue.length); if (!live.length) break;
    const each = room / live.length; room = 0;
    for (const f of live) {
      f.credit += each;
      while (f.queue.length && f.credit >= 1) { const b = f.queue[0], n = Math.min(b.length, Math.floor(f.credit)); f.res.write(b.subarray(0, n)); f.credit -= n; f.held -= n; sent += n; if (n === b.length) f.queue.shift(); else f.queue[0] = b.subarray(n); }
      if (!f.queue.length) { room += f.credit; f.credit = 0; if (f.over) { f.res.end(); flows.delete(f); } }
      if (f.held < 1 << 20) f.from.resume();
    }
  }
}, 2);
const own = { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-resource-policy': 'cross-origin' };
const line = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'), say = (type, body) => { r.writeHead(200, { ...own, 'content-type': type, 'cache-control': 'no-store' }); r.end(body); };
  if (u.pathname === '/') return say('text/html', `<script src="streamfs.js"></script><script>(${client})(${JSON.stringify({ plan, list, walk })}).then((r)=>r,(e)=>({error:String(e&&e.stack||e)})).then((r)=>fetch('/result',{method:'POST',body:JSON.stringify(r)}))</script>`);
  if (u.pathname === '/streamfs.js') return say('text/javascript', readFileSync(sfs));
  if (u.pathname === '/pack.json') return say('application/json', JSON.stringify(order === 'new' ? packed : { file: basename(pack), size: w.bsas.at(-1).start + w.bsas.at(-1).files.reduce((t, f) => t + f.size, 0) }));
  if (u.pathname === '/result') { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { r.writeHead(204, own); r.end(); done(JSON.parse(b)); }); return undefined; }
  setTimeout(() => {
    if (r.destroyed) return;
    const up = http.get({ host: '127.0.0.1', port: inner.address().port, path: q.url, headers: { ...(q.headers.range ? { range: q.headers.range } : {}), ...(q.headers['if-range'] ? { 'if-range': q.headers['if-range'] } : {}) } }, (from) => {
      r.writeHead(from.statusCode, { ...own, ...from.headers });
      const f = { res: r, from, queue: [], held: 0, credit: 0, over: false }; flows.add(f);
      from.on('data', (b) => { f.queue.push(b); f.held += b.length; if (f.held > 4 << 20) from.pause(); });
      from.on('end', () => { f.over = true; if (!f.queue.length && flows.delete(f)) r.end(); });
      r.on('close', () => { flows.delete(f); from.destroy(); });
    });
    up.on('error', () => r.destroy());
  }, rtt);
  return undefined;
});
await new Promise((r) => line.listen(0, '127.0.0.1', r));

const snap = join(homedir(), 'snap/chromium/common'), profile = mkdtempSync(join(existsSync(snap) ? snap : tmp, 'pobench-'));
let failed = false;
for (const [i, v] of visits.entries()) {
  setOrder(v); sent = 0;
  const c = spawn(opt('chromium', '/snap/bin/chromium'), ['--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + profile, `http://127.0.0.1:${line.address().port}/?lru=384&${opt('query', '')}`], { stdio: 'ignore', detached: true });
  let timer;
  const r = await new Promise((ok) => { done = ok; timer = setTimeout(() => ok({ error: 'no answer in 20 minutes' }), 1200000); });
  clearTimeout(timer);
  failed ||= !!r.error;
  console.log(JSON.stringify({ mbit, rtt, visit: i + 1, order: v, query: opt('query', ''), ...r, sentMB: Math.round(sent / 1e5) / 10 }));
  try { process.kill(-c.pid, 'SIGTERM'); } catch { /* gone */ }
  await new Promise((r) => setTimeout(r, 2500));
  try { process.kill(-c.pid, 'SIGKILL'); } catch { /* gone */ }
}
for (const d of [tmp, profile]) try { rmSync(d, { recursive: true, force: true }); } catch { /* the browser is still closing */ }
process.exit(failed ? 1 : 0);
