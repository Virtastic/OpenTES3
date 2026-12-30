// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1736 (OT3-1065 C1): actor skin wrap + rim, every tier; ?skin=0 off, ?skin=1 on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const indexPath = join(root, 'play', 'index.html');
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const engine = existsSync(join(root, 'openmw', 'files', 'shaders')) ? {} : { skip: 'openmw/ is not part of the server image' };

test('C1: TIER skin on every tier and the ?skin switch', page, () => {
  const html = readFileSync(indexPath, 'utf8');
  for (const [t, v] of [['low', 'true'], ['mid', 'true'], ['high', 'true']]) {
    assert.match(html, new RegExp(`\\b${t}:\\s*\\{[^}]*\\bskin: ${v}\\b`), t);
  }
  const m = /(\(\(function \(\) \{ var m = \/\[\?&\]skin=.*?\}\)\(\)\s*\? 'actor skin = true\\n' : ''\))/s.exec(html);
  assert.ok(m, 'actor skin line');
  const on = (search: string, skin: boolean) => new Function('location', 'TIER', `return ${m![1]};`)({ search }, { skin }) === 'actor skin = true\n';
  assert.equal(on('', true), true);
  assert.equal(on('', false), false);
  assert.equal(on('?skin=0', true), false);
  assert.equal(on('?x=1&skin=1', false), true);
});

test('C1: a uniform branch on skinAmount (no define), both shader trees, root default 0', engine, () => {
  for (const dir of ['openmw/files/shaders', 'fsroot/resources/shaders']) {
    const p = join(root, dir, 'compatibility', 'objects.frag');
    if (!existsSync(join(root, dir.split('/')[0]!))) continue; // that whole tree is not here; a file gone from it is a failure
    const s = readFileSync(p, 'utf8');
    assert.match(s, /uniform float skinAmount;/, dir);
    assert.match(s, /if \(skinAmount > 0\.0\)/, dir);
    assert.doesNotMatch(s, /@actorSkin|@skin/, dir);
  }
  const rm = readFileSync(join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), 'utf8');
  assert.match(rm, /new osg::Uniform\("skinAmount", 0\.f\)/);
  const npc = readFileSync(join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'npcanimation.cpp'), 'utf8');
  assert.match(npc, /!Settings::shaders\(\)\.mActorSkin\)\s*return;/);
});

// OT3-3681: the light for skin went to the head part whoever wears it. A werewolf's body is one piece of clothing (WerewolfRobe),
// which never gets it, so the head stood out lighter than the fur below it.
test('OT3-3681: a werewolf\'s head is lit like its body, a face still gets the light for skin', engine, () => {
  const npc = readFileSync(join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'npcanimation.cpp'), 'utf8');
  const update = npc.slice(npc.indexOf('void NpcAnimation::updateParts()'), npc.indexOf('void setSkinAmount('));
  assert.equal(update.split('setSkinAmount(').length - 1, 2, 'the two places that light skin: the head, and the bare parts of a race');
  assert.match(update, /&& addOrReplaceIndividualPart\(ESM::PRT_Head, -1, 1, mHeadModel\) && mObjectParts\[ESM::PRT_Head\]\s*&& mNpcType != Type_Werewolf\)[^\n]*\s*setSkinAmount\(mObjectParts\[ESM::PRT_Head\]/,
    'the wolf keeps its head, only the light is left out');
  assert.match(update, /MT_Skin && mObjectParts\[part\]\)\s*setSkinAmount\(mObjectParts\[part\]/);
  // What makes the one condition enough: a wolf has no parts of a race, and its type is up to date here.
  assert.match(npc, /if \(werewolf\)\s*return parts;/);
  assert.match(update, /curType = getNpcType\(\);\s*if \(curType != mNpcType\)\s*\{\s*mNpcType = curType;\s*rebuild\(\);\s*return;/);
  assert.match(readFileSync(join(root, 'openmw', 'apps', 'openmw', 'mwmechanics', 'mechanicsmanagerimp.cpp'), 'utf8'), /werewolfrobe/i);
});
