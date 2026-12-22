// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-198: a party member visiting the owner's stronghold sees the owner's copy and takes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hostIn, strongholdAt, strongholds } from '../src/plugins/builtin/strongholds';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { PluginApi } from '../src/plugins/api';
import type { Config } from '../src/config';
import { peerOnlyScriptClasses } from '../src/core/content-table';
import { Quests } from '../src/core/quests';
import type { Player } from '../src/core/players';

function fakeApi(journals: Record<number, Record<string, number>>, party: Record<number, number[]>, guestView = true) {
  return {
    config: { strongholds: { guestView } } as unknown as Config,
    journalOf: (id: number) => journals[id] ?? {},
    partyOnline: (id: number) => party[id] ?? [],
  } as unknown as PluginApi;
}

test('who is a guest: a party member without the quest, in the owner\'s stronghold only', () => {
  assert.equal(strongholdAt('Tel Uvirith, Seyda Neen')?.quest, 'ht_stronghold'); // prefix match
  assert.equal(strongholdAt('Balmora, Council Club'), undefined);
  const api = fakeApi({ 1: { HR_Stronghold: 20 }, 3: { hr_stronghold: 10 } }, { 2: [1, 3], 1: [2, 3], 3: [1, 2] });
  assert.equal(hostIn(api, 2, 'Indarys Manor'), 1, 'the guest is hosted by the owner');
  assert.equal(hostIn(api, 1, 'Indarys Manor'), undefined, 'the owner sees their own');
  assert.equal(hostIn(api, 3, 'Indarys Manor'), undefined, 'a co-builder sees their own');
  assert.equal(hostIn(api, 2, 'Rethan Manor'), undefined, 'nobody in the party built Rethan Manor');
  assert.equal(hostIn(api, 2, 'Balmora, Council Club'), undefined);
  assert.equal(hostIn(fakeApi({ 1: { hr_stronghold: 20 } }, {}), 2, 'Indarys Manor'), undefined, 'a stranger is no guest');
  assert.equal(hostIn(fakeApi({ 1: { hr_stronghold: 20 } }, { 2: [1] }, false), 2, 'Indarys Manor'), undefined, 'switched off');
});

// Finding 624: the rival lord stands only in the world of a character of another house. A guest's world is the
// owner's, where his script has disabled him, so the quest to kill him could not be done with the owner in the party.
test('finding 624: a visitor sent to kill the rival lord is in their own world, not the owner\'s guest', () => {
  const view = (journal: Record<string, number>, cell: string, owner: Record<string, number>, party = [1]) =>
    strongholds.onCellView!(fakeApi({ 1: owner, 2: journal }, { 2: party, 1: [2] }), { id: 2 } as never, cell);
  const own = { hostId: 2, readOnly: false }, guest = { hostId: 1, readOnly: true };
  for (const [quest, cell, owner] of [
    ['HT_AttackIndarys', 'Indarys Manor', 'hr_stronghold'], ['HH_DestroyIndarysManor', 'Indarys Manor', 'hr_stronghold'],
    ['HT_AttackRethan', 'Rethan Manor', 'hh_stronghold'], ['HR_AttackRethan', 'Rethan Manor', 'hh_stronghold'],
    ['HR_AttackUvirith', 'Tel Uvirith, Tower Lower', 'ht_stronghold'], ['HH_DestroyTelUvirith', 'Tel Uvirith, Tower Lower', 'ht_stronghold'],
  ] as const) {
    assert.deepEqual(view({ [quest]: 10 }, cell, { [owner]: 100 }), own, `${quest} under way`);
    assert.deepEqual(view({ [quest]: 100 }, cell, { [owner]: 100 }), guest, `${quest} done: a guest again`);
    assert.equal(view({ [quest]: 10 }, cell, { [owner]: 100 }, []), undefined, `${quest}: no party, nothing to say`);
    // The lord's script reads the RANK: a leader of the owner's house who never started the stronghold has no lord either.
    assert.deepEqual(view({ [quest]: 10 }, cell, {}), own, `${quest} under way, a leader of that house with no stronghold`);
    assert.equal(view({ [quest]: 100 }, cell, {}), undefined, `${quest} done, no stronghold in the party: the party's world as anywhere`);
  }
  assert.deepEqual(view({ HT_AttackRethan: 10 }, 'Indarys Manor', { hr_stronghold: 100 }), guest, 'another manor\'s rival changes nothing here');
});

const CELL = 'Indarys Manor';
const REF = { __refnum: { index: 4242, contentFile: 0 } };
type Items = { id: string; n: number }[];

