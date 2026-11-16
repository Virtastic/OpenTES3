// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// ONE PvP RULE: the table the peers get (PvpPairs) is the pvp plugin's own answer per ordered
// pair, so melee/arrows/summons on the peer obey duels, flags, the Arena, zones, sprouts and
// parties exactly as relayed spells do; and it is re-sent the moment a duel or flag changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PvpConsent } from '../src/core/pvp-consent';
import { pvpPairs, PVP_POLICY_EVENT } from '../src/core/pvp-pairs';
import { pvp } from '../src/plugins/builtin/pvp';
import type { Player } from '../src/core/players';
import type { PluginApi } from '../src/plugins/api';
import type { Config } from '../src/config';

function world(opts: { pvp?: boolean; duels?: boolean; cell?: string; level?: number; parties?: Record<number, number> } = {}) {
  const mk = (id: number, name: string, cellKey: string) => ({ id, name, cellKey, inWorld: true }) as unknown as Player;
  const at = opts.cell ?? 'Balmora, Eight Plates';
  const ps = [mk(1, 'Alice', at), mk(2, 'Bob', at), mk(3, 'Carl', at)];
  const logs: string[] = [];
  let changes = 0;
  const c = new PvpConsent({
    findByName: (n) => ps.find((p) => p.name.toLowerCase() === n.toLowerCase()),
    byId: (id) => ps.find((p) => p.id === id),
    tell: () => {},
    now: () => 1_000_000,
    changed: () => { changes++; },
  });
  const api = {
    config: { rules: { pvp: opts.pvp ?? true, duels: opts.duels ?? true, pvpZone: 'all', safeCells: [] } } as unknown as Config,
    log: (_l: string, ev: string) => logs.push(ev),
    pvpConsent: (a: number, v: number) => c.consent(a, v),
    cellOfPlayer: (id: number) => ps.find((p) => p.id === id)?.cellKey,
    levelOfPlayer: () => opts.level ?? 10,
    partyIdOf: (id: number) => opts.parties?.[id],
  } as unknown as PluginApi;
  const allow = (a: number, v: number) =>
    pvp.onPlayerHit!(api, { id: a, name: `p${a}`, rank: 0 }, v, PVP_POLICY_EVENT) !== false;
  const table = () => pvpPairs([1, 2, 3], allow).v;
  const ev = (p: Player, name: string, k: string, v: string) => c.handleEvent(p, name, new Map([[k, v]]) as never);
  return { c, ps, logs, table, ev, changes: () => changes };
}

test('default deny: no consent, nobody may hurt anybody', () => {
  const w = world();
  assert.deepEqual(w.table(), {});
});

test('a duel opens exactly that pair, both ways, and the peers are told at once', () => {
  const w = world();
  const [a, b] = w.ps;
  w.ev(a!, 'DuelRequest', 'name', 'Bob');
  assert.equal(w.changes(), 0, 'a challenge alone changes nothing');
  w.ev(b!, 'DuelRequest', 'name', 'Alice');
  assert.equal(w.changes(), 1, 'duel start pushes');
  assert.deepEqual(w.table(), { 1: [2], 2: [1] });
  w.c.diedInDuel(2);
  assert.equal(w.changes(), 2, 'duel end pushes');
  assert.deepEqual(w.table(), {});
});

test('pvp = false: an accepted duel still opens its pair (duels = true), flags do not', () => {
  const w = world({ pvp: false });
  for (const p of w.ps) w.ev(p, 'PvpFlag', 'state', 'on');
  assert.deepEqual(w.table(), {}, 'flags are open PvP: closed by pvp = false');
  w.ev(w.ps[0]!, 'DuelRequest', 'name', 'Bob');
  w.ev(w.ps[1]!, 'DuelRequest', 'name', 'Alice');
  assert.deepEqual(w.table(), { 1: [2], 2: [1] });
});

test('duels = false closes duels too', () => {
  const w = world({ pvp: true, duels: false });
  w.ev(w.ps[0]!, 'DuelRequest', 'name', 'Bob');
  w.ev(w.ps[1]!, 'DuelRequest', 'name', 'Alice');
  assert.deepEqual(w.table(), {});
});

test('a duel ignores Seyda Neen and the sprout rule', () => {
  const w = world({ pvp: false, cell: '-2,-9', level: 1 });
  w.ev(w.ps[0]!, 'DuelRequest', 'name', 'Bob');
  w.ev(w.ps[1]!, 'DuelRequest', 'name', 'Alice');
  assert.deepEqual(w.table(), { 1: [2], 2: [1] });
});

