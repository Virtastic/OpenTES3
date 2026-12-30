// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2521: the local map (minimap, map window, and the world map's explored cells, which a save keeps) is the world drawn
// once from high above by a camera of its own, under the engine's root. What the root says of the hour and the weather
// for the player's view reaches that camera too: the aerial haze painted the map nearly white. Every value the root hands down
// is switched off there or named here with the reason it does no harm, so the next look cannot be forgotten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const src = (...p: string[]): string => readFileSync(join(root, 'openmw', ...p), 'utf8');
const engine = existsSync(join(root, 'openmw')) ? {} : { skip: 'openmw/ is not part of the server image' };

const HARMLESS: Record<string, string> = {
  // the same at every hour and in every weather
  emissiveMult: 'constant', specStrength: 'constant', skinAmount: 'constant 0, set by skin itself', ghostLook: 'constant (0, 1), set by a ghost itself', flameBreath: 'constant 0, set by a lamp on its flames, and the map draws no particles', distortionStrength: 'constant 0',
  viewmodelDepth: 'constant 0, set by the first-person arms', viewmodelShade: 'as viewmodelDepth', clipPlane: 'constant 0, set by the water cameras', isReflection: 'constant false',
  matF0: 'default material, set by each texture', matParams: 'default material, set by each texture',
  webDayCap: 'one value for every exterior', sky: 'a texture unit', wetCoverMap: 'a texture unit, read while pbrState.w is 1', near: 'a distance of the view', useTreeAnim: 'constant false',
  // no effect once another value is switched off, or from so high up
  osg_Fog_color: 'no fog: scale 0', playerPos: 'read by grass only, which the map does not draw',
  selfGrain: 'shows on a texture stretched twice or more (grain.glsl); a pixel of the map is 32 units of ground', layerGrain: 'as selfGrain', whiteWater: 'constant 0, set by each waterfall',
  windSpeed: 'the sway ends 6500 units from the eye', pbrEnvSky: 'read when pbrState.x is 1', pbrEnvHorizon: 'as pbrEnvSky', pbrEnvGround: 'as pbrEnvSky',
};

test('OT3-2521: nothing the root says of the hour or the weather reaches the map', engine, () => {
  const names = (text: string): string[] => [...text.matchAll(/new osg::Uniform\(\s*"(\w+)"/g)].map((m) => m[1]!);
  const given = new Set([...names(src('apps', 'openmw', 'mwrender', 'renderingmanager.cpp')), ...names(src('components', 'sceneutil', 'stateupdater.cpp'))]);
  for (const n of ['aerialHaze', 'sunDirectness', 'pbrState', 'webDayCap', 'osg_Fog_start']) assert.ok(given.has(n), `${n} is found at the root`);
  const map = src('apps', 'openmw', 'mwrender', 'localmap.cpp');
  const own = new Map([...map.matchAll(/stateset->addUniform\(\s*new osg::Uniform\("(\w+)", ([^;]+)\);/g)].map((m) => [m[1]!, m[2]!]));
  const missing = [...given].filter((n) => !own.has(n) && !(n in HARMLESS));
  assert.deepEqual(missing, [], 'switch it off in LocalMapRenderToTexture::setDefaults, or say here why it does no harm');
  for (const [name, value] of [['aerialHaze', 'osg::Vec4f(0.f, 0.f, 1800.f, 0.f)'], ['sunDirectness', '1.f'], ['pbrState', 'osg::Vec4f()'], ['windowGlow', 'osg::Vec3f()']] as const) {
    assert.ok(own.get(name)?.startsWith(`${value})`), `${name} is ${value}`);
    assert.match(own.get(name)!, /StateAttribute::OVERRIDE/, `${name} holds against everything below the camera`);
  }
});
