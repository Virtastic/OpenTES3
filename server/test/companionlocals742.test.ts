// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 742): what a companion's script knows about the character who hired it (hired, for how
// long, its profit) goes with it: filed in the street it was hired in, it was gone for a player who
// logged in beside it anywhere else, and wound back whenever they came through that street again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:60:1', NEXT = '0,1', THIRD = '0,2';
const REFS = { [CELL]: { 'c:60:0': { id: 'hired sword' } } };
const ref = contentRef(60);
const copyOf = (w: GroupWorld, f: Friend, cell: string) => w.server.world.variants.inCell(cell)
  .find((v) => v.refKey === X && v.state === 'live' && v.phase === w.server.world.avatarPhaseKey(f.me, cell));
const says = async (f: Friend, cell: string, vars: Record<string, number>) => {
  for (const [name, value] of Object.entries(vars)) f.c.sendEvent('MemberVarUpdate', { ref, cellKey: cell, name, value });
  await settle(250);
};
const hire = async (w: GroupWorld, f: Friend) => {
  assert.equal(w.server.world.onEscortOrder?.(f.me, CELL, CELL, X), 'forked');
  await settle(300);
};
const epochs = new Map<string, number>();
const cross = async (w: GroupWorld, f: Friend, from: string, to: string) => {
  const K = copyOf(w, f, from)!.phase;
  if (from === CELL) epochs.set(CELL, w.epoch);
  else if (!epochs.has(from)) {
    w.peer.sendCellChange(from, 4096, 12288, 0);
    epochs.set(from, ((await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === from, 6000)).value as { epoch: number }).epoch);
  }
  await w.walk(f, to);
  w.peer.sendEvent('ActorCellChange', { cellKey: from, epoch: epochs.get(from)!, ref, vphase: K, toCellKey: to, x: 4096, y: 12000, z: 0, rotZ: 0 });
  await until(() => copyOf(w, f, to) !== undefined, `${f.name}'s companion in ${to}`);
};
/** Logs in again standing in `at`: the locals each cell's first state replays for the companion. */
async function relog(w: GroupWorld, f: Friend, at: string, cells: string[], t: { after(fn: () => void): void }, meanwhile?: () => Promise<void>): Promise<Record<string, unknown>> {
  f.c.sendEvent('ChargenComplete', {}); // a finished character (one still in creation is sent no locals)
  await settle(100);
  f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === f.charId), `${f.name} is gone`);
  await meanwhile?.();
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  const [, y] = at.split(',').map(Number);
  c.sendCellChange(at, 4096, y! * 8192 + 4096, 0);
  const out: Record<string, unknown> = {};
  for (const ck of cells) {
    const st = (await c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === ck, 6000)).value as { memberVars?: Record<string, Record<string, number>> };
    out[ck] = st.memberVars?.[X];
  }
  f.c = c;
  return out;
}

test('finding 742: hired in one cell, still hired after a relog in the next, and the first one says nothing about it', async (t) => {
  epochs.clear();
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  await hire(w, a);
  await says(a, CELL, { companion: 1, contract: 30, minimumprofit: 250 });
  await cross(w, a, CELL, NEXT);
  const st = await relog(w, a, NEXT, [CELL, NEXT], t);
  assert.deepEqual(st[NEXT], { companion: 1, contract: 30, minimumprofit: 250 });
  assert.equal(st[CELL], undefined, 'an older value would be laid on the companion wherever it stands');
});

test('finding 742: gone while a friend walks the NPC on: their own values are where it stands now', async (t) => {
  epochs.clear();
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  await hire(w, a);
  await says(a, CELL, { companion: 1, contract: 30 });
  await w.walk(b, NEXT);
  await cross(w, a, CELL, NEXT);
  const st = await relog(w, a, THIRD, [NEXT, THIRD], t, async () => {
    await until(() => copyOf(w, b, NEXT) !== undefined, 'Brannoc still sees it');
    await cross(w, b, NEXT, THIRD);
  });
  await settle(2500);
  const doc = w.server.playerStore.getCached(a.charId)!;
  assert.equal(doc.memberVars?.[NEXT]?.[X], undefined, JSON.stringify(st));
  assert.deepEqual(doc.memberVars?.[THIRD]?.[X], { companion: 1, contract: 30 });
});

test('finding 742: another player\'s copy of the same NPC keeps its own values where it stands', async (t) => {
  epochs.clear();
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), c = await w.join('Cyra');
  await hire(w, a);
  await hire(w, c);
  await says(a, CELL, { companion: 1, contract: 30 });
  await says(c, CELL, { companion: 1, contract: 7 });
  await cross(w, a, CELL, NEXT);
  assert.deepEqual((await relog(w, a, NEXT, [NEXT], t))[NEXT], { companion: 1, contract: 30 });
  assert.deepEqual((await relog(w, c, CELL, [CELL], t))[CELL], { companion: 1, contract: 7 });
});
