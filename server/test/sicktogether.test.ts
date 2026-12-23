// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// DISEASE, VAMPIRISM AND THE WOLF IN COMPANY (findings 1783 on). What one character catches, becomes or is cured of is theirs:
// a friend in the party, a stranger in view and a friend who is away see it or hear of it, and none of it lands on them.
// The production checks are on (no harness limits) and a cure needs a cause (cureCheck "enforce").
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { eventsOf, groupWorld, settle, until, type Body, type Friend, type GroupWorld } from './partygroup';
import { cureCheck } from '../src/core/curecheck';

const POTION = 'p_cure_common_s', ATAXIA = 'ataxia', CHANCRE = 'ash-chancre', V_BLOOD = 'vampire blood aundae', W_BLOOD = 'werewolf blood', SUN = 'vampire sun damage';
const GIFTS = ['vampire attributes', 'vampire skills', 'vampire immunities', SUN, 'vampire touch', 'vampire aundae specials'];
const type = (t: number) => ({ mag: 0, dur: 0, t });
const TABLES = {
  'content-table.json': {
    storyActors: {}, items: ['gold_001', POTION, 'p_cure_blight_s'],
    spells: { fireball: type(0), [ATAXIA]: type(3), [CHANCRE]: type(2), [V_BLOOD]: type(3), [W_BLOOD]: type(3), 'werewolf vision': type(1),
      ...Object.fromEntries(GIFTS.map((g) => [g, type(g === 'vampire touch' ? 0 : 1)])) },
    effects: { [POTION]: [[69, -1]], p_cure_blight_s: [[70, -1]] },
  },
};
const LOOK = { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_02', isMale: true, class: 'nightblade' };
const rec = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)!;
const book = (w: GroupWorld, f: Friend) => (rec(w, f).spells ?? []).map((s) => s.toLowerCase());
const has = (w: GroupWorld, f: Friend, id: string) => book(w, f).includes(id);
const looks = (viewer: Friend, of: Friend) => eventsOf(viewer.c, 'PlayerAppearance').filter((l) => l['id'] === of.id);
const lastLook = (viewer: Friend, of: Friend): Body | undefined => looks(viewer, of).at(-1);
const bodyCured = (w: GroupWorld, f: Friend, id: string) => eventsOf(w.peer, 'AvatarRestore').some((r) => r['id'] === f.id && ((r['cure'] as string[]) ?? []).includes(id));
const given = (f: Friend, id: string) => eventsOf(f.c, 'SelfSpells').filter((s) => ((s['add'] as string[]) ?? []).includes(id)).length;
const taken = (f: Friend, id: string) => eventsOf(f.c, 'SelfSpells').filter((s) => ((s['remove'] as string[]) ?? []).includes(id)).length;

/** Avis and Brannoc are friends, Cael is a stranger beside them. */
async function road(t: TestContext) {
  let shift = 0;
  const now = cureCheck.now;
  cureCheck.now = () => Date.now() + shift;
  t.after(() => { cureCheck.now = now; });
  const w = await groupWorld(t, { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 600, cureCheck: 'enforce' } }, undefined, TABLES);
  const [a, b, c] = [await w.join('Avis'), await w.join('Brannoc'), await w.join('Cael')];
  w.party(a, b);
  for (const f of [a, b, c]) {
    f.c.sendEvent('PlayerAppearance', { ...LOOK, name: f.name });
    f.c.sendEvent('PlayerSpellbook', { add: ['fireball'], remove: [] });
    f.c.sendEvent('PlayerInventory', { items: [{ id: POTION, n: 1 }, { id: 'p_cure_blight_s', n: 1 }] });
    await until(() => has(w, f, 'fireball') && (rec(w, f).inventory ?? []).length === 2 && rec(w, f).appearance !== undefined, `${f.name}'s record`);
  }
  const bites = async (ids: string[], ...who: Friend[]) => {
    w.peer.sendEvent('AvatarEffectsBatch', { entries: who.map((f) => ({ id: f.id, spellsAdd: ids })) });
    await until(() => who.every((f) => ids.every((id) => has(w, f, id))), `${ids.join()} caught`);
  };
  /** The potion is used up, then the page's book says what it ended. */
  const drinks = async (f: Friend, potion: string, ended: string[]) => {
    shift += 6_000; // the fight is over
    f.c.sendEvent('PlayerInventory', { items: (rec(w, f).inventory ?? []).filter((i) => i.id !== potion).map((i) => ({ id: i.id, n: i.n })) });
    await settle(150);
    f.c.sendEvent('PlayerSpellbook', { add: [], remove: ended });
  };
  return { w, a, b, c, bites, drinks };
}

