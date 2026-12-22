// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-653: A NEW CHARACTER KEEPS THE CLASS SKILLS IT CHOSE. s132 failed in the release sweep with
// "the guest character never got a class in the world (longblade stayed at the template 5)", next
// to OT3-589 now storing a ?nomw bot's template skills. The question that mattered was whether
// a real player leaving character creation can end up the same way: template (or race-only)
// skills on record and the class kit refused or rationed for good.
//
// These drive the server over a real socket, under the production rules (no [limits] harness),
// in the orders a client can produce:
//   1. the launcher's new character (identity.lua): attributes and skills stay silent until
//      chargenstate -1, so ChargenComplete reaches the server BEFORE the first stats;
//   2. a page reloaded mid-creation: the baseline reopens on the race step, the class pick
//      raises it while still in creation;
//   3. what s132's bot is under production rules: a FINISHED character whose first declaration
//      was the engine template, classed afterwards (a relog's restore rebuilds it from the
//      stored class). No real client does this; the raise is rationed and paid in full.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const TABLE = {
  races: { 'dark elf': {
    male: { strength: 40, intelligence: 40, willpower: 30, agility: 40, speed: 50, endurance: 40, personality: 30, luck: 40 },
    female: { strength: 40, intelligence: 40, willpower: 30, agility: 40, speed: 50, endurance: 30, personality: 40, luck: 40 },
    skills: { destruction: 10, shortblade: 10, longblade: 5 } } },
  classes: {
    warrior: { attributes: ['strength', 'endurance'], specialization: 0,
      major: ['longblade', 'mediumarmor', 'heavyarmor', 'athletics', 'block'],
      minor: ['armorer', 'spear', 'marksman', 'axe', 'bluntweapon'] },
    acrobat: { attributes: ['agility', 'endurance'], specialization: 2,
      major: ['acrobatics', 'athletics', 'marksman', 'sneak', 'unarmored'],
      minor: ['speechcraft', 'alteration', 'spear', 'handtohand', 'lightarmor'] } },
};
const LOOK = { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', isMale: true, name: 'Vel' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Stats = { attributes?: Record<string, number>; skills?: Record<string, number> };
type Doc = { appearance?: { class?: string }; stats?: Stats };

async function boot(t: TestContext) {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify(TABLE));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const table = await ContentTable.load(dataDir);
  // What the engine's buildPlayer makes of a race and a class: the vanilla kit (the ceiling).
  const kit = (cls: string) => table.chargenCeiling({ ...LOOK, class: cls })!;
  const stored = async (charId: string) => {
    await sleep(150);
    await server.flush();
    return (readPlayerDoc(dataDir, charId) ?? {}) as Doc;
  };
  return { server, kit, stored };
}

// The launcher's new character: a provisional id, so the server sees creation in progress.
async function newCharacter(t: TestContext, port: number, account: string, charId: string) {
  const c = await TestClient.connect(port);
  t.after(() => c.close());
  c.hello();
  await c.waitJson('SessionHelloOk');
  c.register(account, 'hunter22', { characterId: charId });
  const w = await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  c.sendCellChange('imperial prison ship', 0, 0, 0);
  await sleep(100);
  return { c, playerId: w['playerId'] as number, welcome: w };
}

// Compared per key (27 skills, 8 attributes): a failure names the one that differs.
function sameMap(got: Record<string, number> | undefined, want: Record<string, number>, what: string): void {
  assert.ok(got, `${what}: nothing stored`);
  for (const [k, v] of Object.entries(want)) assert.equal(got[k], v, `${what}: ${k}`);
}

