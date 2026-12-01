// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-322 (H1): a client-declared fall of attribute damage is a cure only with a cause.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { cureCheck, CURE_BUDGET, CURE_GRACE_MS, CAUSE_REPORT_CAP, type Eff } from '../src/core/curecheck';
import type { Player } from '../src/core/players';
import { metrics } from '../src/metrics';
import { blessings } from '../src/core/blessings';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PEER_PASS = 'peer-secret-1';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function world(t: { after(fn: () => unknown): void }, mode: 'observe' | 'enforce') {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, cureCheck: mode } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const welcome = await a.joinAsNew('Curer');
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 8 });
  await sleep(200);
  peer.inbox.events.length = 0;
  return { server, peer, a };
}
const cureSent = (peer: TestClient) => peer.inbox.events.some((e) => e.name === 'AvatarRestore' && (e.value as { ad?: unknown }).ad);

test('enforce: a bare fall of damage is refused, the client is corrected back, the record keeps it', async (t) => {
  const { peer, a } = await world(t, 'enforce');
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0 });
  const back = await a.waitEvent('SelfAttrDamage', undefined, 6000); // after the 3 s grace
  assert.deepEqual((back.value as { damage: Record<string, number> }).damage, { strength: 8 });
  await sleep(200);
  assert.ok(!cureSent(peer), 'no cure reached the avatar');
});

test('enforce: a fall after a potion was used up (inventory) is a cure', async (t) => {
  const { peer, a } = await world(t, 'enforce');
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: 'p_restore_strength_s', n: 1 }] });
  await sleep(150);
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }] });
  await sleep(150);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0 });
  const got = await peer.waitEvent('AvatarRestore', (v) => (v as { ad?: unknown }).ad !== undefined, 3000);
  assert.deepEqual((got.value as { ad: unknown }).ad, { strength: { to: 0, by: 8 } });
});

test('observe: a bare cure passes, but one right after the attribute was hit is refused (combat window)', async (t) => {
  const { peer, a } = await world(t, 'observe');
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 4 });
  await peer.waitEvent('AvatarRestore', (v) => (v as { ad?: unknown }).ad !== undefined, 3000);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 9 }); // drained again on the peer
  await sleep(150);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0 }); // ...and "cured" at once
  const back = await a.waitEvent('SelfAttrDamage', undefined, 6000); // after the 3 s grace
  assert.deepEqual((back.value as { damage: Record<string, number> }).damage, { strength: 9 });
  assert.ok(!cureSent(peer), 'mid-fight cure refused even in observe');
});

// ---------------------------------------------------------------- precise causes (unit)
// A fake content table: effects as gen-content-table.mjs writes them ([effect, attribute]).
const FX: Record<string, Eff[]> = {
  p_restore_strength: [[74, 0]],          // Restore Strength
  p_restore_agility: [[74, 3]],
  p_cure_common: [[69, -1]],
  p_heal: [[75, -1]],                      // Restore Health only
  sp_restore_all: [[74, -1]],              // a spell restoring "any" attribute (no attribute given)
  ring_restore_str: [[74, 0]],
  sp_fireball: [[14, -1]],
  sp_shrine_x: [[74, -1], [69, -1]], // OT3-949: what a shrine ref's script casts at the player
};
function unit(mode: 'observe' | 'enforce') {
  const p = { name: 'u', accountKey: 'ku' } as Player;
  let now = 5_000_000;
  const saved = { mode: cureCheck.mode, now: cureCheck.now, e: cureCheck.effectsOf, d: cureCheck.dialogueEffects };
  cureCheck.mode = mode;
  cureCheck.now = () => now;
  cureCheck.effectsOf = (id) => FX[id] ?? [];
  cureCheck.dialogueEffects = (sp) => (sp === 'healer_npc' ? [[69, -1], [70, -1]] : []);
  const restore = () => Object.assign(cureCheck, { mode: saved.mode, now: saved.now, effectsOf: saved.e, dialogueEffects: saved.d });
  return { p, advance: (ms: number) => { now += ms; }, restore };
}
const attr = (p: Player, a: string, later?: { accept(): void; refuse(): void }) => cureCheck.check(p, `attr:${a}`, { what: 'attr', attr: a }, later);
const disease = (p: Player, id: string, t: number, later?: { accept(): void; refuse(): void }) => cureCheck.check(p, `spell:${id}`, { what: 'spell', id, t }, later);