test('end to end: the guest sees the owner\'s chest and can neither take nor put', async (t) => {
  const dataDir = tmpDataDir();
  // A personal-stash chest: the simplest container whose copies are per character.
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ stashes: [`${CELL.toLowerCase()}|C:4242:0`] }));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  const { playerId: aId } = await a.joinAsNew('Owner');
  const b = await TestClient.connect(server.port);
  const { playerId: bId } = await b.joinAsNew('Guest');
  // The party and the owner's journal, as the plugin reads them (the same api object it holds).
  server.api.partyOnline = (id) => (id === aId ? [bId] : id === bId ? [aId] : []);
  server.api.journalOf = (id): Record<string, number> => (id === aId ? { hr_stronghold: 20 } : {});
  for (const c of [a, b]) {
    await c.waitEvent('PlayerList');
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
  }
  await b.waitEvent('ChatMessage', (v) => /guest in Owner's Indarys Manor/.test((v as { text?: string }).text ?? ''));
  const open = async (c: TestClient): Promise<Items> => {
    c.inbox.events.length = 0;
    c.sendEvent('ContainerOpen', { ref: REF, cellKey: CELL, contents: [] });
    return ((await c.waitEvent('ContainerState')).value as { items: Items }).items;
  };
  const op = async (c: TestClient, opId: number, o: 'put' | 'take', itemId: string) => {
    c.inbox.events.length = 0;
    c.sendEvent('ContainerOpRequest', { ref: REF, cellKey: CELL, opId, op: o, itemId, n: 1 });
    return (await c.waitEvent('ContainerOpResult')).value as { ok: boolean; reason?: string };
  };
  await open(a);
  assert.equal((await op(a, 1, 'put', 'iron_dagger')).ok, true);
  assert.deepEqual(await open(b), [{ id: 'iron_dagger', n: 1 }], "the guest sees the owner's chest");
  const took = await op(b, 2, 'take', 'iron_dagger');
  assert.deepEqual([took.ok, took.reason], [false, 'guest']);
  assert.equal((await op(b, 3, 'put', 'ash_yam')).reason, 'guest');
  assert.deepEqual(await open(a), [{ id: 'iron_dagger', n: 1 }], 'the owner still has it');
  // NEGATIVE CONTROL: out of the party, the visitor is back on their own (empty) copy.
  server.api.partyOnline = () => [];
  assert.deepEqual(await open(b), []);
  assert.equal((await op(b, 4, 'put', 'ash_yam')).ok, true);
  a.close(); b.close();
  await a.closed; await b.closed;
});

// OT3-350: with [sharing] scriptClasses off the peer ran the stronghold stage scripts against
// whichever character's Stronghold value it last heard. It now gets a table of its own in which
// only those are client-class (it skips them); everything else stays 'both', world ids are kept.
test('OT3-350: the peer alone is told not to run the stronghold stage scripts', () => {
  const table = { world: ['strongholdwives', 'lookout'], client: ['strong1', 'strong2_construct', 'main_quest'], both: ['strongzero', 'ambient'] };
  const out = peerOnlyScriptClasses(table, ['strong*'])!;
  assert.deepEqual(out.client.sort(), ['strong1', 'strong2_construct', 'strongzero']);
  assert.deepEqual(out.world, []);
  assert.deepEqual(out.both.sort(), ['ambient', 'lookout', 'main_quest', 'strongholdwives'], 'a world-class strong* id is never moved');
  assert.equal(peerOnlyScriptClasses(table, []), undefined);
  assert.equal(peerOnlyScriptClasses(undefined, ['strong*']), undefined);
  assert.equal(peerOnlyScriptClasses(table, ['nomatch']), undefined, 'nothing matches: no table at all, as before');
  assert.deepEqual(peerOnlyScriptClasses(table, ['STRONG1'])!.client, ['strong1'], 'exact ids, any case');

  // Sent to a system peer only, and only when the full table is off.
  const sent: { who: string; body: Record<string, unknown> }[] = [];
  const mk = (who: string, system: boolean) => ({ system, peer: { sendEvent: (_n: string, b: Record<string, unknown>) => sent.push({ who, body: b }) } }) as unknown as Player;
  const q = new Quests({ scriptClasses: () => undefined, peerScriptClasses: () => out } as unknown as ConstructorParameters<typeof Quests>[0]);
  q.sendScriptClasses(mk('human', false));
  assert.equal(sent.length, 0, 'clients keep running every script');
  q.sendScriptClasses(mk('peer', true));
  assert.deepEqual(sent.map((s) => s.who), ['peer']);
  assert.deepEqual((sent[0]!.body.client as string[]).sort(), ['strong1', 'strong2_construct', 'strongzero']);
  // With the full table on, that table goes to everyone instead.
  sent.length = 0;
  const full = { world: ['w'], client: ['c'], both: [] };
  new Quests({ scriptClasses: () => full, peerScriptClasses: () => out } as unknown as ConstructorParameters<typeof Quests>[0]).sendScriptClasses(mk('peer', true));
  assert.deepEqual(sent[0]!.body.world, ['w']);
});
