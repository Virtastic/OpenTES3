// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// _heldline.mjs, the ends of s1313 (findings 1927 and 1918) and s2217 (finding 1924), without a browser: what the page sends is
// held and let go in order; press and release fall into one hole; the engine's own lines are read; and each fault, and each run
// that shows nothing, is told from a good one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIR, ROOT, journeyRow, journeyText, scenarioFile, skipWithout } from './sideplan';

const FILE = join(DIR, '_heldline.mjs'), skip = skipWithout(FILE);
type Blow = { strength: number; victim: string; wide: boolean };
type Set = { asked: number; blows: Blow[] };
type Mod = {
  holdSends(w: unknown, hole: number, every: number, lead: number): string;
  strikeBlows(w: unknown, rec: string, n: number, every: number, hold: number, t0: number, turn: boolean): string;
  blowsOf(texts: string[], parse: unknown): Blow[];
  judgeBlows(good: Set, held: Set, line: { holes: number; held: number; same: boolean }): [string, string];
  spendMagicka(w: unknown, spends: number[], every: number): string;
  judgeMagicka(casts: { to: number; seen: number[] }[], end: number): [string, string];
};
const load = async () => await import(pathToFileURL(FILE).href) as Mod;

/** A page with a clock of its own. */
function page() {
  let now = 1000, timers: { at: number; f: () => void }[] = [];
  const w = { performance: { now: () => now }, setTimeout: (f: () => void, ms: number) => timers.push({ at: now + ms, f }) } as Record<string, any>;
  const run = (ms: number, each = () => {}) => { for (const end = now + ms; now < end; now += 10) { const due = timers.filter((t) => t.at <= now); timers = timers.filter((t) => t.at > now); due.forEach((t) => t.f()); each(); } };
  return { w, run, now: () => now };
}

test('what the page sends is held in the holes, then goes in order, and ends', { skip }, async () => {
  const m = await load(), p = page(), got: [number, number][] = [], sent: number[] = [];
  const sock = { readyState: 1, send: (d: Uint8Array) => { got.push([d[0]!, p.now()]); } };
  assert.match(m.holdSends(p.w, 800, 2600, 0), /^the page kept no socket /);
  p.w.__omwSock = sock;
  assert.equal(m.holdSends(p.w, 800, 2600, 1000), 'ok');
  assert.equal(m.holdSends(p.w, 800, 2600, 0), 'held already');
  const heap = new Uint8Array(1); // emscripten hands over a view of the heap, which is written again at once
  p.run(6000, () => { heap[0] = sent.length; sent.push(p.now()); sock.send(heap.subarray(0, 1)); heap[0] = 255; });
  const L = p.w.__heldSends;
  assert.ok(L.waiting() > 0 || got.length === sent.length);
  L.end();
  sock.send(new Uint8Array([7]));
  assert.deepEqual(got.pop(), [7, p.now()], 'afterwards at once');
  assert.deepEqual(got.map((g) => g[0]), sent.map((_, i) => i & 255), 'all of them, in order');
  const late = got.map(([, at], i) => at - sent[i]!);
  assert.ok(Math.max(...late) <= 810 && late.slice(0, 95).every((l) => l === 0), `${Math.max(...late)} ms at most`);
  assert.deepEqual([L.holes, L.same()], [2, true]);
});

test('press and release of every held blow fall into one hole', { skip }, async () => {
  const m = await load(), p = page(), cmds: [string, number][] = [];
  p.w.__omwSock = { readyState: 1, send: () => {} };
  p.w.omw = { state: { pose: '{"x":90,"y":0,"z":0}', actorProbe: '{"d":{"x":0,"y":0,"z":0}}' }, send: (c: string) => cmds.push([c, p.now()]) };
  m.holdSends(p.w, 800, 2600, 1000);
  m.strikeBlows(p.w, 'd', 10, 2600, 600, p.w.__heldSends.t0, false);
  p.run(28_000);
  const press = cmds.filter(([c]) => c === 'press:600');
  assert.equal(press.length, 10);
  for (const [, at] of press) { const t = (at - p.w.__heldSends.t0) % 2600; assert.ok(t >= 100 && t + 600 < 800, `${t}`); }
  assert.deepEqual([p.w.__blows.asked, p.w.__blows.blind, p.w.__blows.done], [10, 0, true]);
  cmds.length = 0;
  m.strikeBlows(p.w, 'd', 1, 2600, 600, p.now(), true);
  p.run(3000);
  assert.deepEqual(cmds.map((c) => c[0]), ['face:90,-90,60', 'press:600', 'face:0,0,60'], 'aside while the arm is back, at it after letting go');
});

