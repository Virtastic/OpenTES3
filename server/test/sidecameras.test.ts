// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1541, OT3-2556: a look is switched on by a value at the engine's root, and every camera below the root gets it too: the
// two water cameras (looking down, looking up) and the inventory figure. Each value the root hands down is set by the camera
// or named here with the reason it does no harm there, so the next look cannot be forgotten. The map has mapcamera.test.ts.
// A value set on the SCENE root lies below the water cameras and wins over theirs unless they say OVERRIDE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const mw = ['apps', 'openmw', 'mwrender'];
const src = (...p: string[]): string => readFileSync(join(root, 'openmw', ...p), 'utf8');
const engine = existsSync(join(root, 'openmw')) ? {} : { skip: 'openmw/ is not part of the server image' };

const SAME = 'one value everywhere, or set by each material';
const MATERIAL = Object.fromEntries(['emissiveMult', 'specStrength', 'skinAmount', 'distortionStrength', 'viewmodelDepth', 'matF0', 'matParams',
  'useTreeAnim', 'selfGrain', 'layerGrain', 'layerPuddle', 'ghostLook', 'sky', 'wetCoverMap'].map((n) => [n, SAME]));
const WATER = {
  ...MATERIAL, osg_Fog_density: 'read by no shader', playerPos: 'read by grass only',
  near: 'the eye\'s own frustum', far: 'as near', skyBlendingStart: 'as near', projectionMatrix: 'as near',
  windSpeed: 'a tree sways in the water as it does above it', webDayCap: 'the lamps by day, as above the water', sunDirectness: 'the sun behind clouds, as above',
};
const HARMLESS: Record<string, Record<string, string>> = {
  refraction: { ...WATER, osg_Fog_color: 'no fog: scale 0', isReflection: 'false is right', wetState: 'wet.glsl keeps the seabed dry by the height of the sea',
    pbrEnvSky: 'the hemisphere above the water', pbrEnvHorizon: 'as pbrEnvSky', pbrEnvGround: 'as pbrEnvSky' },
  reflection: { ...WATER, osg_Fog_color: 'the scene\'s own', aerialHaze: 'what is mirrored stands in the same air', pbrState: 'and in the same rain', wetState: 'as pbrState',
    pbrEnvSky: 'as pbrState', pbrEnvHorizon: 'as pbrState', pbrEnvGround: 'as pbrState' },
  figure: { ...MATERIAL, osg_Fog_color: 'no fog: scale 0', osg_Fog_density: 'read by no shader', playerPos: 'read by grass only', isReflection: 'false is right',
    windSpeed: 'no tree in there', clipPlane: 'constant 0' },
};

/** Known and not fixed yet; the fix takes its line out. */
const OPEN: Record<string, Record<string, string>> = {
  refraction: {}, reflection: {}, figure: {},
};

const cut = (s: string, a: string, b: string): string => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, `${a} .. ${b}`); return s.slice(i, j); };
const named = (s: string): string[] => [...s.matchAll(/new osg::Uniform\(\s*"(\w+)"/g)].map((m) => m[1]!);

/** What the root hands down: `below` = set on the scene root, which the water cameras draw. */
function given(): { all: Set<string>; below: Set<string> } {
  const rm = src(...mw, 'renderingmanager.cpp'), up = src('components', 'sceneutil', 'stateupdater.cpp');
  const fog = named(cut(up, 'void StateUpdater::setDefaults', 'void StateUpdater::apply'));
  const scene = [...rm.matchAll(/(?:sceneRoot->getOrCreateStateSet\(\)|\bstateset)->addUniform\(\s*new osg::Uniform\(\s*"(\w+)"/g)].map((m) => m[1]!);
  return { all: new Set([...named(rm), ...named(up)]), below: new Set([...fog, ...scene]) };
}

/** name -> the whole statement; a uniform held in a member counts under its name. */
function own(body: string): Map<string, string> {
  const members = new Map([...body.matchAll(/osg::ref_ptr<osg::Uniform> (\w+)\s*\{\s*new osg::Uniform\("(\w+)"/g)].map((m) => [m[1]!, m[2]!]));
  const out = new Map<string, string>();
  for (const m of body.matchAll(/addUniform\(\s*(?:new osg::Uniform\(\s*"(\w+)"|(\w+))[^;]*;/g)) {
    const name = m[1] ?? members.get(m[2]!);
    if (name) out.set(name, m[0]);
  }
  return out;
}

function missing(camera: string, mine: Map<string, string>, wants: Iterable<string>): string[] {
  assert.deepEqual(Object.keys(OPEN[camera]!).filter((n) => mine.has(n)), [], 'fixed: take it out of OPEN');
  return [...wants].filter((n) => !mine.has(n) && !(n in HARMLESS[camera]!) && !(n in OPEN[camera]!));
}

const water = (): Record<'refraction' | 'reflection', string> => {
  const s = src(...mw, 'water.cpp');
  return { refraction: cut(s, 'class Refraction :', 'class Reflection :'), reflection: cut(s, 'class Reflection :', 'class DepthClampCallback') };
};

for (const camera of ['refraction', 'reflection'] as const) {
  test(`every value of the root is set by the ${camera} camera or does no harm there`, engine, () => {
    const { all, below } = given(), mine = own(water()[camera]);
    for (const n of ['aerialHaze', 'pbrState', 'webDayCap', 'osg_Fog_scale']) assert.ok(all.has(n), `${n} is found at the root`);
    for (const n of ['osg_Fog_scale', 'skinAmount']) assert.ok(below.has(n), `${n} is found at the scene root`);
    if (named(src('components', 'sceneutil', 'rtt.cpp')).includes('screenRes')) mine.set('screenRes', 'RTTNode');
    assert.deepEqual(missing(camera, mine, all), [], 'set it in setDefaults, or say here why it does no harm');
    const force = /\bforce\b|StateAttribute::OVERRIDE/;
    assert.deepEqual([...below].filter((n) => mine.has(n) && !force.test(mine.get(n)!)), [], 'the scene root wins over these: OVERRIDE');
  });
}

test('through the water the bottom is dry', engine, () => {
  assert.match(own(water().refraction).get('pbrState') ?? 'missing', /osg::Vec4f\([^,]+, 0\.f,\s/, 'pbrState.y, the wetness, is 0');
});

test('OT3-1541: the bottom has no fog or haze of its own; the mirror follows the fog every frame', engine, () => {
  const w = water(), mine = own(w.refraction);
  for (const [name, value] of [['osg_Fog_start', '10000000.f'], ['osg_Fog_end', '10000000.f'], ['osg_Fog_scale', '0.f'], ['aerialHaze', 'osg::Vec4f(0.f, 0.f, 1800.f, 0.f)']] as const)
    assert.ok(mine.get(name)?.includes(`"${name}", ${value}`), `${name} is ${value}`);
  for (const u of ['mFogStart', 'mFogEnd', 'mFogScale']) assert.ok(w.reflection.includes(`${u}->set(`), u);
});

test('every value of the root is set by the inventory figure or does no harm there', engine, () => {
  const s = src(...mw, 'characterpreview.cpp');
  assert.deepEqual(missing('figure', own(s), given().all), [], 'set it in CharacterPreview, or say here why it does no harm');
});
