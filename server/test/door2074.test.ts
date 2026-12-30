// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2074: a house entered before its files were here stood still for half a minute on 25 Mbit/s. It needs 3 MB in 90 places of the
// archives, and the page fetched the 50 pieces of 2 MB around them. Now the exact bytes come first and the pieces afterwards. The
// house here is made up, with the shape of the middle one of the retail interiors (counted over all 1,324 of them).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FX_EFFECTS } from '../src/config';
import { EXACT_OFF_FILE, fxPolicy } from '../src/gateway/directory';
import { bsa, game, skip as noPage, until } from './streamfsgame';
import { CHUNK, line, skip } from './streamfsline';
import { game as whole } from './streamfsreal';

// 46 models and 138 textures of 20 KB in 50 pieces, in the order the engine reads them: a model, then its textures.
const SIZE = 20 * 1024, files: [number, number[]][] = [];
for (let i = 0; i < 46; i++) files.push([(i % 25) * 3 * CHUNK + 40_000 + i * 30_000, [0, 1, 2].map((k) => (100 + ((i * 3 + k) % 25) * 5) * CHUNK + 90_000 + (i * 3 + k) * 11_000)]);
const pieceOf = (at: number) => Math.floor(at / CHUNK) * CHUNK;
const models = files.map((f) => f[0]), textures = [...new Set(files.flatMap((f) => f[1]))];
const pieces = [...new Set(models.concat(textures).map(pieceOf))];

/** The house entered `lead` ms after a door named it (-1: never named). Seconds stood still, the longest wait, and the line. */
async function enter(mbit: number, lead: number, refused?: number, street = 0) {
  const l = line(mbit, [], undefined, undefined, files.map(([m, t]) => [m + 4, '\0' + t.map((x) => `textures/t${x}.dds\0`).join('')]));
  await l.read(399 * CHUNK); // the line's speed is known
  l.post({ texDir: { srcs: [l.file], names: textures.map((t) => `textures/t${t}.dds`).join('|'), where: new Float64Array(textures.flatMap((t) => [0, t, SIZE])) } });
  if (refused) for (let i = 0; i < 5000; i++) l.faults.push(refused); // whatever does not begin with a piece
  const near = (urgent: number) => { l.post({ near: 50 + urgent, urgent, files: [l.file], meshes: models.map((m) => [0, m, SIZE]), others: [], chunk: CHUNK, cap: 24 << 20 }); };
  // The other doors of the street, 3 MB each.
  for (let h = 0; h < street; h++) l.post({ near: 100 + h, urgent: 0, files: [l.file], meshes: [], chunk: CHUNK, cap: 24 << 20,
    others: Array.from({ length: 30 }, (_, i) => h * 30 + i).map((i) => [0, (i % 398) * CHUNK + 1_000_000 + Math.floor(i / 398) * 150_000, 100_000]) });
  if (lead >= 0) { near(0); l.prefetch(pieces, false); }
  if (lead >= 0 || street) await l.wait(lead >= 0 ? lead : 3000);
  const t = l.now();
  near(1);
  l.post({ prefetch: 1, id: 9, urgent: 1, exact: 1, chunk: CHUNK, files: [{ ...l.file, offs: pieces }], meshes: [] });
  let worst = 0, missed = 0;
  for (const [m, tex] of files) for (const at of [m, ...tex]) for (let p = at; p < at + SIZE;) {
    const a = await l.ask(p);
    assert.ok(a.n >= 0, 'the right bytes');
    worst = Math.max(worst, a.ms);
    if (a.n) { p += a.n; continue; }
    missed++;
    const r = await l.read(pieceOf(p));
    assert.ok(r.ok, 'the piece came');
    worst = Math.max(worst, r.ms);
    p = at + SIZE;
  }
  return { s: (l.now() - t) / 1000, worst, missed, l, refusals: l.requests.filter((r) => r.start % CHUNK !== 0).length };
}

for (const [mbit, most] of [[5, 8], [25, 2.5], [100, 1.2]] as const) test(`2074: a house nobody named before, ${mbit} Mbit/s: its exact bytes, and the game goes on`, { skip, timeout: 60_000 }, async () => {
  const g = await enter(mbit, -1);
  assert.equal(g.missed, 0, 'no read went the old way');
  assert.ok(g.s < most, `${g.s.toFixed(1)} s`);
});

