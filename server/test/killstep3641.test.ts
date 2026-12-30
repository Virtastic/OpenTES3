// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3641: a tab the browser killed for memory started again with exactly what had killed it. The next start now keeps fewer game
// files in memory and begins with a smaller engine memory. The page's own code: when it goes down a step, when it comes back up, and
// what it never touches. (That a killed run is told from a closed one: lastrun1211.test.ts; the memory sizes: startmemorypage.test.ts.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { srcMatch } from './srcassert';
import { pageFn, withPageFns } from './pagecut';

const PAGE = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const opts = { skip: existsSync(PAGE) ? false : 'play/ is not part of the server image' };
const html = opts.skip ? '' : readFileSync(PAGE, 'utf8');
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const KEY = 'opentes3.killstep', DAY = 86400000, NOW = 1_800_000_000_000;

/** One browser's storage and clock, and the page's two functions on it. */
function browser() {
  const m = new Map<string, string>();
  const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)); }, removeItem: (k: string) => { m.delete(k); } };
  const F = new Function('localStorage', `${pageFn(html, 'omwKillNote')}\n${pageFn(html, 'omwKillStep')}\nreturn { note: omwKillNote, step: omwKillStep };`)(store) as { note(r: Any, now: number): void; step(search: string, now: number): number };
  let now = NOW;
  const b = {
    m, wait(ms: number) { now += ms; }, step: (search = '') => F.step(search, now), note: (r: Any) => F.note(r, now),
    /** A whole run: the start asks for its step, the run ends, the next start hears of it. */
    run(end: 'killed' | 'closed', played = 3600, search = '') { const k = b.step(search); now += played * 1000; F.note({ w: 'world', k, p: played, ...(end === 'closed' ? { end: 'player' } : {}) }, now); return k; },
  };
  return b;
}

test('a first visit and a player who only ever closes the tab: nothing changes, nothing is written', opts, () => {
  const b = browser();
  for (let i = 0; i < 5; i++) assert.equal(b.run('closed'), 0);
  assert.equal(b.m.size, 0);
});

test('killed once: one step less; killed on that: two; there it stays', opts, () => {
  const b = browser();
  assert.deepEqual([b.run('killed'), b.run('killed'), b.run('killed'), b.step()], [0, 1, 2, 2]);
});

test('two tabs that went together are one kill, and a tab from before says nothing about the smaller cache', opts, () => {
  const b = browser(), old = { w: 'world', k: 0, p: 3600 };
  b.note(old); b.note(old);
  assert.equal(b.step(), 1);
  b.note({ ...old, end: 'player' }); b.note({ ...old, end: 'player' }); b.note({ ...old, end: 'player' });
  assert.equal(b.step(), 1, 'it had the whole cache: no proof that the smaller one is not needed');
});

test('it comes back up after three good runs, not after short ones, and later each time', opts, () => {
  const b = browser();
  b.run('killed');
  for (let i = 0; i < 6; i++) assert.equal(b.run('closed', 600), 1, 'ten minutes prove nothing');
  assert.deepEqual([b.run('closed', 1200), b.run('closed', 1200), b.run('closed', 1200), b.step()], [1, 1, 1, 0]);
  b.run('killed');
  for (let i = 0; i < 6; i++) assert.equal(b.run('closed', 1200), 1, `the second time six runs: ${i}`);
  assert.equal(b.step(), 0);
  // One kill on the way up begins the count again.
  b.run('killed'); b.run('closed'); b.run('killed');
  assert.equal(b.step(), 2);
});

test('or after a week, one step at a time; a clock that was set back does not hold it down for ever', opts, () => {
  const b = browser();
  b.run('killed'); b.wait(6 * DAY); assert.equal(b.step(), 1);
  b.wait(2 * DAY); assert.equal(b.step(), 0);
  const c = browser();
  c.run('killed'); c.run('killed'); c.wait(8 * DAY); assert.equal(c.step(), 2, 'two kills: two weeks');
  c.wait(7 * DAY); assert.equal(c.step(), 1); c.wait(15 * DAY); assert.equal(c.step(), 0);
  const d = browser();
  d.run('killed'); d.wait(-400 * DAY); assert.equal(d.step(), 1); d.wait(8 * DAY); assert.equal(d.step(), 0);
  // A month without a kill, back at the top: the next one counts as the first.
  const e = browser();
  e.run('killed'); e.wait(8 * DAY); assert.equal(e.step(), 0); e.wait(31 * DAY); e.run('killed'); e.wait(8 * DAY); assert.equal(e.step(), 0);
});

test('what was asked for by hand, and the switch, leave it alone; a broken or closed storage is a normal start', opts, () => {
  const b = browser();
  b.run('killed');
  for (const q of ['?killstep=0', '?x=1&killstep=0', '?tier=high', '?lru=192', '?startmem=1536']) assert.equal(b.step(q), -1, q);
  assert.equal(b.step('?killstep=1'), 1); assert.equal(b.step('?xlru=1'), 1);
  b.run('killed', 60, '?lru=600');
  assert.equal(b.step(), 1, 'and such a run is not counted');
  for (const v of ['', '{', 'null', '7', '{"s":9}', '{"s":"1"}']) { b.m.set(KEY, v); assert.equal(b.step(), 0, v); b.note({ w: 'world', p: 1 }); assert.equal(b.step(), 1, `after ${v}`); }
  const shut = new Function('localStorage', `${pageFn(html, 'omwKillNote')}\n${pageFn(html, 'omwKillStep')}\nomwKillNote({ w: 'world' }, 1); return omwKillStep('', 1);`);
  assert.equal(shut({ getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } }), 0);
});

