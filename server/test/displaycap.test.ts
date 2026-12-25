// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-197: with 100 bots in one hub, each client is sent at most the display cap of other
// players, party members always included; the cap is off at 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveBroadcaster, type InterestSettings } from '../src/core/movement';
import { Roster, type Peer, type Player } from '../src/core/players';
import { resetMetrics, metrics } from '../src/metrics';

const peer = (): Peer => ({ sendEvent: () => undefined, sendBinary: () => true, sendBinaryFrame: () => true, disconnect: () => undefined });

function hub(n: number): { roster: Roster; players: Player[] } {
  const roster = new Roster();
  const players: Player[] = [];
  for (let i = 0; i < n; i++) {
    const p = roster.addAuthed(`P${i}`, `p${i}`, 0, peer());
    roster.joinWorld(p);
    p.cellKey = '-2,-9'; // Seyda Neen
    // Spread on a line so "nearest" is well defined: player i stands at x = i * 100.
    p.pose = { x: i * 100, y: 0, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 };
    p.poseVersion = 1;
    players.push(p);
  }
  return { roster, players };
}

const settings = (maxVisible: number): InterestSettings => ({
  cull: false, enterR2: 0, exitR2: 0, minPeers: 0, maxVisible,
  nearR2: Infinity, midR2: Infinity, nearStride: 1, midStride: 1, farStride: 1,
});

const viewOf = (b: MoveBroadcaster, id: number): Map<number, unknown> =>
  (b as unknown as { perRecipient: Map<number, Map<number, unknown>> }).perRecipient.get(id)!;

test('100 players in one hub: every client is sent at most the cap, nearest first', () => {
  resetMetrics();
  const { roster, players } = hub(100);
  const b = new MoveBroadcaster(roster, undefined, settings(30));
  b.tick();
  for (const p of players) assert.ok(viewOf(b, p.id).size <= 30, `${p.name} sees ${viewOf(b, p.id).size}`);
  // The player at one end sees exactly its 30 nearest neighbours.
  const first = viewOf(b, players[0]!.id);
  assert.equal(first.size, 30);
  for (let i = 1; i <= 30; i++) assert.ok(first.has(players[i]!.id), `P0 should see its neighbour P${i}`);
  assert.equal(first.has(players[99]!.id), false);
  assert.ok((metrics.displayCapped.get({}) ?? 0) >= 100 * 69, 'withheld views are counted');
});

test('party members are always included, even past the cap and far away', () => {
  const { roster, players } = hub(100);
  const me = players[0]!;
  const mates = new Set([players[99]!.accountKey, players[98]!.accountKey]);
  let asked = 0;
  const b = new MoveBroadcaster(roster, undefined, settings(10),
    (r) => { asked++; return r.id === me.id ? mates : undefined; });
  b.tick();
  const seen = viewOf(b, me.id);
  assert.equal(seen.size, 10);
  for (const id of [players[99]!.id, players[98]!.id]) assert.ok(seen.has(id), 'a party mate is never cut');
  // OT3-527: the party is looked up once per recipient per tick, never once per pair.
  assert.equal(asked, 100);
  for (let i = 1; i <= 8; i++) assert.ok(seen.has(players[i]!.id), 'the rest of the slots go to the nearest');
});

test('a cap of 0 sends everyone in the cell (the old behaviour)', () => {
  const { roster, players } = hub(100);
  const b = new MoveBroadcaster(roster, undefined, settings(0));
  b.tick();
  assert.equal(viewOf(b, players[0]!.id).size, 99);
});

test('a player cut by the cap is despawned for that client and re-sighted when a slot frees', () => {
  const { roster, players } = hub(12);
  const me = players[0]!;
  const b = new MoveBroadcaster(roster, undefined, settings(5));
  b.tick();
  assert.equal(viewOf(b, me.id).has(players[8]!.id), false);
  // Nearer players leave: P8 is now within the nearest five.
  for (let i = 1; i <= 6; i++) roster.remove(players[i]!);
  b.tick();
  assert.equal(viewOf(b, me.id).has(players[8]!.id), true);
});

/** Leaves per viewer and minute when `n` people mill about in one place, 15 ticks a second. */
function churn(capKeep: number, n = 120, seconds = 10): number {
  const roster = new Roster();
  let leaves = 0, seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const all: { p: Player; to: [number, number] }[] = [];
  for (let i = 0; i < n; i++) {
    const p = roster.addAuthed(`P${i}`, `p${i}`, 0, { ...peer(), sendEvent: (name: string) => { if (name === 'PlayerLeaveView') leaves++; } } as Peer);
    roster.joinWorld(p);
    p.cellKey = '-2,-9';
    p.pose = { x: rnd() * 4000, y: rnd() * 4000, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 };
    p.poseVersion = 1;
    all.push({ p, to: [rnd() * 4000, rnd() * 4000] });
  }
  const b = new MoveBroadcaster(roster, undefined, { ...settings(50), capKeep });
  for (let t = 0; t < seconds * 15; t++) {
    for (let i = 0; i < n; i++) {
      const a = all[i]!, q = a.p.pose!;
      if (i % 3 !== 0) continue; // two in three stand
      const dx = a.to[0] - q.x, dy = a.to[1] - q.y, d = Math.hypot(dx, dy);
      if (d < 20) { a.to = [rnd() * 4000, rnd() * 4000]; continue; }
      a.p.pose = { ...q, x: q.x + (dx / d) * 13, y: q.y + (dy / d) * 13 }; // about 200 units a second
      a.p.poseVersion++;
    }
    b.tick();
  }
  return (leaves / n / seconds) * 60;
}

test('OT3-2773: at the cap, people do not take the last place from each other in turns', (t) => {
  const before = churn(0), after = churn(0.8);
  t.diagnostic(`bodies taken away per viewer and minute, 120 people in a square of 4,000 units, cap 50: ${before.toFixed(1)} before, ${after.toFixed(1)} now`);
  assert.ok(after < 0.7 * before, `${before} -> ${after}`);
  // The pair itself: two at the same distance, one step each way.
  const { roster, players } = hub(4);
  const [me, a, c, d] = players as [Player, Player, Player, Player];
  const at = (p: Player, x: number) => { p.pose = { ...p.pose!, x }; p.poseVersion++; };
  at(a, 100); at(c, 1000); at(d, -1010);
  const b = new MoveBroadcaster(roster, undefined, { ...settings(2), capKeep: 0.8 });
  b.tick();
  assert.ok(viewOf(b, me.id).has(c.id));
  at(d, -990); b.tick();
  assert.ok(viewOf(b, me.id).has(c.id), 'a step nearer is not enough');
  at(d, -790); b.tick();
  assert.ok(viewOf(b, me.id).has(d.id) && !viewOf(b, me.id).has(c.id), 'more than a fifth nearer is');
});

test('OT3-2773: in a crowded room the nearest are shown, not whoever joined first', () => {
  const { roster, players } = hub(100);
  for (const p of players) p.cellKey = 'Balmora, Council Club';
  const me = players[99]!; // the last to come; next to them stands P98
  const seen = (capKeep: number) => {
    const b = new MoveBroadcaster(roster, undefined, { ...settings(30), capKeep });
    b.tick();
    return viewOf(b, me.id);
  };
  assert.equal(seen(0).has(players[98]!.id), false, 'as it was: the 30 who came first');
  const now = seen(0.8);
  for (let i = 69; i < 99; i++) assert.ok(now.has(players[i]!.id), `P${i}`);
});