test('one fight infects two friends; the potion of one ends it for that one only', async (t) => {
  const { w, a, b, c, bites, drinks } = await road(t);
  await bites([ATAXIA, V_BLOOD], a, b);
  assert.equal(has(w, c, ATAXIA) || has(w, c, V_BLOOD), false, 'the stranger was not hit');
  await drinks(a, POTION, [ATAXIA, V_BLOOD]);
  await until(() => !has(w, a, ATAXIA) && !has(w, a, V_BLOOD), 'cured');
  await until(() => bodyCured(w, a, V_BLOOD), 'the body that fights too');
  await settle(4_000); // past the grace: nothing is handed back
  assert.deepEqual([given(a, ATAXIA), given(a, V_BLOOD)], [1, 1], 'said once, when they were caught');
  assert.ok(has(w, b, ATAXIA) && has(w, b, V_BLOOD), 'the friend is still sick');
  assert.equal(bodyCured(w, b, ATAXIA) || bodyCured(w, b, V_BLOOD) || taken(b, ATAXIA) + taken(b, V_BLOOD) > 0, false);
});

test('a cure while the friend is away leaves the friend as sick as they went, and the friend\'s own potion still works', async (t) => {
  const { w, a, b, bites, drinks } = await road(t);
  await bites([V_BLOOD], a, b);
  b.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === b.name), 'away');
  await drinks(a, POTION, [V_BLOOD]);
  await until(() => !has(w, a, V_BLOOD), 'cured');
  const back = await w.join(b.name, true);
  assert.ok(has(w, back, V_BLOOD) && !has(w, a, V_BLOOD));
  await drinks(back, POTION, [V_BLOOD]);
  await until(() => !has(w, back, V_BLOOD), 'the friend cured by their own');
  await until(() => bodyCured(w, back, V_BLOOD), 'on the new body');
});

test('1573 and 1783: a disease from the blow and again from the body is one disease, and one potion ends it', async (t) => {
  for (const first of ['the blow', 'the body']) {
    const { w, a, bites, drinks } = await road(t);
    const opens = () => a.c.sendEvent('PlayerSpellbook', { add: [CHANCRE], remove: [] }); // the page rolls it on opening the dead creature
    if (first === 'the blow') { await bites([CHANCRE], a); opens(); } else { opens(); await until(() => has(w, a, CHANCRE), 'caught'); await bites([CHANCRE], a); }
    await settle(200);
    assert.equal(book(w, a).filter((s) => s === CHANCRE).length, 1, `${first} first: once in the book`);
    await drinks(a, 'p_cure_blight_s', [CHANCRE]);
    await until(() => !has(w, a, CHANCRE), 'cured');
    await until(() => bodyCured(w, a, CHANCRE), 'the body too');
    const before = given(a, CHANCRE);
    w.peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.id, spellsAdd: [CHANCRE] }] }); // a word from before the cure
    await settle(3_800);
    assert.equal(has(w, a, CHANCRE) || given(a, CHANCRE) > before, false, `${first} first: it stays gone`);
  }
});

