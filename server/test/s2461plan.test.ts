// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2461 (OT3-3697) without a browser: what it makes of a stretch, that what did not happen is NOT JUDGED and never quick, that a
// guess stands beside every action, what it hears in the page, and that the game has the things it uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { DIR, MW, ROOT, journeyRow, journeyText, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { srcMatch } from './srcassert';

type Counts = { gl: { n: number; ms: number } | null; pipes: { started: number; deferred: number } | null; gc: number | null };
type Fig = { longest: number; n: number; sum: number; gl: unknown; pipes: unknown; files: { n: number; most: number; unnamed: number }; stops: string[]; gc: number | null; gcLong: number | null; parts: string[]; named: number | null; rest?: number };
interface Scen {
  ACTIONS: string[]; GUESS: Record<string, { why: string }>; LISTEN: string; COUNTS: string; diagnostic: boolean; managedPeer: boolean;
  guessOf(n: string, round: string, r: string): string; against(g: string, f: unknown): string; row(n: string, round: string, r: string, f: unknown): string;
  LINE: { kbps: number }; lineOf(v?: string): { latencyMs: number; kbps: number } | null; savedIn(lines: string[]): string;
  table(done: Record<string, unknown>, r: string): string[]; figures(seen: { a: unknown }, before: Counts, after: Counts, heard: { long: unknown[]; stops: string[] }): Fig;
}
const file = scenarioFile('s2461'), gone = skipWithout(file), load = async () => await scenarioExports(file!) as unknown as Scen;
const none: Counts = { gl: null, pipes: null, gc: null };

/** 16 ms frames from 1000 ms on, `long` in place of some, as the recorder in the page keeps them. */
async function stretch(long: Record<number, number>, miss: unknown[][] = []): Promise<{ a: unknown }> {
  const { analyse } = await import(pathToFileURL(join(DIR, '_hitch.mjs')).href) as { analyse: (s: unknown) => unknown };
  const f: number[] = [];
  let t = 1000;
  for (let i = 0; i < 200; i++) { t += long[i] ?? 16; f.push(t, 0); }
  return { a: analyse({ f, ev: [], miss }) };
}

test('s2461: the longest frame, the sum over 100 ms, and what the page says it was', { skip: gone }, async () => {
  const m = await load(), miss = [[1160, 180, 'http://h/Morrowind.bsa', 0, 1, 0, 5], [1170, 40, 'http://h/Morrowind.bsa', 9, 1, 1, 9]];
  const x = m.figures(await stretch({ 10: 300, 50: 120, 90: 99 }, miss), { ...none, gl: { n: 3, ms: 50 }, gc: 10 }, { ...none, gl: { n: 5, ms: 290.4 }, gc: 31 },
    { long: [{ t: 120, ms: { gui: 90, gc: 0 } }, { t: 300, ms: { gui: 240, rend: 41, lua: 3, gc: 2 } }], stops: [' stops=1/310:play,310,1,0,net,icons/a.dds', ''] });
  assert.deepEqual([x.longest, x.n, x.sum], [300, 2, 420], 'a frame of 99 ms is not over 100');
  assert.deepEqual(x.gl, { n: 2, ms: 240 });
  assert.equal(x.pipes, null);
  assert.deepEqual([x.files.n, x.files.most, x.files.unnamed], [2, 180, 1]);
  assert.deepEqual([x.gc, x.gcLong, x.parts, x.named], [21, 2, ['gui 240', 'rend 41'], 300]);
  const line = m.row('trade', 'first', 'webgl2', { ...x, rest: 17 });
  for (const part of [/longest 300 ms, over 100 ms: 2 frames, 420 ms \(rest 17 ms\)/, /2 stops 240 ms/, /icons\/a\.dds/, /Lua gc 21 ms, 2 in the longest/, /gui 240, rend 41 of 300/, /guess slow: held/]) assert.match(line, part);
  const calm = m.figures(await stretch({}), none, { ...none, pipes: { started: 1, deferred: 0 } }, { long: [], stops: [] });
  assert.deepEqual([calm.longest, calm.n, calm.sum, calm.pipes, calm.gc, calm.named], [16, 0, 0, null, null, null], 'a count that was not there before is no count');
  assert.match(m.row('trade', 'first', 'webgl2', { ...calm, rest: 16 }), /shaders - .*Lua gc - ms.*guess slow: wrong/);
});