for (const [mbit, most] of [[5, 9], [25, 3]] as const) test(`2133: a house beside twelve that share nothing with it, ${mbit} Mbit/s: entered as fast as one that stands alone`, { skip, timeout: 100_000 }, async () => {
  const g = await enter(mbit, -1, undefined, 12);
  assert.equal(g.missed, 0, 'no read went the old way');
  assert.ok(g.s < most, `${g.s.toFixed(1)} s`);
  assert.ok(g.l.said.every((m) => !m.nearIn || m.held <= 24 << 20));
});

test('2074: named by the door 2.5 s before, 25 Mbit/s: nothing left to wait for; the pieces follow into the store, for tomorrow', { skip, timeout: 60_000 }, async () => {
  const g = await enter(25, 2500);
  assert.ok(g.s < 0.3, `${g.s.toFixed(1)} s`);
  await g.l.run(() => g.l.said.some((m) => m.prefetched === 9));
  assert.deepEqual(pieces.filter((s) => !g.l.flags[s / CHUNK]), [], 'every piece is on the device');
  g.l.post({ near: 70, urgent: 1, files: [g.l.file], meshes: [], others: [], chunk: CHUNK, cap: 24 << 20 });
  await g.l.run(() => g.l.said.some((m) => m.nearIn === 70));
  assert.equal(g.l.said.at(-1)!.held, 0, 'and the memory is free again');
});

for (const status of [404, 429, 503]) test(`2074: exact bytes refused with ${status}: every file comes with its piece, and not one request a file is wasted on asking`, { skip, timeout: 60_000 }, async () => {
  const g = await enter(25, -1, status);
  assert.equal(g.missed, files.length * 4, 'all of them the old way');
  assert.ok(g.refusals <= 40, `${g.refusals} requests refused`);
  assert.ok(g.l.said.some((m) => m.nearIn && !m.all), 'and nobody is told that the place is here');
});

test('2074: THE RULE: while exact bytes are under way or the game waits, nothing that is only fetched ahead is on the line', { skip, timeout: 60_000 }, async () => {
  const l = line(5, []);
  await l.read(399 * CHUNK);
  l.prefetch([200, 201, 202, 203].map((n) => n * CHUNK), false);
  await l.wait(700);
  const t = l.now(), ahead = l.requests.filter((r) => r.start >= 200 * CHUNK && r.start < 204 * CHUNK);
  assert.ok(ahead.length > 0 && ahead.every((r) => !r.cut), 'fetched ahead, under way');
  l.post({ near: 60, urgent: 1, files: [l.file], meshes: [], others: models.map((m) => [0, m, SIZE]), chunk: CHUNK, cap: 24 << 20 });
  await l.wait(100);
  assert.ok(ahead.every((r) => r.cut), 'they stop at once');
  await l.run(() => l.said.some((m) => m.nearIn === 60));
  const between = l.requests.filter((r) => r.at > t && r.at < l.now() && r.end - r.start > 262144);
  assert.equal(between.length, 0, 'and no piece begins before the exact bytes are in');
  await l.wait(20_000);
  assert.ok([200, 201, 202, 203].every((n) => l.flags[n]), 'then they go on');
  // A read of the game that no list knew: alone on the line.
  l.prefetch([210, 211, 212, 213].map((n) => n * CHUNK), false);
  await l.wait(700);
  const beside = l.requests.filter((q) => q.start >= 210 * CHUNK && q.start < 214 * CHUNK), r = await l.readAt(300 * CHUNK + 5000, 60_000);
  assert.ok(beside.length > 0 && beside.every((q) => q.cut), `a read of ${r.ms} ms beside the pieces of another place`);
  assert.ok(r.ms < 400, `${r.ms} ms`);
});

test('2137: a slow line: pieces of the place being entered wait for exact bytes under way instead of asking for the same piece over and over', { skip, timeout: 60_000 }, async () => {
  const l = line(2, []);
  await l.read(399 * CHUNK);
  l.post({ near: 65, files: [l.file], meshes: [], others: models.map((m) => [0, m, SIZE]), chunk: CHUNK, cap: 24 << 20 }); // behind a door
  await l.wait(100);
  l.prefetch([300 * CHUNK], true); // a file of its own: no exact bytes go before it
  await l.run(() => l.said.some((m) => m.prefetched === 1));
  assert.ok(l.flags[300], 'the piece came');
  const asked = l.requests.filter((r) => r.start >= 300 * CHUNK && r.start < 301 * CHUNK).length;
  assert.ok(asked <= 3, `asked ${asked} times for one piece`);
});