test('enforce, honest paths: each cause cures what its effects restore', () => {
  const u = unit('enforce');
  try {
    const fresh = () => ({ name: 'u' + Math.random(), accountKey: 'k' } as Player);
    let p = fresh();
    cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['p_restore_strength']));
    assert.equal(attr(p, 'strength'), 'accept', 'potion drunk');
    p = fresh();
    cureCheck.noteCause(p, 'effect', [[74, 3]]);
    assert.equal(attr(p, 'agility'), 'accept', 'relayed active effect');
    p = fresh();
    cureCheck.noteActivate(p, ['sp_shrine_x']);
    assert.equal(attr(p, 'luck'), 'accept', 'shrine whose script casts Restore Attribute');
    assert.equal(disease(p, 'rust', 3), 'accept', '...and Cure Common Disease');
    p = fresh();
    cureCheck.noteTalk(p, 'healer_npc');
    assert.equal(disease(p, 'ash-chancre', 2), 'accept', 'healer in dialogue (blight)');
    cureCheck.noteTalk(p, undefined);
    u.advance(10_000);
    assert.equal(disease(p, 'rust', 3), 'accept', 'still a cause shortly after the window closed');
    // (OT3-947: a rest and a level-up cure nothing -- test/curecauses.test.ts.)
    p = fresh();
    cureCheck.noteCause(p, 'quest');
    assert.equal(attr(p, 'endurance'), 'accept', 'quest script');
    assert.equal(disease(p, 'rust', 3), 'accept');
    p = fresh();
    cureCheck.noteCause(p, 'cast', cureCheck.effectsOfIds(['sp_restore_all']));
    assert.equal(attr(p, 'personality'), 'accept', 'own spell with an unspecified attribute');
    p = fresh();
    cureCheck.noteCause(p, 'charge', cureCheck.effectsOfIds(['ring_restore_str']));
    assert.equal(attr(p, 'strength'), 'accept', 'enchanted item used');
  } finally { u.restore(); }
});

test('enforce, cheats: no cause, the wrong attribute, a Restore for a disease, an object that cures nothing', () => {
  const u = unit('enforce');
  try {
    const p = { name: 'c1', accountKey: 'k' } as Player;
    assert.equal(attr(p, 'strength'), 'refuse', 'no cause at all');
    cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['p_restore_agility']));
    assert.equal(attr(p, 'strength'), 'refuse', 'Restore Agility does not cure Strength');
    cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['p_heal']));
    assert.equal(disease(p, 'rust', 3), 'refuse', 'Restore Health does not cure a disease');
    cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['p_cure_common']));
    assert.equal(disease(p, 'ash-chancre', 2), 'refuse', 'Cure Common Disease does not cure a blight');
    assert.equal(disease(p, 'rust', 3), 'accept');
    const q = { name: 'c2', accountKey: 'k' } as Player;
    cureCheck.noteActivate(q, undefined);
    assert.equal(attr(q, 'strength'), 'refuse', 'a lever is no cause');
    cureCheck.noteCause(q, 'cast', cureCheck.effectsOfIds(['sp_fireball']));
    assert.equal(attr(q, 'strength'), 'refuse', 'magicka spent on a fireball');
    u.advance(25_000);
    const r = { name: 'c3', accountKey: 'k' } as Player;
    cureCheck.noteCause(r, 'item', cureCheck.effectsOfIds(['p_restore_strength']));
    u.advance(21_000);
    assert.equal(attr(r, 'strength'), 'refuse', 'a cause expires after 20 s');
  } finally { u.restore(); }
});