test('the real order: ChargenComplete, then the first stats; the class kit is stored whole and comes back on a relog', async (t) => {
  const { server, kit, stored } = await boot(t);
  const charId = 'c' + 'a1'.repeat(12);
  const { c, playerId, welcome } = await newCharacter(t, server.port, 'Newbie', charId);
  const me = server.roster.get(playerId)!;
  assert.equal(me.inChargen, true, 'a provisional slot is in creation');
  assert.equal(welcome['playerRecord'] ?? null, null, 'a new character has no record to restore');

  // The look is ungated (identity.lua polls it every second): the boot template, then each pick.
  c.sendEvent('PlayerAppearance', { ...LOOK, class: 'acrobat' });
  await sleep(50);
  c.sendEvent('PlayerAppearance', { ...LOOK, class: 'warrior', birthsign: 'the warrior' });
  await sleep(50);
  // Leaving the census office: chargenstate -1. global.lua sends ChargenComplete in that tick;
  // identity.lua's baseline gate opens on it and the progression diff follows.
  c.sendEvent('ChargenComplete', {});
  await sleep(50);
  assert.equal(me.inChargen, false, 'creation is over for the server');
  const warrior = kit('warrior');
  assert.equal(warrior.skills['longblade'], 40, 'a Dark Elf Warrior: major 30 + combat 5 + race 5');
  c.sendEvent('PlayerAttributes', warrior.attributes);
  c.sendEvent('PlayerSkills', warrior.skills);
  const doc = await stored(charId);
  assert.equal(doc.appearance?.class, 'warrior', 'the class picked in creation');
  sameMap(doc.stats?.attributes, warrior.attributes, 'attributes after creation');
  sameMap(doc.stats?.skills, warrior.skills, 'skills after creation');
  assert.equal(me.statPending?.skills ?? me.statPending?.attributes, undefined, 'none of the class kit was held back as a raise');

  // From here it is an ordinary character: a use-based gain lands.
  c.sendEvent('PlayerSkills', { ...warrior.skills, longblade: 41 });
  assert.equal((await stored(charId)).stats?.skills?.['longblade'], 41);

  // The relog: the Welcome hands the same character back, and it is not in creation.
  c.close();
  await sleep(150);
  const c2 = await TestClient.connect(server.port);
  t.after(() => c2.close());
  c2.hello();
  await c2.waitJson('SessionHelloOk');
  c2.login('Newbie', 'hunter22', { characterId: charId });
  const w2 = await c2.waitJson('SessionWelcome');
  const record = w2['playerRecord'] as Doc | null;
  assert.equal(record?.appearance?.class, 'warrior', 'the relog restores the class');
  sameMap(record?.stats?.skills, { ...warrior.skills, longblade: 41 }, 'skills in the Welcome');
  sameMap(record?.stats?.attributes, warrior.attributes, 'attributes in the Welcome');
  assert.notEqual(server.roster.get(w2['playerId'] as number)!.inChargen, true, 'a finished character is not put back into creation');
});

test('a reload mid-creation: stats declared before the class pick do not hold the class kit back', async (t) => {
  const { server, kit, stored } = await boot(t);
  const charId = 'c' + 'b2'.repeat(12);
  const { c, playerId } = await newCharacter(t, server.port, 'Reloader', charId);
  const me = server.roster.get(playerId)!;
  // The baseline reopened on the race step (the template's class), then the class pick.
  const acrobat = kit('acrobat'), warrior = kit('warrior');
  c.sendEvent('PlayerAppearance', { ...LOOK, class: 'acrobat' });
  c.sendEvent('PlayerAttributes', acrobat.attributes);
  c.sendEvent('PlayerSkills', acrobat.skills);
  await sleep(50);
  c.sendEvent('PlayerAppearance', { ...LOOK, class: 'warrior' });
  c.sendEvent('PlayerAttributes', warrior.attributes);
  c.sendEvent('PlayerSkills', warrior.skills); // longblade 10 -> 40: no raise window allows it
  await sleep(50);
  assert.equal(me.statPending?.skills ?? me.statPending?.attributes, undefined, 'a class pick in creation is not a rationed raise');
  c.sendEvent('ChargenComplete', {});
  const doc = await stored(charId);
  assert.equal(me.inChargen, false);
  sameMap(doc.stats?.skills, warrior.skills, 'skills after ChargenComplete');
  sameMap(doc.stats?.attributes, warrior.attributes, 'attributes after ChargenComplete');
});

