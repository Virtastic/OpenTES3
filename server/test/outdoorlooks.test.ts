// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1065: the outdoor looks (play/index.html omwOutdoorLooks): each is on for its tiers, off for a
// capped integrated GPU when it says so, off with ?x=0, on with ?x=1, off for everyone with [fx] off, and
// named in fx= telemetry when it is on. The page's own settings block is run as it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withPageFns } from './pagecut';
import { FX_EFFECTS } from '../src/config';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = (): Any => {
  const m = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html);
  assert.ok(m, 'RENDERER block present');
  return new Function(`${m[1]}; return { omwOutdoorLooks, omwFxFromSettings, omwFxTelemetry };`)();
};
/** The settings.cfg the page writes: "Section/key" -> value, and fx = what telemetry would name. */
function boot(search: string, { gl = '', off = [] as string[] } = {}): { cfg: Map<string, string>; fx: Record<string, boolean> } {
  const at = html.indexOf('var rW = (typeof window!=='), end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Record<string, unknown> = {
    window: { __omwGlRenderer: gl, __omwFxOff: off }, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {}, StreamFS: { applySetting: (c: string) => c, engineOpts: () => [] },
  };
  const head = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html)?.[1] ?? ''; // OMW_FX_EFFECTS, which the [fx] off list needs
  vm.runInNewContext(`${head}\n${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  const cfg = new Map<string, string>();
  let sec = '';
  for (const raw of String(ctx.__out).split('\n')) {
    const m = /^\[(.+)\]$/.exec(raw.trim());
    if (m) { sec = m[1] ?? ''; continue; }
    const eq = raw.indexOf('=');
    if (eq > 0) cfg.set(`${sec}/${raw.slice(0, eq).trim()}`, raw.slice(eq + 1).trim());
  }
  return { cfg, fx: lib().omwFxFromSettings(String(ctx.__out)) };
}
const IGPU = 'ANGLE (Intel, Intel(R) UHD Graphics 630, OpenGL 4.6)';

/** name -> the setting it writes, its value when on, the tiers it is on for, and whether a capped iGPU keeps it. */
const LOOKS: Record<string, { key: string; on: string | Record<string, string>; tiers: string[]; igpu: boolean }> = {
  distland: { key: 'Terrain/composite map resolution', on: '1024', tiers: ['high'], igpu: false },
  seastate: { key: 'Water/web sea state', on: { low: '1', mid: '2', high: '2' }, tiers: [], igpu: true }, // off until the maintainer's yes (A/B first)
  shore: { key: 'Water/web shore tint', on: 'true', tiers: ['mid', 'high'], igpu: true },
  stars: { key: 'Shaders/web star field', on: 'true', tiers: ['mid', 'high'], igpu: true },
  grasstint: { key: 'Groundcover/web ground tint', on: 'true', tiers: [], igpu: true }, // off until the maintainer's yes
};

test('the page and this file name the same outdoor looks, and the server can switch each off', opts, () => {
  assert.deepEqual(Object.keys(lib().omwOutdoorLooks()), Object.keys(LOOKS));
  for (const name of Object.keys(LOOKS)) assert.ok((FX_EFFECTS as readonly string[]).includes(name), `${name} is in FX_EFFECTS`);
});

for (const [name, l] of Object.entries(LOOKS)) {
  test(`${name}: tiers ${l.tiers.join('+')}, ?${name}=0|1, the [fx] off list, an integrated GPU, fx=`, opts, () => {
    for (const tier of ['low', 'mid', 'high']) {
      const want = l.tiers.includes(tier), on = typeof l.on === 'string' ? l.on : l.on[tier];
      const b = boot(`?stream&tier=${tier}`);
      assert.equal(b.cfg.get(l.key) === on, want, `${tier}: ${l.key} = ${b.cfg.get(l.key)}`);
      assert.equal(b.fx[name], want, `${tier}: fx`);
      assert.equal(boot(`?stream&tier=${tier}&${name}=0`).fx[name], false, `${tier} ?${name}=0`);
      assert.equal(boot(`?stream&tier=${tier}&${name}=1`).cfg.get(l.key), on, `${tier} ?${name}=1`);
      assert.equal(boot(`?stream&tier=${tier}`, { off: [name] }).fx[name], false, `${tier} [fx] off`);
    }
    // deviceMemory 8 is high; the same machine with an integrated GPU is capped (omwTierGpuCap).
    assert.equal(boot('?stream').fx[name], l.tiers.includes('high'));
    assert.equal(boot('?stream', { gl: IGPU }).fx[name], l.igpu && l.tiers.includes('high'), 'integrated GPU');
    assert.match(lib().omwFxTelemetry({ [name]: true }, 'chrome'), new RegExp(` fx=${name} `));
  });
}

test('distland (OT3-2065): the three values move together, the QA switches win, the other tiers keep theirs', opts, () => {
  const v = (q: string) => { const c = boot(q).cfg; return [c.get('Terrain/composite map resolution'), c.get('Terrain/lod factor'), c.get('Terrain/object paging min size')]; };
  assert.deepEqual(v('?stream&tier=high'), ['1024', '1.25', '0.003']);
  assert.deepEqual(v('?stream&tier=high&distland=0'), [undefined, '1.0', '0.005']);
  assert.deepEqual(v('?stream&tier=mid'), [undefined, '1.0', '0.01']);
  assert.deepEqual(v('?stream&tier=low'), [undefined, '1.0', '0.02']);
  assert.deepEqual(v('?stream&tier=high&compres=512&lodfactor=2'), ['512', '2', '0.003']);
});