test('flags: both flagged may fight; a party never hurts itself unless duelling', () => {
  const w = world({ parties: { 1: 7, 2: 7 } });
  const [a, b, carl] = w.ps;
  for (const p of [a!, b!, carl!]) w.ev(p, 'PvpFlag', 'state', 'on');
  assert.equal(w.changes(), 3, 'each flag change pushes');
  assert.deepEqual(w.table(), { 1: [3], 2: [3], 3: [1, 2] }, 'Alice and Bob share a party');
  w.ev(a!, 'DuelRequest', 'name', 'Bob');
  w.ev(b!, 'DuelRequest', 'name', 'Alice');
  assert.deepEqual(w.table(), { 1: [2, 3], 2: [1, 3], 3: [1, 2] }, 'a duel inside the party is consent');
  w.c.end(carl!);
  assert.equal(w.changes(), 5, 'leaving with a flag pushes');
  assert.deepEqual(w.table(), { 1: [2], 2: [1] });
});

test('the policy questions log nothing (they run for every pair every 2 s)', () => {
  const w = world();
  w.table();
  assert.deepEqual(w.logs, []);
});

// integration (OT3-278 presence x combat): a busy, away or arriving player is shielded from
// relayed hits (combat.ts pvpShielded); the peers' table must say the same for weapon blows.
import { BusyFlags } from '../src/core/busy';
import { readFileSync } from 'node:fs';

test('a busy or arriving victim is left out of the table; an edge pushes it', () => {
  const w = world();
  for (const p of w.ps) w.ev(p, 'PvpFlag', 'state', 'on');
  let now = 1_000_000, edges = 0;
  const busy = new BusyFlags({ now: () => now, notify: () => { edges++; } });
  const table = () => pvpPairs([1, 2, 3], (a, v) => !busy.pvpShielded(v)
    && pvp.onPlayerHit!({ config: { rules: { pvp: true, duels: true, pvpZone: 'all', safeCells: [] } }, log: () => {},
      pvpConsent: (x: number, y: number) => w.c.consent(x, y), cellOfPlayer: () => 'Balmora, Eight Plates', levelOfPlayer: () => 10,
      partyIdOf: () => undefined } as unknown as PluginApi, { id: a, name: `p${a}`, rank: 0 }, v, PVP_POLICY_EVENT) !== false).v;
  assert.deepEqual(table(), { 1: [2, 3], 2: [1, 3], 3: [1, 2] });
  busy.set(w.ps[1]!, true); // Bob opens a window
  assert.equal(edges, 1);
  assert.deepEqual(table(), { 1: [2, 3], 3: [1, 2] }, 'nobody may hurt Bob; Bob in a window still may be listed as attacker');
  busy.set(w.ps[1]!, false);
  busy.loading(w.ps[2]!); // Carl walks through a door
  busy.arrived(w.ps[2]!, true);
  assert.deepEqual(table(), { 1: [2, 3], 2: [1, 3] }, 'arrival grace covers weapon blows too');
  now += 60_000;
  assert.deepEqual(table(), { 1: [2, 3], 2: [1, 3], 3: [1, 2] });
  const srv = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
  assert.match(srv, /if \(busy\.pvpShielded\(v\)\) return false;/);
  assert.match(srv, /pushPvpPairsSoon\(\); \/\/ integration: the peers' PvP table follows the shield/);
});

// OT3-525: a cell change re-asks only the mover's pairs; the table must equal a full rebuild.
test('PvpPairsTable: after any sequence of moves the incremental table equals a full rebuild, with far fewer plugin calls', async () => {
  const { PvpPairsTable } = await import('../src/core/pvp-pairs');
  const { cellsVisible } = await import('../src/core/movement');
  let seed = 7;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const cellOf = new Map<number, string>();
  const ids: number[] = [];
  for (let i = 1; i <= 60; i++) { ids.push(i); cellOf.set(i, `${rnd(5)},${rnd(4)}`); }
  const live = new Set(ids);
  // A position-dependent rule, like zones and sprouts: no blows in column 0, odd attackers only.
  const allow = (a: number, v: number) => a % 2 === 1 && !cellOf.get(a)!.startsWith('0,') && !cellOf.get(v)!.startsWith('0,');
  const near = (id: number) => [...live].filter((q) => cellsVisible(cellOf.get(q), cellOf.get(id)!));
  const sorted = (b: { v: Record<string, number[]> }) => Object.fromEntries(Object.entries(b.v).map(([k, l]) => [k, [...l].sort((x, y) => x - y)]).sort());
  const inc = new PvpPairsTable();
  inc.full([...live], allow, near);
  for (let step = 0; step < 200; step++) {
    const m = ids[rnd(ids.length)]!;
    if (step % 50 === 49) { live.delete(m); continue; } // left the world: filtered until the next full table
    if (!live.has(m)) continue;
    cellOf.set(m, `${rnd(5)},${rnd(4)}`);
    const before = inc.asked;
    const got = sorted(inc.moved(m, allow, near, (id) => live.has(id)));
    assert.ok(inc.asked - before <= 2 * near(m).length, 'only the mover\'s pairs are asked');
    const want = sorted(new PvpPairsTable().full([...live], allow, near));
    assert.equal(JSON.stringify(got), JSON.stringify(want), `step ${step}: mover ${m}`);
  }
});
