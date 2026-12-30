// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1009: every weather the engine builds has its Morrowind.ini fallbacks in every openmw.cfg
// the project ships: fsroot/openmw.cfg (baked into openmw.data: the browser), and
// openmw/files/openmw.cfg and openmw.cfg.local (the build tree's cfg: the sim peer's global config,
// server/Dockerfile.simpeer). Fallback::Map::getFloat returns 0 for a missing key, so a weather
// without them has a transition delta of 0 (WeatherManager::updateWeatherTransitions never ends a
// transition into it, and addWeatherTransition queues every later weather behind it: the sky is
// stuck for the session) and black sky, fog, ambient and sun colours. s1000 on webgpu-b7c6786:
// the ash storm never came, on both renderers. Skips when openmw/ or fsroot/ is absent (the server image).

import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const WEATHER_CPP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwworld', 'weather.cpp');
const CFGS = ['fsroot/openmw.cfg', 'openmw/files/openmw.cfg', 'openmw/files/openmw.cfg.local'];
const opts = existsSync(WEATHER_CPP) && CFGS.every((c) => existsSync(join(ROOT, c))) ? {} : { skip: 'openmw/ or fsroot/ is not part of the server image' };

/** The fallback= entries of a cfg: key -> value (the last one wins, as in Fallback::Map). */
function fallbacks(text: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const x = /^fallback=([^,]+),(.*)$/.exec(line.trim());
    if (x) m.set(x[1]!, x[2]!);
  }
  return m;
}

