// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1229 (?applecap=1, [fx] on = ["applecap"]): a Mac with a base M1 or M2 gets what built-in graphics get on its tier. The page's own
// settings block with the names the browsers give: who gets the limits, who keeps everything, and that a quality picked by hand stands.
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

const chrome = (chip: string): string => `ANGLE (Apple, ANGLE Metal Renderer: ${chip}, Unspecified Version)`; // Edge and Brave without shields too
const SAFARI = 'Apple GPU';
// Firefox, dom/canvas/SanitizeRenderer.cpp: every name that begins with "Apple" becomes "Apple M1", and ", or similar" is put behind it.
const FIREFOX = ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1), or similar', 'Apple M1, or similar'];
const BASE = [chrome('Apple M1'), chrome('Apple M2'), 'Apple M1', 'ANGLE (Apple, Apple M2, OpenGL 4.1)'];
const OTHER = ['Apple M1 Pro', 'Apple M1 Max', 'Apple M1 Ultra', 'Apple M2 Pro', 'Apple M2 Max', 'Apple M2 Ultra', 'Apple M3', 'Apple M3 Pro', 'Apple M4', 'Apple M5 Max', 'Apple M10', 'Apple M12'].map(chrome);
const CARD = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)';
const BUILT_IN = 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)';

interface More { on?: string[]; quality?: string; adapter?: Any; mem?: number }
/** The page's settings block, run as at a start. */
function boot(gl: string, search = '', { on = ['applecap'], quality = '', adapter, mem = 8 }: More = {}) {
  const at = html.indexOf('var rW = (typeof window!=='), end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const m = new Map<string, string>(quality ? [['opentes3.quality', quality]] : []), lines: string[] = [], written: string[] = [];
  const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { written.push(k); m.set(k, String(v)); }, removeItem: (k: string) => { m.delete(k); } };
  let native = 0;
  const ctx: Record<string, Any> = {
    window: { __omwGlRenderer: gl, __omwFxOff: [], __omwFxOn: on, __omwDrawNative: () => { native++; }, ...(adapter ? { __omwRenderer: { chosen: 'webgpu', adapterInfo: adapter } } : {}) },
    omwGl: { renderer: gl }, OMW_HDR_TIER_DEFAULTS: true, localStorage: store, sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    navigator: { deviceMemory: mem, hardwareConcurrency: 8 }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: (l: string) => { lines.push(String(l)); }, StreamFS: { engineOpts: () => [], applySetting: (c: string) => c },
  };
  const renderer = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html)![1];
  vm.runInNewContext(`${renderer}\n${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  const w = ctx.window, line = lines.find((l) => l.startsWith('[tier] ')) ?? '';
  return { cfg: String(ctx.__out).split('\n'), tier: w.__omwTier.tier as string, gpu: w.__omwTier.gpu as string, line, native, written, quality: m.get('opentes3.quality') ?? '',
    capped: w.__omwFx.igpucap === true, pick: (row: number): number => w.__omwQuality.set(row) };
}
/** The first line that differs, so that a failure stays small. */
const differs = (a: string[], b: string[]): string => { const i = a.findIndex((l, n) => l !== b[n]); return i < 0 && a.length === b.length ? '' : `${i}: ${a[i]} | ${b[i]}`; };

test('off unless the server or the address asks: no Mac changes', opts, () => {
  for (const gl of [...BASE, ...OTHER, SAFARI, ...FIREFOX]) {
    const b = boot(gl, '', { on: [] });
    assert.deepEqual([b.gpu, b.tier, b.capped], ['apple', 'high', false], gl);
    assert.ok(b.cfg.includes('shadow map resolution = 4096'), gl);
  }
});

test('switched on by the server: a base M1 and M2 get exactly what built-in graphics get, on both renderers', opts, () => {
  const wanted = boot(BUILT_IN);
  assert.ok(wanted.capped);
  for (const gl of BASE) for (const adapter of [undefined, { vendor: 'apple', architecture: 'metal-3' }]) {
    const b = boot(gl, '', { adapter });
    assert.ok(b.capped, gl);
    assert.equal(differs(b.cfg, wanted.cfg), '', gl);
    assert.match(b.line, / gpu=apple cap=shadow2048,vd12288\S* applecap=1$/); // the log still names the chip's maker
  }
});

test('Pro, Max, Ultra, M3 and later, Safari and Firefox (which calls every chip M1) keep everything', opts, () => {
  for (const gl of [...OTHER, SAFARI, ...FIREFOX, CARD]) {
    const b = boot(gl);
    assert.equal(b.capped, false, gl);
    assert.equal(differs(b.cfg, boot(gl, '', { on: [] }).cfg), '', gl);
  }
});

test('the address wins: 0 refuses, 1 asks for it on any Apple chip and on nothing else; igpucap=0 lifts it', opts, () => {
  const [m1] = BASE;
  assert.equal(boot(m1!, '?applecap=0').capped, false);
  assert.equal(boot(m1!, '?applecap=1&igpucap=0').capped, false);
  assert.equal(boot(m1!, '?applecap=10', { on: [] }).capped, false, 'only 1 exactly');
  for (const gl of [m1!, SAFARI, ...FIREFOX, chrome('Apple M4')]) {
    const b = boot(gl, '?applecap=1', { on: [] });
    assert.ok(b.capped, gl);
    assert.match(b.line, / applecap=2$/, gl);
  }
  assert.ok(boot(m1!, '?tier=high&applecap=1', { on: [] }).capped, 'also with a tier in the address, to compare with');
  assert.equal(boot(CARD, '?applecap=1').capped, false);
});

test('a quality picked in Options or in the address stands, and nothing of the player\'s is written over', opts, () => {
  const [m1] = BASE;
  for (const quality of ['high', 'mid', 'low']) {
    const b = boot(m1!, '', { quality });
    assert.deepEqual([b.tier, b.capped, b.quality, b.written.filter((k) => /quality/.test(k)).length], [quality, false, quality, 0]);
    assert.equal(differs(b.cfg, boot(m1!, '', { quality, on: [] }).cfg), '', quality);
  }
  assert.equal(boot(m1!, '?tier=high').capped, false);
  assert.ok(boot(m1!, '?applecap=1', { quality: 'high', on: [] }).capped, 'but the address asks for it');
});

test('Options: High by hand on such a Mac, and Auto again, say "from the next start"; a Mac without the limits hears nothing', opts, () => {
  const [m1] = BASE, high = 3, auto = 0;
  assert.equal(boot(m1!).pick(high), 1, 'the same name, but whole');
  assert.equal(boot(m1!, '', { quality: 'high' }).pick(auto), 1, 'and back');
  assert.deepEqual([boot(m1!).pick(auto), boot(m1!, '', { on: [] }).pick(high), boot(m1!, '', { on: [], quality: 'high' }).pick(auto), boot(OTHER[0]!).pick(high)], [0, 0, 0, 0]);
});

test('every pixel (?fullres=1) is not for a chip held back, and little memory is low as before', opts, () => {
  const [m1] = BASE;
  assert.deepEqual([boot(m1!, '?fullres=1').native, boot(m1!, '?fullres=1', { on: [] }).native], [0, 1]);
  assert.equal(differs(boot(m1!, '', { mem: 4 }).cfg, boot(BUILT_IN, '', { mem: 4 }).cfg), '');
});

test('the rule alone: nobody but Apple is asked about', opts, () => {
  const cap = new Function(`${pageFn(html, 'omwAppleCap')}; return omwAppleCap;`)() as (gl: Any, cls: string, search: string, on: boolean, picked: boolean) => number;
  assert.deepEqual(['igpu', 'dgpu', 'sw', ''].map((c) => cap(BASE[0], c, '?applecap=1', true, false)), [0, 0, 0, 0]);
  assert.deepEqual([cap(null, 'apple', '', true, false), cap(BASE[0], 'apple', '', true, true), cap(BASE[0], 'apple', '', false, false)], [0, 0, 0], 'no name, picked by hand, off');
});
