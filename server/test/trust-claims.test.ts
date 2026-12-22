// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-584: combat and quest CLAIMS the server took on the sender's word. Each case is the exploit
// from the trust audit (2026-11-16): a cast shown on another player's puppet, a revive by a
// spell that heals nothing, helper gold for a quest stage no content has, a peer-only quest
// event from a system connection that is not the world peer, and PvP opened by dropping the
// builtin `pvp` plugin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Combat } from '../src/core/combat';
import { Quests } from '../src/core/quests';
import { buildEffectTables } from '../src/phase/effectcheck';
import { HookBus } from '../src/plugins/loader';
import { PlayerStore } from '../src/persist/playerstore';
import { CellStore } from '../src/persist/cellstore';
import type { Player, Roster } from '../src/core/players';
import type { PluginApi } from '../src/plugins/api';
import { tmpDataDir } from './helpers';

type Sent = { name: string; body: Record<string, unknown> };
function fake(id: number, cellKey: string, extra: Partial<Player> = {}): Player {
  const sent: Sent[] = [];
  return {
    id, name: `P${id}`, accountKey: `p${id}`, charId: `p${id}`, inWorld: true, cellKey,
    peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }), sent },
    ...extra,
  } as unknown as Player;
}
const sentOf = (p: Player, name: string) =>
  (p.peer as unknown as { sent: Sent[] }).sent.filter((e) => e.name === name).map((e) => e.body);

function combatWorld(players: Player[], extra: Partial<ConstructorParameters<typeof Combat>[0]> = {}) {
  const near = (_: string, fn: (p: Player) => void) => { for (const p of players) fn(p); };
  const roster = {
    get: (id: number) => players.find((p) => p.id === id),
    inWorld: () => players,
    interest: { near },
  } as unknown as Roster;
  return new Combat({
    roster, maxHitDamage: 1000, worldPeer: () => undefined,
    holderOf: () => undefined, epochOf: () => 1,
    allowPlayerHit: () => true, knowsSource: () => 'spell' as const,
    ...extra,
  });
}
const castBody = (casterId: number) =>
  new Map<string, unknown>([['spellId', 'fireball'], ['casterId', casterId], ['kind', 'spell']]) as never;

test('CombatCast: the relayed casterId is the sender, whatever the client named; the relay is rate-bound', () => {
  const a = fake(1, '0,0'); const victim = fake(2, '0,0'); const viewer = fake(3, '0,0');
  const combat = combatWorld([a, victim, viewer]);
  combat.handleEvent(a, 'CombatCast', castBody(victim.id)); // "player 2 casts fireball"
  const [got] = sentOf(viewer, 'CombatCast');
  assert.equal(got?.casterId, a.id, 'a cast claimed for another player plays on the caster');
  for (let i = 0; i < 100; i++) combat.handleEvent(a, 'CombatCast', castBody(a.id));
  const relayed = sentOf(viewer, 'CombatCast').length;
  assert.ok(relayed <= 22, `${relayed} casts relayed in one instant`);
  assert.ok(a.casts?.get('fireball') !== undefined, 'the cast stamp a hit pairs with is still kept');
});

const healBody = (victimId: number) => new Map<string, unknown>([
  ['target', new Map<string, unknown>([['playerId', victimId]])],
  ['spellId', 'fireball'], ['casterId', 1], ['beneficial', true],
  ['effects', new Map<number, unknown>([[1, new Map<string, unknown>([['id', 'restorehealth'], ['magnitude', 10], ['duration', 1]])]])],
]) as never;

test('a revive needs a record that really restores health, not a claimed effect list', () => {
  const a = fake(1, '0,0'); const downed = fake(2, '0,0');
  const revived: number[] = [];
  const effects: Record<string, number[]> = { fireball: [14], 'hearth heal': [75] };
  const combat = combatWorld([a, downed], {
    revive: (_h, id) => { revived.push(id); return true; },
    effectsOf: (id) => effects[id.toLowerCase()],
  });
  a.casts = new Map([['fireball', Date.now()]]);
  combat.handleEvent(a, 'CombatSpellHit', healBody(2));
  assert.deepEqual(revived, [], 'Fire Damage claimed as Restore Health stood a downed player up');
  const heal = healBody(2) as unknown as Map<string, unknown>;
  heal.set('spellId', 'hearth heal');
  a.casts.set('hearth heal', Date.now());
  combat.handleEvent(a, 'CombatSpellHit', heal as never);
  assert.deepEqual(revived, [2], 'a real heal still revives');
});

