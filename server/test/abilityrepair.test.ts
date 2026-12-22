// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1063 finding 063 follow-up: a character stored with a birthsign ability's points off its base
// attributes (a corpse's base declared before dc64aefc4, kept by a tab closed during the death wait)
// is judged at login against what creation gives; [persist] abilityRepair "report" (the default)
// logs it, "apply" writes the provable repair, never past the true value.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { onLog } from '../src/log';
import { planAbilityRepair, planForDoc, BITTERCUP_SLACK, ABILITY_REPAIR_ATTRS, type AbilityRepairInput } from '../src/core/abilityrepair';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const TABLE = {
  races: { 'dark elf': {
    male: { strength: 40, intelligence: 40, willpower: 30, agility: 40, speed: 50, endurance: 40, personality: 30, luck: 40 },
    female: { strength: 40, intelligence: 40, willpower: 30, agility: 40, speed: 50, endurance: 30, personality: 40, luck: 40 },
    skills: { destruction: 10, shortblade: 10, longblade: 5 } } },
  classes: {
    acrobat: { attributes: ['agility', 'endurance'], specialization: 2,
      major: ['acrobatics', 'athletics', 'marksman', 'sneak', 'unarmored'],
      minor: ['speechcraft', 'alteration', 'spear', 'handtohand', 'lightarmor'] } },
  birthsigns: { mooncalf: ['mooncalf ability', "lover's kiss"] },
  spells: { 'mooncalf ability': { mag: 25, dur: 0, t: 1 }, "lover's kiss": { mag: 0, dur: 10, t: 5 }, 'vampire attributes': { mag: 20, dur: 0, t: 1 } },
  effects: { 'mooncalf ability': [[79, 3]], 'vampire attributes': [[79, 0], [79, 4]] },
};
// The Lover is the sign `mooncalf` (its ability `mooncalf ability`, +25 Agility); The Lady is "lady's favor" (+25 Personality, Endurance).
const LOVER = { race: 'dark elf', head: 'h', hair: 'h', isMale: true, name: 'Wheezy', class: 'acrobat', birthsign: 'Mooncalf' };
// Creation for a Dark Elf male Acrobat: race base, +10 Agility and Endurance, +25 Agility (the sign).
const CREATION = { strength: 40, intelligence: 40, willpower: 30, agility: 75, speed: 50, endurance: 50, personality: 30, luck: 40 };
const FORT = { agility: 25 };

const plan = (stored: Record<string, number>, level: number, extra: Partial<AbilityRepairInput> = {}) =>
  planAbilityRepair({ stored, creation: CREATION, fortify: FORT, level, ...extra });

test('finding 063: a level-1 Lover stored 25 Agility short is the exact shape, repaired to creation', () => {
  const p = plan({ ...CREATION, agility: 50 }, 1);
  assert.equal(p.verdict, 'repair');
  assert.equal(p.exact, true);
  assert.equal(p.losses, 1);
  assert.deepEqual(p.changes, [{ attr: 'agility', from: 50, to: 75 }]);
  const twice = plan({ ...CREATION, agility: 25 }, 1);
  assert.deepEqual([twice.verdict, twice.exact, twice.losses], ['repair', true, 2], 'two lost deaths');
  assert.deepEqual(twice.changes, [{ attr: 'agility', from: 25, to: 75 }]);
  assert.equal(plan(CREATION, 1).verdict, 'none', 'a whole character');
  assert.equal(plan({ ...CREATION, agility: 85 }, 3).verdict, 'none', 'risen past creation');
});

test('finding 063: past level 1 only a deficit the Bittercup cannot explain is repaired, by the smallest amount', () => {
  const p = plan({ ...CREATION, strength: 55, agility: 50 }, 4);
  assert.deepEqual([p.verdict, p.exact, p.losses], ['repair', false, 1]);
  assert.deepEqual(p.changes, [{ attr: 'agility', from: 50, to: 75 }]);
  // Agility raised to 80 by level-ups and lowered once: 55, within the cup's 20. Not proven.
  assert.equal(plan({ ...CREATION, agility: 55 }, 4).verdict, 'unclear');
  // The cup alone on the fortified attribute: unclear (reported), never repaired.
  assert.equal(plan({ ...CREATION, agility: 75 - BITTERCUP_SLACK, strength: 60 }, 4).verdict, 'unclear');
  // The cup on an unfortified attribute and Agility whole: nothing.
  assert.equal(plan({ ...CREATION, luck: 40 - BITTERCUP_SLACK, strength: 60 }, 4).verdict, 'none');
});

test('finding 063: what the table cannot explain is reported, never applied', () => {
  assert.equal(plan({ ...CREATION, agility: 50, speed: 20 }, 4).verdict, 'unclear', 'an unfortified attribute far below creation');
  assert.equal(plan({ ...CREATION, agility: 50 }, 4, { extraFortified: ['strength'] }).verdict, 'unclear', 'a vampire');
  assert.equal(plan({ ...CREATION, agility: -100 }, 4).verdict, 'unclear', 'more lost deaths than any real character');
  assert.equal(planAbilityRepair({ stored: { ...CREATION, agility: 50 }, creation: CREATION, fortify: {}, level: 1 }).verdict, 'none', 'no sign');
});

