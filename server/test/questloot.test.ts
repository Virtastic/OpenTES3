// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-337 / OT3-338: quest items from a quest actor's body, once per credited character, owed on
// the doc so a disconnect or restart before the grace does not lose them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { QuestLoot, type QuestLootDoc } from '../src/core/questloot';

function harness() {
  const docs = new Map<string, QuestLootDoc>();
  const online = new Set<string>();
  const given: [string, string][] = [];
  const hidden: [string[], string, string][] = [];
  const timers: { fn: () => void; at: number }[] = [];
  let now = 1_000;
  const ql = new QuestLoot<string>({
    enabled: () => true,
    graceMs: () => 180_000,
    items: (rid) => (rid === 'dagoth vemyn' ? ['sunder'] : rid === 'brallion' ? ['exquisite_ring_brallion'] : []),
    doc: (c) => docs.get(c),
    update: (c, fn) => { let d = docs.get(c); if (!d) { d = {}; docs.set(c, d); } fn(d); },
    online: (c) => (online.has(c) ? c : undefined),
    give: (p, _cell, _ref, item) => { given.push([p, item]); },
    metric: () => {},
    schedule: (fn, ms) => { timers.push({ fn, at: now + ms }); },
    now: () => now,
    hideBody: (chars, cell, ref) => { hidden.push([chars, cell, ref]); },
  });
  const advance = (ms: number, early = 0) => { // `early`: the timers run that much ahead of the clock
    now += ms;
    for (const t of timers) t.at -= early;
    for (const t of timers.splice(0).filter((x) => { if (x.at <= now) return true; timers.push(x); return false; })) t.fn();
  };
  return { ql, docs, online, given, hidden, timers, advance };
}

test('a private (forked) kill pays its members at once, once (OT3-338)', () => {
  const h = harness();
  h.online.add('A');
  h.ql.onDead(['A'], 'c', 'r1', 'brallion', 'fork');
  assert.deepEqual(h.given, [['A', 'exquisite_ring_brallion']]);
  h.ql.onDead(['A'], 'c', 'r1', 'brallion', 'fork');
  h.ql.settle('A');
  assert.equal(h.given.length, 1, 'the same body never pays twice');
  assert.equal(h.docs.get('A')?.questLootOwed, undefined);
});

test('a shared kill: the looter is not paid, the co-fighter is after the grace (OT3-337)', () => {
  const h = harness();
  h.online.add('A'); h.online.add('B');
  h.ql.onDead(['A', 'B'], 'c', 'vemyn', 'dagoth vemyn', 'shared');
  assert.equal(h.given.length, 0, 'nothing before the grace');
  h.ql.noteTaken('A', 'c', 'vemyn', 'Sunder'); // A looted their own copy of the body
  h.advance(180_000);
  assert.deepEqual(h.given, [['B', 'sunder']]);
});

test('a co-fighter away when the grace runs out is paid at the next join, not lost', () => {
  const h = harness();
  h.online.add('A'); h.online.add('B');
  h.ql.onDead(['A', 'B'], 'c', 'vemyn', 'dagoth vemyn', 'shared');
  h.online.delete('B');
  h.advance(180_000);
  assert.deepEqual(h.given, [['A', 'sunder']]);
  assert.equal(h.docs.get('B')?.questLootOwed?.length, 1, 'still owed on the doc');
  h.online.add('B');
  h.ql.settle('B'); // the join
  assert.deepEqual(h.given, [['A', 'sunder'], ['B', 'sunder']]);
  h.ql.settle('B');
  assert.equal(h.given.length, 2);
});

test('a restart before the grace (the timer is gone): the join pays once it is due', () => {
  const h = harness();
  h.online.add('B');
  h.ql.onDead(['B'], 'c', 'vemyn', 'dagoth vemyn', 'shared');
  // a fresh QuestLoot over the same docs, as after a restart
  const fresh = new QuestLoot<string>({
    enabled: () => true, graceMs: () => 180_000, items: () => ['sunder'],
    doc: (c) => h.docs.get(c), update: (c, fn) => fn(h.docs.get(c)!), online: (c) => c,
    give: (p, _c, _r, item) => { h.given.push([p, item]); }, metric: () => {}, schedule: () => {},
    now: () => 1_000 + 60_000,
  });
  fresh.settle('B');
  assert.equal(h.given.length, 0, 'not due yet: the body may still be looted');
  const later = new QuestLoot<string>({ ...(fresh as unknown as { d: object }).d, now: () => 1_000 + 181_000 } as never);
  later.settle('B');
  assert.deepEqual(h.given, [['B', 'sunder']]);
});

