// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2171: A COMPANION WAITS A QUARTER OF AN HOUR FOR A LEADER WHO HAS GONE (OT3-118). The quarter ran from the last door the
// leader had gone through: after a longer stay in one place a page that was reloaded, or a line that dropped, had lost the companion.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldState } from '../src/core/worldstate';
import { CELL, R, evs, questWorld, settle } from './questmpworld';

const FRIEND = 90; // no quest names them: one body, held by the claim of whoever leads it
const WAIT = 3000;

test('finding 2171: a companion is still theirs after a reload, however long they had stood in one place', async (t) => {
  const idle = WorldState.FOLLOW_IDLE_MS;
  t.after(() => { WorldState.FOLLOW_IDLE_MS = idle; });
  WorldState.FOLLOW_IDLE_MS = WAIT;
  const w = await questWorld(t, {});
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  const lead = async (p: typeof ada): Promise<void> => {
    p.c.sendEvent('DialogueLock', { ref: R(FRIEND), cellKey: CELL, want: true });
    await settle(120);
    p.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(FRIEND), follow: p.id });
    await settle(120);
    p.c.sendEvent('DialogueLock', { ref: R(FRIEND), cellKey: CELL, want: false });
    await settle(120);
  };
  const led = (id: number): number => evs(w.peer, 'ActorAI').filter((e) => e['follow'] === id).length;
  await lead(ada);
  assert.equal(led(ada.id), 1);
  await settle(WAIT + 300); // a long fight in one room
  ada.c.close();
  await settle(400);
  const back = await w.join('Ada', true);
  await settle(400);
  assert.equal(led(back.id), 1, 'the simulator is told that it follows them again');

  await lead(bo);
  assert.equal(led(bo.id), 0, 'and it is nobody else\'s');

  back.c.close(); // for good
  await settle(WAIT + 500);
  await lead(bo);
  assert.equal(led(bo.id), 1, 'free a quarter of an hour after its leader has gone');
});
