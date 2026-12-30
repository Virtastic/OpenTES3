// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1124: a voice line asks the page before it opens its file (soundmanagerimp.cpp deferSay ->
// Module.__omwSoon -> StreamFS.soon) and waits for its bytes instead of freezing the game. The page side,
// run against a fake worker: "not yet" fetches once and urgently, "yes" follows the worker's answer, and
// everything the page cannot judge is "yes", so a line is never held back for nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { CHUNK, line } from './streamfsline';

const SFS = join(process.cwd(), '..', 'play', 'streamfs.js');
const HTML = join(process.cwd(), '..', 'play', 'index.html');
const skip = existsSync(SFS) && existsSync(HTML) ? false : 'play/ is not in this build context';
type Msg = Record<string, any>;

function page(search = '') {
  const sent: Msg[] = [];
  let ahead = 0;
  let worker: { onmessage: ((e: { data: Msg }) => void) | null } | null = null;
  class FakeWorker {
    onmessage: ((e: { data: Msg }) => void) | null = null;
    onerror: unknown = null;
    onmessageerror: unknown = null;
    constructor() { worker = this; }
    postMessage(m: Msg) { if (m.init) Atomics.add(new Int32Array(m.ctrl), 7, 1); else sent.push(m); }
  }
  const node = () => ({ node_ops: { getattr: () => ({}) }, stream_ops: {} });
  const location = { href: 'https://play.example/', origin: 'https://play.example', search };
  const window: Record<string, any> = { location };
  const ctx = vm.createContext({
    window, self: { crossOriginIsolated: true }, location, navigator: {},
    Worker: FakeWorker, Blob: class { constructor(public parts: unknown[]) {} },
    URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }),
    SharedArrayBuffer, Atomics, Int32Array, Uint8Array, Map, Set, Math, Date, JSON, Object, String, Number, RegExp, Error, Promise,
    performance: { now: () => performance.now() + ahead }, setTimeout, clearTimeout, console,
    FS: { createFile: node, ErrnoError: class {} },
  });
  vm.runInContext(readFileSync(SFS, 'utf8'), ctx);
  const SF = window.StreamFS;
  SF.init();
  // Loose files resolve without reading an archive directory (resolveVfs: a loose file first).
  const mount = (p: string, size: number) => SF.mount('/mwdata/' + p, 'mwdata/' + p, size);
  const reply = (d: Msg) => worker!.onmessage!({ data: d });
  return { SF, sent, mount, reply, later: (ms: number) => { ahead += ms; } };
}

const LINE = 'sound/vo/d/m/hlo_dm001.mp3';

const offs = (m: Msg) => m.soon.map((r: Msg) => r.start);
/** The worker's answer: each wanted chunk's bytes, then the end. */
function give(p: ReturnType<typeof page>, m: Msg) {
  for (const r of m.soon) p.reply({ soon: m.id, s: r.start, buf: new Uint8Array(r.end - r.start) }); // their real size: the memory is counted in bytes
  p.reply({ soon: m.id, end: true, ok: true });
}

test('soon: a line that is not here is fetched once, at once, and is in memory when the answer turns to yes', { skip }, () => {
  const p = page();
  p.mount('Sound/Vo/d/m/Hlo_DM001.mp3', 21_000);
  assert.equal(p.SF.soon(LINE), 0);
  assert.equal(p.SF.soon('Sound\\Vo\\d\\m\\Hlo_DM001.mp3'), 0, 'the engine asks every frame, in any spelling');
  assert.equal(p.sent.length, 1, 'one fetch for all those questions');
  const m = p.sent[0]!;
  assert.deepEqual([...offs(m)], [0]);
  assert.match(m.soon[0].url, /mwdata\/Sound\/Vo\/d\/m\/Hlo_DM001\.mp3$/);
  assert.equal(m.soon[0].end, 21_000);
  assert.equal(p.SF.stats().cached, 0);
  give(p, m);
  assert.equal(p.SF.soon(LINE), 1);
  assert.equal(p.SF.stats().cached, 1, 'in memory: the read that follows does not wait for the worker');
  assert.equal(p.SF.stats().soon, 1);
  assert.equal(p.sent.length, 1);
});