test('combat window (both modes): only a relayed effect that restores THAT attribute', () => {
  for (const mode of ['observe', 'enforce'] as const) {
    const u = unit(mode);
    try {
      const p = { name: 'f' + mode, accountKey: 'k' } as Player;
      cureCheck.noteHit(p);
      cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['p_heal']));
      assert.equal(attr(p, 'strength'), 'refuse', `${mode}: an item that restores something else does not explain a mid-fight cure`);
      cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['unknown_trinket']));
      assert.equal(attr(p, 'strength'), 'refuse', `${mode}: nor does an item the table cannot describe`);
      cureCheck.noteCause(p, 'effect', [[74, 3]]);
      assert.equal(attr(p, 'strength'), 'refuse', `${mode}: a relayed Restore Agility does not cure Strength`);
      cureCheck.noteCause(p, 'effect', [[74, 0]]);
      assert.equal(attr(p, 'strength'), 'accept', `${mode}: a relayed Restore Strength does`);
    } finally { u.restore(); }
  }
});

test('observe: unmatched cures are applied and counted; past the budget too (OT3-496)', () => {
  const u = unit('observe');
  try {
    const p = { name: 'o', accountKey: 'k' } as Player;
    assert.equal(attr(p, 'speed'), 'accept', 'no cause: observed');
    cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['p_heal']));
    assert.equal(disease(p, 'rust', 3), 'accept', 'mismatch: observed');
    for (let i = 1; i < CURE_BUDGET; i++) assert.equal(attr(p, 'speed'), 'accept');
    const before = metrics.cureRefused.get({ kind: 'attr_budget_observed' }) ?? 0;
    assert.equal(attr(p, 'speed'), 'accept', 'OT3-496: observe never undoes a cure, even past the budget');
    assert.equal((metrics.cureRefused.get({ kind: 'attr_budget_observed' }) ?? 0) - before, 1, 'the overrun is counted');
  } finally { u.restore(); }
});

test('a cure whose cause lands after it waits CURE_GRACE_MS, then is applied or refused', () => {
  const u = unit('enforce');
  try {
    const p = { name: 'g', accountKey: 'k' } as Player;
    const log: string[] = [];
    const later = (tag: string) => ({ accept: () => log.push(`${tag}:accept`), refuse: () => log.push(`${tag}:refuse`) });
    assert.equal(attr(p, 'strength', later('a')), 'pending');
    assert.equal(attr(p, 'agility', later('b')), 'pending');
    u.advance(1_500);
    cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['p_restore_strength'])); // the 2 s inventory diff
    assert.deepEqual(log, ['a:accept']);
    u.advance(CURE_GRACE_MS);
    cureCheck.sweep();
    assert.deepEqual(log, ['a:accept', 'b:refuse']);
    assert.equal(cureCheck.pendingCount(p), 0);
  } finally { u.restore(); }
});

test('no effects in the table (older table): any cause classifies, as before', () => {
  const u = unit('enforce');
  try {
    cureCheck.effectsOf = cureCheck.dialogueEffects = undefined;
    const p = { name: 'old', accountKey: 'k' } as Player;
    assert.equal(attr(p, 'strength'), 'refuse');
    cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['anything']));
    assert.equal(attr(p, 'strength'), 'accept');
    assert.equal(disease(p, 'rust', 3), 'accept');
    const q = { name: 'old2', accountKey: 'k' } as Player;
    cureCheck.noteActivate(q, undefined);
    assert.equal(attr(q, 'luck'), 'accept', 'an activation is a causes-only cause without a table');
  } finally { u.restore(); }
});

test('client cause reports are rate-capped', () => {
  const u = unit('enforce');
  try {
    const p = { name: 'cap', accountKey: 'k' } as Player;
    for (let i = 0; i < CAUSE_REPORT_CAP; i++) cureCheck.noteActivate(p, undefined);
    cureCheck.noteActivate(p, ['sp_shrine_x']); // over the cap: ignored
    assert.equal(attr(p, 'strength'), 'refuse');
    u.advance(11_000);
    cureCheck.noteActivate(p, ['sp_shrine_x']);
    assert.equal(attr(p, 'strength'), 'accept');
  } finally { u.restore(); }
});

