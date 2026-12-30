// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1134: a graphics card that is too slow for its quality, by its own clock and not by its name, gets a lower one at the next
// start. The page's own code against made-up cards: who is judged, who never is, what the next start then writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageFn, withPageFns } from './pagecut';

const PAGE = join(fileURLToPath(new URL('../..', import.meta.url)), 'play/index.html');
const opts = { skip: existsSync(PAGE) ? false : 'play/ is not part of the server image' };
const html = opts.skip ? '' : readFileSync(PAGE, 'utf8');
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const DAY = 86400000, NOW = 1_800_000_000_000, KEY = 'opentes3.cardtier';
const OLD_CARD = 'ANGLE (NVIDIA, NVIDIA GeForce GTX 750 Direct3D11 vs_5_0 ps_5_0, D3D11)';
const IGPU = 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)';
const APPLE = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)';

function storage() {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)); }, removeItem: (k: string) => { m.delete(k); } };
}
type Store = ReturnType<typeof storage>;
const NAMES = ['omwCardStart', 'omwCardWatch', 'omwCardStep', 'omwCardTelemetry'];
const lib = (localStorage: unknown): Any => new Function('localStorage', `${NAMES.map((n) => pageFn(html, n)).join('\n')}; return { ${NAMES.join(', ')} };`)(localStorage);

/** One visit: `secs` of play on a machine where a frame takes `ms`, the engine `main` and the card `card` of it (null: no clock). */
interface Box { ms: number; main: number; card: number | null; hidden?: boolean; larger?: boolean }
function visit(store: unknown, secs: number, box: (t: number) => Box, { name = OLD_CARD, tier = 'high', cls = 'dgpu', auto = true, search = '?cardtier=1', now = NOW } = {}): Any {
  const L = lib(store), s = L.omwCardWatch(L.omwCardStart(name, search, false, now), tier, cls, auto);
  let sum = 0, n = 0, card: number | null = null, win: number | null = null, decided = 0;
  for (let i = 1; i <= secs; i++) {
    const b = box(i);
    sum += b.card ?? 0; n++;
    if (i % 5 === 0) { card = b.card === null ? null : sum / n; sum = n = 0; win = i; }
    if (L.omwCardStep(s, { t: 1e6 + i * 1000, ms: b.ms, main: b.main, card, win, hidden: !!b.hidden, larger: !!b.larger }, now)) decided = i;
  }
  return { s, decided, line: L.omwCardTelemetry(s) };
}
/** The same on two days, for one is never enough. The second day's visit, with what the first decided beside it. */
function twoDays(store: unknown, secs: number, box: (t: number) => Box, o: Parameters<typeof visit>[3] = {}): Any {
  const now = o.now ?? NOW, first = visit(store, secs, box, { ...o, now: now - DAY });
  return { ...visit(store, secs, box, { ...o, now }), first: first.decided };
}
const level = (store: Store, name = OLD_CARD, now = NOW, search = '?cardtier=1'): number => lib(store).omwCardStart(name, search, false, now).level;
const slow = (): Box => ({ ms: 40, main: 12, card: 38 });

test('off unless asked: nothing is read, counted or kept', opts, () => {
  const store = storage();
  store.m.set(KEY, JSON.stringify({ name: OLD_CARD, level: 2, at: NOW, n: 0, k: 0 }));
  const kept = store.m.get(KEY);
  assert.equal(level(store, OLD_CARD, NOW, ''), 0);
  assert.equal(level(store, OLD_CARD, NOW, '?cardtier=1&igpucap=0'), 0);
  assert.equal(level(store), 2);
  const off = visit(store, 900, slow, { search: '' });
  assert.deepEqual([off.decided, off.line, store.m.get(KEY)], [0, '', kept]);
  const L = lib(store);
  assert.equal(L.omwCardStart(OLD_CARD, '', true, NOW).on, true, 'the server may ask for it');
  assert.equal(L.omwCardStart(OLD_CARD, '?cardtier=0', true, NOW).on, false, 'and the address says no');
});