test('soon: a background prefetch that is still queued does not hold a line back', { skip }, () => {
  const p = page();
  p.mount('Music/Explore/mx_explore_1.mp3', 3 * CHUNK);
  p.mount('Sound/Vo/d/m/Hlo_DM001.mp3', 21_000);
  p.SF.prefetchPaths(['music/explore/mx_explore_1.mp3'], false);
  assert.equal(p.SF.soon(LINE), 0);
  assert.equal(p.sent.length, 2, 'the line is asked for at once, beside the running prefetch');
  assert.ok(p.sent[1]!.soon);
});

test('soon: a longer file is ready with its last chunk; a failed fetch is said for a while, then tried again', { skip }, () => {
  const p = page(), long = 'sound/vo/x/long.mp3';
  p.mount('Sound/Vo/x/long.mp3', 2 * CHUNK + 5);
  assert.equal(p.SF.soon(long), 0);
  const m = p.sent[0]!;
  assert.deepEqual([...offs(m)], [0, CHUNK, 2 * CHUNK]);
  for (const s of [0, CHUNK]) p.reply({ soon: m.id, s, buf: new Uint8Array(4) });
  assert.equal(p.SF.soon(long), 0, 'one chunk is still missing');
  p.reply({ soon: m.id, end: true, ok: false }); // the worker gave up on the third
  // A menu that asks for its music every frame does not send a request every frame.
  for (let i = 0; i < 100; i++) assert.equal(p.SF.soon(long), 2);
  assert.equal(p.sent.length, 1);
  p.later(5001);
  assert.equal(p.SF.soon(long), 0, 'asking later fetches again');
  assert.deepEqual([...offs(p.sent[1]!)], [2 * CHUNK], 'only what is missing');
  give(p, p.sent[1]!);
  assert.equal(p.SF.soon(long), 1);
});

test('soon: a line pushed out of memory is fetched again, never read as if it were there', { skip }, () => {
  const p = page();
  const max = p.SF.stats().lruMax;
  p.mount('Sound/Vo/d/m/Hlo_DM001.mp3', 21_000);
  p.mount('Music/big.mp3', max * CHUNK);
  p.SF.soon(LINE); give(p, p.sent[0]!);
  assert.equal(p.SF.soon(LINE), 1);
  p.SF.soon('music/big.mp3'); give(p, p.sent[1]!);
  assert.equal(p.SF.stats().cached, max, 'the memory limit holds');
  assert.equal(p.SF.soon(LINE), 0);
  assert.equal(p.sent.length, 3);
});

test('soon: what this page does not stream, or cannot keep, is ready at once', { skip }, () => {
  const p = page();
  assert.equal(p.SF.soon('sound/vo/none.mp3'), 1);
  assert.equal(p.sent.length, 0);
});

test('Module.__omwSoon: ?voicewait=0, ?sfxwait=0 for the effects (OT3-3685), and a page without StreamFS answer yes', { skip }, () => {
  const fn = /__omwSoon: (function\(path, effect\)\{[\s\S]*?\n   \}),/.exec(readFileSync(HTML, 'utf8'))?.[1];
  assert.ok(fn, '__omwSoon in play/index.html');
  const ask = (search: string, sf: unknown, effect = 0) => vm.runInNewContext(`(${fn})('a.mp3', ${effect})`, { location: { search }, window: { StreamFS: sf }, StreamFS: sf });
  assert.equal(ask('?mp=x', { soon: () => 0 }), 0);
  assert.equal(ask('?mp=x&voicewait=0', { soon: () => 0 }), 1);
  assert.equal(ask('?mp=x', undefined), 1);
  assert.deepEqual(['?mp=x', '?mp=x&voicewait=0', '?mp=x&sfxwait=0'].map((s) => ask(s, { soon: () => 0 }, 1)), [0, 0, 1], 'an effect sound');
  assert.equal(ask('?mp=x&sfxwait=0', { soon: () => 0 }), 0, 'voices are not switched by it');
});