// integration of OT3-322 (precise causes) with OT3-278 false-positives F6: the F6 cases, on the
// precise API. (F6's own test drove the older attr() API the cures work replaced.)
test('F6: a Restore potion drunk mid-fight cures its attribute (it may never show as an active spell)', () => {
  for (const mode of ['observe', 'enforce'] as const) {
    const u = unit(mode);
    try {
      const p = { name: 'f6' + mode, accountKey: 'k' } as Player;
      cureCheck.noteHit(p);
      assert.equal(attr(p, 'strength'), 'refuse', 'hit, no cause');
      cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['p_restore_strength']));
      assert.equal(attr(p, 'strength'), 'accept', `${mode}: a potion drunk mid-fight is a cure`);
      assert.equal(attr(p, 'agility'), 'refuse', `${mode}: ...of the attribute it restores only`);
    } finally { u.restore(); }
  }
});

test('F6: without an effect table a potion drunk mid-fight still explains the cure', () => {
  const u = unit('enforce');
  try {
    cureCheck.effectsOf = cureCheck.dialogueEffects = undefined;
    const p = { name: 'f6old', accountKey: 'k' } as Player;
    cureCheck.noteHit(p);
    cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['anything']));
    assert.equal(attr(p, 'strength'), 'accept');
  } finally { u.restore(); }
});

test('F6: a cure with a matched cause never counts against the budget (five Restore potions for a 50-point drain)', () => {
  for (const table of [true, false]) {
    const u = unit('observe');
    try {
      if (!table) cureCheck.effectsOf = cureCheck.dialogueEffects = undefined;
      const p = { name: 'f6b' + table, accountKey: 'k' } as Player;
      for (let i = 0; i < CURE_BUDGET; i++) assert.equal(attr(p, 'strength'), 'accept', 'no cause: observed, budgeted');
      assert.equal(attr(p, 'strength'), 'accept', 'OT3-496: past the budget, observed and applied');
      for (let i = 0; i < 5; i++) {
        cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds([table ? 'p_restore_strength' : 'anything']));
        assert.equal(attr(p, 'strength'), 'accept', `restore potion ${i + 1} was undone (table=${table})`);
      }
    } finally { u.restore(); }
  }
});

// ---------------------------------------------------------------- H2: spell provenance
const spellsOf = async (server: { flush(): Promise<void> }, _a: TestClient) => { await server.flush(); };
const cureOf = (peer: TestClient) => peer.inbox.events.find((e) => e.name === 'AvatarRestore' && Array.isArray((e.value as { cure?: unknown }).cure));

test('H2: a peer-given vampirism is not removable by a bare declaration; the client gets it back quietly', async (t) => {
  const { server, peer, a } = await world(t, 'observe');
  peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, spellsAdd: ['vampire attributes'] }] });
  await a.waitEvent('SelfSpells');
  a.inbox.events.length = 0; peer.inbox.events.length = 0;
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['vampire attributes'] });
  const back = await a.waitEvent('SelfSpells', (v) => (v as { quiet?: boolean }).quiet === true, 3000);
  assert.deepEqual((back.value as { add: string[] }).add, ['vampire attributes']);
  await sleep(150);
  assert.equal(cureOf(peer), undefined, 'no cure reached the avatar');
  await spellsOf(server, a);
  // ...and a journal write (the cure quest's dialogue result) right before lets it go.
  a.sendEvent('JournalEntry', { questId: 'va_vampcure', index: 10 });
  await sleep(150);
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['vampire attributes'] });
  await peer.waitEvent('AvatarRestore', (v) => Array.isArray((v as { cure?: unknown }).cure), 3000);
});

