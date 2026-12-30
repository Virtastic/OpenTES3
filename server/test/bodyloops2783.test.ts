// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2783: a friend with a burning torch signed out or went through a door, and the torch crackled on where they
// had stood, once more for every time they came back. A body that leaves takes its loops along, and only those: a
// single sound rings out and a script's loop is the script's, as in the original.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const APP = new URL('../../openmw/apps/openmw/', import.meta.url);
const SCENE = new URL('mwworld/scene.cpp', APP);
const flat = (path: string, from: string, to: string): string => {
  const src = readFileSync(new URL(path, APP), 'utf8');
  const a = src.indexOf(from), b = src.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, `${from} is where this test expects it`);
  return src.slice(a, b).replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ');
};

test('2783: a body that leaves the scene takes its loops along', { skip: !existsSync(SCENE) }, () => {
  const gone = flat('mwworld/scene.cpp', 'void Scene::removeObjectFromScene(', '\n    }\n');
  const stop = gone.indexOf('if (ptr.getClass().isActor()) MWBase::Environment::get().getSoundManager()->stopBodyLoops(ptr);');
  assert.ok(stop > 0, 'its loops are stopped, for people and creatures');
  assert.ok(stop < gone.indexOf('mRendering.removeObject(ptr)'), 'while its body still has the sounds');
});

test('2783: the loops of the body only, found by whose they are', { skip: !existsSync(SCENE) }, () => {
  const fn = flat('mwsound/soundmanagerimp.cpp', 'void SoundManager::stopBodyLoops(', '\n    }\n');
  assert.ok(fn.includes('mActiveSounds.find(ptr.mRef)'), 'not by a remembered pointer: its object may be another sound\'s by now');
  assert.ok(fn.includes('if (snd.first->getIsLooping() && !snd.first->getDistanceCull()) mOutput->finishSound('), 'a thud rings out, a script\'s loop stays');
  // What tells a script's loop from a body's: the scripts ask for the kind that ends at a distance, the bodies do not.
  const scripts = readFileSync(new URL('mwscript/soundextensions.cpp', APP), 'utf8').match(/PlayMode::Loop\w*/g) ?? [];
  assert.ok(scripts.length > 0 && scripts.every((m) => m === 'PlayMode::LoopRemoveAtDistance'), scripts.join(' '));
  for (const body of ['mwrender/npcanimation.cpp', 'mwmechanics/character.cpp']) {
    const loops = readFileSync(new URL(body, APP), 'utf8').match(/PlayMode::Loop\w*/g) ?? [];
    assert.ok(loops.length > 0 && loops.every((m) => !m.includes('RemoveAtDistance')), `${body}: ${loops.join(' ')}`);
  }
});
