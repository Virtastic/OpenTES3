// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1065 rank 6: the original game's clamps and distances on the web build (OT3-1194, OT3-1326,
// OT3-1269, OT3-1171, OT3-1188, OT3-1312). The engine half is pure (components/sceneutil/webclamps.hpp):
// it is compiled for the host and run here. The page half is run as the page runs it, and the shader
// half is checked by text (one bake proves the look; s990 stills, see the ticket).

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
const engineDir = join(root, 'openmw');
const clampsPath = join(engineDir, 'components', 'sceneutil', 'webclamps.hpp');
const defaultsPath = join(engineDir, 'files', 'settings-default.cfg');
const shaders = join(engineDir, 'files', 'shaders');
const engine = existsSync(engineDir) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(indexPath) && existsSync(engineDir) ? {} : { skip: 'play/ or openmw/ is not part of the server image' };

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
function pageSettings(search: string): Cfg {
  const html = readFileSync(indexPath, 'utf8');
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Record<string, unknown> = {
    window: {}, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {},
    StreamFS: { engineOpts: () => [], applySetting: (s: string) => s },
  };
  vm.runInNewContext(`${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  return parseCfg(String(ctx.__out));
}

// One host program runs every pure function on stdin lines: "<fn> args...".
let exe: string | null | undefined;
function run(lines: string[]): string[] | null {
  if (exe === undefined) {
    exe = null;
    assert.ok(existsSync(clampsPath), 'components/sceneutil/webclamps.hpp exists');
    const dir = mkdtempSync(join(tmpdir(), 'webclamps-'));
    const src = join(dir, 'main.cpp');
    writeFileSync(src, `#include "${clampsPath}"
#include <cstdio>
#include <cstring>
#include <string>
using namespace SceneUtil::WebClamps;
int main(){char fn[64];while(std::scanf("%63s",fn)==1){
 if(!std::strcmp(fn,"boost")){float l,m;std::scanf("%f %f",&l,&m);std::printf("%.4f\\n",interiorFogBoost(l,m));}
 else if(!std::strcmp(fn,"uw")){float v,u;std::scanf("%f %f",&v,&u);auto r=classicUnderwaterFog(v,u);std::printf("%.3f %.3f\\n",r.mStart,r.mEnd);}
 else if(!std::strcmp(fn,"reach")){float r,m;std::scanf("%f %f",&r,&m);std::printf("%.4f %.1f\\n",modellessReach(r,m),sModellessConstantAttenuation);}
 else if(!std::strcmp(fn,"cap")){float p,b;std::scanf("%f %f",&p,&b);std::printf("%.5f\\n",dayCapPoint(p,b));}
 else if(!std::strcmp(fn,"level")){int l,s,f;std::scanf("%d %d %d",&l,&s,&f);std::printf("%.0f\\n",dayCapLevel(l,s,f));}
 else if(!std::strcmp(fn,"lit")){char p[256];std::scanf("%255s",p);std::printf("%.2f\\n",selfLitParticleLevel(p));}
}}
`);
    const out = join(dir, 'webclamps');
    const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-O1', '-o', out, src], { encoding: 'utf8' });
    if (cc.error) return null; // no host compiler
    assert.equal(cc.status, 0, `webclamps.hpp compiles: ${cc.stderr}`);
    exe = out;
  }
  if (!exe) return null;
  const r = spawnSync(exe, [], { input: lines.join('\n') + '\n', encoding: 'utf8' });
  assert.equal(r.status, 0);
  return r.stdout.trim().split('\n');
}

test('OT3-1194 F2: the interior fog colour follows the ambient floor, at most 3x; black and bright rooms keep theirs', engine, (t) => {
  const out = run(['boost 0.125 0.25', 'boost 0.05 0.25', 'boost 0 0.25', 'boost 0.3 0.25', 'boost 0.25 0.25']);
  if (!out) return t.skip('no host compiler');
  assert.deepEqual(out.map(Number), [2, 3, 1, 1, 1]);
});

test('OT3-1326 U1: Morrowind underwater range, the view distance capped at 7168', engine, (t) => {
  const out = run(['uw 16384 0.5', 'uw 4096 0.25', 'uw 16384 0']);
  if (!out) return t.skip('no host compiler');
  assert.deepEqual(out, ['3584.000 7168.000', '3072.000 4096.000', '7168.000 7168.000']);
});

test('OT3-1171: model-less lights take constant attenuation 1 and the record reach', engine, (t) => {
  const out = run(['reach 512 2', 'reach 300 1', 'reach 64 0.5']);
  if (!out) return t.skip('no host compiler');
  assert.deepEqual(out, ['256.0000 1.0', '300.0000 1.0', '64.0000 1.0']);
});

test('OT3-1269: the day cap leaves night lamps alone and rolls them off under full sun', engine, (t) => {
  const out = run(['cap 0.1 0.05', 'cap 2.0 0.2', 'cap 0.5 1.2', 'cap 0.5 1.0']);
  if (!out) return t.skip('no host compiler');
  const [night, hot, noon, edge] = out.map(Number);
  assert.ok(Math.abs(night! - 0.1) < 0.01, `a small sum at night stays about itself (${night})`);
  assert.ok(hot! <= 0.8 + 1e-6 && hot! > 0.7, `a hot spot rolls off below the headroom 0.8 (${hot})`);
  assert.equal(noon, 0, 'no headroom at noon: no lamp pool');
  assert.ok(edge! < 0.001, `sun + ambient at 1: nothing left (${edge})`);
});

test('OT3-2456: outdoors the whole light sum stops at 1 when asked, and never over the display curve', engine, (t) => {
  const out = run(['level 0 0 0', 'level 1 0 0', 'level 1 1 0', 'level 0 1 0', 'level 1 1 1']);
  if (!out) return t.skip('no host compiler');
  assert.deepEqual(out.map(Number), [0, 1, 2, 2, 1]);
  for (const tree of [shaders, join(root, 'fsroot', 'resources', 'shaders')]) {
    const clamp = readFileSync(join(tree, 'lib', 'light', 'clamp.glsl'), 'utf8');
    srcMatch(clamp, /#else\s*lighting = max\(lighting, 0\.0\);[^#]*if \(webDayCap > 1\.5\)\s*lighting = min\(lighting, vec3\(1\.0\)\);\s*#endif/);
    srcMatch(clamp, /mix\(point, capped, min\(webDayCap, 1\.0\)\)/, 'the lamps\' roll-off stays a share');
    assert.ok(clamp.indexOf('uniform float webDayCap;') < clamp.indexOf('void clampLighting'), 'declared before its first use');
  }
  const cpp = readFileSync(join(engineDir, 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), 'utf8');
  srcMatch(cpp, /setWebDayCap\(0\.f\);/, 'rooms keep their light');
  srcMatch(cpp, /dayCapLevel\(\s*Settings::shaders\(\)\.mWebLightDayCap, Settings::shaders\(\)\.mWebSunCap, WebScene::floatSceneActive\(\)\)/);
});

test('OT3-1312: the self-lit list matches normalised paths, with levels', engine, (t) => {
  const out = run(['lit meshes/r/atronach_fire.nif', 'lit meshes/r/ancestorghost.nif', 'lit meshes/r/dagothr.nif',
    'lit meshes/x/ex_gg_particles_01.nif', 'lit meshes/r/atronach_fire.nif.bak', 'lit meshes/e/magic_cast_dst.nif', 'lit r/atronach_fire.nif']);
  if (!out) return t.skip('no host compiler');
  assert.deepEqual(out.map(Number), [1, 0.7, 0.8, 1, 0, 0, 0]);
});

test('rank 6 page knobs: interior fog 7168 by default, one-boot switches off, every key a real setting', page, () => {
  const defaults = parseCfg(readFileSync(defaultsPath, 'utf8'));
  const base = pageSettings('?tier=mid');
  assert.equal(base.get('Fog')!.get('distant interior fog end'), '7168');
  assert.equal(pageSettings('?tier=mid&intfog=16384').get('Fog')!.get('distant interior fog end'), '16384');
  for (const [sec, key] of [['Fog', 'web classic underwater fog'], ['Fog', 'web interior fog boost'],
    ['Shaders', 'web light day cap'], ['Shaders', 'web modelless light clamp'], ['Shaders', 'web particle clamp'],
    ['Shaders', 'web self-lit particles'], ['Shaders', 'web white material'], ['Shaders', 'web rest unseen particles'], ['Shaders', 'web skip bare bones']] as const) {
    assert.equal(defaults.get(sec)?.get(key), 'true', `[${sec}] ${key} defaults true in settings-default.cfg`);
    assert.equal(base.get(sec)?.get(key), undefined, `[${sec}] ${key}: the page writes nothing by default`);
  }
  const off = pageSettings('?tier=mid&uwfog=0&fogboost=0&daycap=0&mlclamp=0&pclamp=0&selflit=0&whitemat=0&restparticles=0&barebones=0');
  assert.equal(off.get('Fog')!.get('web classic underwater fog'), 'false');
  assert.equal(off.get('Fog')!.get('web interior fog boost'), 'false');
  for (const key of ['web light day cap', 'web modelless light clamp', 'web particle clamp', 'web self-lit particles', 'web white material', 'web rest unseen particles', 'web skip bare bones'])
    assert.equal(off.get('Shaders')!.get(key), 'false', key);
  for (const [sec, kv] of off) for (const key of kv.keys())
    assert.ok(defaults.get(sec)?.has(key), `[${sec}] ${key} exists in settings-default.cfg`);
});

test('rank 6 shaders: particle clamp branch and the day cap on both lighting paths', engine, () => {
  const clamp = readFileSync(join(shaders, 'lib', 'light', 'clamp.glsl'), 'utf8');
  srcMatch(clamp, /#elif @particle && @webParticleClamp/);
  srcMatch(clamp, /uniform float webDayCap;/);
  srcMatch(clamp, /vec3 dayCapPoint\(vec3 point, vec3 sunBase\)/);
  const frag = readFileSync(join(shaders, 'lib', 'core', 'lighting_fragment_impl.glsl'), 'utf8');
  srcMatch(frag, /diffuseLight = sunDiffuse \+ dayCapPoint\(diffuseLight - sunDiffuse, sunDiffuse \+ sunAmbient \* roomShare\);/);
  for (const f of ['objects.vert', 'terrain.vert', 'groundcover.vert'])
    srcMatch(readFileSync(join(shaders, 'compatibility', f), 'utf8'), /pointDiffuse = dayCapPoint\(pointDiffuse, sunDiffuse \+ sunAmbient\);/, f);
});
