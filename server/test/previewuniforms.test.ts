// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2450: the inventory figure and the race preview (MWRender::CharacterPreview) are a scene of their own under the engine's
// root. What the world's scene root gives every draw they must give too, or a draw keeps the last one's value; and what
// the engine's root says of the weather outside must not reach them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwrender');
const skip = existsSync(dir) ? {} : { skip: 'openmw/ is not part of the server image' };

test('the inventory figure gives every value the scene root gives, and is lit as on a clear day whatever the weather', skip, () => {
  const given = (file: string, on: RegExp): Map<string, string> => new Map([...readFileSync(join(dir, file), 'utf8').matchAll(on)].map((m) => [m[1]!, m[2]!]));
  const world = given('renderingmanager.cpp', /sceneRoot->getOrCreateStateSet\(\)->addUniform\(\s*new osg::Uniform\("(\w+)", ([^;]+)\)\);/g);
  const figure = given('characterpreview.cpp', /stateset->addUniform\(\s*new osg::Uniform\("(\w+)", ([^;]+)\)\);/g);
  assert.ok(world.has('emissiveMult') && world.has('skinAmount'), 'the scene root is read');
  for (const [name, value] of world) assert.equal(figure.get(name), value, name);
  assert.equal(figure.get('sunDirectness'), '1.f');
  // Its own, not the place's; with ?peoplecap=1 its light stops at full light, also beside the torch in its hand (OT3-2871).
  assert.equal(figure.get('webDayCap'), 'Settings::shaders().mWebPeopleCap ? 2.f : 0.f');
  // OT3-2527: 700 units from its camera, the figure stood in the haze and the fog of the weather outside, and wet in its rain.
  assert.equal(figure.get('aerialHaze'), 'osg::Vec4f(0.f, 0.f, 1800.f, 0.f)');
  assert.match(figure.get('pbrState') ?? 'missing', /^osg::Vec4f\([^,]+, 0\.f, /, 'dry');
  // Its shine mirrors the figure's own light, as in a room, not the sky of the hour.
  for (const [n, v] of [['pbrEnvSky', 'env'], ['pbrEnvHorizon', 'env'], ['pbrEnvGround', 'env * 0.5f']]) assert.equal(figure.get(n!), v, n);
  assert.equal(figure.get('osg_Fog_scale'), '0.f');
  for (const n of ['osg_Fog_start', 'osg_Fog_end']) assert.equal(figure.get(n), '10000000.f', n);
});
