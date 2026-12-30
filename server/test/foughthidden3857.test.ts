// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 3857: A FIGHT BEGUN WITH SOMEBODY STILL HIDDEN. Bloodmoon's wereskaalScript asks for the journal and for the fight
// in two separate places, so its StartCombat can come before its Enable. The fight made a private copy, the Enable after it was
// "their own copy stands here already" and was written nowhere, and nobody ever stood there for the simulator: every blow hit nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, questWorld, settle, type Body } from './questmpworld';
import { layersOf } from '../src/phase/layers';

const NPC = 60, script = 'wereskaalscript';
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;

const start = async (t: test.TestContext, hidden: boolean): Promise<World> => {
  const w = await questWorld(t, { [NPC]: 'bm_werewolf_skaal2a' }, { tables: { 'actor-homes.json': { [CELL]: { [K(NPC)]: 1 } } } });
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL);
  if (hidden) (doc.enabled ??= {})[K(NPC)] = false;
  return w;
};
const fight = async (p: Who): Promise<void> => { p.c.sendEvent('ScriptEffect', { ref: R(NPC), cellKey: CELL, script, kind: 'combat', args: { on: true, target: 'player', order: true } }); await settle(300); };
const show = async (p: Who): Promise<void> => { p.c.sendEvent('ObjectEnabled', { ref: R(NPC), cellKey: CELL, enabled: true, script }); await settle(300); };
const copies = async (w: World): Promise<Body[]> => {
  await w.reread();
  return ((w.peerState()?.['variants'] as Body[] | undefined) ?? []).filter((v) => v['ref'] === K(NPC));
};

test('the fight first, then the Enable: the simulator is told to stand the copy up, for the one whose quest it is', async (t) => {
  const w = await start(t, true);
  const a = await w.join('Ada'), b = await w.join('Bo');
  await fight(a);
  assert.deepEqual(await copies(w), [], 'nobody sees it yet');
  await show(a);
  assert.deepEqual(layersOf(w.fact(a, NPC)).map((l) => l.t).sort(), ['enabled', 'forked']);
  assert.deepEqual((await copies(w)).map((v) => [v['phase'], v['combat']]), [[w.server.world.playerPhaseKey?.(a.charId, CELL), a.id]]);
  assert.equal(w.fact(b, NPC), undefined, 'the other one sees nobody');
});

test('somebody the world shows: an Enable in the fight writes nothing, as before', async (t) => {
  const w = await start(t, false);
  const a = await w.join('Ada');
  await fight(a);
  const before = w.fact(a, NPC);
  assert.equal((await copies(w)).length, 1);
  await show(a);
  assert.deepEqual(w.fact(a, NPC), before);
});