test('H2 enforce: a peer-given disease needs a cure cause; a client-added spell is the client\'s to drop', async (t) => {
  const { peer, a } = await world(t, 'enforce');
  peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, spellsAdd: ['ataxia'] }] });
  await a.waitEvent('SelfSpells');
  a.inbox.events.length = 0; peer.inbox.events.length = 0;
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['ataxia'] });
  await a.waitEvent('SelfSpells', (v) => (v as { quiet?: boolean }).quiet === true, 6000); // after the 3 s grace
  assert.equal(cureOf(peer), undefined);
  // A client-declared spell, then dropped: allowed, and the peer is told.
  a.sendEvent('PlayerSpellbook', { add: ['fireball'], remove: [] });
  await sleep(150);
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['fireball'] });
  const c = await peer.waitEvent('AvatarRestore', (v) => Array.isArray((v as { cure?: unknown }).cure), 3000);
  assert.deepEqual((c.value as { cure: string[] }).cure, ['fireball']);
  // The disease after a potion was used up (a Cure Common Disease potion): cured.
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: 'p_cure_common_s', n: 1 }] });
  await sleep(150);
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }] });
  await sleep(150);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['ataxia'] });
  const c2 = await peer.waitEvent('AvatarRestore', (v) => Array.isArray((v as { cure?: unknown }).cure), 3000);
  assert.deepEqual((c2.value as { cure: string[] }).cure, ['ataxia']);
});

test('H2: an ESM ability or curse (by SPDT type) is protected even when the client added it', async () => {
  const { spellRemovable } = await import('../src/core/playerstate');
  const p = { name: 'y', accountKey: 'k2' } as Player;
  const ctx = { spellType: (id: string) => (id === 'mark of x' ? 1 : id === 'hex' ? 4 : id === 'rust' ? 3 : 0) } as never;
  assert.equal(spellRemovable(ctx, p, 'mark of x', 'c'), false);
  assert.equal(spellRemovable(ctx, p, 'hex', undefined), false);
  assert.equal(spellRemovable(ctx, p, 'rust', 'c'), true, 'a disease the client added itself');
  assert.equal(spellRemovable(ctx, p, 'flame', 'p'), true, 'an ordinary spell');
});

// ---------------------------------------------------------------- with a content table (wire)
const TABLE = {
  items: ['gold_001', 'p_restore_agility_s', 'p_restore_strength_s'],
  spells: { ataxia: { mag: 0, dur: 0, t: 3 }, fireball: { mag: 30, dur: 0, t: 0 }, shrine_test_sp: { mag: 10, dur: 1, t: 0 } },
  effects: { p_restore_agility_s: [[74, 3]], p_restore_strength_s: [[74, 0]], ataxia: [[22, 3]], fireball: [[14, -1]], shrine_test_sp: [[74, -1], [69, -1]] },
  // OT3-949: keyed by record id, which the client names: no longer read by the cure check.
  objectEffects: { shrine_test: [[74, -1], [69, -1]] },
  dialogueEffects: { healer_test: [[69, -1]] },
};
async function tableWorld(t: { after(fn: () => unknown): void }) {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify(TABLE));
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, cureCheck: 'enforce' } },
  });
  // OT3-949: the shrine is the content ref REF in 0,0 (blessing-refs.json), not a record id the client names.
  const savedCasts = blessings.castsOf;
  blessings.castsOf = (cell, ref) => (cell.toLowerCase() === '0,0' && ref === 'c:7001:1' ? ['shrine_test_sp'] : undefined);
  // OT3-951: the healer is the content ref c:7002:1 (speaker-refs.json), not the `rid` the client sends.
  const savedSpeaker = cureCheck.speakerOf;
  cureCheck.speakerOf = (cell, ref) => (cell.toLowerCase() === '0,0' && ref === 'c:7002:1' ? 'healer_test' : undefined);
  t.after(() => { blessings.castsOf = savedCasts; cureCheck.speakerOf = savedSpeaker; return server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const welcome = await a.joinAsNew('TableCurer');
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 8, agility: 40, agility_damage: 6 });
  await sleep(200);
  peer.inbox.events.length = 0;
  return { server, peer, a };
}
const REF = { __refnum: { index: 7001, contentFile: 1 } };

