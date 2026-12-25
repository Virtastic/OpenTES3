// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1517 IW1 (OT3-1065 rank 6b): interior water without the fake sun's glint, lit by the 4 nearest lamps.
// The lamp pick is pure (components/sceneutil/waterlamps.hpp), compiled for the host and run here; the page
// knob is run as the page runs it; the shader and the C++ wiring are checked by text (a bake proves the look).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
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
const lampsPath = join(engineDir, 'components', 'sceneutil', 'waterlamps.hpp');
const defaultsPath = join(engineDir, 'files', 'settings-default.cfg');
const waterFrag = join(engineDir, 'files', 'shaders', 'compatibility', 'water.frag');
const waterCpp = join(engineDir, 'apps', 'openmw', 'mwrender', 'water.cpp');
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

// "pick <interior 0|1> <enabled 0|1> <waterZ> <n> then n x (vx vy vz wz radius r g b)" -> "count i0 i1 ..." (input indices)
let exe: string | null | undefined;
function run(lines: string[]): string[] | null {
  if (exe === undefined) {
    exe = null;
    assert.ok(existsSync(lampsPath), 'components/sceneutil/waterlamps.hpp exists');
    const dir = mkdtempSync(join(tmpdir(), 'waterlamps-'));
    const src = join(dir, 'main.cpp');
    writeFileSync(src, `#include "${lampsPath}"
#include <cstdio>
using namespace SceneUtil::WaterLamps;
int main(){int in,en,n;float wz;while(std::scanf("%d %d %f %d",&in,&en,&wz,&n)==4){
 std::vector<Lamp> v(n);for(auto&l:v)std::scanf("%f %f %f %f %f %f %f %f",&l.mViewX,&l.mViewY,&l.mViewZ,&l.mWorldZ,&l.mRadius,&l.mR,&l.mG,&l.mB);
 Picked p=pick(v,wz,in!=0,en!=0);std::printf("%zu",p.mCount);
 for(std::size_t i=0;i<p.mCount;++i)for(int j=0;j<n;++j)if(p.mLamps[i].mViewX==v[j].mViewX&&p.mLamps[i].mViewZ==v[j].mViewZ){std::printf(" %d",j);break;}
 std::printf("\\n");}}
`);
    const out = join(dir, 'waterlamps');
    const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-O1', '-o', out, src], { encoding: 'utf8' });
    if (cc.error) return null; // no host compiler
    assert.equal(cc.status, 0, `waterlamps.hpp compiles: ${cc.stderr}`);
    exe = out;
  }
  if (!exe) return null;
  const r = spawnSync(exe, [], { input: lines.join('\n') + '\n', encoding: 'utf8' });
  assert.equal(r.status, 0);
  return r.stdout.trim().split('\n');
}
const lamp = (x: number, wz: number, radius = 300, c = 1) => `${x} 0 -${100 + x} ${wz} ${radius} ${c} ${c} ${c}`;

test('OT3-1517 IW1: exterior and the off switch pick nothing (stock shader path)', engine, (t) => {
  const out = run([`0 1 0 1 ${lamp(1, 50)}`, `1 0 0 1 ${lamp(1, 50)}`]);
  if (!out) return t.skip('no host compiler');
  assert.deepEqual(out, ['0', '0']);
});

test('OT3-1517 IW1: the 4 nearest lamps that reach the water, in the light manager order', engine, (t) => {
  // six lamps by distance 0..5; #2 is 400 above the water (radius 300: out), #4 is black (faded out)
  const six = [lamp(0, 50), lamp(10, 80), lamp(20, 400), lamp(30, -100), lamp(40, 0, 300, 0), lamp(50, 10), lamp(60, 20)];
  const out = run([`1 1 0 ${six.length} ${six.join(' ')}`, `1 1 0 2 ${lamp(5, 0)} ${lamp(0, 0, 900)}`]);
  if (!out) return t.skip('no host compiler');
  assert.equal(out[0], '4 0 1 3 5');
  assert.equal(out[1], '2 1 0', 'a bigger radius sorts first, as the light manager sorts');
});

test('OT3-1517 IW1: on by default, ?iwglint=0 writes the one-boot off, the key is a real setting', page, () => {
  const defaults = parseCfg(readFileSync(defaultsPath, 'utf8'));
  assert.equal(defaults.get('Water')?.get('web interior lamp glint'), 'true');
  assert.equal(pageSettings('?tier=mid').get('Water')!.get('web interior lamp glint'), undefined);
  assert.equal(pageSettings('?tier=mid&iwglint=0').get('Water')!.get('web interior lamp glint'), 'false');
  assert.equal(pageSettings('?tier=mid&iwglint=01').get('Water')!.get('web interior lamp glint'), undefined);
});

test('OT3-1517 IW1: water.frag drops the sun glint indoors and loops at most 4 lamps; water.cpp feeds them', engine, () => {
  const frag = readFileSync(waterFrag, 'utf8');
  srcMatch(frag, /uniform float waterInterior;/);
  srcMatch(frag, /uniform vec4 waterLights\[4\];/);
  srcMatch(frag, /for \(int i = 0; i < 4; \+\+i\)/);
  srcMatch(frag, /if \(waterInterior > 0\.5\)\s*sunSpec\.a = 0\.0;/);
  srcMatch(frag, /waterInterior > 0\.5 \? waterLampSpecular\(lampViewPos, lampViewNormal\)\s*: doSpecularLighting\(gl_FragCoord\.xy, lampViewPos, lampViewNormal\)/);
  const loop = frag.slice(frag.indexOf('vec3 waterLampSpecular('), frag.indexOf('void main(void)'));
  srcNoMatch(loop, /texture|sample/i, 'no texture sampling inside the lamp loop (FXC)');
  const cpp = readFileSync(waterCpp, 'utf8');
  srcMatch(cpp, /Settings::water\(\)\.mWebInteriorLampGlint/);
  srcMatch(cpp, /getLightsInViewSpace\(cv, view, frame\)/);
  srcMatch(cpp, /stateset->getUniform\("waterLightCount"\)->set/);
});

test('OT3-2699: open-air Mournhold keeps the sun on its water (an interior with a sky is not under a roof)', engine, () => {
  const cpp = readFileSync(waterCpp, 'utf8');
  srcMatch(cpp, /mUnderRoof = isInterior && !store->getCell\(\)->isQuasiExterior\(\);/);
  srcMatch(cpp, /const bool interior = mWater->isUnderRoof\(\);/);
  srcNoMatch(cpp, /mWater->isInterior\(\)/);
});
