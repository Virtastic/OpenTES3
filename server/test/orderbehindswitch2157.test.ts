// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2157: a script's Enable and the order in its next line leave the page in one frame. The switch asks
// for the cell state on the cell's own queue; the order stood in the queue for all cells and went out before it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUP_CELL as CELL, contentRef, groupWorld, settle } from './partygroup';

const ACTOR = 'c:2:1'; // on the wire; the tables count the content files from 0
const row = (id: string) => ({ id, ops: ['enable', 'disable'], stages: ['tq:5'] });
type Body = { cellKey: string; phaseRefs?: Record<string, string[]>; args?: { value: number } };

for (const gap of [0, 4, 20]) test(`finding 2157: switched on, then ordered, ${gap} ms apart: the simulator hears them in that order`, async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { [CELL]: { 'c:1:0': row('stone'), 'c:2:0': row('somebody') } }, { 'actor-homes.json': { [CELL]: { 'c:2:0': 1 } } });
  const { c } = await w.join('Avis');
  w.server.world.peerHolds = (ck) => ck === CELL;
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL);
  doc.enabled = { [ACTOR]: false };
  await settle(1500);
  w.peer.inbox.events.length = 0;
  const say = (i: number, enabled: boolean) => c.sendEvent('ObjectEnabled', { ref: contentRef(i), cellKey: CELL, enabled, script: '@dialogue:giver' });
  const order = (value: number) => c.sendEvent('ScriptEffect',
    { ref: contentRef(2), cellKey: CELL, kind: 'aisetting', args: { op: 'set', setting: 'fight', value, order: true }, script: 'zzz' } as never);
  say(1, false); // a stone beside them: the first switch of a row
  if (gap) await settle(gap);
  say(2, true);
  if (gap) await settle(gap);
  order(40); order(30);
  await settle(900);
  const seen = w.peer.inbox.events.flatMap((e) => {
    const v = e.value as Body;
    if (e.name === 'ScriptOrder') return [`order ${v.args!.value}`];
    if (e.name !== 'WorldCellState' || v.cellKey !== CELL) return [];
    return [ACTOR in (v.phaseRefs ?? {}) ? 'on' : 'state'];
  });
  assert.ok(seen.includes('on') && seen.indexOf('on') < seen.indexOf('order 40'), seen.join(', '));
  assert.ok(seen.indexOf('order 40') < seen.indexOf('order 30'), seen.join(', '));
  assert.ok(seen.filter((s) => !s.startsWith('order')).length <= 4, `no state for every order: ${seen.join(', ')}`);
});