test('table, enforce: a Restore Agility potion does not cure Strength; it cures Agility', async (t) => {
  const { peer, a } = await tableWorld(t);
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: 'p_restore_agility_s', n: 1 }] });
  await sleep(150);
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }] });
  await sleep(150);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0, agility: 40, agility_damage: 0 });
  const got = await peer.waitEvent('AvatarRestore', (v) => (v as { ad?: unknown }).ad !== undefined, 3000);
  assert.deepEqual((got.value as { ad: unknown }).ad, { agility: { to: 0, by: 6 } });
  const back = await a.waitEvent('SelfAttrDamage', undefined, 6000);
  assert.deepEqual((back.value as { damage: Record<string, number> }).damage, { strength: 8 });
});

test('table, enforce: a cure reported before its potion leaves the inventory waits for it', async (t) => {
  const { peer, a } = await tableWorld(t);
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: 'p_restore_strength_s', n: 1 }] });
  await sleep(150);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0, agility: 40, agility_damage: 6 });
  await sleep(1000);
  assert.ok(!cureSent(peer), 'not yet: no cause seen');
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }] }); // the 2 s diff lands
  const got = await peer.waitEvent('AvatarRestore', (v) => (v as { ad?: unknown }).ad !== undefined, 3000);
  assert.deepEqual((got.value as { ad: unknown }).ad, { strength: { to: 0, by: 8 } });
});

test('table, enforce: a shrine activation (its content ref) cures; a disease leaves with a healer in dialogue', async (t) => {
  const { peer, a } = await tableWorld(t);
  a.sendEvent('ObjectActivated', { ref: REF, cellKey: '0,0', rid: 'shrine_test' });
  await sleep(150);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0, agility: 40, agility_damage: 6 });
  const got = await peer.waitEvent('AvatarRestore', (v) => (v as { ad?: unknown }).ad !== undefined, 3000);
  assert.deepEqual((got.value as { ad: unknown }).ad, { strength: { to: 0, by: 8 } });
  peer.sendEvent('AvatarEffectsBatch', { entries: [{ id: a.playerId, spellsAdd: ['ataxia'] }] });
  await a.waitEvent('SelfSpells');
  await sleep(5_200); // past the combat window the peer's effect opened
  peer.inbox.events.length = 0;
  a.sendEvent('DialogueLock', { ref: { __refnum: { index: 7002, contentFile: 1 } }, cellKey: '0,0', want: true, rid: 'fargoth' });
  await a.waitEvent('DialogueLockResult');
  a.sendEvent('PlayerSpellbook', { add: [], remove: ['ataxia'] });
  const c = await peer.waitEvent('AvatarRestore', (v) => Array.isArray((v as { cure?: unknown }).cure), 3000);
  assert.deepEqual((c.value as { cure: string[] }).cure, ['ataxia']);
});

test('invariant: cause reports grant nothing (no restore, no spell, no item, record unchanged)', async (t) => {
  const { server, peer, a } = await tableWorld(t);
  a.inbox.events.length = 0;
  for (let i = 0; i < 10; i++) a.sendEvent('ObjectActivated', { ref: REF, cellKey: '0,0', rid: 'shrine_test' });
  a.sendEvent('DialogueLock', { ref: { __refnum: { index: 7002, contentFile: 1 } }, cellKey: '0,0', want: true, rid: 'healer_test' });
  await sleep(400);
  await server.flush();
  const granted = ['AvatarRestore', 'SelfSpells', 'SelfItemStates', 'SelfAttrDamage', 'ItemGrant'];
  assert.ok(!peer.inbox.events.some((e) => granted.includes(e.name)), 'nothing reached the avatar');
  assert.ok(!a.inbox.events.some((e) => granted.includes(e.name)), 'nothing reached the client');
});

