// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-917: the web build's graphics defaults, run as the page runs them. index.html builds the
// engine's defaults layer (settings.cfg) per quality tier; this lifts that block out of the page,
// runs it in a vm for each tier, and checks the values that decide how the world looks.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withPageFns } from './pagecut';

const root = fileURLToPath(new URL('../../', import.meta.url));
const indexPath = join(root, 'play', 'index.html');
const defaultsPath = join(root, 'openmw', 'files', 'settings-default.cfg');
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const both = existsSync(indexPath) && existsSync(defaultsPath) ? {} : { skip: 'play/ or openmw/ is not part of the server image' };

type Cfg = Map<string, Map<string, string>>;

function parseCfg(text: string): Cfg {
  const out: Cfg = new Map();
  let sec = '';
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { sec = m[1] ?? ''; if (!out.has(sec)) out.set(sec, new Map()); continue; }
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    out.get(sec)!.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return out;
}

/** The page's settings block, from the render size to the settings.cfg write, run as it is. */
function pageSettings(search: string, opts: { mp?: boolean; memGb?: number } = {}): Cfg {
  const html = readFileSync(indexPath, 'utf8');
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const src = html.slice(at, end);
  const ctx: Record<string, unknown> = {
    window: {},
    navigator: { deviceMemory: opts.memGb ?? 8, hardwareConcurrency: 8 },
    location: { search },
    ENV: opts.mp ? { OPENMW_MP_URL: 'wss://x/w/vvardenfell' } : {},
    append: () => {},
    StreamFS: { engineOpts: () => [], applySetting: (s: string) => s },
  };
  vm.runInNewContext(`${withPageFns(html, src)}\nthis.__out = settingsCfg;`, ctx);
  return parseCfg(String(ctx.__out));
}

const num = (cfg: Cfg, sec: string, key: string): number => {
  const v = cfg.get(sec)?.get(key);
  assert.ok(v !== undefined, `[${sec}] ${key} is set`);
  return Number(v);
};

// The engine half of the land fog (openmw/apps/openmw/mwrender/webfog.hpp), compiled for the host
// and run with the values the page writes: the weather's dlFactor/dlOffset as weather.cpp passes
// them (Clear 1.0/0, Foggy 0.2/30, Ashstorm 0.2/50, Blizzard 0.16/70; offset / 100).
const webfogPath = join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'webfog.hpp');
const fogmgrPath = join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'fogmanager.cpp');
let fogExe: string | null | undefined;
function engineFog(start: number, end: number, dlFactor: number, dlOffset: number, vd: number): { start: number; end: number } | null {
  if (fogExe === undefined) {
    fogExe = null;
    const dir = mkdtempSync(join(tmpdir(), 'webfog-'));
    const src = join(dir, 'webfog.cpp');
    writeFileSync(src, `#include "${webfogPath}"\n#include <cstdio>\nint main(){float s,e,f,o,v;while(std::scanf("%f %f %f %f %f",&s,&e,&f,&o,&v)==5){auto r=MWRender::WebFog::distantLandFog(s,e,f,o,v);std::printf("%.3f %.3f\\n",r.mStart,r.mEnd);}}\n`);
    const exe = join(dir, 'webfog');
    const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-O1', '-o', exe, src], { encoding: 'utf8' });
    if (cc.error) return null; // no host compiler
    assert.equal(cc.status, 0, `webfog.hpp compiles: ${cc.stderr}`);
    fogExe = exe;
  }
  if (!fogExe) return null;
  const r = spawnSync(fogExe, [], { input: `${start} ${end} ${dlFactor} ${dlOffset} ${vd}\n`, encoding: 'utf8' });
  assert.equal(r.status, 0);
  const [s, e] = r.stdout.trim().split(' ').map(Number);
  return { start: s!, end: e! };
}
const engineSrc = existsSync(fogmgrPath) && existsSync(indexPath)
  ? {} : { skip: 'play/ or openmw/ is not part of the server image' };
// weather.cpp's addWeather list, all ten (dlFactor, dlOffset / 100).
const WEATHERS: Record<string, [number, number]> = {
  clear: [1.0, 0], cloudy: [0.9, 0], foggy: [0.2, 0.3], overcast: [0.7, 0], rain: [0.5, 0.1], thunderstorm: [0.5, 0.2],
  ashstorm: [0.2, 0.5], blight: [0.2, 0.6], snow: [0.5, 0.4], blizzard: [0.16, 0.7],
};
const THICK = ['foggy', 'ashstorm', 'blight', 'blizzard'];