test('2074: a place on the device is not asked of the network again', { skip, timeout: 60_000 }, async () => {
  const l = line(25, pieces), n = l.requests.length;
  l.post({ near: 61, urgent: 1, files: [l.file], meshes: models.map((m) => [0, m, SIZE]), others: [], chunk: CHUNK, cap: 24 << 20 });
  await l.run(() => l.said.some((m) => m.nearIn === 61));
  assert.equal(l.requests.length, n);
  assert.equal((await l.ask(models[0]!)).n, 0, 'the page reads the piece from the device');
});

test('2074: no more is held than the page allows; what has no room is read the old way', { skip, timeout: 60_000 }, async () => {
  const l = line(25, []), others = Array.from({ length: 90 }, (_, i) => [0, i * CHUNK, 100_000]);
  const list = (near: number, o: number[][]) => l.post({ near, urgent: 1, files: [l.file], meshes: [], others: o, chunk: CHUNK, cap: 1_000_000 });
  list(62, others.slice(0, 9)); await l.run(() => l.said.some((m) => m.nearIn === 62));
  list(63, others.slice(20)); await l.run(() => l.said.some((m) => m.nearIn === 63));
  const ends = l.said.filter((m) => m.nearIn);
  assert.deepEqual(ends.map((m) => m.all), [true, false]);
  assert.ok(ends.every((m) => m.held <= 1_000_000));
  assert.equal((await l.ask(0)).n, 0, 'the older place made room');
  assert.equal((await l.ask(20 * CHUNK)).n, 100_000);
  // A place further on takes only what room there is.
  l.post({ near: 64, soft: 1, files: [l.file], meshes: [], others: [[0, 95 * CHUNK, 100_000]], chunk: CHUNK, cap: 1_000_000 });
  await l.run(() => l.said.some((m) => m.nearIn === 64));
  assert.equal((await l.ask(20 * CHUNK)).n, 100_000, 'nothing let go for it');
});

// s2221 on 65b8c54f5: a returning player's home with the distant cells of the high tier (24576) is 28 to 39 MB, and 24 were allowed: never all here,
// so they waited the whole 12 s for it (bootroom.lua HOME_WAIT_S), and what had found no room then came in pieces.
test('2074: the page allows 48 MB where the high tier draws 80 cells, 36 on the middle one (OT3-2405), 24 below; a home of 28 MB comes whole', { skip: noPage, timeout: 60_000 }, async () => {
  const a = archive(), caps: number[] = [];
  for (const lru of [192, 96, 48]) {
    const g = game(a.files, lru);
    await g.SF.preload([{ path: '/mwdata/Morrowind.bsa', offs: [0] }]);
    g.SF.prefetchPaths(['meshes/x/dock.nif'], undefined, true, 'arrival');
    caps.push(g.told.find((m) => m.near)!.cap);
  }
  assert.deepEqual(caps, [48 << 20, 36 << 20, 24 << 20]);
  // On top of nothing: what the worker holds is room the pieces do not have. 192 pieces are full, then 40 MB of exact bytes come.
  const full = game({ 'big.bin': new Uint8Array(200 * CHUNK) }, 192);
  let ctrl: Int32Array | null = null;
  for (const m of full.told) if (m.init) ctrl = new Int32Array(m.ctrl);
  await full.SF.preload([{ path: '/mwdata/big.bin' }]);
  full.SF.started();
  const room = full.SF.stats().cached;
  ctrl![16] = 40 << 20;
  full.SF.started(); // it makes room, as every piece that comes does
  assert.ok(room > 180 && room <= 192, `${room} pieces before`);
  assert.equal(full.SF.stats().cached, 172, '20 pieces less');
  const home = Array.from({ length: 280 }, (_, i) => [0, i * CHUNK + 700_000, 105_000]);
  for (const [cap, all] of [[caps[0]!, true], [caps[2]!, false]] as const) {
    const l = line(25, []);
    await l.read(399 * CHUNK); // the line's speed is known
    const t = l.now();
    l.post({ near: 65, urgent: 1, files: [l.file], meshes: [], others: home, chunk: CHUNK, cap });
    await l.run(() => l.said.some((m) => m.nearIn === 65));
    const end = l.said.find((m) => m.nearIn === 65)!;
    assert.equal(end.all, all, `${cap >> 20} MB`);
    assert.ok(end.held <= cap);
    if (all) assert.ok(l.now() - t < 14_000, `at about the speed of the line, which needs 9.4 s: ${l.now() - t} ms`);
  }
});