test('a slow card is judged after five minutes of play on two different days, over as many visits as it takes, and only once a visit', opts, () => {
  const store = storage();
  const one = twoDays(store, 900, slow);
  assert.equal(one.first, 0, 'one day is not enough');
  assert.ok(one.decided >= 115 && one.decided <= 375, `decided after ${one.decided} s of the second day`);
  assert.equal(one.s.level, 0, 'nothing changes while one plays');
  assert.equal(one.line, ' cardTier=0>1/0/0');
  assert.equal(level(store), 1);
  const short = storage();
  let visits = 0;
  while (level(short, OLD_CARD, NOW + visits * DAY) === 0 && visits < 20) { visit(short, 180, slow, { now: NOW + visits * DAY }); visits++; } // three minutes at a time, the first of them not counted
  assert.ok(visits >= 3 && visits <= 4, `${visits} visits`);
});

test('one bad evening is not the card: three slow hours beside a film decide nothing, and good days after it wipe it out', opts, () => {
  const store = storage(), fine = (): Box => ({ ms: 16.7, main: 8, card: 11 });
  assert.equal(visit(store, 3 * 3600, slow, { now: NOW - 3 * DAY }).decided, 0);
  assert.equal(visit(store, 900, slow, { now: NOW - 3 * DAY + 6 * 3600_000 }).decided, 0, 'later the same night');
  assert.equal(visit(store, 900, fine, { now: NOW - 2 * DAY }).decided, 0);
  assert.equal(visit(store, 900, slow).decided, 0, 'another one, days later: the first of its own');
  assert.equal(level(store), 0);
  // A second day of a few slow seconds among good ones does not do either.
  const other = storage();
  visit(other, 900, slow, { now: NOW - DAY });
  assert.equal(visit(other, 900, (t) => (t < 100 ? slow() : fine())).decided, 0);
});

test('the second step, to low, needs longer frames; on low there is nothing left to take', opts, () => {
  const at = (ms: number): number => { const store = storage(); twoDays(store, 900, () => ({ ms, main: 9, card: ms * 0.95 }), { name: IGPU, cls: 'igpu' }); return level(store, IGPU); };
  assert.deepEqual([at(20), at(30), at(40)], [0, 0, 2]); // built-in graphics have the first step already
  const store = storage();
  twoDays(store, 900, slow, { now: NOW - 2 * DAY }); twoDays(store, 900, slow);
  assert.equal(level(store), 2);
  assert.equal(twoDays(storage(), 900, slow, { tier: 'low' }).decided, 0);
});

test('who is never judged: a slow processor, 30 frames to save the battery, no clock, Apple, a quality picked by hand, a picture drawn larger than the screen, a tab nobody looks at', opts, () => {
  const none = (what: string, box: () => Box, o = {}): void => { const store = storage(), v = twoDays(store, 1800, box, o); assert.deepEqual([v.first, v.decided, level(store)], [0, 0, 0], what); };
  none('a slow processor', () => ({ ms: 45, main: 41, card: 15 }));
  none('a slow processor and a busy card', () => ({ ms: 45, main: 41, card: 38 }));
  none('30 frames a second to save the battery', () => ({ ms: 33.3, main: 8, card: 14 }));
  none('no clock', () => ({ ms: 45, main: 8, card: null }));
  none('60 frames, whatever the clock says', () => ({ ms: 16.7, main: 8, card: 20 }));
  none('a clock that counts more than the frame', () => ({ ms: 40, main: 12, card: 70 }));
  none('drawn larger than the screen, as asked', () => ({ ...slow(), larger: true }));
  none('Apple', slow, { name: APPLE, cls: 'apple' });
  none('software', slow, { cls: 'sw' });
  none('picked by hand', slow, { auto: false });
  none('hidden', () => ({ ...slow(), hidden: true }));
  none('loading', () => ({ ms: 900, main: 20, card: 880 }));
});

test('a town that is slow now and then does not decide; the older half fades', opts, () => {
  const store = storage();
  const { s, decided } = visit(store, 3600, (t) => (t % 100 < 40 ? slow() : { ms: 16.7, main: 8, card: 12 }));
  assert.equal(decided, 0); assert.ok(s.n < 60 && s.k < 0.6 * 60, `${s.k}/${s.n}`);
  const found = twoDays(store, 900, slow, { now: NOW + 3 * DAY });
  assert.ok(found.first > 0 || found.decided > 0, 'and a card that has become slow is still found');
});