/** The weathers WeatherManager builds, in script-id order (weather.cpp addWeather("<Name>", ...)). */
function engineWeathers(): string[] {
  const src = readFileSync(WEATHER_CPP, 'utf8');
  return [...src.matchAll(/addWeather\("(\w+)",/g)].map((m) => m[1]!);
}

// What Weather::Weather reads for every weather (the rain keys only matter with Using_Precip).
const PHASES = ['Sunrise', 'Day', 'Sunset', 'Night'];
const REQUIRED = [
  'Cloud_Texture', 'Clouds_Maximum_Percent', 'Transition_Delta',
  ...['Sky', 'Fog', 'Ambient', 'Sun'].flatMap((k) => PHASES.map((p) => `${k}_${p}_Color`)),
  'Sun_Disc_Sunset_Color', 'Land_Fog_Day_Depth', 'Land_Fog_Night_Depth', 'Wind_Speed', 'Cloud_Speed', 'Glare_View',
  'Ambient_Loop_Sound_ID',
];

test('weather.cpp builds the ten Morrowind weathers in script-id order', opts, () => {
  assert.deepEqual(engineWeathers(), ['Clear', 'Cloudy', 'Foggy', 'Overcast', 'Rain', 'Thunderstorm', 'Ashstorm', 'Blight', 'Snow', 'Blizzard']);
});

for (const cfg of CFGS) {
  test(`${cfg}: every engine weather has its fallbacks and a transition that ends`, opts, () => {
    const fb = fallbacks(readFileSync(join(ROOT, cfg), 'utf8'));
    for (const w of engineWeathers()) {
      const missing = REQUIRED.filter((k) => !fb.has(`Weather_${w}_${k}`));
      assert.deepEqual(missing, [], `${cfg}: Weather_${w}_* lacks ${missing.join(', ')}`);
      const delta = Number(fb.get(`Weather_${w}_Transition_Delta`));
      assert.ok(delta > 0, `${cfg}: Weather_${w}_Transition_Delta is ${fb.get(`Weather_${w}_Transition_Delta`)} (0: a transition into ${w} never ends)`);
      const day = String(fb.get(`Weather_${w}_Sky_Day_Color`)).split(',').map(Number);
      assert.ok(day.length === 3 && day.some((c) => c > 0), `${cfg}: ${w}'s day sky is black (${fb.get(`Weather_${w}_Sky_Day_Color`)})`);
    }
  });
}

test('the ash storm and the blight carry retail Morrowind.ini values (OT3-1009)', opts, () => {
  for (const cfg of CFGS) {
    const fb = fallbacks(readFileSync(join(ROOT, cfg), 'utf8'));
    const want: Record<string, string> = {
      Weather_Ashstorm_Transition_Delta: '.035', Weather_Ashstorm_Fog_Day_Color: '124,073,058', Weather_Ashstorm_Wind_Speed: '.8',
      Weather_Ashstorm_Ambient_Loop_Sound_ID: 'ashstorm', Weather_Ashstorm_Cloud_Texture: 'Tx_Sky_Ashstorm.dds',
      Weather_Blight_Transition_Delta: '.040', Weather_Blight_Fog_Day_Color: '128,019,019', Weather_Blight_Wind_Speed: '.9',
      Weather_Blight_Ambient_Loop_Sound_ID: 'Blight', Weather_Blight_Cloud_Texture: 'Tx_Sky_Blight.dds',
    };
    for (const [k, v] of Object.entries(want)) assert.equal(fb.get(k), v, `${cfg}: ${k}`);
  }
});

// OT3-1065 pass 332: Bloodmoon's cloud pictures are Tx_BM_Sky_*. The cfgs named Tx_Sky_Snow and Tx_Sky_Blizzard, which are in no
// retail archive: the engine then draws its magenta warning picture as the clouds of every snowfall.
test("snow and blizzard name Bloodmoon's cloud pictures, and every weather's picture is in a retail archive", opts, () => {
  const archives = ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((a) => join(process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata'), a)).filter((p) => existsSync(p));
  const names = archives.map((p) => { // a TES3 archive starts with its directory: 12 bytes, 12 a file, then the names
    const fd = openSync(p, 'r'), head = Buffer.alloc(12);
    readSync(fd, head, 0, 12, 0);
    const dir = Buffer.alloc(head.readUInt32LE(4));
    readSync(fd, dir, 0, dir.length, 12);
    closeSync(fd);
    return dir.toString('latin1').toLowerCase();
  }).join('\0');
  for (const cfg of CFGS) {
    const fb = fallbacks(readFileSync(join(ROOT, cfg), 'utf8'));
    assert.equal(fb.get('Weather_Snow_Cloud_Texture'), 'Tx_BM_Sky_Snow.dds', cfg);
    assert.equal(fb.get('Weather_Blizzard_Cloud_Texture'), 'Tx_BM_Sky_Blizzard.dds', cfg);
    if (archives.length === 3) for (const w of engineWeathers()) {
      const file = `textures\\${String(fb.get(`Weather_${w}_Cloud_Texture`)).toLowerCase()}`;
      assert.ok(names.includes(`${file}\0`), `${cfg}: ${w}'s cloud picture ${file} is in no retail archive`);
    }
  }
});

// OT3-1065 pass 332: the cfgs said "Blizzard", which is no Sound record: every blizzard was silent. Bloodmoon's is "BM Blizzard".
test('every ambient loop and rain sound of a weather is a Sound record of the retail files', opts, (t) => {
  const esms = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((e) => join(process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata'), e));
  for (const cfg of CFGS) assert.equal(fallbacks(readFileSync(join(ROOT, cfg), 'utf8')).get('Weather_Blizzard_Ambient_Loop_Sound_ID'), 'BM Blizzard', cfg);
  if (!esms.every((p) => existsSync(p))) return t.diagnostic('no retail files here: only the name was checked');
  const sounds = new Set<string>();
  for (const p of esms) {
    const b = readFileSync(p);
    for (let o = 0; o + 16 <= b.length; o += 16 + b.readUInt32LE(o + 4)) { // a record: type, size, 8 bytes, then its fields
      if (b.toString('latin1', o, o + 4) !== 'SOUN' || b.toString('latin1', o + 16, o + 20) !== 'NAME') continue;
      sounds.add(b.toString('latin1', o + 24, o + 24 + b.readUInt32LE(o + 20)).replace(/\0.*$/, '').toLowerCase());
    }
  }
  assert.ok(sounds.size > 300, `${sounds.size} Sound records read`);
  for (const cfg of CFGS) for (const [k, v] of fallbacks(readFileSync(join(ROOT, cfg), 'utf8'))) {
    if (!/^Weather_.*_Sound_ID(_\d)?$/.test(k) || v === 'None' || v === '') continue;
    assert.ok(sounds.has(v.toLowerCase()), `${cfg}: ${k} is "${v}", which is no Sound record`);
  }
});

test('the three cfgs carry the same weather fallbacks', opts, () => {
  const weather = (cfg: string) => [...fallbacks(readFileSync(join(ROOT, cfg), 'utf8'))].filter(([k]) => k.startsWith('Weather_')).sort().map(([k, v]) => `${k}=${v}`);
  const [a, ...rest] = CFGS.map(weather);
  for (const [i, b] of rest.entries()) {
    const onlyA = a!.filter((x) => !b.includes(x)), onlyB = b.filter((x) => !a!.includes(x));
    assert.deepEqual([onlyA.slice(0, 5), onlyB.slice(0, 5)], [[], []], `${CFGS[0]} vs ${CFGS[i + 1]}`);
  }
});

// OT3-1065 pass 332: OpenMW's template says 55 and 20; Morrowind.ini, which its launcher imports over that, says 94 and 40.
// We have no such import, so our moons were 41% and 50% too small in width.
test('the moons have the size of the original Morrowind.ini', opts, () => {
  for (const cfg of CFGS) {
    const fb = fallbacks(readFileSync(join(ROOT, cfg), 'utf8'));
    assert.deepEqual([fb.get('Moons_Masser_Size'), fb.get('Moons_Secunda_Size')], ['94', '40'], cfg);
  }
});

test("OT3-2665: a werewolf's wide view has its value, and who asks for the view while it stands gets it", opts, () => {
  assert.equal(fallbacks(readFileSync(join(ROOT, 'fsroot/openmw.cfg'), 'utf8')).get('General_Werewolf_FOV'), '84');
  const cpp = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), 'utf8');
  assert.ok(cpp.includes('return mFieldOfViewOverridden ? mFieldOfViewOverride : mFieldOfView;'), 'not the flag, which is 1');
  const reach = /float RenderingManager::getTerrainViewDistance\([\s\S]*?\n    \}/.exec(cpp)![0];
  assert.ok(reach.includes('std::min(mFieldOfView, 140.f)'), 'the change does not make the land anew');
});