test('s2461: every action has a guess for both rounds and renderers, and what did not happen is NOT JUDGED', { skip: gone }, async () => {
  const m = await load();
  assert.deepEqual(m.ACTIONS, ['map', 'inventory', 'journal', 'book', 'talk', 'trade', 'spell', 'fight', 'friend', 'save']);
  for (const n of m.ACTIONS) {
    assert.ok(m.GUESS[n]!.why.length > 30, n);
    for (const r of ['webgl2', 'webgpu']) for (const round of ['first', 'again']) assert.match(m.guessOf(n, round, r), /^(slow|quick)$/, `${n} ${round} ${r}`);
  }
  assert.deepEqual([m.guessOf('spell', 'first', 'webgl2'), m.guessOf('spell', 'first', 'webgpu')], ['slow', 'quick']);
  assert.deepEqual([m.against('quick', { missing: 'x' }), m.against('quick', { longest: 100 }), m.against('quick', { longest: 101, rest: 100 })], ['-', 'held', 'wrong']);
  assert.deepEqual([m.against('slow', { longest: 300, rest: 300 }), m.against('slow', { longest: 90, rest: 95 })], ['-', 'wrong'], 'no slower than the rest before it: it says nothing');
  const rows = m.table({ 'map first': { missing: 'the window never opened' } }, 'webgpu');
  assert.equal(rows.length, m.ACTIONS.length * 3 + 1);
  assert.equal(rows.filter((r) => r.includes('NOT JUDGED: ')).length, 20);
  assert.ok(rows.some((r) => /map +first +NOT JUDGED: the window never opened$/.test(r)));
  assert.match(rows.at(-1)!, /^webgpu: 0 of 20 measured, 20 NOT JUDGED; guesses held 0, wrong 0, 0 no slower than the rest before$/);
  assert.ok(m.diagnostic && m.managedPeer, 'it is reported as DIAG: it asserts nothing');
  srcMatch(journeyText(), journeyRow('s2461'), 'JOURNEY.md has the row');
});

test('s2461: the inventory is opened before the trade brings it, no open window counts, and only the live crab does', { skip: gone }, () => {
  const src = readFileSync(file!, 'utf8'), at = (s: string) => { const i = src.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at("it('inventory'") < at("it('talk'") && at("it('talk'") < at("it('trade'"), 'GM_Barter opens the inventory window too');
  for (const n of ['map', 'inventory', 'journal', 'book']) assert.ok(src.includes(`it('${n}', async () => { await nothingOpen(a);`), n);
  srcMatch(src, /\.adopted\) throw/); srcMatch(src, /r\.id === id && !r\.dead/); srcMatch(src, /end\.done && !end\.swings/);
});

test('s2461: in the page it hears each long frame and each stop, and the page keeps its own', { skip: gone }, async () => {
  const m = await load(), timers: (() => void)[] = [];
  const g: Record<string, unknown> = { requestAnimationFrame() {}, setInterval: (f: () => void) => timers.push(f), clearInterval() {}, performance: { now: () => 0 }, document: { getElementById: () => null } };
  g.window = g; g.globalThis = g;
  vm.runInNewContext(m.LISTEN, g);
  const run = (s: string): unknown => vm.runInNewContext(s, g);
  run('globalThis.__omwLong = { t: 150, ms: { gui: 100 } }');
  assert.equal(run('globalThis.__omwLong.t'), 150, 'the engine reads back what it wrote');
  run('globalThis.__omwLong = null; globalThis.__omwLong = { t: 110, ms: {} }');
  assert.equal(run('window.__s2461.long.map(function(f){ return f.t; }).join()'), '150,110', 'the page threw the first away, it was heard');
  g.StreamFS = { said: ' stops=1/400:x', stops(this: { said: string }) { return this.said; } };
  for (const f of timers) f();
  assert.equal(run('StreamFS.stops()'), ' stops=1/400:x', 'the log line still gets it');
  assert.equal(run('window.__s2461.stops.length'), 1);
  assert.deepEqual(JSON.parse(run(m.COUNTS) as string), { gl: null, gc: null });
  run('window.__omwGlCount = { waits: { start: { n: 2, ms: 30 }, play: { n: 1, ms: 12 }, frame: function(){} } }; globalThis.__omwPhases = { lua: { gc: 7 } }');
  assert.deepEqual(JSON.parse(run(m.COUNTS) as string), { gl: { n: 3, ms: 42 }, gc: 7 });
});