function tierFog(search: string): { vd: number; start: number; end: number } {
  const cfg = pageSettings(search, { mp: true });
  assert.equal(cfg.get('Fog')!.get('use distant fog'), 'true');
  return { vd: num(cfg, 'Camera', 'viewing distance'), start: num(cfg, 'Fog', 'distant land fog start'), end: num(cfg, 'Fog', 'distant land fog end') };
}

test('every tier writes the same land fog reference, so the tier does not decide how far a weather lets you see', page, () => {
  const ref = tierFog('?tier=high');
  assert.deepEqual([ref.start, ref.end], [18432, 24576], 'the OT3-958 reference (s990: 16384 hid near objects in Foggy)');
  for (const tier of ['low', 'mid']) {
    const t = tierFog(`?tier=${tier}`);
    assert.deepEqual([t.start, t.end], [ref.start, ref.end], `${tier} writes high's reference`);
  }
});

for (const tier of ['low', 'mid', 'high']) {
  test(`${tier}: in clear weather the engine ends the land fog at the tier's view distance`, engineSrc, (t) => {
    const p = tierFog(`?tier=${tier}`);
    const r = engineFog(p.start, p.end, ...WEATHERS['clear']!, p.vd);
    if (!r) return t.skip('no host C++ compiler');
    assert.ok(Math.abs(r.end - p.vd) < 0.5, `fog end ${r.end} == view distance ${p.vd} (else the far plane cuts the land unfogged)`);
    assert.ok(Math.abs(r.start - p.vd * 0.75) < 0.5, `fog start ${r.start} == 0.75 x ${p.vd}: the near scene stays clear`);
    for (const w of Object.keys(WEATHERS)) {
      const x = engineFog(p.start, p.end, ...WEATHERS[w]!, p.vd)!;
      assert.ok(x.end <= p.vd + 0.5, `${w}: fog end ${x.end} within the ${p.vd} vista`);
      assert.ok(x.start < x.end, `${w}: fog start ${x.start} < end ${x.end}`);
    }
  });
}

test('a thick weather is the same fog on every tier (low saw half as far as high in an ashstorm)', engineSrc, (t) => {
  for (const w of THICK) {
    const got = ['low', 'mid', 'high'].map((tier) => {
      const p = tierFog(`?tier=${tier}`);
      return engineFog(p.start, p.end, ...WEATHERS[w]!, p.vd);
    });
    if (!got[0]) return t.skip('no host C++ compiler');
    for (const g of got) assert.deepEqual(g, got[2], `${w}: low/mid/high ${JSON.stringify(got)}`);
  }
  // Ashstorm at the reference: 0.2 x (1 - 0.5) x 24576 (OT3-958; 1638.4 at the old 16384).
  const p = tierFog('?tier=low');
  assert.ok(Math.abs(engineFog(p.start, p.end, ...WEATHERS['ashstorm']!, p.vd)!.end - 2457.6) < 0.5);
});

test('OT3-958: at the 24576 reference each weather\'s land fog ends at dlFactor x (1 - dlOffset) x 24576, up to the tier\'s view distance', engineSrc, (t) => {
  // Unclipped ends (upstream's 40960 in brackets): Foggy 3440.6 (5734) ~48 m at Seyda Neen, was 2294
  // (~32 m) at 16384; Ashstorm 2457.6 (4096), Blight 1966.1 (3277), Blizzard 1179.6 (1966).
  const END: Record<string, number> = {
    clear: 24576, cloudy: 22118.4, foggy: 3440.64, overcast: 17203.2, rain: 11059.2, thunderstorm: 9830.4,
    ashstorm: 2457.6, blight: 1966.08, snow: 7372.8, blizzard: 1179.648,
  };
  for (const tier of ['low', 'mid', 'high']) {
    const p = tierFog(`?tier=${tier}`);
    for (const w of Object.keys(WEATHERS)) {
      const r = engineFog(p.start, p.end, ...WEATHERS[w]!, p.vd);
      if (!r) return t.skip('no host C++ compiler');
      const want = Math.min(END[w]!, p.vd);
      assert.ok(Math.abs(r.end - want) < 0.5, `${tier} ${w}: fog end ${r.end}, want ${want}`);
    }
  }
});