test('a friend turns into a vampire and is cured: party, stranger and latecomer see it, nobody else changes', async (t) => {
  const { w, a, b, c, bites } = await road(t);
  await bites([V_BLOOD], a);
  await w.walk(c, '5,5');
  a.c.sendEvent('GlobalVarUpdate', { name: 'PCVampire', value: 1, seq: 1 });
  a.c.sendEvent('GlobalVarUpdate', { name: 'VampClan', value: 1, seq: 2 });
  a.c.sendEvent('PlayerSpellbook', { add: GIFTS, remove: [V_BLOOD] });
  a.c.sendEvent('PlayerAppearance', { ...LOOK, name: a.name, vampireSpell: SUN });
  await until(() => lastLook(b, a)?.['vampireSpell'] === SUN, 'the friend sees the face');
  assert.ok(GIFTS.every((g) => has(w, a, g)) && !has(w, a, V_BLOOD), book(w, a).join());
  assert.equal(looks(c, a).some((l) => l['vampireSpell'] !== undefined), false, 'nobody far away is told');
  await w.walk(c, '0,0');
  await until(() => lastLook(c, a)?.['vampireSpell'] === SUN, 'the stranger who comes sees it');
  b.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === b.name), 'away');
  const late = await w.join(b.name, true);
  await until(() => lastLook(late, a)?.['vampireSpell'] === SUN, 'and after a login');
  a.c.sendEvent('GlobalVarUpdate', { name: 'PCVampire', value: -1, seq: 3 });
  a.c.sendEvent('PlayerSpellbook', { add: [], remove: GIFTS });
  a.c.sendEvent('PlayerAppearance', { ...LOOK, name: a.name });
  await until(() => [late, c].every((f) => lastLook(f, a) !== undefined && lastLook(f, a)!['vampireSpell'] === undefined), 'the face is gone for both');
  await settle(300);
  for (const f of [late, c]) {
    assert.deepEqual(book(w, f), ['fireball'], `${f.name}'s book`);
    assert.equal(Object.keys(rec(w, f).globals ?? {}).some((k) => /^(pcvampire|vampclan)$/i.test(k)), false, `${f.name} is no vampire`);
    assert.equal(eventsOf(f.c, 'GlobalVarUpdate').some((g) => /^(pcvampire|vampclan)$/i.test(String(g['name']))), false, `${f.name}'s game was not told so either`);
  }
  assert.deepEqual(book(w, a), ['fireball'], 'cured');
});

test('a friend becomes the wolf: whoever sees it sees it, the known name and the price are the wolf\'s alone', async (t) => {
  const { w, a, b, c, bites } = await road(t);
  await bites([W_BLOOD], a);
  a.c.sendEvent('GlobalVarUpdate', { name: 'PCWerewolf', value: 1, seq: 1 });
  a.c.sendEvent('PlayerSpellbook', { add: ['werewolf vision'], remove: [W_BLOOD] });
  a.c.sendEvent('PlayerAppearance', { ...LOOK, name: a.name, isWerewolf: true });
  a.c.sendEvent('GlobalVarUpdate', { name: 'PCKnownWerewolf', value: 1, seq: 2 });
  a.c.sendEvent('CrimeUpdate', { bounty: 1000, base: 0 });
  await until(() => [b, c].every((f) => lastLook(f, a)?.['isWerewolf'] === true), 'both see the wolf');
  await until(() => rec(w, a).bounty === 1000, 'the price');
  await until(() => eventsOf(w.peer, 'AvatarKnownWerewolf').some((k) => k['id'] === a.id && k['on'] === true), 'the simulator knows');
  assert.equal(eventsOf(w.peer, 'AvatarKnownWerewolf').some((k) => k['id'] !== a.id), false);
  for (const f of [b, c]) {
    assert.equal(rec(w, f).bounty ?? 0, 0, `${f.name} pays nothing`);
    assert.equal(Object.keys(rec(w, f).globals ?? {}).some((k) => /werewolf/i.test(k)), false, `${f.name} is not known for one`);
  }
  a.c.sendEvent('PlayerSpellbook', { add: [], remove: ['werewolf vision'] });
  a.c.sendEvent('PlayerAppearance', { ...LOOK, name: a.name });
  await until(() => [b, c].every((f) => lastLook(f, a)?.['isWerewolf'] === undefined), 'dawn');
});