test('s2461: the parts of a save as the engine says them, and the line it is played on', { skip: gone }, async () => {
  const m = await load(), said = "123.4ms (begin 1, menu picture 40, collect 70, file 9)";
  assert.equal(m.savedIn(["[I] 'Quicksave' is saved in 9ms", `[I] 'Quicksave' is saved in ${said}`]), said);
  assert.equal(m.savedIn([]), 'not said');
  const f = m.figures(await stretch({ 10: 300 }), none, none, { long: [], stops: [] });
  assert.ok(m.row('save', 'first', 'webgl2', { ...f, save: said }).includes(` | save ${said} | guess`));
  assert.doesNotMatch(m.row('map', 'first', 'webgl2', f), / save /);
  assert.deepEqual([m.lineOf('0'), m.lineOf(undefined)?.kbps, m.lineOf('')?.kbps, m.lineOf('5000')?.kbps, m.lineOf('5000')?.latencyMs], [null, m.LINE.kbps, m.LINE.kbps, 5000, 40]);
});

const SAVE = join(ROOT, 'openmw', 'apps', 'openmw', 'mwstate', 'statemanagerimp.cpp');
test('s2461: the engine times the parts of a save, each from the end of the one before', { skip: gone || (existsSync(SAVE) ? false : 'openmw/ is not in this build context') }, () => {
  const src = readFileSync(SAVE, 'utf8');
  let at = 0;
  for (const s of ['auto partStart = start;', 'beginMs = part();', 'writeScreenshot(profile.mScreenshot);', 'pictureMs = part();', 'writer.close();', 'collectMs = part();', 'std::filesystem::rename(partial, slot->mPath);',
    'fileMs = part();', '<< "ms (begin " << beginMs << ", menu picture " << pictureMs << ", collect " << collectMs']) {
    const i = src.indexOf(s, at);
    assert.ok(i > at, `"${s}" is missing or out of order`);
    at = i;
  }
});

const INDEX = join(ROOT, 'play', 'index.html'), ENGINE = join(ROOT, 'openmw', 'apps', 'openmw', 'engine.cpp');
test('s2461: the page and the engine write what it reads', { skip: gone || (existsSync(INDEX) && existsSync(ENGINE) ? false : 'play/ or openmw/ is not in this build context') }, () => {
  srcMatch(readFileSync(INDEX, 'utf8'), /waits: omwGlWaits\(C\)/, 'glWait= (OT3-3688)');
  const engine = readFileSync(ENGINE, 'utf8');
  srcMatch(engine, /globalThis\.__omwLong = f;/); srcMatch(engine, /ms\.gc = \$12;/); srcMatch(engine, /globalThis\.__omwPhases\.lua = ms;/);
});

test('s2461: the game has the book, the crab, the spell, the sword and the merchant', { skip: retailSkip(file) }, async () => {
  const { readRecords, sub, zstr } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'esm-reader.mjs')).href) as {
    readRecords: (f: string) => Iterable<{ type: string }>; sub: (r: unknown, t: string) => Buffer; zstr: (b: Buffer) => string };
  const want = new Set(['BOOK bk_briefhistoryempire1', 'CREA mudcrab', 'SPEL fireball', 'WEAP iron longsword', 'NPC_ arrille']), types = new Set([...want].map((w) => w.slice(0, 4)));
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) if (types.has(r.type)) want.delete(`${r.type} ${zstr(sub(r, 'NAME')).toLowerCase()}`);
  assert.deepEqual([...want], [], 'not in Morrowind.esm');
});