// OT3-986 / OT3-1008: the dynamic view distance (scripts/mp/viewdistctl.lua) moves between the
// tier's ceiling and floorOf(ceiling) = min(ceiling, max(MIN_FLOOR, ceiling / 2)), and webfog.hpp
// clips a weather's fog to it. A weather whose fog ends inside the floor never moves with it.
const ctlPath = join(root, 'openmw', 'files', 'data', 'scripts', 'mp', 'viewdistctl.lua');
test('OT3-958: the thick weathers\' fog never moves with the dynamic view distance; the lighter weathers that end past the floor follow it', existsSync(ctlPath) ? engineSrc : { skip: 'openmw/ is not part of the server image' }, (t) => {
  const lua = readFileSync(ctlPath, 'utf8');
  const minFloor = Number(/^M\.MIN_FLOOR = (\d+)/m.exec(lua)?.[1]);
  srcMatch(lua, /math\.min\(ceiling, math\.max\(M\.MIN_FLOOR, ceiling \* 0\.5\)\)/, 'floorOf as this test models it');
  assert.equal(minFloor, 4096);
  // Which weathers' fog follows the distance somewhere in [floor, ceiling]. At the old 16384
  // reference high's list stopped at overcast (rain ended at 7373, under high's 8192 floor).
  // Row 36 (maintainer 2026-12-10): high's ceiling is 24576, so its floor is 12288 and rain and
  // thunderstorm end inside it again: high's list stops at overcast.
  const FOLLOWS: Record<string, string[]> = {
    high: ['clear', 'cloudy', 'overcast'],
    mid: ['clear', 'cloudy', 'overcast', 'rain', 'thunderstorm', 'snow'],
    low: ['clear', 'cloudy', 'overcast', 'rain', 'thunderstorm', 'snow'],
  };
  for (const tier of ['low', 'mid', 'high']) {
    const p = tierFog(`?tier=${tier}`);
    const floor = Math.min(p.vd, Math.max(minFloor, p.vd * 0.5));
    const follows: string[] = [];
    for (const w of Object.keys(WEATHERS)) {
      const top = engineFog(p.start, p.end, ...WEATHERS[w]!, p.vd);
      if (!top) return t.skip('no host C++ compiler');
      let moved = false;
      for (let vd = p.vd; vd >= floor; vd -= 1024) {
        const r = engineFog(p.start, p.end, ...WEATHERS[w]!, vd)!;
        if (Math.abs(r.end - top.end) > 0.5 || Math.abs(r.start - top.start) > 0.5) moved = true;
      }
      if (engineFog(p.start, p.end, ...WEATHERS[w]!, floor)!.end < top.end - 0.5) moved = true;
      if (moved) follows.push(w);
    }
    assert.deepEqual(follows, FOLLOWS[tier], `${tier} (vd ${p.vd}, floor ${floor})`);
    for (const w of THICK) assert.ok(!follows.includes(w), `${tier}: ${w} keeps its fog whatever the controller picks`);
  }
});

test('a view distance the player picks (Options slider, or ?vd=N) still ends the land in fog', engineSrc, (t) => {
  const p = tierFog('?tier=high');
  for (const vd of [6000, 10000, 16384]) {
    const r = engineFog(p.start, p.end, ...WEATHERS['clear']!, vd);
    if (!r) return t.skip('no host C++ compiler');
    assert.ok(Math.abs(r.end - vd) < 0.5 && Math.abs(r.start - 0.75 * vd) < 0.5, `vd ${vd}: ${JSON.stringify(r)}`);
  }
  const q = tierFog('?tier=low&vd=10000');
  assert.equal(q.vd, 10000);
  const r = engineFog(q.start, q.end, ...WEATHERS['clear']!, q.vd)!;
  assert.ok(Math.abs(r.end - 10000) < 0.5 && Math.abs(r.start - 7500) < 0.5);
});

test('?fogend=N moves the reference (QA A/B of a weather\'s visibility)', page, () => {
  const p = tierFog('?tier=mid&fogend=24000');
  assert.deepEqual([p.start, p.end], [18000, 24000]);
});