test('a finished character whose first declaration was the template is classed later: rationed, then paid in full', async (t) => {
  const { server, kit, stored } = await boot(t);
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { playerId, welcome } = await c.joinAsNew('Template'); // no provisional id: past creation
  const charId = welcome['characterId'] as string;
  const me = server.roster.get(playerId)!;
  assert.notEqual(me.inChargen, true);
  const warrior = kit('warrior');
  c.sendEvent('PlayerAppearance', { ...LOOK, class: 'warrior' });
  // The example suite's player record: every skill 5, Acrobatics 125 (OT3-589: that key is
  // left out, the rest are stored).
  const template = Object.fromEntries(Object.keys(warrior.skills).map((k) => [k, k === 'acrobatics' ? 125 : 5]));
  c.sendEvent('PlayerSkills', template);
  const first = (await stored(charId)).stats?.skills;
  assert.equal(first?.['longblade'], 5);
  assert.equal(first?.['acrobatics'], undefined, 'the over-bound key is not taken');

  c.sendEvent('PlayerSkills', warrior.skills);
  const held = (await stored(charId)).stats?.skills;
  assert.equal(held?.['longblade'], 20, 'the bucket pays 15 at once');
  assert.equal(me.statPending?.skills?.['longblade'], 40, 'the rest is owed, not refused');
  // The buckets refill at 0.5/s; a minute passes twice, and any later state event settles.
  for (let i = 0; i < 2; i++) {
    for (const b of Object.values(me.statBucket ?? {})) b.at -= 60_000;
    c.sendEvent('PlayerSkills', warrior.skills);
    await sleep(50);
  }
  sameMap((await stored(charId)).stats?.skills, warrior.skills, 'skills once the buckets refilled');
  assert.equal(me.statPending?.skills, undefined, 'nothing is still owed');
});

// OT3-1090 (live 2026-12-01: speed 85 > 60 and 75 > 50 flagged chargen_over): OpenMW makes an
// ability's Fortify Attribute BASE (activespells.cpp Flag_AffectsBaseValues), so The Steed's +25
// Speed is in the creation ceiling; with a table that names the birthsigns' spells, and with an
// older one (the retail values).
test('OT3-1090: the birthsign\'s ability (The Steed +25 Speed) is inside the chargen ceiling', async () => {
  const older = tmpDataDir();
  writeFileSync(join(older, 'content-table.json'), JSON.stringify(TABLE));
  const a = await ContentTable.load(older);
  const pick = { ...LOOK, class: 'acrobat' };
  const base = a.chargenCeiling(pick)!.attributes;
  assert.equal(a.chargenCeiling({ ...pick, birthsign: 'Charioteer' })!.attributes.speed, base.speed! + 25);
  assert.equal(a.chargenCeiling({ ...pick, birthsign: "Lady's Favor" })!.attributes.personality, base.personality! + 25);
  assert.equal(a.chargenCeiling({ ...pick, birthsign: 'warwyrd' })!.attributes.speed, base.speed, 'a sign with no attribute ability');
  const newer = tmpDataDir();
  writeFileSync(join(newer, 'content-table.json'), JSON.stringify({ ...TABLE,
    races: { 'dark elf': { ...TABLE.races['dark elf'], spells: ['ancestor guardian', 'fleet_mod'] } },
    birthsigns: { charioteer: ['charioteer ability'], 'the_mod_sign': ['mod_strong'] },
    spells: { 'charioteer ability': { mag: 25, dur: 15, t: 1 }, 'fleet_mod': { mag: 5, dur: 0, t: 1 },
      'ancestor guardian': { mag: 0, dur: 0, t: 5 }, 'mod_strong': { mag: 10, dur: 0, t: 1 } },
    effects: { 'charioteer ability': [[79, 4]], 'fleet_mod': [[79, 4]], 'ancestor guardian': [[3, -1]], 'mod_strong': [[79, 0]] } }));
  const b = await ContentTable.load(newer);
  assert.equal(b.chargenCeiling({ ...pick, birthsign: 'Charioteer' })!.attributes.speed, base.speed! + 25 + 5, 'the sign and a race ability');
  assert.equal(b.chargenCeiling({ ...pick, birthsign: 'the_mod_sign' })!.attributes.strength, base.strength! + 10, 'a mod sign from the table');
});