/** The worker by itself, on a network and a browser store of the test's. */
function worker(fetch: unknown, caches: unknown) {
  const tpl = /function workerSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/.exec(readFileSync(SFS, 'utf8'))!;
  const said: Msg[] = [];
  const post = new Function('postMessage', 'fetch', 'caches', 'navigator', `let onmessage;\n${tpl[1]!.replace('400 * i * i', '1')}\nreturn onmessage;`)(
    (d: Msg) => said.push(d), fetch, caches, {}) as (e: { data: Msg }) => void;
  post({ data: { soon: [{ url: 'https://h/a.mp3', pkey: 'a', start: 0, end: 4, chunk: CHUNK }], id: 7 } });
  return (async () => { while (!said.some((d) => d.end)) await new Promise((r) => setTimeout(r, 5)); return said.filter((d) => d.soon === 7); })();
}

test('the worker: a browser that refuses its cache still gets the sound; a dead line is said, once', { skip }, async () => {
  const refuses = { open: async () => { throw new Error('SecurityError'); } };
  const bytes = async () => new Response(new Uint8Array([1, 2, 3, 4]), { status: 206 });
  const [chunk, end] = await worker(bytes, refuses);
  assert.deepEqual([...chunk!.buf], [1, 2, 3, 4]);
  assert.equal(end!.ok, true);
  const gone = await worker(async () => { throw new TypeError('Failed to fetch'); }, refuses);
  assert.deepEqual(gone, [{ soon: 7, end: true, ok: false }]);
});

test('the worker: a song on a slow line gives way to a read the game stands still for, and still comes', { skip }, async () => {
  const at = (i: number) => i * CHUNK, song = [at(0), at(1), at(2)];
  const alone = await line(1, []).read(at(50));
  const l = line(1, []);
  l.soon(song);
  await l.wait(5000);
  const r = await l.read(at(50));
  assert.ok(r.ok && r.ms < alone.ms + 3000, `${Math.round(r.ms)} ms, ${Math.round(alone.ms)} without the song`);
  await l.wait(90_000);
  assert.deepEqual(l.said.filter((d) => d.soon === 3 && d.buf).map((d) => d.s), song);
  assert.equal(l.said.find((d) => d.soon === 3 && d.end)?.ok, true);
});

test('the worker: a sound the prefetch is already fetching is not downloaded twice', { skip }, async () => {
  const l = line(8, []);
  l.prefetch([0], false);
  await l.wait(500);
  l.soon([0]);
  await l.wait(20_000);
  assert.equal(l.requests.length, 1);
  assert.equal(l.said.find((d) => d.soon === 3 && d.end)?.ok, true);
});

// Finding 1668: the memory was counted in pieces, so a voice of 17 KB took the room of 2 MB of the world.
test('1668: new voices do not push the world out of a small memory, and the limit still holds', { skip }, () => {
  const p = page('?lru=8');
  const files: [string, number][] = [['music/world.mp3', 6 * CHUNK], ['music/more.mp3', 5 * CHUNK]]; // the first stands for six pieces of an archive
  for (let i = 0; i < 12; i++) files.push([`sound/vo/d/m/hit_dm${100 + i}.mp3`, 17_000]);
  for (const [path, size] of files) p.mount(path, size);
  const hear = (path: string) => { assert.equal(p.SF.soon(path), 0); give(p, p.sent[p.sent.length - 1]!); assert.equal(p.SF.soon(path), 1); };
  hear('music/world.mp3');
  for (const [path] of files.slice(2)) hear(path);
  assert.equal(p.SF.soon('music/world.mp3'), 1, 'all six pieces are still in memory');
  assert.equal(p.SF.stats().cached, 7, 'six pieces and 0.2 MB of voices');
  hear('music/more.mp3');
  assert.ok(p.SF.stats().cached <= 8, `${p.SF.stats().cached} pieces held, 8 allowed`);
  assert.equal(p.SF.soon('music/world.mp3'), 0, 'the oldest pieces went');
});