test('helper gold is paid only for a stage the quest really has', async () => {
  const dir = tmpDataDir();
  const players = new PlayerStore(dir, 'w1');
  const cells = new CellStore(dir);
  const alt = fake(1, '0,0'); const main = fake(2, '0,0', { lastInputAt: Date.now() });
  const list = [alt, main];
  const roster = { inWorld: () => list, activeForAccount: (k: string) => list.find((p) => p.accountKey === k) } as unknown as Roster;
  const paid: string[] = [];
  const stages: Record<string, number[]> = { a1_1_findspymaster: [1, 10, 20] };
  const q = new Quests({
    roster, cells, players, regressAllowed: () => false,
    partyMembers: () => ['p1', 'p2'],
    helperReward: (_w: Player, h: Player, qid: string, i: number) => void paid.push(`${h.accountKey}:${qid}:${i}`),
    questStages: (id: string) => stages[id] ?? [],
  });
  const entry = (questId: string, index: number) => new Map<string, unknown>([['questId', questId], ['index', index]]) as never;
  q.handleEvent(alt, 'JournalEntry', entry('made_up_quest', 5));
  q.handleEvent(alt, 'JournalEntry', entry('A1_1_FindSpymaster', 15)); // a real quest, an invented stage
  assert.deepEqual(paid, [], 'an invented quest id or stage paid the partner');
  q.handleEvent(alt, 'JournalEntry', entry('A1_1_FindSpymaster', 20));
  assert.equal(paid.length, 1, 'a real stage still pays');
  await players.close(); await cells.close();
});

test('helper gold is paid for a stage the content sets with no journal record (OT3-661)', async () => {
  const dir = tmpDataDir();
  const players = new PlayerStore(dir, 'w1');
  const cells = new CellStore(dir);
  const writer = fake(1, '0,0'); const helper = fake(2, '0,0', { lastInputAt: Date.now() });
  const list = [writer, helper];
  const roster = { inWorld: () => list, activeForAccount: (k: string) => list.find((p) => p.accountKey === k) } as unknown as Roster;
  const paid: string[] = [];
  const t = buildEffectTables({}, { tt_mountkand: { stages: [10, 20, 100], unlisted: [11, 12] } });
  const q = new Quests({
    roster, cells, players, regressAllowed: () => false,
    partyMembers: () => ['p1', 'p2'],
    helperReward: (_w: Player, h: Player, qid: string, i: number) => void paid.push(`${h.accountKey}:${qid}:${i}`),
    questStages: (id: string) => t.questStages.get(id) ?? [],
    unlistedStage: (id: string, i: number) => t.unlistedStages.get(id)?.has(i) === true,
  });
  assert.deepEqual(t.questStages.get('tt_mountkand'), [10, 20, 100], 'the unlisted stages stay out of the adjacent rule\'s list');
  const entry = (questId: string, index: number) => new Map<string, unknown>([['questId', questId], ['index', index]]) as never;
  q.handleEvent(writer, 'JournalEntry', entry('TT_MountKand', 11));
  assert.deepEqual(paid, ['p2:TT_MountKand:11'], 'a script-set stage with no INFO paid nothing');
  q.handleEvent(writer, 'JournalEntry', entry('TT_MountKand', 13));
  assert.equal(paid.length, 1, 'an index the content never sets still pays nothing');
  await players.close(); await cells.close();
});

test('peer-only quest events are taken only from a world peer, not any system connection', () => {
  const peer = fake(99, '0,0', { system: true });
  const impostor = fake(98, '0,0', { system: true }); // has the peer password, is not the peer
  const a = fake(1, '0,0');
  const players = [peer, impostor, a];
  const roster = { get: (id: number) => players.find((p) => p.id === id), inWorld: () => players } as unknown as Roster;
  const q = new Quests({ roster, isPeer: (p: Player) => p === peer } as unknown as ConstructorParameters<typeof Quests>[0]);
  const ev = (o: Record<string, unknown>) => new Map(Object.entries(o)) as never;
  const X = { __refnum: { index: 7, contentFile: 0 } };
  q.handleEvent(impostor, 'PeerScriptStart', ev({ script: 'dbattackscript', by: 1 }));
  q.handleEvent(impostor, 'PeerMurder', ev({ by: 1, ref: X, cellKey: '0,0' }));
  assert.equal(sentOf(a, 'ClientScriptStart').length, 0, 'a non-peer system link started a client script');
  assert.equal(sentOf(a, 'ActorOnMurder').length, 0, 'a non-peer system link granted OnMurder');
  q.handleEvent(peer, 'PeerScriptStart', ev({ script: 'dbattackscript', by: 1 }));
  q.handleEvent(peer, 'PeerMurder', ev({ by: 1, ref: X, cellKey: '0,0' }));
  assert.equal(sentOf(a, 'ClientScriptStart').length, 1, 'the world peer still can');
  assert.equal(sentOf(a, 'ActorOnMurder').length, 1);
});

test('player harm is denied when no plugin rules on it (pvp removed from [plugins])', () => {
  const none = new HookBus([], {} as PluginApi);
  assert.equal(none.playerHit({ id: 1, name: 'a', rank: 0 }, 2, 'CombatHit'), false);
  const withPvp = new HookBus(['pvp'], {} as PluginApi);
  assert.equal(typeof withPvp.playerHit({ id: 1, name: 'a', rank: 0 }, 2, 'CombatHit'), 'boolean');
});