const nif = (tex: string) => { const b = new Uint8Array(4000); b.set(new TextEncoder().encode(tex), 2000); return b; };
const archive = () => { const texture = new Uint8Array(6000).fill(7); return { texture, files: { 'Morrowind.bsa': bsa({ 'textures/pad.dds': new Uint8Array(2 * CHUNK), 'meshes/x/dock.nif': nif('Tx_dock.tga'), 'textures/pad2.dds': new Uint8Array(2 * CHUNK), 'textures/tx_dock.dds': texture, 'textures/pad3.dds': new Uint8Array(CHUNK) }) } }; };

test('2074: the page: exact bytes for the models of a place and for the textures they name, in an archive; the piece itself after them', { skip: noPage, timeout: 20_000 }, async () => {
  const a = archive(), g = game(a.files);
  await g.SF.preload([{ path: '/mwdata/Morrowind.bsa', offs: [0] }]);
  g.fetched.length = 0;
  g.blocked.on = true; // the page stands still in the load
  g.SF.prefetchPaths(['meshes/x/dock.nif'], undefined, true);
  const inside = (f: string) => Number(f.split('@')[1]) % CHUNK !== 0;
  await until('the pieces follow', () => g.fetched.filter((f) => !inside(f)).length >= 2);
  assert.equal(g.fetched.findIndex((f) => !inside(f)), 2, `the model and its texture first: ${g.fetched.join(' ')}`);
  g.unblock();
});

// The page blocked in its reads, the real worker on a second thread, a server on a third: 8 Mbit/s a connection, a piece takes 2 s.
const house = () => {
  const f: Record<string, Uint8Array> = {}, order: string[] = [];
  for (let i = 0; i < 6; i++) {
    const texture = new Uint8Array(30_000).map((_, k) => (k * (i + 3)) % 251);
    f[`textures/pad${i}.dds`] = new Uint8Array(CHUNK);
    f[`meshes/m${i}.nif`] = nif(`Tx_${i}.tga`); f[`textures/tx_${i}.dds`] = texture;
    order.push(`meshes/m${i}.nif`, `textures/tx_${i}.dds`);
  }
  const all = bsa(f), dir = 12 + new DataView(all.buffer).getUint32(4, true) + Object.keys(f).length * 8, at = new Map<string, number>();
  let o = dir;
  for (const [n, b] of Object.entries(f)) { at.set(n, o); o += b.length; }
  return { all, order: order.map((n) => [at.get(n)!, f[n]!.length] as const), models: order.filter((n) => n.endsWith('.nif')) };
};
// Nothing but the first bytes of the pieces' own requests may be missing in the end: the engine must never be told that a file is not there.
for (const status of [404, 429]) test(`2074: the whole reader while the server refuses the exact bytes with ${status}: every byte right, no read fails`, { skip, timeout: 120_000 }, async () => {
  const h = house(), g = await whole('', undefined, h.all);
  try {
    g.read(0, 100);
    g.fault('status', 6, status); // the six models' exact bytes
    g.SF.prefetchPaths(h.models, undefined, true);
    for (const [at, n] of h.order) assert.equal(g.is(g.read(at, n).b, at, n), 0);
    assert.equal(g.SF.stats().readErrors, undefined);
    assert.ok(g.st[1]! <= 0, 'the refusals were given');
  } finally { await g.close(); }
});