test('finding 2005: a timer a millisecond ahead of the clock: the first fighter is paid too, a millisecond later', () => {
  const h = harness();
  for (const c of ['A', 'B']) h.online.add(c);
  h.ql.onDead(['A', 'B'], 'c', 'vemyn', 'dagoth vemyn', 'shared');
  h.advance(179_999, 1);
  assert.equal(h.given.length, 0, 'not due by the clock');
  h.advance(1);
  assert.deepEqual(h.given.map(([c]) => c).sort(), ['A', 'B']);
  h.advance(200_000);
  assert.deepEqual([h.given.length, h.timers.length], [2, 0], 'once, and nothing goes on asking');
});

test('finding 2005: back before the grace is over, after a restart that took the timer: paid when it is due, not at the join after', () => {
  const h = harness();
  h.online.add('A');
  h.ql.onDead(['A'], 'c', 'vemyn', 'dagoth vemyn', 'shared');
  h.timers.length = 0; // the restart
  h.advance(60_000);
  h.ql.settle('A'); // the join
  h.ql.settle('A'); // and a second one: still one timer
  assert.deepEqual([h.given.length, h.timers.length], [0, 1]);
  h.advance(120_000);
  assert.deepEqual(h.given, [['A', 'sunder']]);
});

test('finding 2005: many bodies one after the other: each is paid when due, and the timers do not pile up', () => {
  const h = harness();
  h.online.add('A');
  for (let i = 0; i < 40; i++) { h.ql.onDead(['A'], 'c', `r${i}`, 'brallion', 'shared'); h.advance(1_000); }
  let most = 0;
  for (let i = 0; i < 200; i++) { h.advance(1_000); most = Math.max(most, h.timers.length); }
  assert.equal(h.given.length, 40);
  assert.ok(most <= 41, `${most} timers`);
  assert.equal(h.timers.length, 0);
});

test('an actor that carries no quest item owes nothing', () => {
  const h = harness();
  h.online.add('A');
  h.ql.onDead(['A'], 'c', 'r', 'mudcrab', 'fork');
  assert.equal(h.given.length, 0);
  assert.equal(h.docs.get('A'), undefined);
});

test('OT3-758: a private kill\'s body leaves its members\' screens as its quest loot is paid', () => {
  const h = harness();
  h.online.add('A'); h.online.add('B');
  h.ql.onDead(['A', 'B', 'A'], '17,4', 'c:359946:1', 'brallion', 'fork');
  assert.deepEqual(h.given, [['A', 'exquisite_ring_brallion'], ['B', 'exquisite_ring_brallion']], 'paid first');
  assert.equal(h.hidden.length, 1, 'one hide for the fork');
  assert.deepEqual(h.hidden[0], [['A', 'B'], '17,4', 'c:359946:1'], 'every member, once each, that body');
});

test('OT3-758: a shared body stays lootable, and a body with no quest loot keeps OT3-269\'s lying corpse', () => {
  const h = harness();
  h.online.add('A'); h.online.add('B');
  h.ql.onDead(['A', 'B'], 'c', 'vemyn', 'dagoth vemyn', 'shared');
  h.advance(180_000);
  h.ql.onDead(['A'], 'c', 'rat1', 'rat', 'fork');
  assert.equal(h.hidden.length, 0);
});

// OT3-807 (s712 on 846a5381): paid at a script kill's capture, the body must stay: the hide reached A
// before Dandras's ForceGreeting, which returns early on a disabled actor, so TR_DBHunt 100 was never
// written. hide: false pays at once without hiding; the default (a fork, a peer death) still hides.
test('OT3-807: onDead with hide false pays at once and does not hide the body; the default still hides', () => {
  const h = harness();
  h.online.add('A');
  h.ql.onDead(['A'], 'c', 'r1', 'brallion', 'fork', { hide: false });
  assert.deepEqual(h.given, [['A', 'exquisite_ring_brallion']], 'paid at once');
  assert.deepEqual(h.hidden, [], 'the body is not hidden');
  h.ql.onDead(['A'], 'c', 'r1', 'brallion', 'fork');
  assert.equal(h.given.length, 1, 'the later peer death pays nothing more');
  assert.deepEqual(h.hidden, [[['A'], 'c', 'r1']], 'and hides the body then');
});