test('the web FogManager clips the weather\'s land fog through WebFog::distantLandFog with the live view distance', engineSrc, () => {
  const src = readFileSync(fogmgrPath, 'utf8');
  const body = src.slice(src.indexOf('void FogManager::configure(float viewDistance, float fogDepth'), src.indexOf('float FogManager::getFogStart'));
  const web = body.slice(body.indexOf('#ifdef __EMSCRIPTEN__'), body.indexOf('#else'));
  srcMatch(web, /WebFog::distantLandFog\(Settings::fog\(\)\.mDistantLandFogStart,\s*Settings::fog\(\)\.mDistantLandFogEnd, dlFactor, dlOffset, viewDistance\)/);
  srcMatch(web, /mLandFogStart = WebFog::earlyFogStart\(\s*land, [^;]*;\s*mLandFogEnd = land\.mEnd;/);
  // The weather (weather.cpp) passes the fog's view distance: RenderingManager::mViewDistance as it
  // glides (OT3-1047), which the Options slider moves (snapping).
  const rm = readFileSync(join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), 'utf8');
  srcMatch(rm, /mFog->configure\(mFogViewDistance\.mInit \? mFogViewDistance\.mCur : mViewDistance, fogDepth, underwaterFog, dlFactor, dlOffset, color, hazeHeight\);/);
});

test('?modernfog=0 still turns the distant fog off', page, () => {
  const cfg = pageSettings('?tier=mid&modernfog=0', { mp: true });
  assert.equal(cfg.get('Fog')!.get('use distant fog'), 'false');
  assert.equal(cfg.get('Fog')!.has('distant land fog end'), false);
});

test('the composite-map A/B knobs write nothing by default and the engine key when asked', page, () => {
  for (const tier of ['low', 'mid', 'high']) {
    const t = pageSettings(`?tier=${tier}`, { mp: true }).get('Terrain')!;
    assert.equal(t.get('composite map level'), tier === 'mid' ? '1' : undefined, `${tier}: composite map level (sharpland, OT3-3724, is on for medium)`);
    // OT3-2065: high's distant land writes 1024; the other tiers keep the engine's 512.
    assert.equal(t.get('composite map resolution'), tier === 'high' ? '1024' : undefined, `${tier}: composite map resolution`);
  }
  const ab = pageSettings('?tier=high&complevel=1&compres=1024', { mp: true }).get('Terrain')!;
  assert.equal(ab.get('composite map level'), '1');
  assert.equal(ab.get('composite map resolution'), '1024');
  assert.equal(pageSettings('?tier=low&complevel=-1', { mp: true }).get('Terrain')!.get('composite map level'), '-1');
});

test('OT3-925: the WebGL2 sun flash and glare are the engine default; ?sunglare=0 turns them off for one boot', both, () => {
  // The maintainer's call (2026-11-30): on by default, so no tier writes the key and the engine
  // default (settings-default.cfg: true) stands.
  const defaults = parseCfg(readFileSync(defaultsPath, 'utf8'));
  assert.equal(defaults.get('Video')!.get('web sun glare'), 'true', 'the engine default is on');
  for (const tier of ['low', 'mid', 'high']) {
    for (const mp of [false, true]) {
      const v = pageSettings(`?tier=${tier}`, { mp }).get('Video')!;
      assert.equal(v.has('web sun glare'), false, `${tier}${mp ? ' mp' : ''}: the engine default (on) stands`);
    }
  }
  for (const search of ['?sunglare=0', '?tier=low&sunglare=0', '?sunglare=0&tier=high']) {
    assert.equal(pageSettings(search, { mp: true }).get('Video')!.get('web sun glare'), 'false', search);
  }
  for (const search of ['?sunglare=1', '?tier=low&sunglare=1', '?sunglare=1&tier=high']) {
    assert.equal(pageSettings(search, { mp: true }).get('Video')!.get('web sun glare'), 'true', search);
  }
  // Only the exact switch: anything else leaves the default alone.
  for (const search of ['?sunglare=10', '?sunglare=01', '?nosunglare=0', '?tier=mid&sunglare=']) {
    assert.equal(pageSettings(search, { mp: true }).get('Video')!.has('web sun glare'), false, search);
  }
});

