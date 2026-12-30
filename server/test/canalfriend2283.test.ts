// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2283: A FRIEND WHO DROWNED IN THE PUZZLE CANAL BEFORE THE LEADER DID STILL SAW THE WAY SHUT. The drowning has no quest stage, so
// what it opened was the friend's own, and beside the leader they were shown the leader's room. The real server, and two model pages: each keeps what
// is drawn, as its own script and the server's words leave it.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, contentRef, settle, GROUP_CELL, type Friend } from './partygroup';
import type { TestClient } from './helpers';

const NAMES: Record<number, string> = { 21: 'bridge a', 22: 'bridge b', 23: 'glow', 24: 'field', 25: 'stairs' };
const ALL = Object.keys(NAMES).map(Number), BRIDGES = [21, 22], GONE = [23, 24, 25];
const refs = { [GROUP_CELL]: { 'c:50:0': { id: 'townsman' }, ...Object.fromEntries(ALL.map((i) => [`c:${i}:0`, { id: NAMES[i]!, ops: BRIDGES.includes(i) ? ['disable', 'enable'] : ['disable'] }])) } };
const tables = { 'client-local-refs.json': { [GROUP_CELL]: { 'c:25:0': 'canal' } }, 'script-classes.json': { canal: { run: 'client', why: ['reads-player'], attachedTo: ['stairs'],
  analysis: { readsPlayer: ['own-way', 'player-ref'], globalsRead: [], globalsWritten: [], refWrites: ['disable', 'enable'], onActivate: false, onDeath: false,
    wayOpened: { shown: ['bridge a', 'bridge b'], gone: ['field', 'glow'] } } } } };
type Row = { cellKey?: string; disabled?: string[]; hold?: Record<string, boolean>; ref?: { __refnum: { index: number } }; enabled?: boolean; own?: boolean };

/** What a page draws: a ref the server holds goes by the server, any other by whoever spoke last (finding 812). */
function page(c: TestClient) {
  const drawn = new Map<number, boolean>(ALL.map((i) => [i, true])), held = new Map<number, boolean>();
  let read = 0;
  const hear = (): void => {
    for (; read < c.inbox.events.length; read++) {
      const e = c.inbox.events[read]!, v = e.value as Row;
      if (v?.cellKey !== GROUP_CELL) continue;
      if (e.name === 'WorldCellState' || e.name === 'CellSnapshotReplace') {
        held.clear();
        for (const i of ALL) {
          drawn.set(i, v.disabled?.includes(`c:${i}:1`) !== true);
          const own = v.hold?.[`c:${i}:1`];
          if (own !== undefined) held.set(i, own);
        }
      } else if (e.name === 'ObjectEnabled') {
        const i = v.ref!.__refnum.index;
        drawn.set(i, v.enabled === true);
        if (v.own === undefined) held.delete(i); else held.set(i, v.own);
      }
    }
  };
  const say = (i: number, enabled: boolean): void => {
    hear();
    if (held.has(i)) held.set(i, enabled); else drawn.set(i, enabled);
    c.sendEvent('ObjectEnabled', { ref: contentRef(i), cellKey: GROUP_CELL, enabled, script: 'canal', ...(held.has(i) ? { held: true } : {}) });
  };
  return {
    begin: async (): Promise<void> => { for (const i of BRIDGES) say(i, false); await settle(300); },
    drown: async (): Promise<void> => { for (const i of BRIDGES) say(i, true); for (const i of GONE) say(i, false); await settle(400); },
    hidden: (): number[] => { hear(); return ALL.filter((i) => drawn.get(i) !== true); },
  };
}
const SHUT = BRIDGES, OPEN = GONE;

async function canal(t: TestContext, on: boolean) {
  const w = await groupWorld(t, { sharing: { scriptClasses: on } }, refs, tables);
  const lead = await w.join('Avis'), friend = await w.join('Brannoc');
  const a = page(lead.c), b = page(friend.c);
  w.party(lead, friend);
  await settle(400);
  await a.begin(); await b.begin();
  assert.deepEqual([a.hidden(), b.hidden()], [SHUT, SHUT], 'nobody has drowned');
  const again = async (f: Friend): Promise<void> => { await w.walk(f, '40,40'); await settle(300); await w.walk(f, GROUP_CELL); await settle(400); };
  return { w, lead, friend, a, b, again };
}

for (const on of [true, false]) test(`2283: the friend drowns first and sees the way they have opened; the leader does not (script classes ${on ? 'on' : 'off'})`, async (t) => {
  const { w, lead, friend, a, b, again } = await canal(t, on);
  await b.drown();
  assert.deepEqual(b.hidden(), OPEN, 'open for the friend');
  assert.deepEqual(a.hidden(), SHUT, 'and shut for the leader, who has still to drown');

  await a.begin(); // the leader's script hides the bridges once more
  assert.deepEqual(b.hidden(), OPEN);
  await again(friend);
  assert.deepEqual(b.hidden(), OPEN, 'at the next visit too');

  w.server.social.partyLeave(friend.me.accountKey);
  await settle(2500);
  assert.deepEqual([a.hidden(), b.hidden()], [SHUT, OPEN], 'after the party');
  (w.server.social as unknown as { spamSent: Map<string, unknown> }).spamSent.clear(); // an invitation again so soon is refused
  w.party(lead, friend);
  await settle(2500);
  assert.deepEqual([a.hidden(), b.hidden()], [SHUT, OPEN], 'and in the next one');

  await a.drown();
  assert.deepEqual([a.hidden(), b.hidden()], [OPEN, OPEN]);
});

test('2283: as before, the friend walks through a way the leader has opened, and has none of their own by it', async (t) => {
  const { w, friend, a, b } = await canal(t, true);
  await a.drown();
  assert.deepEqual([a.hidden(), b.hidden()], [OPEN, OPEN]);
  w.server.social.partyLeave(friend.me.accountKey);
  await settle(2500);
  assert.deepEqual([a.hidden(), b.hidden()], [OPEN, SHUT]);
});

test('2283: a friend who drowns as well keeps the way when they part', async (t) => {
  const { w, friend, a, b } = await canal(t, true);
  await a.drown();
  await b.drown();
  assert.deepEqual([a.hidden(), b.hidden()], [OPEN, OPEN]);
  w.server.social.partyLeave(friend.me.accountKey);
  await settle(2500);
  assert.deepEqual([a.hidden(), b.hidden()], [OPEN, OPEN]);
});