test('judged anew: another card, a month later, a reset, a clock set back, a broken note; storage that is refused breaks nothing', opts, () => {
  const store = storage();
  twoDays(store, 900, slow);
  assert.deepEqual([level(store), level(store, IGPU), level(store, OLD_CARD, NOW + 29 * DAY), level(store, OLD_CARD, NOW + 31 * DAY), level(store, OLD_CARD, NOW - DAY)], [1, 0, 1, 0, 0]);
  assert.equal(level(store, OLD_CARD, NOW, '?cardtier=1&resetcfg=1'), 0); assert.equal(store.m.has(KEY), false);
  for (const bad of ['{', '7', '[]', 'null', JSON.stringify({ name: OLD_CARD, level: 9, at: NOW, n: 1e9, k: -5, d: NOW + DAY, m: 1e12, j: 'x' })]) { store.m.set(KEY, bad); assert.equal(level(store), 0, bad); }
  const refused = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(twoDays(refused, 900, slow).decided, 0, 'nothing is kept, so there is no second day');
});

/** The page's settings block, run as at a start with what an earlier one left. */
interface More { name?: string; adapter?: Any; killed?: string; mem?: number }
function boot(gpu: string, kept: number, search = '?cardtier=1', quality = '', { name = gpu, adapter, killed, mem = 8 }: More = {}) {
  const at = html.indexOf('var rW = (typeof window!=='), end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const store = storage(), lines: string[] = [];
  if (kept) store.m.set(KEY, JSON.stringify({ name, level: kept, at: Date.now() - DAY, n: 0, k: 0 }));
  if (quality) store.m.set('opentes3.quality', quality);
  if (killed) store.m.set('opentes3.tierKilled', killed);
  let native = 0;
  const ctx: Record<string, Any> = {
    window: { __omwGlRenderer: gpu, __omwFxOff: [], __omwDrawNative: () => { native++; }, ...(adapter ? { __omwRenderer: { chosen: 'webgpu', adapterInfo: adapter } } : {}) }, omwGl: { renderer: gpu }, OMW_HDR_TIER_DEFAULTS: true, localStorage: store, sessionStorage: storage(),
    navigator: { deviceMemory: mem, hardwareConcurrency: 8 }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: (l: string) => { lines.push(String(l)); }, StreamFS: { engineOpts: () => [], applySetting: (c: string) => c },
  };
  const renderer = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html)![1];
  vm.runInNewContext(`${renderer}\n${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  const w = ctx.window;
  return { cfg: String(ctx.__out).split('\n'), tier: w.__omwTier.tier as string, gpu: w.__omwTier.gpu as string, auto: w.__omwQuality.state() >> 2, next: w.__omwCardTier.next as number,
    card: w.__omwCardTier.level as number, native, pick: (row: number): number => w.__omwQuality.set(row),
    line: lines.find((l) => l.startsWith('[tier] ')) ?? '' };
}
/** The first line that differs, so that a failure stays small. */
const differs = (a: string[], b: string[]): string => { const i = a.findIndex((l, n) => l !== b[n]); return i < 0 && a.length === b.length ? '' : `${i}: ${a[i]} | ${b[i]}`; };
const has = (cfg: string[], l: string): boolean => cfg.includes(l);

test('the next start: 1 writes what built-in graphics get, 2 what low gets, and the log still names the card', opts, () => {
  const plain = boot(OLD_CARD, 0), one = boot(OLD_CARD, 1), two = boot(OLD_CARD, 2);
  assert.ok(has(plain.cfg, 'shadow map resolution = 4096') && has(one.cfg, 'shadow map resolution = 2048'));
  assert.deepEqual([plain.tier, one.tier, two.tier], ['high', 'high', 'low']);
  assert.deepEqual([plain.next, one.next, two.next], [1, 2, 0]);
  assert.equal(differs(two.cfg, boot(IGPU, 2).cfg), '', 'low is low');
  assert.match(one.line, / gpu=dgpu cap=shadow2048,vd12288\S* card=1$/);
  assert.equal(two.gpu, 'dgpu'); assert.equal(two.auto, 1, 'Options says Auto (Low)');
  assert.equal(differs(boot(OLD_CARD, 2, '').cfg, boot(OLD_CARD, 0, '').cfg), '', 'switched off, an old judgement counts for nothing');
});

test('a quality picked by hand or in the address is whole, whatever was judged', opts, () => {
  for (const kept of [1, 2]) {
    const picked = boot(OLD_CARD, kept, '?cardtier=1', 'high'), asked = boot(OLD_CARD, kept, '?tier=high&cardtier=1');
    assert.deepEqual([picked.tier, asked.tier, picked.next, asked.next], ['high', 'high', 0, 0]);
    assert.equal(differs(picked.cfg, boot(OLD_CARD, 0, '?cardtier=1', 'high').cfg), '', `picked, ${kept}`);
    assert.equal(differs(asked.cfg, boot(OLD_CARD, 0, '?tier=high&cardtier=1').cfg), '', `asked, ${kept}`);
  }
});

test('the judgement stays with the card: on either renderer, and not with another card of its family', opts, () => {
  const family = { vendor: 'nvidia', architecture: 'maxwell' };
  assert.equal(boot(OLD_CARD, 1).card, 1);
  assert.equal(boot(OLD_CARD, 1, undefined, '', { adapter: family }).card, 1, 'judged on WebGL2, now on WebGPU');
  assert.equal(boot(OLD_CARD.replace('750', '980'), 1, undefined, '', { name: OLD_CARD, adapter: family }).card, 0, 'a new card, the same family');
});

test('a browser that hides the card (Brave): the step takes something away and gives nothing back', opts, () => {
  const plain = boot('Brave', 0), one = boot('Brave', 1);
  assert.equal(one.card, 1);
  assert.ok(has(plain.cfg, 'shadow map resolution = 4096') && has(one.cfg, 'shadow map resolution = 2048'));
  for (const b of [plain, one]) assert.ok(has(b.cfg, 'web aerial haze = false'), 'no haze that was not there before');
  assert.match(one.line, / cap=unknown-gpu,shadow2048/);
});

test('Options: High by hand on a card held back, and Auto again, say "from the next start"', opts, () => {
  const [low, high, auto] = [1, 3, 0];
  assert.equal(boot(OLD_CARD, 1).pick(high), 1, 'the same name, but whole');
  assert.equal(boot(OLD_CARD, 1, '?cardtier=1', 'high').pick(auto), 1, 'and back');
  assert.deepEqual([boot(OLD_CARD, 0).pick(high), boot(OLD_CARD, 0, '?cardtier=1', 'high').pick(auto), boot(OLD_CARD, 1).pick(auto), boot(OLD_CARD, 2).pick(low)], [0, 0, 0, 0], 'nothing changes');
  assert.equal(boot(OLD_CARD, 1, '').pick(high), 0, 'switched off');
});

test('a browser killed twice does not cost the player their choice because the card was judged slow', opts, () => {
  assert.equal(boot(OLD_CARD, 2, '?cardtier=1', 'mid', { killed: 'mid' }).tier, 'mid', 'the memory is enough for medium');
  assert.equal(boot(OLD_CARD, 0, '?cardtier=1', 'mid', { killed: 'mid', mem: 4 }).tier, 'low', 'and on little memory the rule is as it was');
});

test('every pixel (?fullres=1) is not for a card held back', opts, () => {
  assert.deepEqual([0, 1].map((k) => boot(OLD_CARD, k, '?cardtier=1&fullres=1').native), [1, 0]);
});

test('the page asks once a second and reports it', opts, () => {
  assert.match(html, /window\.__fps = Math\.round[^\n]*omwCardTick\(b, dt \/ __frames, __accum \/ __frames, Module, window, document\.hidden\); __frames = 0;/);
  assert.match(html, /\+ omwCardTelemetry\(window\.__omwCardTier\)/);
  const lines: string[] = [], clock: { t: number; now: () => number } = { t: NOW, now: () => clock.t }, L = new Function('append', 'localStorage', 'Date', `${[...NAMES, 'omwCardTick'].map((n) => pageFn(html, n)).join('\n')}; return { ${NAMES.join(', ')}, omwCardTick };`)((l: string) => lines.push(l), storage(), clock);
  const g: Any = { __omwTier: { tier: 'high' }, __omwRenderer: { chosen: 'webgpu' }, __omwCardTier: L.omwCardWatch(L.omwCardStart('x', '?cardtier=1', false, NOW), 'high', 'dgpu', true) };
  for (let i = 1; i <= 1800; i++) {
    if (i === 601) { assert.equal(lines.length, 0, 'one day'); clock.t += DAY; g.__ssaaWanted = 2; }
    if (i === 1201) { assert.equal(lines.length, 0, 'the picture is drawn twice as large, as the player asked'); g.__ssaaWanted = 1; }
    if (i % 5 === 0) g.__omwWgpuPerf = { gpuMs: 38, frame: i };
    L.omwCardTick(1e6 + i * 1000, 40, 12, i < 100 ? {} : { __omwRuntimeUp: 1, __omwRunning: 1 }, g, false);
  }
  assert.equal(lines.length, 1); assert.match(lines[0]!, /too slow for high: what built-in graphics get from the next start$/);
});