/** The page's settings block, run as at a start. */
function boot(step: number | undefined, mem = 8, quality = '', { agent = '', search = '', cores = 8, on = [] as string[], gl = 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)' } = {}) {
  const at = html.indexOf('var rW = (typeof window!=='), end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const lines: string[] = [];
  const store = { getItem: (k: string) => (k === 'opentes3.quality' && quality ? quality : null), setItem: () => {}, removeItem: () => {} };
  const ctx: Record<string, Any> = {
    window: { __omwGlRenderer: gl, __omwFxOff: [], __omwFxOn: on, __omwKillStep: step }, omwGl: { renderer: gl }, OMW_HDR_TIER_DEFAULTS: true, localStorage: store, sessionStorage: store,
    navigator: { deviceMemory: mem, hardwareConcurrency: cores, userAgent: agent }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: (l: string) => { lines.push(String(l)); }, StreamFS: { engineOpts: () => [], applySetting: (c: string) => c },
  };
  const renderer = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html)![1];
  vm.runInNewContext(`${renderer}\n${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  return { cfg: String(ctx.__out).split('\n'), lru: ctx.window.__omwLruDefault as number, tier: ctx.window.__omwTier.tier as string, fx: ctx.window.__omwFx.killstep, line: lines.find((l) => l.startsWith('[tier] ')) ?? '' };
}
const differs = (a: string[], b: string[]): string => { const i = a.findIndex((l, n) => l !== b[n]); return i < 0 && a.length === b.length ? '' : `${i}: ${a[i]} | ${b[i]}`; };

test('the start keeps fewer files in memory, and the picture and a chosen quality stay as they were', opts, () => {
  assert.deepEqual([undefined, -1, 0, 1, 2].map((s) => boot(s).lru), [192, 192, 192, 96, 48]);
  assert.deepEqual([0, 1, 2].map((s) => boot(s, 6).lru), [96, 48, 48]);
  assert.deepEqual([0, 1, 2].map((s) => boot(s, 4).lru), [48, 48, 48], 'the smallest stays the smallest');
  // On low the settings are the table's own row: 8 GB with Low chosen, or built-in graphics with four cores, as many small laptops have.
  assert.deepEqual([0, 1, 2].map((s) => boot(s, 8, 'low').lru), [192, 96, 48], 'Low chosen');
  const weak = [0, 1, 2].map((s) => boot(s, 8, '', { cores: 4 }));
  assert.deepEqual(weak.map((b) => [b.tier, b.lru]), [['low', 192], ['low', 96], ['low', 48]], 'built-in graphics, four cores');
  for (const quality of ['', 'low', 'high']) {
    const all = boot(0, 8, quality), less = boot(1, 8, quality);
    assert.equal(less.tier, all.tier); assert.equal(differs(less.cfg, all.cfg), '', quality || 'auto');
  }
  assert.match(boot(1).line, /, lru=96\).* killstep=1$/); assert.equal(boot(1).fx, true);
  assert.doesNotMatch(boot(0).line, /killstep/); assert.equal(boot(0).fx, undefined);
});

test('the step is asked for once, before the memory is made, with the server\'s off list; the file reader takes the smaller number', opts, () => {
  srcMatch(html, /window\.__omwKillStep = omwKillStep\(omwFxSearch\(location\.search, window\.__omwFxOff \|\| \[\]\), Date\.now\(\)\); \} catch \(e\) \{\}\s*var r = omwStartMemory\(omwStartMemorySizes\([^\n]*, location\.search, window\.__omwKillStep\)/);
  assert.equal(html.split('omwKillStep(').length - 1, 2, 'its definition and that one call');
});

const CHROME = (v: number, os = 'Windows NT 10.0; Win64; x64', tail = '') => `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36${tail}`;

test('truemem: off unless asked for; then only a computer known to have 8 GB keeps half as many files', opts, () => {
  const lru = (mem: number, agent: string, more: Any = {}) => boot(0, mem, '', { agent, on: ['truemem'], ...more }).lru;
  for (const mem of [2, 4, 8, 16, 32]) assert.equal(lru(mem, CHROME(150), { on: [] }), mem < 8 ? 48 : 192, `off: ${mem}`);
  assert.deepEqual([2, 4, 8, 16, 32].map((m) => lru(m, CHROME(150))), [48, 48, 96, 192, 192]);
  assert.equal(lru(8, CHROME(147, 'X11; Linux x86_64', ' Edg/147.0.0.0')), 96);
  assert.equal(lru(8, CHROME(146)), 192, 'there 8 also means 16 and more');
  assert.equal(lru(8, CHROME(150, 'Linux; Android 10; K', ' Mobile')), 192, 'a phone stops at 8');
  assert.equal(lru(8, CHROME(150), { gl: 'Brave' }), 192, 'drawn by lot');
  assert.equal(lru(0, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0'), 192);
  assert.equal(lru(8, CHROME(150), { search: '?truemem=0' }), 192);
  assert.equal(lru(8, CHROME(150), { on: [], search: '?truemem=1' }), 96);
  assert.equal(lru(8, CHROME(150), { search: '?tier=high' }), 192, 'by hand');
  assert.equal(boot(1, 8, '', { agent: CHROME(150), on: ['truemem'] }).lru, 48, 'and one step below that after a killed run');
  const a = boot(0, 8, '', { agent: CHROME(150) }), b = boot(0, 8, '', { agent: CHROME(150), on: ['truemem'] });
  assert.equal(differs(a.cfg, b.cfg), '', 'the picture stays');
});
