// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: combat logging. A body hurt by the peer just before its session closes stays in the
// world for the linger and can die; a clean exit is instant; downed keeps its own rule.

import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatLinger } from '../src/core/combatlinger';
import { Roster, type Player } from '../src/core/players';

const bar = (c: number, b = 100) => ({ c, b });

function rig(opts: { downed?: number[]; lingerMs?: number } = {}) {
  let t = 1_000_000;
  const timers: { fn: () => void; at: number; dead?: boolean }[] = [];
  const left: number[] = [];
  const written: { charId: string; hp: number; dead: boolean }[] = [];
  const released: string[] = [];
  const online = new Set<string>();
  const l = new CombatLinger({
    now: () => t, windowMs: 10_000, lingerMs: opts.lingerMs ?? 15_000,
    downed: (id) => (opts.downed ?? []).includes(id),
    announceLeave: (id) => void left.push(id),
    writeBars: (charId, bars, dead) => void written.push({ charId, hp: bars.hp.c, dead }),
    release: (c) => void released.push(c),
    online: (c) => online.has(c),
    setTimer: (fn, ms) => { const h = { fn, at: t + ms }; timers.push(h); return h as never; },
    clearTimer: (h) => { (h as unknown as { dead: boolean }).dead = true; },
  });
  const advance = (ms: number) => {
    t += ms;
    for (const h of timers) if (!h.dead && h.at <= t) { h.dead = true; h.fn(); }
  };
  const player = (id: number, hurtAgo?: number): Player => ({
    id, name: `p${id}`, charId: `c${id}`, accountKey: `a${id}`, inWorld: true, cellKey: '0,0',
    ...(hurtAgo !== undefined ? { lastHurtAt: t - hurtAgo } : {}),
  } as unknown as Player);
  return { l, left, written, released, online, advance, player };
}

test('a clean exit (not hurt recently) leaves at once', () => {
  const r = rig();
  assert.equal(r.l.begin(r.player(1)), false);
  assert.equal(r.l.begin(r.player(2, 11_000)), false, 'hurt longer ago than the window');
  assert.equal(r.l.begin({ ...r.player(3, 2_000), resurrectedAt: 1 } as Player), false, 'finding 2600: respawned, and not seen alive since');
});

test('hurt within the window: the body lingers, then leaves; nothing written if it lived', () => {
  const r = rig();
  assert.equal(r.l.begin(r.player(1, 2_000)), true);
  assert.equal(r.l.isLingering(1), true);
  assert.deepEqual(r.left, []);
  assert.equal(r.l.onStats(1, { hp: bar(40), mp: bar(10), ft: bar(10) }), true);
  assert.deepEqual(r.written, [{ charId: 'c1', hp: 40, dead: false }], 'the damage taken while away is the character\'s');
  r.advance(15_000);
  assert.deepEqual(r.left, [1], 'PlayerLeaveWorld goes out at the end');
  assert.deepEqual(r.released, ['c1']);
  assert.equal(r.l.onStats(1, { hp: bar(0), mp: bar(0), ft: bar(0) }), false, 'over: a late report is not a death');
});

test('a lingering body that dies is a death for the offline character (doc at hp 0, flushed)', () => {
  const r = rig();
  r.l.begin(r.player(1, 1_000));
  r.l.onStats(1, { hp: bar(0), mp: bar(5), ft: bar(5) });
  assert.deepEqual(r.written.at(-1), { charId: 'c1', hp: 0, dead: true });
  assert.equal(r.l.deaths, 1);
  assert.deepEqual(r.left, [1], 'the body leaves once dead');
});

test('downed players keep the downed rule (parked, the body leaves); linger 0 is off; peers never linger', () => {
  assert.equal(rig({ downed: [1] }).l.begin(rig().player(1, 1_000)), false);
  const off = rig({ lingerMs: 0 });
  assert.equal(off.l.begin(off.player(1, 1_000)), false);
  const r = rig();
  const peer = { ...r.player(9, 1_000), system: true } as Player;
  assert.equal(r.l.begin(peer), false);
});

test('a rejoin of the same character during the linger removes the old body first, without a release', () => {
  const r = rig();
  r.l.begin(r.player(1, 1_000));
  r.l.onRejoin('c1');
  assert.deepEqual(r.left, [1]);
  assert.deepEqual(r.released, [], 'the new session holds the doc');
  assert.equal(r.l.isLingering(1), false);
});

test('Roster.remove(deferLeave) holds PlayerLeaveWorld until announceLeave', () => {
  const roster = new Roster();
  const got: { n: string; b: unknown }[] = [];
  const peer = { sendEvent: (n: string, b: unknown) => void got.push({ n, b }) } as never;
  const a = roster.addAuthed('a', 'a', 0, peer);
  const b = roster.addAuthed('b', 'b', 0, peer);
  for (const p of [a, b]) roster.joinWorld(p);
  got.length = 0;
  roster.remove(a, true);
  assert.equal(got.filter((e) => e.n === 'PlayerLeaveWorld').length, 0);
  roster.announceLeave(a.id);
  assert.deepEqual(got.filter((e) => e.n === 'PlayerLeaveWorld').map((e) => e.b), [{ id: a.id }]);
});
