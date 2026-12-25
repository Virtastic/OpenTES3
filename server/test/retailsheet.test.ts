// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2403: s2145's plan (wasm-build/retail-sheet.mjs) without a browser: the left side is written by the real page with
// everything we added off, every setting it asks for exists, and the sheet says what the left side is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { srcMatch } from './srcassert';
import { withPageFns } from './pagecut';

const ROOT = join(import.meta.dirname, '..', '..'), WB = join(ROOT, 'wasm-build');
const opts = existsSync(join(WB, 'retail-sheet.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const page = existsSync(join(ROOT, 'play', 'index.html')) ? opts : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(join(WB, 'retail-sheet.mjs'));

/** The settings.cfg the real page writes for a boot, through the real streamfs.js, the hook installed first; and its looks. */
function boot(b: Any, hook: string | null): { cfg: string; fx: Record<string, unknown> } {
  const html = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  const from = html.indexOf('var rW = (typeof window!=='), to = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", from);
  const window: Any = { __omwFxOff: [] };
  const ctx: Any = { window, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search: `?stream${b.query}` }, console,
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {}, OMW_FX_EFFECTS: [] };
  vm.createContext(ctx);
  if (hook) vm.runInContext(hook, ctx);
  vm.runInContext(readFileSync(join(ROOT, 'play', 'streamfs.js'), 'utf8'), ctx);
  ctx.StreamFS = window.StreamFS;
  vm.runInContext(withPageFns(html, `${html.slice(from, to)}\nthis.__cfg = settingsCfg; this.__fx = omwFxFromSettings(settingsCfg);`), ctx);
  return { cfg: ctx.__cfg, fx: ctx.__fx };
}

test('each boot writes the settings the sheet stands for; the hook puts in every retail value, once', page, async () => {
  const m = await lib();
  const { settingsSections } = await import(join(WB, 'drawup.mjs')) as Any;
  const { cfgProblems } = await import(join(WB, 'light-looks.mjs')) as Any;
  for (const b of m.BOOTS) assert.deepEqual(cfgProblems(b, settingsSections(boot(b, b.hook ? m.retailHook() : null).cfg)), [], b.name);
  const { cfg } = boot(m.BOOTS[0], m.retailHook());
  for (const [section, key, value] of m.RETAIL_SETTINGS) {
    const part = cfg.split(/^\[/m).filter((s) => s.startsWith(`${section}]`)).join('\n');
    assert.deepEqual(part.split('\n').filter((l) => l.startsWith(`${key} =`)), [`${key} = ${value}`], `[${section}] ${key}`);
  }
});

test('nothing we added is on the left, whatever look the page learns next', page, async () => {
  const m = await lib();
  const { fx } = boot(m.BOOTS[0], m.retailHook());
  // ownstage is a rule of the game (whose far houses one sees), and the left side draws no far houses;
  // idlegestures are the original's own (OT3-2663)
  const on = Object.entries(fx).filter(([k, v]) => v && k !== 'ownstage' && k !== 'idlegestures').map(([k]) => k);
  assert.deepEqual(on, [], 'switch it off in retail-sheet.mjs RETAIL');
  assert.ok(Object.values(boot(m.BOOTS[1], null).fx).filter(Boolean).length > 8, 'high has them');
});

test('the retail values are settings the engine has', { ...opts, ...(existsSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg')) ? {} : { skip: 'openmw/ is not part of the server image' }) }, async () => {
  const m = await lib();
  const known = new Set<string>();
  let section = '';
  for (const line of readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8').split('\n')) {
    const h = /^\[(.+)\]/.exec(line), k = /^([^#=]+?) *=/.exec(line);
    if (h) section = h[1]!; else if (k) known.add(`${section}/${k[1]}`);
  }
  for (const [s, k] of m.RETAIL_SETTINGS) assert.ok(known.has(`${s}/${k}`), `[${s}] ${k}`);
});

test('the plan: retail first, one hour, the room last, under 40 minutes; the scenario and its row exist', opts, async () => {
  const m = await lib();
  const p = m.sheetPlan();
  assert.deepEqual(p.boots.map((b: Any) => b.name), ['retail', 'high', 'mid', 'low']);
  assert.ok(m.VIEWS[p.views.at(-1)].interior && p.views.slice(0, -1).every((v: string) => m.VIEWS[v].pose && m.VIEWS[v].region));
  assert.ok(m.sheetMinutes(p) < 40, `${m.sheetMinutes(p)} min`);
  assert.deepEqual(m.sheetPlan({ boots: ['low'], views: ['crowns'] }).views, ['crowns']);
  assert.throws(() => m.sheetPlan({ boots: ['retial'] }), /unknown boot retial/);
  assert.throws(() => m.sheetPlan({ views: ['tree'] }), /unknown view tree/);
  assert.equal(p.boots[0].renderer, 'webgl2', 'its shaders are not in the WebGPU bake');
  srcMatch(readFileSync(join(WB, 'mp-scenarios', 's2145-retail-sheet.mjs'), 'utf8'), /newDocScript: boot\.hook \? retailHook\(\) : undefined/);
  srcMatch(readFileSync(join(WB, 'mp-scenarios', 'JOURNEY.md'), 'utf8'), /^\| s2145 \| s2145-retail-sheet\.mjs \|/m);
});

test('the sheet names the left side for what it is; the darkness of a picture leaves the HUD out', opts, async () => {
  const m = await lib();
  const html: string = m.retailSheet({ retail: { crowns: { file: 'retail-crowns.png', renderer: 'webgl2', darkness: { mean: 80, black: 1, dark: 2.5 } } } });
  assert.match(html, /The left column is our engine imitating retail\. It is not a picture of the original program\./);
  assert.equal(html.match(/<b>Our engine imitating retail \(not the original program\)<\/b>/g)!.length, Object.keys(m.VIEWS).length, 'under every left picture');
  assert.match(html, /nearly black 2\.5% of the picture, black 1%/);
  const w = 10, h = 10, data = new Uint8Array(w * h * 3).fill(100);
  data.fill(0, 0, w * 2 * 3); // two rows black
  data.fill(12, w * 2 * 3, w * 4 * 3); // two nearly
  data.fill(0, w * 8 * 3); // the HUD's strip
  assert.deepEqual(m.darkness({ width: w, height: h, data }), { mean: 53, black: 25, dark: 50 });
});

test('OT3-2521: a minimap or a world map cell painted in the haze is nearly white, one as retail draws it is not', opts, async () => {
  const m = await lib();
  const w = 200, h = 100, data = new Uint8Array(w * h * 3).fill(224);
  assert.equal(m.minimapLight({ width: w, height: h, data }), 224);
  for (let y = h - 75; y < h - 15; y++) data.fill(31, (y * w + w - 75) * 3, (y * w + w - 15) * 3);
  assert.equal(m.minimapLight({ width: w, height: h, data }), 31, 'the corner only, the picture around it is bright');
  assert.ok(31 < m.MAP_LIGHT_MAX && 135 > m.MAP_LIGHT_MAX, 'between the darkest hazed map and the brightest good one of 2026-12-22');
  const tile = (level: number): string => {
    const b = Buffer.alloc(18 * 18 * 2);
    for (let i = 0; i < 300; i++) b.writeUInt16BE(0x8000 | level << 10 | level << 5 | level, i * 2); // the last 24 pixels unpainted
    return b.toString('base64');
  };
  assert.equal(m.tileLight(tile(28)), 230);
  assert.equal(m.tileLight(tile(4)), 33);
  assert.equal(m.tileLight(''), null);
});
