// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// ONE PvP RULE: the table the peers get (PvpPairs) is the pvp plugin's own answer per ordered
// pair, so melee/arrows/summons on the peer obey duels, flags, the Arena, zones, sprouts and
// parties exactly as relayed spells do; and it is re-sent the moment a duel or flag changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { PvpConsent } from '../src/core/pvp-consent';
import { partyTable, pvpPairs, PVP_POLICY_EVENT } from '../src/core/pvp-pairs';
import { join } from 'node:path';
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
  srcMatch(srv, /shielded: \(id\) => busy\.pvpShielded\(id\),/);
  srcMatch(srv, /pushPvpPairsSoon\(\); \/\/ integration: the peers' PvP table follows the shield/);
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

// OT3-525: the 2 s pass, hellos and duel/flag/busy edges re-ask only the players whose inputs
// changed (PvpPairsTable.sync). A world driven by the REAL pvp builtin, PvpConsent and BusyFlags
// through random duels, flags, arena walks, parties, levels, downs, busy windows, arrivals, time,
// joins, leaves, rules edits and moves (some told, some only seen by the next pass) must give,
// after every step, exactly the table the old full rebuild gives.
test('PvpPairsTable.sync: equals the full rebuild after every random step, asking a fraction of it', async () => {
  for (const seed of [11, 23, 37]) await pvpWalk(seed, 500);
});

async function pvpWalk(seed0: number, steps: number): Promise<void> {
  const { PvpPairsTable, pvpRule } = await import('../src/core/pvp-pairs');
  const { cellsVisible } = await import('../src/core/movement');
  const { FLAG_COOLDOWN_MS } = await import('../src/core/pvp-consent');
  let seed = seed0; // mulberry32: an LCG's low bits cycle, and rnd(2) would just alternate
  const rnd = (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) % n);
  };
  const CELLS = ['0,0', '1,0', '2,0', '0,1', '1,1', '2,1', '3,1', '0,2', '-2,-9', '-3,-9', '-2,-10',
    'Vivec, Arena Pit', 'Balmora, Temple', 'Caldera, Guild of Mages', 'Seyda Neen, Census and Excise Office'];
  let now = 1_000_000;
  const all: Player[] = [];
  const live = new Set<number>();
  const level = new Map<number, number>(), party = new Map<number, number>(), down = new Set<number>();
  const rules = { pvp: true, duels: true, pvpZone: 'all' as string, safeCells: [] as string[] };
  const mk = (id: number) => {
    const p = { id, name: `P${id}`, cellKey: CELLS[rnd(CELLS.length)], inWorld: true } as unknown as Player;
    all.push(p); live.add(id); level.set(id, 1 + rnd(9));
    if (rnd(3) === 0) party.set(id, rnd(4));
    return p;
  };
  for (let i = 1; i <= 40; i++) mk(i);
  const byId = (id: number) => (live.has(id) ? all[id - 1] : undefined);
  const consent = new PvpConsent({
    findByName: (n) => all.find((p) => live.has(p.id) && p.name.toLowerCase() === n.toLowerCase()),
    byId, tell: () => {}, now: () => now,
  });
  const busy = new BusyFlags({ now: () => now, notify: () => {} });
  for (const p of all) { // half the world flagged, so zones, sprouts, Seyda Neen and parties matter
    if (rnd(2)) continue;
    const at = p.cellKey;
    p.cellKey = 'Balmora, Temple';
    consent.handleEvent(p, 'PvpFlag', new Map([['state', 'on']]) as never);
    p.cellKey = at;
  }
  const api = {
    config: { rules } as unknown as Config,
    log: () => {},
    pvpConsent: (a: number, v: number) => consent.consent(a, v),
    cellOfPlayer: (id: number) => byId(id)?.cellKey,
    levelOfPlayer: (id: number) => (byId(id) ? level.get(id)! : 1),
    partyIdOf: (id: number) => (byId(id) ? party.get(id) : undefined),
  } as unknown as PluginApi;
  const rule = pvpRule({
    hit: (a, v) => live.has(a) && pvp.onPlayerHit!(api, { id: a, name: `P${a}`, rank: 0 }, v, PVP_POLICY_EVENT) !== false,
    untouchable: (id) => down.has(id),
    shielded: (id) => busy.pvpShielded(id),
    cellOf: (id) => api.cellOfPlayer!(id),
    levelOf: (id) => api.levelOfPlayer!(id),
    partyOf: (id) => api.partyIdOf!(id),
    consentKey: (id) => consent.stateKey(id),
    rules: () => [rules.pvp, rules.duels, rules.pvpZone, rules.safeCells],
  });
  const ids = () => [...live];
  const near = (id: number) => ids().filter((q) => cellsVisible(byId(q)!.cellKey, byId(id)!.cellKey!));
  const sorted = (b: { v: Record<string, number[]> }) => JSON.stringify(Object.entries(b.v).map(([k, l]) => [k, [...l].sort((x, y) => x - y)]).sort());
  let fullAsked = 0;
  const want = () => {
    const t = new PvpPairsTable();
    const b = t.full(ids(), rule.allow, near);
    fullAsked += t.asked;
    return sorted(b);
  };
  const inc = new PvpPairsTable();
  inc.full(ids(), rule.allow, near, rule.sigOf, rule.global());
  const pick = () => { const l = ids(); return byId(l[rnd(l.length)]!)!; };
  let allowedSeen = 0, syncAsked = 0, fullSeen = 0;
  for (let step = 0; step < steps; step++) {
    const op = rnd(14);
    const p = pick();
    if (op === 0) { // a told move: the mover path
      p.cellKey = CELLS[rnd(CELLS.length)];
      const before = inc.asked;
      const got = sorted(inc.moved(p.id, rule.allow, near, (id) => live.has(id), rule.sigOf));
      syncAsked += inc.asked - before;
      fullSeen++;
      assert.equal(got, want(), `step ${step}: move of ${p.id}`);
      continue;
    }
    switch (op) {
      case 1: p.cellKey = CELLS[rnd(CELLS.length)]; break; // a cell change only the pass sees
      case 2: { // the flag, from a temple, cooldown permitting
        if (rnd(2)) { p.cellKey = 'Balmora, Temple'; now += FLAG_COOLDOWN_MS; }
        consent.handleEvent(p, 'PvpFlag', new Map([['state', 'toggle']]) as never);
        break;
      }
      case 3: { // a duel: both in one cell, both ask
        const q = pick();
        if (q.id === p.id) break;
        q.cellKey = p.cellKey;
        consent.handleEvent(p, 'DuelRequest', new Map([['name', q.name]]) as never);
        consent.handleEvent(q, 'DuelRequest', new Map([['name', p.name]]) as never);
        break;
      }
      case 4: consent.diedInDuel(p.id); break;
      case 5: level.set(p.id, 1 + rnd(9)); break;
      case 6: if (rnd(3)) party.set(p.id, rnd(4)); else party.delete(p.id); break;
      case 7: if (down.has(p.id)) down.delete(p.id); else down.add(p.id); break;
      case 8: { const r = rnd(3); if (r === 0) busy.set(p, rnd(2) === 0); else { busy.loading(p); busy.arrived(p, true); } break; }
      case 9: now += rnd(4) === 0 ? 11 * 60_000 : rnd(30_000); break; // windows lapse, duels run out
      case 10: { // leave, or a new player joins
        if (rnd(2) && live.size > 20) { consent.end(p); live.delete(p.id); (p as { inWorld: boolean }).inWorld = false; }
        else mk(all.length + 1);
        break;
      }
      case 11: { // the operator edits the rules (rare)
        if (rnd(2)) break;
        const r = rnd(4);
        if (r === 0) rules.pvp = rnd(4) !== 0; // mostly on, so flags keep mattering
        else if (r === 1) rules.duels = rnd(4) !== 0;
        else if (r === 2) rules.pvpZone = ['all', 'all', 'wilderness', 'none'][rnd(4)]!;
        else rules.safeCells = rules.safeCells.length ? [] : ['1,1'];
        break;
      }
      case 12: p.cellKey = 'Vivec, Arena Pit'; break; // walking into the Arena is the opt-in
      case 13: { // joins, moves (told) and leaves between two passes
        const x = mk(all.length + 1);
        x.cellKey = p.cellKey;
        inc.moved(x.id, rule.allow, near, (id) => live.has(id), rule.sigOf);
        consent.end(x); live.delete(x.id); (x as { inWorld: boolean }).inWorld = false;
        break;
      }
    }
    const before = inc.asked;
    const got = inc.sync(ids(), rule.allow, near, rule.sigOf, rule.global(), 5);
    syncAsked += inc.asked - before;
    fullSeen++;
    allowedSeen += Object.values(got.v).reduce((n, l) => n + l.length, 0);
    assert.equal(sorted(got), want(), `seed ${seed0} step ${step}: op ${op} on ${p.id}`);
    assert.deepEqual(inc.lastDrift, [], `step ${step}: the reconcile found nothing to fix`);
  }
  assert.ok(allowedSeen > 1000, `the walk exercises allowed pairs (${allowedSeen})`);
  // The reconcile alone asks a fifth of the full table every sync here (slices = 5).
  assert.ok(syncAsked < 0.5 * fullAsked, `incremental asked ${syncAsked} of the full rebuild's ${fullAsked}`);
  void fullSeen;
}