test('OT3-811: ?terraindiag=1 turns the composite-map readback on for one boot; nothing is written without it', page, () => {
  for (const tier of ['low', 'mid', 'high']) {
    for (const mp of [false, true]) {
      const t = pageSettings(`?tier=${tier}`, { mp }).get('Terrain')!;
      assert.equal(t.has('web composite check'), false, `${tier}${mp ? ' mp' : ''}: the engine default (off) stands`);
    }
  }
  for (const search of ['?terraindiag=1', '?tier=high&terraindiag=1', '?terraindiag=1&tier=low&complevel=3']) {
    assert.equal(pageSettings(search, { mp: true }).get('Terrain')!.get('web composite check'), 'true', search);
  }
  for (const search of ['?terraindiag=0', '?terraindiag=10', '?noterraindiag=1', '?tier=mid&terraindiag=']) {
    assert.equal(pageSettings(search, { mp: true }).get('Terrain')!.has('web composite check'), false, search);
  }
});

test('every key the page writes is a real engine setting in its section', both, () => {
  const defaults = parseCfg(readFileSync(defaultsPath, 'utf8'));
  for (const search of ['?tier=low', '?tier=mid', '?tier=high&aa=4&rs=0.5', '?tier=mid&complevel=1&compres=1024&fogend=24000', '?tier=low&sunglare=1', '?tier=mid&sunglare=0', '?tier=high&terraindiag=1']) {
    for (const mp of [false, true]) {
      const cfg = pageSettings(search, { mp });
      for (const [sec, kv] of cfg) {
        for (const key of kv.keys()) {
          assert.ok(defaults.get(sec)?.has(key), `[${sec}] ${key} (${search}${mp ? ', mp' : ''}) exists in settings-default.cfg`);
        }
      }
    }
  }
});

test('finding 1040: single player keeps the navigation mesh of the places left behind in a cache the machine can afford (low 32 MB, mid 64 MB; finding 2794: high 64 MB too, the engine\'s 256 MB with 16 GB or more)', both, () => {
  const engine = Number(parseCfg(readFileSync(defaultsPath, 'utf8')).get('Navigator')?.get('max nav mesh tiles cache size'));
  assert.equal(engine, 268435456, 'the engine default this is measured against');
  for (const mp of [true, false]) {
    const got = (tier: string) => pageSettings(`?tier=${tier}`, { mp }).get('Navigator')?.get('max nav mesh tiles cache size');
    assert.equal(got('low'), String(32 * 1048576));
    assert.equal(got('mid'), String(64 * 1048576));
    assert.equal(got('high'), String(64 * 1048576), 'Chrome says 8 for every machine from 8 GB on');
    assert.equal(pageSettings('?tier=high', { mp, memGb: 32 }).get('Navigator')?.has('max nav mesh tiles cache size') ?? false, false, 'a machine that says 32 GB keeps the engine\'s');
    assert.equal(pageSettings('?tier=low', { mp, memGb: 32 }).get('Navigator')?.get('max nav mesh tiles cache size'), String(32 * 1048576), 'low asked for on a big machine stays low');
    // The mesh itself stays on: single player's people walk by it, and online the two rooms of character creation.
    for (const tier of ['low', 'mid', 'high']) assert.equal(pageSettings(`?tier=${tier}`, { mp }).get('Navigator')?.has('enable') ?? false, false);
  }
});

test('OT3-1654: the low tier keeps 24 MB of decoded sounds by the engine\'s count (the browser holds twice that); mid and high keep the engine\'s 64', both, () => {
  const sound = parseCfg(readFileSync(defaultsPath, 'utf8')).get('Sound')!;
  assert.deepEqual([sound.get('buffer cache min'), sound.get('buffer cache max')], ['56', '64'], 'the engine defaults');
  for (const mp of [true, false]) {
    const low = pageSettings('?tier=low', { mp }).get('Sound');
    assert.deepEqual([low?.get('buffer cache min'), low?.get('buffer cache max')], ['16', '24']);
    for (const tier of ['mid', 'high']) assert.equal(pageSettings(`?tier=${tier}`, { mp }).get('Sound')?.has('buffer cache max') ?? false, false, tier);
  }
});