test('finding 063: The Lady\'s two attributes move together', () => {
  const creation = { ...CREATION, agility: 50, endurance: 75, personality: 55 };
  const p = planAbilityRepair({ stored: { ...creation, endurance: 50, personality: 45 }, creation, fortify: { endurance: 25, personality: 25 }, level: 6 });
  assert.equal(p.verdict, 'repair');
  // Endurance proves one loss; Personality (risen 15 past creation, then lowered) gets it back too.
  assert.deepEqual(p.changes, [{ attr: 'endurance', from: 50, to: 75 }, { attr: 'personality', from: 45, to: 70 }]);
});

// Every true character a retail game can make (creation, then level-up rises, maybe the cup once),
// lowered k' times: the repair never raises an attribute past its true value.
test('finding 063: the repair never overshoots the true value', () => {
  let repaired = 0;
  for (const rise of [0, 5, 10, 20, 25, 40]) for (const cup of [0, BITTERCUP_SLACK]) for (const lost of [1, 2, 3]) for (const level of [1, 5]) {
    if (level === 1 && rise > 0) continue;
    const truth = { ...CREATION, agility: CREATION.agility + rise - cup };
    const stored = { ...truth, agility: truth.agility - lost * 25 };
    const p = plan(stored, level);
    for (const c of p.changes) assert.ok(c.to <= truth[c.attr as keyof typeof truth], `rise ${rise} cup ${cup} lost ${lost} level ${level}: ${c.to} > ${truth.agility}`);
    if (p.verdict === 'repair') repaired++;
  }
  assert.ok(repaired > 10, `most shapes are provable (${repaired})`);
});

test('finding 063: planForDoc reads creation from the content table and the spellbook\'s other abilities', async () => {
  const dir = tmpDataDir();
  writeFileSync(join(dir, 'content-table.json'), JSON.stringify(TABLE));
  const table = await ContentTable.load(dir);
  for (const a of ABILITY_REPAIR_ATTRS) assert.equal(table.chargenCeiling(LOVER)!.attributes[a], CREATION[a], a);
  const doc = { appearance: LOVER, spells: ['mooncalf ability', "lover's kiss"], stats: { level: 1, attributes: { ...CREATION, agility: 50 } } };
  assert.deepEqual(planForDoc(table, doc)?.changes, [{ attr: 'agility', from: 50, to: 75 }]);
  assert.equal(planForDoc(table, { ...doc, spells: ['mooncalf ability', 'vampire attributes'] })?.verdict, 'unclear');
  assert.equal(planForDoc(table, { ...doc, appearance: { ...LOVER, race: 'mod race' } }), undefined, 'a race the table lacks');
});

async function lowered(t: TestContext, mode: 'report' | 'apply' | undefined) {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify(TABLE));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 }, ...(mode ? { persist: { abilityRepair: mode } } : {}) } as never });
  t.after(() => server.close());
  const events: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (e.event === 'players.ability_repair') events.push(e as never); }));
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { welcome } = await c.joinAsNew('Wheezy');
  const charId = server.roster.get(welcome['playerId'] as number)!.charId;
  c.sendEvent('PlayerAppearance', LOVER);
  c.sendEvent('ChargenComplete', {});
  await new Promise((r) => setTimeout(r, 100));
  c.close();
  await new Promise((r) => setTimeout(r, 150));
  // What a tab closed during the death wait left: the corpse's Agility, 25 short.
  server.playerStore.update(charId, (d) => {
    d.appearance = LOVER;
    d.spells = ['mooncalf ability', "lover's kiss"];
    d.stats = { ...d.stats, level: 1, attributes: { ...CREATION, agility: 50 } };
  }, 'now');
  await server.flush();
  const c2 = await TestClient.connect(server.port);
  t.after(() => c2.close());
  c2.hello();
  await c2.waitJson('SessionHelloOk');
  c2.login('Wheezy', 'hunter22', { characterId: charId });
  const w = await c2.waitJson('SessionWelcome');
  await server.flush();
  const rec = w['playerRecord'] as { stats?: { attributes?: Record<string, number> } } | null;
  const stored = readPlayerDoc(dataDir, charId) as { stats?: { attributes?: Record<string, number>; dynamic?: { ft?: { b: number } } } };
  return { welcomeAgility: rec?.stats?.attributes?.['agility'], stored, events };
}

test('finding 063: at login the default (report) logs the lowered Lover and changes nothing', async (t) => {
  const r = await lowered(t, undefined);
  assert.equal(r.welcomeAgility, 50, 'report changes nothing');
  assert.equal(r.stored.stats?.attributes?.['agility'], 50);
  assert.equal(r.events.length, 1, JSON.stringify(r.events));
  assert.equal(r.events[0]?.['verdict'], 'repair');
  assert.equal(r.events[0]?.['applied'], false);
  assert.equal(r.events[0]?.['mode'], 'report');
});

test('finding 063: at login, apply gives the Lover her Agility back before the Welcome carries it', async (t) => {
  const r = await lowered(t, 'apply');
  assert.equal(r.welcomeAgility, 75, 'the Welcome restores the repaired base');
  assert.equal(r.stored.stats?.attributes?.['agility'], 75, 'and it is stored');
  assert.equal(r.events[0]?.['applied'], true);
});
