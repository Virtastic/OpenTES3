// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1992: a quest moved somebody for A only (b5_venimhort 30: to the arena). What A's page then asks of the
// simulator about him (a script's StartCombat, SetFight, SetHealth; a claim that he walks) must name A's copy: the simulator
// finds a body by its number wherever it is loaded, so without the name it is done to the one at home, beside a stranger.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY, movedWorld, R, type Body } from './movedworld';

const HOME = "ald-ruhn, venim manor private quarters", DEST = 'vivec, arena pit';
const world = (t: test.TestContext) => movedWorld(t, HOME, DEST, 'bolvyn venim', 'b5_venimhort:30');
type World = Awaited<ReturnType<typeof world>>;
const ORDERS: [string, Body][] = [
  ['combat', { on: true, target: 'player' }], ['aisetting', { op: 'set', setting: 'fight', value: 100 }],
  ['stat', { op: 'set', stat: 'health', value: 5 }], ['ai', { package: 'travel', x: 80, y: 80, z: 0 }],
];
const about = (w: World): { name: string; v: Body }[] => w.peer.inbox.events.map((e) => ({ name: e.name, v: e.value as Body }))
  .filter(({ v }) => { const r = (v?.['ref'] as typeof R | undefined)?.__refnum ?? (v as unknown as typeof R)?.__refnum; return r?.index === R.__refnum.index; });
const asked = (w: World, named: boolean): string[] => about(w).filter(({ name, v }) => /Order|^Actor|Dialogue/.test(name) && (v['vphase'] !== undefined) === named)
  .map(({ name, v }) => `${name} ${String(v['kind'] ?? '')}`.trim());
const act = (w: World, a: Awaited<ReturnType<World['join']>>): void => {
  w.peer.inbox.events.length = 0;
  for (const [kind, args] of ORDERS) a.c.sendEvent('ScriptEffect', { ref: R, cellKey: DEST, kind, args: { ...args, order: true }, script: 'bolvyn' } as never);
  a.c.sendEvent('ActorAI', { ref: R, cellKey: DEST, epoch: 0, travel: { x: 80, y: 80, z: 0 } } as never);
  a.c.sendEvent('DialogueLock', { ref: R, cellKey: DEST, want: true });
};
const evs = (a: { c: { inbox: { events: { name: string; value: unknown }[] } } }, name: string): Body[] => a.c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);
const later = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const noRoom = (w: World): (() => void) => {
  const v = (w.server.world as unknown as { variants: { request: unknown } }).variants, was = v.request;
  v.request = () => ({ ok: false, reason: 'cell_full' });
  return () => { v.request = was; };
};

test('finding 1992: no room for his copy: nothing A\'s scripts ask is done to the one at home', async (t) => {
  const w = await world(t);
  noRoom(w);
  const a = await w.join('Mover', HOME); await w.join('Stranger', HOME);
  await w.sentAway(a);
  await a.go(DEST);
  await w.sent(DEST);
  act(w, a);
  await later(700);
  assert.deepEqual(asked(w, false), [], 'asked of the one beside the stranger');
  assert.ok(evs(a, 'DialogueLockResult').some((v) => v['granted'] === true), 'A may talk to him all the same');
});

test('finding 1992: his copy is on its way: what is asked names it at once and in order (the simulator keeps it until the copy stands)', async (t) => {
  const w = await world(t);
  const room = noRoom(w);
  const a = await w.join('Mover', HOME); await w.join('Stranger', HOME);
  await w.sentAway(a);
  await a.go(DEST);
  await w.sent(DEST);
  act(w, a);
  await later(700);
  assert.deepEqual(asked(w, false), []);
  const names = new Set(about(w).filter(({ name }) => name === 'ScriptOrder').map(({ v }) => v['vphase']));
  assert.deepEqual(asked(w, true).filter((s) => /combat|aisetting|stat/.test(s)), ['ScriptOrder combat', 'ScriptOrder aisetting', 'ScriptOrder stat']);
  room();
  w.peer.inbox.events.length = 0;
  w.peer.sendEvent('ResyncRequest', { cellKey: DEST });
  const state = await w.peer.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === DEST);
  const row = ((state.value as Body)['variants'] as { ref: string; phase: string }[]).find((v) => v.ref === KEY)!;
  assert.deepEqual([...names], [row.phase], 'the name is the one the copy then has');
});

test('finding 1992: who has no such story still orders the one at home', async (t) => {
  const w = await world(t);
  const b = await w.join('Stranger', HOME);
  await w.hold(HOME);
  w.peer.inbox.events.length = 0;
  b.c.sendEvent('ScriptEffect', { ref: R, cellKey: HOME, kind: 'stat', args: { op: 'set', stat: 'health', value: 50, order: true }, script: 'bolvyn' } as never);
  await w.peer.waitUntil(() => asked(w, false).includes('ScriptOrder stat'), 'the order for the shared one');
});