const FULL = (n: number, of = {}): Blow[] => Array.from({ length: n }, () => ({ strength: 1, victim: 'dremora_ttpc', wide: false, ...of }));
test('1927: each fault and each empty run is told from a good one', { skip }, async () => {
  const m = await load(), line = { holes: 10, held: 90, same: true }, set = (blows: Blow[]): Set => ({ asked: 10, blows });
  const how = (g: Blow[], h: Blow[], l = line) => m.judgeBlows(set(g), set(h), l)[0];
  assert.equal(how(FULL(10), FULL(10)), 'PASS');
  assert.equal(how(FULL(10), FULL(9)), 'PASS');
  assert.equal(how(FULL(10), FULL(7)), 'FAIL', 'three blows lost');
  assert.equal(how(FULL(10), [...FULL(8), ...FULL(2, { strength: 0.1 })]), 'FAIL', 'two without strength');
  assert.equal(how([...FULL(3), ...FULL(7, { victim: 'none', wide: true })], FULL(10)), 'FAIL', 'the old aim on a good line');
  assert.equal(how([...FULL(3), ...FULL(7, { victim: 'none' })], FULL(10)), 'NOT JUDGED', 'nobody was in reach');
  assert.equal(how(FULL(5), FULL(5)), 'NOT JUDGED');
  assert.equal(how(FULL(10, { strength: 0.2 }), FULL(10, { strength: 0.2 })), 'NOT JUDGED');
  assert.equal(how(FULL(10), FULL(10), { ...line, same: false }), 'NOT JUDGED');
  assert.equal(how(FULL(10), FULL(10), { ...line, holes: 3 }), 'NOT JUDGED');
  const { parseBlow } = await import(pathToFileURL(join(DIR, '_hitroll.mjs')).href);
  assert.deepEqual(m.blowsOf([
    '[mp] avatar blow: strength=1 success=1 victim="dremora_ttpc" -> applied by=#3',
    '[mp] avatar swing found nothing: 1 in range, best rejected "dremora_ttpc" by angleXY',
    '[mp] avatar blow: strength=0.4 success=0 victim=none -> none by=#3',
    '[mp] avatar blow: strength=1 success=0 victim=none -> none by=#3'], parseBlow), [
    { strength: 1, victim: 'dremora_ttpc', wide: false }, { strength: 0.4, victim: 'none', wide: true }, { strength: 1, victim: 'none', wide: false }]);
});

test('1924: spent magicka that comes back is told, and a run that shows nothing is not judged', { skip }, async () => {
  const m = await load();
  for (const back of [false, true]) {
    const p = page();
    let mp = 100, spentAt = 0;
    p.w.omw = { state: {} as Record<string, string>, send: (c: string) => {
      if (c === 'bars') p.w.omw.state.bars = JSON.stringify({ mp: { c: back && p.now() - spentAt > 900 && p.now() - spentAt < 1300 ? mp + 20 : mp } });
      else { mp = Number(c.slice(6)); spentAt = p.now(); }
    } };
    m.spendMagicka(p.w, [80, 60], 6000);
    p.run(12_500);
    assert.equal(p.w.__spent.done, true);
    assert.equal(m.judgeMagicka(p.w.__spent.casts, 60)[0], back ? 'bad' : 'ok');
    assert.equal(m.judgeMagicka(p.w.__spent.casts, 100)[0], 'skip', 'the simulator never took them');
  }
  assert.equal(m.judgeMagicka([], 0)[0], 'skip');
  assert.equal(m.judgeMagicka([{ to: 80, seen: Array(40).fill(100) }], 80)[0], 'skip', 'the hook did nothing');
});

test('s1313 and s2217 run them whatever came before, and the hooks and lines they need exist', { skip }, async () => {
  const text = (id: string) => readFileSync(scenarioFile(id)!, 'utf8');
  assert.match(text('s1313'), /for \(const part of \[hitChance, heldLine\]\) await part\(ctx, c\)\.catch/);
  assert.match(journeyText(), journeyRow('s1313'));
  await import(pathToFileURL(scenarioFile('s1313')!).href);
  const lua = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'player.lua');
  if (existsSync(lua)) for (const hook of ["'^press:", "'^setmp:", "'^face:", "'bars'"]) assert.ok(readFileSync(lua, 'utf8').includes(hook), hook);
  const cpp = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'combat.cpp');
  if (existsSync(cpp)) assert.ok(readFileSync(cpp, 'utf8').includes('avatar swing found nothing: '), 'the line of a blow that went past');
});