test('PvpPairsTable.sync: a pair the input key missed is found by the slow reconcile and fixed', async () => {
  const { PvpPairsTable } = await import('../src/core/pvp-pairs');
  const ids = [1, 2, 3, 4, 5, 6];
  let open = new Set(['1>2', '3>4']);
  const allow = (a: number, v: number) => open.has(`${a}>${v}`);
  const near = () => ids;
  const t = new PvpPairsTable();
  t.full(ids, allow, near, () => 'same', 'r');
  open = new Set(['1>2', '5>6']); // an input nobody's key shows
  const a0 = t.asked;
  assert.deepEqual(t.sync(ids, allow, near, () => 'same', 'r').v, { 2: [1], 4: [3] }, 'nothing re-asked without a reconcile');
  assert.equal(t.asked, a0);
  const drift: unknown[] = [];
  for (let i = 0; i < 3; i++) { t.sync(ids, allow, near, () => 'same', 'r', 3); drift.push(...t.lastDrift); }
  assert.deepEqual(drift.length, 2, 'both stale pairs found within one round of slices');
  assert.deepEqual(t.sync(ids, allow, near, () => 'same', 'r').v, { 2: [1], 6: [5] });
  assert.deepEqual(t.sync(ids, allow, near, () => 'same', 'r2').v, { 2: [1], 6: [5] }, 'a rules change rebuilds');
});