// ---------------------------------------------------------------- what enforce refuses (item 2)
test('enforce: a timed Restore Strength lowers damage every second: not budgeted; an unexplained run is', () => {
  const u = unit('observe');
  try {
    const p = { name: 'tick', accountKey: 'k' } as Player;
    cureCheck.noteCause(p, 'effect', [[74, 0]]);
    for (let i = 0; i < CURE_BUDGET + 4; i++) { assert.equal(attr(p, 'strength'), 'accept', `tick ${i}`); u.advance(1_000); }
    for (let i = 0; i < CURE_BUDGET; i++) assert.equal(attr(p, 'agility'), 'accept', 'observed, budgeted');
    assert.equal(attr(p, 'agility'), 'accept', 'OT3-496: observe applies past the budget (counted)');
  } finally { u.restore(); }
});

test('protected spells: a curse only with a Remove Curse effect; an ability or vampirism only after a journal write', async () => {
  const { spellRemovable } = await import('../src/core/playerstate');
  const u = unit('enforce');
  try {
    const p = { name: 'curse', accountKey: 'k' } as Player;
    const ctx = { spellType: (id: string) => (id === 'hex' ? 4 : id === 'mark' ? 1 : undefined) } as never;
    cureCheck.noteActivate(p, ['sp_shrine_x']);
    cureCheck.noteTalk(p, 'healer_npc');
    cureCheck.noteCause(p, 'item', [[74, -1], [69, -1]]);
    assert.equal(spellRemovable(ctx, p, 'hex', 'p'), false, 'curse, with only Restore/Cure Disease causes');
    cureCheck.noteCause(p, 'item', [[100, -1]]); // a Remove Curse potion
    assert.equal(spellRemovable(ctx, p, 'hex', 'p'), true, 'a curse goes with a Remove Curse effect');
    assert.equal(spellRemovable(ctx, p, 'mark', 'c'), false, 'an ability never does');
    assert.equal(spellRemovable(ctx, p, 'vampire attributes', 'p'), false, 'nor vampirism (id denylist)');
    cureCheck.noteCause(p, 'quest');
    assert.equal(spellRemovable(ctx, p, 'vampire attributes', 'p'), true, 'the cure quest');
  } finally { u.restore(); }
});

test('OT3-732 observe: a cure reported a beat before its potion leaves the pack is not counted; an unexplained one is, after the grace', () => {
  const u = unit('observe');
  try {
    const later = { accept() {}, refuse() {} };
    const p = { name: 'o727', accountKey: 'k727' } as Player;
    const kind = { kind: 'attr_nocause_observed' };
    const c0 = metrics.cureRefused.get(kind) ?? 0;
    // s431 step 4: the attribute report went first, the potion's declaration in the same frame after it.
    assert.equal(attr(p, 'strength', later), 'accept', 'observe applies the cure at once');
    assert.equal(cureCheck.observingCount(p), 1, 'its count waits for a cause');
    u.advance(300);
    cureCheck.noteCause(p, 'item', cureCheck.effectsOfIds(['p_restore_strength']));
    assert.equal(cureCheck.observingCount(p), 0, 'the potion explains it');
    u.advance(CURE_GRACE_MS + 1);
    cureCheck.sweep();
    assert.equal((metrics.cureRefused.get(kind) ?? 0) - c0, 0, 'an honest potion is never counted as a cure with no cause');
    // A cure nothing explains is still counted, once the grace is over.
    const q = { name: 'o727b', accountKey: 'k727' } as Player;
    assert.equal(attr(q, 'speed', later), 'accept');
    cureCheck.sweep();
    assert.equal((metrics.cureRefused.get(kind) ?? 0) - c0, 0, 'not inside the grace');
    u.advance(CURE_GRACE_MS + 1);
    cureCheck.sweep();
    assert.equal((metrics.cureRefused.get(kind) ?? 0) - c0, 1, 'counted after it');
    assert.equal(cureCheck.observingCount(q), 0);
  } finally { u.restore(); }
});
