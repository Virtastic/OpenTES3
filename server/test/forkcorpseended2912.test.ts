// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3830, finding 2912, its second reading: what is taken from, or put into, the body of one's own copy before the simulator has said
// what lies on it waits; the line drops meanwhile. Pack and body together hold what they held: nothing twice, nothing gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { settle, until, contentRef, GROUP_CELL } from './partygroup';
import { RING, CHESTS, tables, play, start } from './everyplace';
const X = 'c:50:1';
(tables as any)['phase-refs.json'] = { [GROUP_CELL]: { 'c:50:0': { id: 'townsman', ops: ['disable'] } } };
CHESTS.push([50, GROUP_CELL]);
const WORDS = { holds: 'the line holds', token: 'the line drops and the same page is back', new: 'the line drops and a new page comes', answerfirst: 'the line drops and is back before the answer' };
const BEFORE = { pack: [{ id: RING, n: 2 }], chest: [{ id: RING, n: 2 }] };
for (const acts of ['take ring_test_a 1 50', 'put ring_test_a 1 50']) for (const back of ['holds', 'token', 'new', 'answerfirst'] as const) test(`2912: ${acts.split(' ')[0]} one before the body is known, ${WORDS[back]}: four rings before and after`, async (t) => {
  const m = await start(t, 'Avis', { warmMoves: true, opFirst: true }, BEFORE);
  const w = m.w;
  const me = () => w.server.roster.inWorld().find((p) => p.name === 'Avis')!;
  w.blow({ id: me().id } as never, 50);
  await until(() => w.server.forks.all().length === 1, 'fork');
  const phase = w.server.forks.all()[0]!.phase;
  w.peer.sendEvent('ActorDeath', { cellKey: GROUP_CELL, epoch: w.epoch, ref: contentRef(50), vphase: phase, deathNo: 1, killerPlayerId: me().id, killedRecordId: 'townsman', x: 4500, y: 4700, z: 12, rotZ: 1 } as never);
  await w.peer.waitEvent('ContainerSeedAsk');
  await until(() => w.server.playerStore.getCached(m.charId)?.facts?.[GROUP_CELL]?.[X]?.t === 'dead', 'dead');
  const answer = async () => { w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: GROUP_CELL, vphase: phase, contents: [{ id: RING, n: 2 }] } as never); await settle(400); await w.server.world.drain(); };
  await play(t, m, `${acts}; declare`);
  await settle(200);
  if (back === 'holds') { await answer(); await play(t, m, 'settle; declare; settle; declare'); }
  else if (back === 'answerfirst') { await play(t, m, 'lose; back token; declare; settle'); await answer(); await play(t, m, 'settle; declare; settle; declare'); }
  else { await play(t, m, 'lose'); await answer(); await play(t, m, `back ${back}; declare; settle; declare`); }
  await settle(300);
  const row = w.server.world['cells'].getCached(GROUP_CELL)?.forkCorpses?.[X] as any;
  const pack = (m.rec()?.inventory ?? []).filter((i: any) => i.id === RING).reduce((n: number, i: any) => n + i.n, 0);
  const body = (row?.views?.[m.charId]?.items ?? row?.items ?? []).filter((i: any) => i.id === RING).reduce((n: number, i: any) => n + i.n, 0);
  assert.deepEqual([pack + body, m.have(RING)], [4, pack], `pack ${pack}, body ${body}; ${m.log.slice(-6).join('; ')}`);
  m.c.close();
});