// OT3-1063 (finding 018): the peer is told who is in which party, so a friend's stray blow on a
// party member's companion is a friendly hit there (mwmp/friendlyfire.hpp), not an assault.
test('OT3-1063: partyTable lists each player in a party, nobody else', () => {
  const parties: Record<number, number | undefined> = { 1: 7, 2: 7, 3: undefined, 4: 9 };
  assert.deepEqual(partyTable([1, 2, 3, 4, 5], (id) => parties[id]), { 1: 7, 2: 7, 4: 9 });
  assert.deepEqual(partyTable([1], () => 0), {}, 'no party id 0');
  assert.deepEqual(partyTable([1], () => 1.5), {}, 'an integer party id only');
});

test('OT3-1063: every PvpPairs push carries the party table (server.ts)', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'src', 'server.ts'), 'utf8');
  const push = src.indexOf("pushPvpPairsImpl = (mover?: Player, pass?: boolean): void => {");
  const send = src.indexOf("peer.peer.sendEvent('PvpPairs', body)", push);
  assert.ok(push > 0 && send > push, 'the push and its send');
  assert.ok(/body = \{ \.\.\.body, pt: partyTable\(ids\(\), \(id\) => api\.partyIdOf!\(id\)\) \};/.test(src.slice(push, send)),
    'the body sent to the peers names the parties');
});