for (const search of ['', '?exact=0']) test(`2074: the whole reader, blocked in the load${search ? `, with ${search}: as before` : ': every byte right, in a fraction of a piece\'s time'}`, { skip, timeout: 120_000 }, async () => {
  const h = house(), g = await whole(search, undefined, h.all);
  try {
    g.read(0, 100); // the archive's directory
    g.speed(8);
    g.SF.prefetchPaths(h.models, undefined, true);
    let ms = 0;
    for (const [at, n] of h.order) for (let o = 0; o < n; o += 4096) { const len = Math.min(4096, n - o), r = g.read(at + o, len); assert.equal(g.is(r.b, at + o, len), 0); ms += r.ms; }
    if (search) assert.equal(g.SF.stats().exact, undefined);
    else { assert.ok(g.SF.stats().exact >= 6, 'answered from the exact bytes'); assert.ok(ms < 1500, `${ms.toFixed(0)} ms`); }
  } finally { await g.close(); }
});

// OT3-2405, its second reading: bytes the start left behind inside a run the worker holds hid all of the run behind them.
test('2074: exact bytes that lie round some the start brought are read all the same, not their whole piece', { skip, timeout: 60_000 }, async () => {
  const h = house(), g = await whole('', undefined, h.all);
  try {
    g.read(0, 100); // the archive's directory
    await g.SF.preload([{ path: '/mwdata/m.bsa', spans: h.order.filter((f) => f[1] > 9000).map(([at]) => [at + 5000, at + 6000]) }], () => {}, 30_000);
    g.SF.started();
    g.speed(8);
    g.SF.prefetchPaths(h.models, undefined, true);
    let ms = 0;
    for (const [at, n] of h.order) for (let o = 0; o < n; o += 4096) { const len = Math.min(4096, n - o), r = g.read(at + o, len); assert.equal(g.is(r.b, at + o, len), 0); ms += r.ms; }
    assert.ok(ms < 1500 && g.SF.stats().exact >= 6, `${ms.toFixed(0)} ms, ${g.SF.stats().exact} exact`);
  } finally { await g.close(); }
});

// What gave way to a list came back at once, for its wait looked at the game's own reads only, and was cut again 20 ms later: 755 times.
test('2074: a sound and the rest of a bite wait for the list, they do not ask again and again', { skip, timeout: 60_000 }, async () => {
  const list = { near: 60, urgent: 0, meshes: [], others: Array.from({ length: 90 }, (_, i) => [0, i * CHUNK + 900_000, 100_000]), chunk: CHUNK, cap: 24 << 20 };
  for (const bite of [false, true]) {
    const l = line(5, []);
    await l.read(399 * CHUNK);
    if (bite) await l.readAt(300 * CHUNK + 900_000, 11_000);
    l.post({ ...list, files: [l.file] });
    if (!bite) { await l.wait(200); l.soon([300 * CHUNK]); }
    await l.run(() => l.said.some((m) => bite ? m.nearIn === 60 : m.soon !== undefined && m.end));
    if (bite) await l.wait(5000);
    const n = l.requests.filter((r) => r.start >= 300 * CHUNK && r.start < 301 * CHUNK).length;
    assert.ok(n <= 6, `${bite ? 'the rest of a bite' : 'a sound'}: ${n} requests`);
  }
});

test('2074: `exact` on the server\'s [fx] off list turns it off for everybody', { skip: noPage, timeout: 20_000 }, async () => {
  assert.ok((FX_EFFECTS as readonly string[]).includes('exact'), 'the server takes the name');
  const html = readFileSync(join(process.cwd(), '..', 'play', 'index.html'), 'utf8');
  assert.match(html, /OMW_FX_EFFECTS = \[[^\]]*'exact'/, 'and so does the page');
  const w: Record<string, unknown> = {};
  new Function('g', `${/function omwGpuSwitches\(search, g\)\{[\s\S]*?\n \}/.exec(html)![0]}\nomwGpuSwitches('?a=1&exact=0', g);`)(w);
  assert.equal(w.__omwExact, false);
  const g = game(archive().files);
  await g.SF.preload([{ path: '/mwdata/Morrowind.bsa', offs: [0] }]);
  g.window.__omwExact = false;
  g.fetched.length = 0;
  g.SF.prefetchPaths(['meshes/x/dock.nif'], undefined, true);
  await until('the pieces', () => g.fetched.length >= 2);
  assert.ok(g.fetched.every((f) => Number(f.split('@')[1]) % CHUNK === 0), g.fetched.join(' '));
});

