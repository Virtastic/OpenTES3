// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2031: a stronghold's building site has 146 stones, each hidden or shown by its own script
// from its player's journal. Every stone is a fact, and with every fact the simulator was sent the whole cell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RetagBurst } from '../src/phase/retagburst';
import { GROUP_CELL as CELL, groupWorld } from './partygroup';

const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const ref = (i: number) => `c:${i}:0`;
type Body = { cellKey: string; phaseRefs?: Record<string, string[]> };

// ACTOR = a placed NPC of the cell; without the table of those nothing is gathered.
const ACTOR = 'c:2:1'; // in the world; the tables count the content files from 0
const row = (id: string) => ({ id, ops: ['enable', 'disable'], stages: ['tq:5'] });
async function world(t: test.TestContext, homes: Record<string, unknown> = { [CELL]: { 'c:2:0': 1 } }) {
  const w = await groupWorld(t, { }, { [CELL]: { 'c:1:0': row('stone'), 'c:2:0': row('somebody') } }, { 'actor-homes.json': homes });
  const { server, peer } = w;
  const a = await w.join('Avis');
  server.world.peerHolds = (ck) => ck === CELL;
  await settle(1500);
  peer.inbox.events.length = 0;
  const states = () => peer.inbox.events.filter((e) => e.name === 'WorldCellState' && (e.value as Body).cellKey === CELL).map((e) => e.value as Body);
  const tags = () => peer.inbox.events.filter((e) => e.name === 'AvatarPhase').map((e) => (e.value as { phase: string }).phase);
  return { server, peer, a, charId: a.charId, states, tags, join: w.join, walk: w.walk };
}

test('finding 2031: sixty stones switched one after the other are a handful of cell states, and the last holds all', async (t) => {
  const { server, charId, states, tags } = await world(t);
  const from = Date.now();
  for (let i = 1; i <= 60; i++) { server.phaseFacts.set(charId, CELL, ref(i), { t: 'disabled' }); await settle(15); }
  const took = Date.now() - from;
  await settle(700);
  const all = states();
  // 100, 200, 400 and then every 500 ms, the first at once and the last after the row.
  assert.ok(all.length >= 2 && all.length <= 6 + Math.ceil(took / 500), `${all.length} cell states in ${took} ms for 60 switches`);
  const last = Object.entries(all.at(-1)!.phaseRefs ?? {});
  assert.equal(last.length, 60, 'the last one names every stone');
  assert.equal(tags().at(-1), server.phases.keyOf(charId, CELL), 'and the body wears the key of the same moment');
  assert.ok(last.every(([, k]) => !k.includes(tags().at(-1)!)), 'hidden from the one who hid them');
});

test('finding 2031: one switch still goes at once, and a death does not wait behind a row', async (t) => {
  const { server, charId, states } = await world(t);
  server.phaseFacts.set(charId, CELL, ref(1), { t: 'disabled' });
  await settle(60);
  assert.equal(states().length, 1, 'the first is not held back');
  server.phaseFacts.set(charId, CELL, ref(2), { t: 'disabled' });
  server.phaseFacts.set(charId, CELL, ref(3), { t: 'dead' });
  await settle(30);
  assert.equal(states().length, 2, 'the death went at once');
  assert.deepEqual(Object.keys(states().at(-1)!.phaseRefs ?? {}).sort(), [1, 2, 3].map(ref), 'and took the switch with it');
  await settle(300);
  assert.equal(states().length, 2, 'nothing was left waiting');
});

test('finding 2031: the gaps grow to half a second, and a quiet second starts afresh', () => {
  let now = 0;
  const sent: number[] = [];
  let timer: { at: number; fn: () => void } | undefined;
  const b = new RetagBurst({ now: () => now, send: () => { sent.push(now); }, after: (ms, fn) => { timer = { at: now + ms, fn }; return () => { timer = undefined; }; } });
  const step = (to: number, every: boolean) => { for (; now < to; now += 10) { if (timer && timer.at <= now) { const f = timer.fn; timer = undefined; f(); } if (every) b.gather('c'); } };
  step(2500, true);
  assert.deepEqual(sent, [0, 100, 300, 700, 1200, 1700, 2200]);
  step(4000, false);
  assert.deepEqual(sent.slice(7), [2700], 'the last switch is sent, then nothing');
  b.gather('c');
  assert.equal(sent.at(-1), 4000);
  b.gather('c');
  assert.equal(b.waits('c'), true);
  b.close();
  assert.equal(timer, undefined);
});