test('2074: the file exact-off turns it off without a restart, and back on', () => {
  let there = false;
  const fx = fxPolicy(['ssao'], '/shared', (p) => { assert.ok(p.endsWith(EXACT_OFF_FILE)); return there; });
  assert.deepEqual(fx().off, ['ssao']);
  there = true;
  assert.deepEqual(fx().off, ['ssao', 'exact']);
  assert.deepEqual(fxPolicy(['exact'], '/shared', () => true)().off, ['exact'], 'once');
  there = false;
  assert.deepEqual(fx().off, ['ssao']);
});

// OT3-2405, s2495 at 10 Mbit/s: a flower's file, here since the ship, stood 1.5 s at the hatch, for a banner's file out of the same piece had
// just been read, and the rest of that piece was on its way.
for (const stopped of [false, true]) test(`OT3-2405: what is here already is read at once, also while the rest of its piece is on its way for another file${stopped ? '; a worker that stops there is waited for once, 4 s' : ''}`, { skip: noPage, timeout: 60_000 }, async () => {
  const PAD = 300_000, SMALL = 29_000, body = (n: number, x: number) => new Uint8Array(n).map((_, i) => (i * x) >> 3);
  const packed = bsa({ 'meshes/first.nif': body(3 * CHUNK + PAD, 1), 'meshes/f/banner.nif': body(4_000, 11), 'meshes/x/between.nif': body(2 * PAD, 3), 'meshes/o/flower.nif': body(SMALL, 7), 'meshes/x/after.nif': body(CHUNK, 5) });
  const source = readFileSync(process.env.SFSRC ?? join(process.cwd(), '..', 'play', 'streamfs.js'), 'utf8'), pick = 'let r = nearFind(m.pkey, m.pos);';
  assert.equal(source.split(pick).length, 2);
  const g = await whole('', stopped ? source.replace(pick, pick + ' if (m.have) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20000);') : source, packed);
  try {
    const dir = 12 + new DataView(packed.buffer).getUint32(4, true) + 5 * 8, banner = dir + 3 * CHUNK + PAD, flower = banner + 4_000 + 2 * PAD;
    assert.equal(Math.floor(banner / CHUNK), Math.floor((flower + SMALL) / CHUNK), 'one piece');
    const right = (at: number, len: number) => { const r = g.read(at, len); assert.equal(g.is(r.b, at, len), 0); return r.ms; };
    right(0, 4096); // the archive's directory, and the piece it lies in
    g.speed(8); // a piece: 2 s
    const was = Atomics.load(g.st, 6);
    g.SF.prefetchPaths(['meshes/o/flower.nif'], undefined, false, 'area');
    for (let i = 0; i < 300 && Atomics.load(g.st, 6) - was < SMALL; i++) await g.rest(5);
    await g.rest(20); // it is here, the piece round it is not
    if (stopped) {
      right(banner, 4_000);
      const all = Buffer.alloc(9 * CHUNK), asked: string[] = []; // the page's own request, which works: without one it tries for 5.6 s more
      all.set(packed);
      (globalThis as any).XMLHttpRequest = class {
        status = 206; responseText = ''; range = '';
        open() {} overrideMimeType() {}
        setRequestHeader(_: string, v: string) { this.range = v; }
        send() { const [from, to] = /(\d+)-(\d+)/.exec(this.range)!.slice(1).map(Number) as [number, number]; asked.push(this.range); this.responseText = all.toString('latin1', from, to + 1); }
      };
      try {
        const ms = right(flower, SMALL);
        assert.equal(asked.length, 1);
        return assert.ok(ms > 3500 && ms < 6500, `${ms.toFixed(0)} ms`);
      } finally { delete (globalThis as any).XMLHttpRequest; }
    }
    const before = right(banner, 4_000), sent = Atomics.load(g.st, 6), ms = right(flower, SMALL), more = Atomics.load(g.st, 6) - sent;
    if (process.env.SFSRC) console.log('TIMES', Math.round(before), Math.round(ms), more);
    assert.ok(more < PAD, `the game stood still while ${more} bytes more came (${Math.round(ms)} ms)`);
    right(flower - 5_000, SMALL + 10_000); // and what lies around it, once the piece is here
    right(3 * CHUNK, CHUNK);
  } finally { await g.close(); }
});