test('finding 2031: an actor waits for nobody', async (t) => {
  const w = await world(t);
  w.server.phaseFacts.set(w.charId, CELL, ref(1), { t: 'disabled' });
  w.server.phaseFacts.set(w.charId, CELL, ref(2), { t: 'disabled' });
  await settle(30);
  assert.equal(w.states().length, 1, 'control: the second stone waits');
  w.server.phaseFacts.set(w.charId, CELL, ACTOR, { t: 'disabled' });
  await settle(30);
  assert.equal(w.states().length, 2, 'the actor went at once');
});

// Found by the second reader: the copy was told the new key at once, the player's body only with the row.
test('finding 2031: whoever fights their own copy keeps its phase while stones are switched', async (t) => {
  const w = await groupWorld(t, {}, { [CELL]: { 'c:1:0': row('stone'), 'c:50:0': { id: 'townsman' } as never } }, { 'actor-homes.json': { [CELL]: { 'c:50:0': 1 } } });
  const a = await w.join('Avis');
  await settle(1500);
  w.blow(a);
  await settle(2300);
  assert.equal(w.server.world.variants.inCell(CELL).filter((v) => v.refKey === 'c:50:1').length, 1, 'control: a copy fights');
  w.peer.inbox.events.length = 0;
  const seen: { at: number; what: string; key: string }[] = [];
  let n = 0;
  const look = setInterval(() => {
    for (; n < w.peer.inbox.events.length; n++) {
      const e = w.peer.inbox.events[n]!, v = e.value as { phase?: string; toPhase?: string };
      if (e.name === 'AvatarPhase') seen.push({ at: performance.now(), what: 'body', key: String(v.phase) });
      if (e.name === 'VariantRehome') seen.push({ at: performance.now(), what: 'copy', key: String(v.toPhase) });
    }
  }, 1);
  t.after(() => clearInterval(look));
  for (let i = 1; i <= 40; i++) { w.server.phaseFacts.set(a.charId, CELL, ref(i), { t: 'disabled' }); await settle(15); }
  await settle(900);
  let body = '', copy = '', since = 0, apart = 0;
  for (const s of seen) {
    if (body && copy && body !== copy) apart += s.at - since;
    since = s.at;
    if (s.what === 'body') body = s.key; else copy = s.key;
  }
  assert.ok(seen.filter((s) => s.what === 'copy').length >= 30, 'control: the copy moved with every stone');
  assert.ok(apart < 60, `body and copy apart for ${apart.toFixed(0)} ms`);
});

test('finding 2031: what waits goes when somebody walks in, who is told the new key at once', async (t) => {
  const w = await world(t);
  const b = await w.join('Bera');
  await w.walk(b, '5,5');
  w.peer.inbox.events.length = 0;
  let i = 0;
  const one = () => w.server.phaseFacts.set(w.charId, CELL, ref(++i), { t: 'disabled' });
  while (w.states().length < 5) { one(); await settle(10); } // the row's gaps are 500 ms by now
  const had = w.states().length;
  one();
  await settle(20);
  assert.equal(w.states().length, had, 'control: the last stone waits');
  const at = performance.now();
  b.c.sendCellChange(CELL, 4096, 4096, 0);
  while (!w.states().some((s) => ref(i) in (s.phaseRefs ?? {})) && performance.now() - at < 1000) await settle(5);
  assert.ok(performance.now() - at < 300, `${(performance.now() - at).toFixed(0)} ms until the state that knows the last stone`);
});

test('finding 2031: without the table of actors nothing waits', async (t) => {
  const w = await world(t, {});
  for (let i = 1; i <= 5; i++) { w.server.phaseFacts.set(w.charId, CELL, ref(i), { t: 'disabled' }); await settle(15); }
  assert.equal(w.states().length, 5);
});
