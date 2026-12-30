// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-269 (P7): a licensed fight with a story actor forks into the killer's phase. The fork fact
// and its keys, the fork registry (trigger, members, cap fallback, death, disengage, stale
// facts), and the wired path: the peer's withheld first blow -> a variant seeded with it; a
// bystander sees and talks to the untouched original throughout; the death is the members'
// fact only and survives a re-entry and a restart; a second killer shares the dead phase.
import type { Msg } from '../src/l10n';
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { overlayOf, peerKeyOf, phaseKeyOf, factDelta, applyViewerFacts, validFact, setFact, type CellFacts, type Fact } from '../src/phase/facts';
import { PhaseForks, defaultForkSharers, forkLandsBlow, FORK_REFUSED_TEXT, FORK_ENDED_TEXT, FORK_ENDED_WOUNDED_TEXT, FORK_FELL_TEXT, WOUND_KEEP_MS, type ForkDeps, type ForkPlayer } from '../src/phase/fork';
import { PhaseBudget } from '../src/phase/budget';
import { BASE_PHASE } from '../src/phase/peertags';
import { WorldState } from '../src/core/worldstate';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0';
const X = 'c:50:1'; // a wire key (Morrowind.esm = content file 1, helpers.ts MANIFEST)

// ------------------------------------------------------------------ pure: the fact

test('pure: `forked` makes a peer key of its own per fork id, changes nothing on screen, and dies quietly', () => {
  assert.ok(validFact({ t: 'forked', id: 'abc' }));
  assert.equal(validFact({ t: 'forked', id: '' }), false);
  assert.equal(validFact({ t: 'forked' }), false);
  const f1: CellFacts = { [X]: { t: 'forked', id: 'one' } };
  const f2: CellFacts = { [X]: { t: 'forked', id: 'two' } };
  assert.deepEqual(overlayOf(f1), { forked: ['one'] }, 'the original stays present in the phase (no disabled)');
  assert.equal(peerKeyOf({ ...f1, 'c:51:0': { t: 'forked', id: 'one' } }), peerKeyOf(f1),
    'OT3-270: a second actor joining the same fork keeps the key (the variants fighting in it stay)');
  assert.ok(peerKeyOf(f1), 'a fork alone gives a peer phase');
  assert.notEqual(peerKeyOf(f1), peerKeyOf(f2), 'two forks of one actor never share a phase');
  assert.equal(peerKeyOf({ [X]: { t: 'forked', id: 'one' } }), peerKeyOf(f1), 'everyone forked together shares one key');
  const body = { enabled: [], disabled: [], deaths: [], moved: {}, locks: {} } as Record<string, unknown>;
  applyViewerFacts(CELL, body, f1);
  assert.deepEqual(body['disabled'], [], 'the forker still sees their copy of the actor');
  assert.deepEqual(factDelta(CELL, { dead: false }, undefined, { t: 'forked', id: 'one' }).events, [], 'forking changes nothing on screen');
  assert.deepEqual(factDelta(CELL, { dead: false }, { t: 'forked', id: 'one' }, { t: 'dead' }).events, [],
    'the copy\'s corpse stays where it fell until the next load (no ObjectEnabled false)');
  assert.deepEqual(factDelta(CELL, { dead: false }, { t: 'forked', id: 'one' }, undefined).events, [{ name: 'ObjectEnabled', enabled: true, revive: true }],
    'OT3-816: a dropped fork stands the base actor back up on the viewer (a no-op on a body already standing)');
  assert.deepEqual(factDelta(CELL, { dead: true }, { t: 'forked', id: 'one' }, undefined).events, [], 'OT3-816: never revives a shared corpse');
  assert.deepEqual(factDelta(CELL, { dead: false, enabled: false }, { t: 'forked', id: 'one' }, undefined).events, [], 'OT3-816: nor an actor the world has off');
  const deadB: CellFacts = { [X]: { t: 'dead' } };
  const deadA: CellFacts = { [X]: { t: 'dead' } };
  assert.equal(peerKeyOf(deadA), peerKeyOf(deadB), 'two characters who each killed their own X share the dead:X phase');
  assert.equal(phaseKeyOf(deadA), phaseKeyOf(deadB));
});

test('pure: budget.hasRoom counts idle slots it could give up', () => {
  let now = 0;
  const b = new PhaseBudget({ perCell: 1, perRegion: 60, alertPerCell: 6, releaseGraceMs: 1000 }, { regionOf: () => 'r', now: () => now });
  assert.equal(b.hasRoom(CELL), true);
  b.reconcile(new Map([[CELL, new Map([['K', { near: 1, online: 1 }]])]]));
  assert.equal(b.hasRoom(CELL), false, 'the one slot is taken by players near it');
  now = 10;
  b.reconcile(new Map([[CELL, new Map([['K', { near: 0, online: 1 }]])]]));
  assert.equal(b.hasRoom(CELL), true, 'an idle slot inside its grace would be given up');
  const r = new PhaseBudget({ perCell: 8, perRegion: 1, alertPerCell: 6, releaseGraceMs: 1000 }, { regionOf: () => 'r' });
  r.reconcile(new Map([['1,1', new Map([['K', { near: 1, online: 1 }]])]]));
  assert.equal(r.hasRoom(CELL), false, 'the region cap counts too');
});

// ------------------------------------------------------------------ pure: the registry

type Facts = Map<string, Record<string, CellFacts>>;
function harness(opts: { hp?: { c: number; b: number }; fell?: boolean; clock?: { t: number }; room?: boolean; licensed?: Set<string>; story?: Set<string>; sharers?: string[]; variantOk?: boolean; storyUnlicensed?: boolean } = {}) {
  const facts: Facts = new Map();
  const players = new Map<number, ForkPlayer>([[1, { id: 1, charId: 'B', cellKey: CELL }], [2, { id: 2, charId: 'A', cellKey: CELL }],
    [3, { id: 3, charId: 'C', cellKey: CELL }]]);
  const variants = new Map<string, { state: 'live' | 'dead'; combat?: number; seed?: unknown }>();
  const told: [number, Msg][] = [];
  const keyOf = (c: string) => peerKeyOf(facts.get(c)?.[CELL]);
  const deps: ForkDeps = {
    player: (id) => players.get(id),
    online: () => players.values(),
    facts: (c, cell) => facts.get(c)?.[cell],
    allFacts: (c) => facts.get(c),
    writeFacts: (cs, cell, ref, fact) => {
      for (const c of cs) {
        const all = facts.get(c) ?? {};
        const cf = { ...(all[cell] ?? {}) };
        if (fact) cf[ref] = fact; else delete cf[ref];
        all[cell] = cf;
        facts.set(c, all);
      }
      return true;
    },
    keyOf, wantedKeyOf: keyOf,
    hasRoom: () => opts.room ?? true,
    requestVariant: (cell, ref, phase, o) => {
      if (opts.variantOk === false) return { ok: false, reason: 'cell_full' };
      variants.set(`${cell}|${ref}|${phase}`, { state: 'live', ...o }); return { ok: true };
    },
    retireVariant: (cell, ref, phase) => variants.delete(`${cell}|${ref}|${phase}`),
    variantState: (cell, ref, phase) => variants.get(`${cell}|${ref}|${phase}`)?.state,
    isStory: (r) => (opts.story ?? new Set(['fargoth'])).has(r),
    licensed: (p, r) => (opts.licensed ?? new Set(['B'])).has(p.charId) && r === 'fargoth',
    ...(opts.sharers ? { sharers: () => opts.sharers! } : {}),
    ...(opts.storyUnlicensed !== undefined ? { storyUnlicensed: () => opts.storyUnlicensed === true } : {}),
    tell: (id, text) => told.push([id, text]),
    ...(opts.hp ? { variantHp: () => opts.hp } : {}),
    ...(opts.fell !== undefined ? { fell: () => opts.fell === true } : {}),
    ...(opts.clock ? { now: () => opts.clock!.t } : {}),
  };
  return { forks: new PhaseForks(deps), facts, variants, told, keyOf };
}
const req = (playerId: number, extra = {}) => ({ cellKey: CELL, refKey: X, recordId: 'Fargoth', playerId, hp: { c: 70, b: 100 }, ...extra });

test('pure: a licensed first blow forks: fact for the attacker, a variant in their new phase seeded with the blow', () => {
  const h = harness();
  assert.equal(h.forks.request(req(1)), 'forked');
  const f = h.facts.get('B')![CELL]![X] as Extract<Fact, { t: 'forked' }>;
  assert.equal(f.t, 'forked');
  const K = h.keyOf('B')!;
  assert.ok(K);
  assert.deepEqual(h.variants.get(`${CELL}|${X}|${K}`), { state: 'live', combat: 1, seed: { hp: { c: 70, b: 100 } } },
    'the variant fights the attacker and starts with the withheld blow taken');
  assert.equal(h.facts.get('A'), undefined, 'the bystander is untouched');
  assert.equal(h.forks.request(req(1)), 'already', 'a second blow before the retag keeps the same fork');
  assert.equal(h.forks.size, 1);
  assert.equal(h.forks.request(req(2)), 'unlicensed', 'an unlicensed player never forks (the peer spares the blow)');
  assert.equal(h.forks.request(req(3, { recordId: 'rat', refKey: 'c:60:0' })), 'forked', 'OT3-270: any player forks a unique actor the peer asks about');
  assert.equal(h.forks.request(req(1, { refKey: 'n:5' })), 'not_forkable', 'content actors only');
  assert.equal(h.forks.request(req(99)), 'no_player');
});

// Finding 2653: a taunted NPC's fight is claimed as the talk ends, and the player strikes in the same second, before the simulator has shown
// them their copy: the blow is held back on the shared one and asks for a fork that is there. No first strike, so no assault.
test('finding 2653 pure: a blow after the claim of a talk begins nothing; one before it is the first strike', () => {
  const at = (h: ReturnType<typeof harness>): Record<string, unknown> => h.variants.get(`${CELL}|${X}|${h.keyOf('B')!}`)! as never;
  const talked = harness();
  assert.equal(talked.forks.request({ cellKey: CELL, refKey: X, playerId: 1 }), 'forked', 'the claim (onCombatOrderFork)');
  assert.equal(talked.forks.request(req(1, { blow: true })), 'already');
  assert.equal(at(talked)['combat'], 1);
  assert.equal(at(talked)['struck'], undefined);
  assert.equal(at(talked)['crime'], undefined);
  const struck = harness();
  assert.equal(struck.forks.request(req(1, { blow: true })), 'forked');
  assert.equal(at(struck)['struck'], 1);
  assert.equal(at(struck)['crime'], true, 'without the claim it is an assault');
});

// OT3-644: the main quest's back path. With [phases] storyUnlicensedFork an unlicensed blow on a
// story actor forks into the attacker's own world (Vivec dies for them alone) instead of being
// refused; off, the OT3-164 rule stands.
test('OT3-644 pure: storyUnlicensed forks an unlicensed blow on a story actor into the attacker\'s world', () => {
  const off = harness();
  assert.equal(off.forks.request(req(2)), 'unlicensed', 'off (absent): refused as before');
  assert.equal(harness({ storyUnlicensed: false }).forks.request(req(2)), 'unlicensed', 'off: refused as before');
  const h = harness({ storyUnlicensed: true });
  assert.equal(h.forks.request(req(2)), 'forked');
  const f = h.facts.get('A')![CELL]![X] as Extract<Fact, { t: 'forked' }>;
  assert.equal(f.t, 'forked', 'the fact is the attacker\'s');
  const K = h.keyOf('A')!;
  assert.ok(K);
  assert.equal(h.variants.get(`${CELL}|${X}|${K}`)?.combat, 2, 'their copy fights them');
  assert.equal(h.facts.get('B'), undefined, 'the licensed bystander is untouched (their story actor stands)');
  assert.equal(h.facts.get('C'), undefined);
});

test('OT3-540/547 pure: a blow fork replays the blow (with the crime unless [phases] forkAssaultCrime is off); a script fight does not', () => {
  const h = harness();
  assert.equal(h.forks.request(req(1, { blow: true })), 'forked');
  const K = h.keyOf('B')!;
  assert.deepEqual(h.variants.get(`${CELL}|${X}|${K}`), { state: 'live', combat: 1, struck: 1, crime: true, seed: { hp: { c: 70, b: 100 } } });
  // A second actor joins the running fork by another blow: struck too.
  assert.equal(h.forks.request(req(1, { blow: true, refKey: 'c:61:1', recordId: 'rat' })), 'forked');
  assert.equal(h.variants.get(`${CELL}|c:61:1|${K}`)?.['struck' as never], 1);
  // OT3-358: a scripted StartCombat forks with no blow: the NPC attacked, nobody struck first.
  assert.equal(h.forks.request({ cellKey: CELL, refKey: 'c:62:1', playerId: 3 }), 'forked');
  const KC = h.keyOf('C')!;
  const scripted = h.variants.get(`${CELL}|c:62:1|${KC}`)!;
  assert.equal('struck' in scripted || 'crime' in scripted, false, 'no struck, no crime: killing it is no murder (OT3-547)');
  const off = harness();
  (off.forks as unknown as { deps: ForkDeps }).deps.assaultCrime = () => false;
  assert.equal(off.forks.request(req(1, { blow: true })), 'forked');
  assert.deepEqual(off.variants.get(`${CELL}|${X}|${off.keyOf('B')!}`), { state: 'live', combat: 1, struck: 1, crime: false, seed: { hp: { c: 70, b: 100 } } },
    'forkAssaultCrime off: the blow is still replayed (OnPCHitMe, fight-back), without the report');
});

test('finding 1615 pure: somebody who was fighting already when the blow fell: the copy replays the blow, but it is no assault', () => {
  const h = harness();
  assert.equal(h.forks.request(req(1, { blow: true, fought: 'self' })), 'forked');
  assert.deepEqual(h.variants.get(`${CELL}|${X}|${h.keyOf('B')!}`), { state: 'live', combat: 1, struck: 1, crime: false, fought: 'self', seed: { hp: { c: 70, b: 100 } } });
});

test('pure: no peer phase slot -> refused, nothing written, the attacker told once per 10 s', () => {
  const h = harness({ room: false });
  assert.equal(h.forks.request(req(1)), 'capped');
  assert.equal(h.forks.request(req(1)), 'capped');
  assert.equal(h.facts.get('B'), undefined, 'no fact: B stays in the base, the shared actor untouched');
  assert.equal(h.variants.size, 0);
  assert.deepEqual(h.told, [[1, FORK_REFUSED_TEXT]]);
  const full = harness({ variantOk: false });
  assert.equal(full.forks.request(req(1)), 'capped', 'a cell full of variants is as full');
  assert.equal(full.facts.get('B')?.[CELL]?.[X], undefined, 'the fact is rolled back');
});

test('pure: death -> `dead` for the fork members only; a second killer shares the dead phase', () => {
  const h = harness({ licensed: new Set(['B', 'A']) });
  h.forks.request(req(1));
  const K = h.keyOf('B')!;
  assert.equal(h.forks.onDeath({ cellKey: CELL, refKey: X, phase: 'other', witnesses: [], deathNo: 1 }), false, 'not ours');
  assert.equal(h.forks.onDeath({ cellKey: CELL, refKey: X, phase: K, witnesses: [1], deathNo: 1 }), true);
  assert.deepEqual(h.facts.get('B')![CELL]![X], { t: 'dead' });
  assert.equal(h.facts.get('A'), undefined);
  assert.equal(h.forks.size, 0);
  // A later gets licensed and kills their own X.
  assert.equal(h.forks.request(req(2)), 'forked');
  const KA = h.keyOf('A')!;
  assert.notEqual(KA, h.keyOf('B'), 'their fight is their own');
  h.forks.onDeath({ cellKey: CELL, refKey: X, phase: KA, witnesses: [2], deathNo: 1 });
  assert.equal(h.keyOf('A'), h.keyOf('B'), 'both now share the dead:X phase');
  assert.equal(h.forks.request(req(1)), 'refused', 'a dead X is not forked again');
});

test('pure: an X their own quest enabled is not forked: the combat order goes on (s212, OT3-708)', () => {
  const h = harness();
  // B's quest brought X in (capture.ts files `enabled` only over a base with X disabled).
  h.facts.set('B', { [CELL]: { [X]: { t: 'enabled' } } });
  assert.equal(h.forks.request(req(1)), 'not_forkable', 'their own X: no fork, so ScriptOrders forwards the StartCombat');
  assert.deepEqual(h.facts.get('B')![CELL]![X], { t: 'enabled' }, 'the enabled fact is kept (a fork would overwrite it)');
  assert.equal(h.forks.size, 0);
  assert.equal(h.variants.size, 0);
  // A dead or disabled X is still not in their world: refused as before.
  h.facts.set('B', { [CELL]: { [X]: { t: 'disabled' } } });
  assert.equal(h.forks.request(req(1)), 'refused');
});

test('pure: disengage (variant retired) drops the fork; stale `forked` facts are cleared; a dead fork waits for onDeath', () => {
  const h = harness();
  h.forks.request(req(1));
  const K = h.keyOf('B')!;
  assert.equal(h.forks.sweep(), 0, 'variant live: nothing to do');
  h.variants.get(`${CELL}|${X}|${K}`)!.state = 'dead';
  assert.equal(h.forks.sweep(), 0, 'dead: onDeath writes the fact');
  h.variants.delete(`${CELL}|${X}|${K}`);
  assert.equal(h.forks.sweep(), 1);
  assert.equal(h.facts.get('B')![CELL]![X], undefined, 'back to the base: X stands at full health');
  assert.equal(h.keyOf('B'), undefined);
  assert.deepEqual(h.told.filter(([id]) => id === 1).map(([, t]) => t), [FORK_ENDED_TEXT], 'OT3-363: the member is told the fight was dropped');
  // A restart: a fact without a live fork.
  h.facts.set('A', { [CELL]: { [X]: { t: 'forked', id: 'lost' } } });
  assert.equal(h.forks.sweep(), 1);
  assert.equal(h.facts.get('A')![CELL]![X], undefined);
});

test('pure: who forks with the attacker: party members near, licensed or present, and only those in the attacker\'s phase', () => {
  const B: ForkPlayer = { id: 1, charId: 'B', cellKey: CELL };
  const party: ForkPlayer[] = [B, { id: 3, charId: 'C', cellKey: CELL }, { id: 4, charId: 'D', cellKey: '9,9' },
    { id: 5, charId: 'E', cellKey: CELL }, { id: 6, charId: 'F', cellKey: CELL }];
  const out = defaultForkSharers(B, { cellKey: CELL, recordId: 'fargoth' }, {
    party: () => party,
    near: (m, c) => m.cellKey === c,
    licensed: (m) => m.charId === 'C',
    present: (m) => m.charId === 'E',
  });
  assert.deepEqual(out, ['B', 'C', 'E'], 'D is far away, F is AFK and unlicensed');
  const h = harness({ sharers: ['B', 'C', 'A'] });
  h.facts.set('A', { [CELL]: { 'c:77:0': { t: 'disabled' } } }); // A's world differs here: another phase
  h.forks.request(req(1));
  assert.equal(h.keyOf('C'), h.keyOf('B'), 'C shares the fork\'s phase');
  assert.equal(h.facts.get('A')![CELL]![X], undefined, 'A is in another phase of the cell: not forked with B');
  const K = h.keyOf('B')!;
  h.forks.onDeath({ cellKey: CELL, refKey: X, phase: K, witnesses: [1, 3], deathNo: 1 });
  assert.deepEqual(h.facts.get('C')![CELL]![X], { t: 'dead' }, 'the death is every member\'s');
});

test('OT3-270 pure: a second actor joins the running fork (key unchanged); a death waits for the last fight', () => {
  const h = harness();
  h.forks.request(req(1));
  const K = h.keyOf('B')!;
  assert.equal(h.forks.request(req(1, { recordId: 'guard', refKey: 'c:61:0' })), 'forked');
  assert.equal(h.keyOf('B'), K, 'the key did not move: the first variant keeps fighting');
  assert.ok(h.variants.has(`${CELL}|c:61:0|${K}`), 'the second variant stands in the same phase');
  assert.equal(h.forks.size, 1);
  h.forks.onDeath({ cellKey: CELL, refKey: 'c:61:0', phase: K, witnesses: [1], deathNo: 1 });
  assert.equal((h.facts.get('B')![CELL]!['c:61:0'] as Fact).t, 'forked', 'held while X still fights (one key change later, not two)');
  assert.equal(h.keyOf('B'), K);
  h.forks.onDeath({ cellKey: CELL, refKey: X, phase: K, witnesses: [1], deathNo: 1 });
  assert.deepEqual(h.facts.get('B')![CELL], { [X]: { t: 'dead' }, 'c:61:0': { t: 'dead' } }, 'both written when the fork ends');
  assert.equal(h.forks.size, 0);
});

test('OT3-553 pure: a forked victim\'s sider joins the running fork to its aid; it never starts one', () => {
  const h = harness();
  const turned: string[] = [];
  (h.forks as unknown as { deps: ForkDeps }).deps.onForked = (p, cell, ref) => { turned.push(`${p.charId}|${cell}|${ref}`); };
  const GUAR = 'c:70:1';
  const ally = (extra = {}) => ({ cellKey: CELL, refKey: GUAR, recordId: 'guar', playerId: 1, hp: { c: 40, b: 40 }, allyOf: X, ...extra });
  assert.equal(h.forks.request(ally()), 'refused', 'no fork of the victim yet: the sider stays in the shared world');
  assert.equal(h.facts.get('B'), undefined, 'nothing written');
  assert.equal(h.variants.size, 0);
  assert.equal(h.forks.request(req(1, { blow: true })), 'forked');
  const K = h.keyOf('B')!;
  const id = (h.facts.get('B')![CELL]![X] as Extract<Fact, { t: 'forked' }>).id;
  assert.equal(h.forks.request(ally({ allyOf: 'c:99:1' })), 'refused', 'siding with an actor not fought in the fork: refused');
  assert.equal(h.forks.request(ally({ blow: true })), 'forked', 'the victim\'s friend joins its fight');
  assert.deepEqual(h.facts.get('B')![CELL]![GUAR], { t: 'forked', id }, 'same fork id: the key does not move');
  assert.equal(h.keyOf('B'), K);
  assert.deepEqual(h.variants.get(`${CELL}|${GUAR}|${K}`), { state: 'live', combat: 1, seed: { hp: { c: 40, b: 40 } } },
    'its copy fights the attacker at its own health; no blow is replayed on it (the player never struck it)');
  assert.equal(h.forks.size, 1);
  assert.deepEqual(turned, [`B|${CELL}|${X}`, `B|${CELL}|${GUAR}`], 'onForked for the victim and the joined sider (OT3-563)');
  assert.equal(h.forks.request(ally({ playerId: 3 })), 'refused', 'another player with no fork of the victim: refused');
  const off = harness();
  (off.forks as unknown as { deps: ForkDeps }).deps.allies = () => false;
  assert.equal(off.forks.request(req(1, { blow: true })), 'forked');
  assert.equal(off.forks.request(ally()), 'refused', '[phases] forkAllies = false: a fight in a fork is one on one');
  assert.equal(off.variants.size, 1);
});

test('OT3-563 pure: onForked is said only for a fork that happened (not a capped or refused one)', () => {
  const said: string[] = [];
  const capped = harness({ room: false });
  (capped.forks as unknown as { deps: ForkDeps }).deps.onForked = (_p, _c, ref) => { said.push(ref); };
  assert.equal(capped.forks.request(req(1)), 'capped');
  assert.equal(capped.forks.request(req(2)), 'unlicensed');
  const full = harness({ variantOk: false });
  (full.forks as unknown as { deps: ForkDeps }).deps.onForked = (_p, _c, ref) => { said.push(ref); };
  assert.equal(full.forks.request(req(1)), 'capped');
  assert.deepEqual(said, []);
});

test('OT3-670 pure: beforeFight names the attacker and the record BEFORE their copy is asked for (a new fork and an actor joining one)', () => {
  const h = harness();
  const order: string[] = [];
  const deps = (h.forks as unknown as { deps: ForkDeps }).deps;
  const ask = deps.requestVariant;
  deps.requestVariant = (cell, ref, phase, o) => { order.push(`variant ${ref}`); return ask(cell, ref, phase, o); };
  deps.beforeFight = (p, rid) => { order.push(`fight ${p.charId} ${rid}`); };
  assert.equal(h.forks.request(req(1, { blow: true })), 'forked');
  assert.equal(h.forks.request(req(1, { recordId: 'Guard', refKey: 'c:61:0' })), 'forked');
  assert.deepEqual(order, ['fight B fargoth', `variant ${X}`, 'fight B guard', 'variant c:61:0'], 'lowercased record, before each variant');
  assert.equal(h.forks.request(req(2)), 'unlicensed');
  const capped = harness({ variantOk: false });
  const said: string[] = [];
  (capped.forks as unknown as { deps: ForkDeps }).deps.beforeFight = (p) => { said.push(p.charId); };
  assert.equal(capped.forks.request(req(1)), 'capped');
  assert.equal(order.length, 4, 'not for a blow that forks nothing');
  assert.deepEqual(said, ['B'], 'said before the copy is asked for, so also when that is then refused (the value is still theirs)');
});

test('OT3-270 pure: one fight of two abandoned goes back to the world at once; a held death survives the other\'s disengage', () => {
  const h = harness();
  h.forks.request(req(1));
  const K = h.keyOf('B')!;
  h.forks.request(req(1, { recordId: 'guard', refKey: 'c:61:0' }));
  h.forks.request(req(1, { recordId: 'trader', refKey: 'c:62:0' }));
  h.forks.onDeath({ cellKey: CELL, refKey: 'c:62:0', phase: K, witnesses: [1], deathNo: 1 });
  h.variants.delete(`${CELL}|c:61:0|${K}`); // the guard's copy retired (P9: it left the cell)
  assert.equal(h.forks.sweep(), 1);
  assert.equal(h.facts.get('B')![CELL]!['c:61:0'], undefined, 'the guard is back in the world for B');
  assert.equal(h.keyOf('B'), K, 'still fighting X: the key holds');
  h.variants.delete(`${CELL}|${X}|${K}`); // B walks away from X
  h.forks.sweep();
  assert.deepEqual(h.facts.get('B')![CELL], { 'c:62:0': { t: 'dead' } }, 'the trader B killed stays dead; X stands whole');
});

test('OT3-270 pure: a shared unique death is `dead` for every credited character without a fact on it', () => {
  const h = harness();
  h.facts.set('C', { [CELL]: { 'c:70:0': { t: 'disabled' } } });
  assert.deepEqual(h.forks.sharedDeath(CELL, 'c:70:0', [1, 2, 3, 2, 99]), ['B', 'A'], 'C already holds a fact; 99 is nobody');
  assert.deepEqual(h.facts.get('B')![CELL]!['c:70:0'], { t: 'dead' });
  assert.deepEqual(h.facts.get('C')![CELL]!['c:70:0'], { t: 'disabled' });
});

// OT3-1440 (s1340 on 2cdbf4ea): B's dialogue gave Ra'Zahr the skirt (an `invDelta` fact on him) and
// set Therana on him; he died in the shared world, B was credited, and sharedDeath skipped B for
// holding a fact: no `dead`, so he would stand again for B. An item or an enable gives way to dead.
test('OT3-1440 pure: a shared death replaces an invDelta or enabled fact with dead', () => {
  const h = harness();
  h.facts.set('A', { [CELL]: { 'c:70:0': { t: 'invDelta', items: { "therana's skirt": 1 } } } });
  h.facts.set('B', { [CELL]: { 'c:70:0': { t: 'enabled' } } });
  h.facts.set('C', { [CELL]: { 'c:70:0': { t: 'disabled' } } });
  assert.deepEqual(h.forks.sharedDeath(CELL, 'c:70:0', [1, 2, 3]).sort(), ['A', 'B']);
  assert.deepEqual(h.facts.get('A')![CELL]!['c:70:0'], { t: 'dead' });
  assert.deepEqual(h.facts.get('B')![CELL]!['c:70:0'], { t: 'dead' });
  assert.deepEqual(h.facts.get('C')![CELL]!['c:70:0'], { t: 'disabled' });
});

// OT3-901 (s963 on f8a771dc): LorkhanHeart's PositionCell of Dagoth Ur to the Heart is A's `moved`
// fact inside the chamber. A then killed him in the shared world and was left with `moved`, no
// `dead`: he would stand again for A at the reset. A same-cell move gives way; a move to another
// cell (the body is not here for them) and any other fact still do not.
test('OT3-901 pure: a shared death replaces the killer\'s same-cell moved fact with dead', () => {
  const h = harness();
  h.facts.set('A', { [CELL]: { 'c:70:0': { t: 'moved', cell: CELL, pos: [-40, 2590, -229], rot: [0, 0, 0.1] } } });
  h.facts.set('B', { [CELL]: { 'c:70:0': { t: 'moved', cell: 'elsewhere', pos: [1, 2, 3], rot: [0, 0, 0] } } });
  h.facts.set('C', { [CELL]: { 'c:70:0': { t: 'disabled' } } });
  assert.deepEqual(h.forks.sharedDeath(CELL, 'c:70:0', [1, 2, 3]), ['A']);
  assert.deepEqual(h.facts.get('A')![CELL]!['c:70:0'], { t: 'dead' });
  assert.equal(h.facts.get('B')![CELL]!['c:70:0']!.t, 'moved', 'moved to another cell: not this body for B');
  assert.deepEqual(h.facts.get('C')![CELL]!['c:70:0'], { t: 'disabled' });
});

// ---------------------------------------------------------------------------- wired

const PEER_PASS = 'peer-secret-1';
// Wire refs: Morrowind.esm is content file 1 (helpers.ts MANIFEST); a phase-refs.json written
// below keys it as the scanner does (file 0).
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
type Body = Record<string, unknown>;
const evs = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);

async function world(t: test.TestContext, dataDir = tmpDataDir(), peerName = 'simpeer-world', phaseRefs?: Record<string, Record<string, { id: string }>>,
  storyKills?: Record<string, { quest: string; index: number }[]>, storyUnlicensedFork = false, content: Record<string, unknown> = {},
  sharing?: Record<string, unknown>, extraConfig: Record<string, unknown> = {}) {
  writeFileSync(pathJoin(dataDir, 'content-table.json'), JSON.stringify({ storyActors: { fargoth: ['fq'] }, ...content }));
  const savedTables = process.env.OMW_PHASE_TABLES;
  if (phaseRefs || storyKills) {
    writeFileSync(pathJoin(dataDir, 'phase-refs.json'), JSON.stringify(phaseRefs ?? {}));
    if (storyKills) writeFileSync(pathJoin(dataDir, 'story-kills.json'), JSON.stringify(storyKills));
    process.env.OMW_PHASE_TABLES = dataDir;
  } else process.env.OMW_PHASE_TABLES = pathJoin(dataDir, 'no-tables');
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    // OT3-644: these tests pin the licence (OT3-164: an unlicensed blow is refused); the default
    // (on) has its own test below.
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, phases: { storyUnlicensedFork }, ...(sharing ? { sharing } : {}), ...extraConfig },
  });
  if (savedTables === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = savedTables;
  let closed = false;
  const close = async () => { if (!closed) { closed = true; await server.flush(); await server.close(); } };
  t.after(close);
  const peer = await TestClient.simPeer(server.port, PEER_PASS, peerName);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  const enter = async (c: TestClient, name: string) => {
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, charId: me.charId, id: me.id, name };
  };
  const join = async (name: string, existing = false) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (existing) await c.joinExisting(name); else await c.joinAsNew(name);
    c.sendEvent('ChargenComplete', {}); // as every page past creation does (finding 1586)
    return enter(c, name);
  };
  const license = async (who: { c: TestClient; charId: string }) => {
    who.c.sendEvent('JournalEntry', { questId: 'fq', index: 10 });
    await settle(300);
  };
  const lastPeerState = async (act: () => void): Promise<Body> => {
    peer.inbox.events.length = 0;
    act();
    const ev = await peer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    await settle(100);
    const all = peer.inbox.events.filter((e) => e.name === 'WorldCellState' && (e.value as Body)['cellKey'] === CELL);
    return (all[all.length - 1] ?? ev).value as Body;
  };
  const forkHit = (playerId: number, index = 50, recordId = 'Fargoth') => peer.sendEvent('ActorForkRequest',
    { cellKey: CELL, epoch, ref: R(index), recordId, playerId, hp: { c: 70, b: 100 } });
  return { server, peer, epoch, join, license, lastPeerState, forkHit, close };
}

// OT3-644 wired: the default. An unlicensed character's blow on a story actor forks into their own
// world; the licensed bystander (and everyone else) keeps the original, and the peer is told the
// licence is open (StoryLicense open=true: forkrule.lua forks instead of sparing).
test('OT3-644 wired: [phases] storyUnlicensedFork (default) forks an unlicensed blow; the peer is told', async (t) => {
  const { server, peer, join, forkHit } = await world(t, tmpDataDir(), 'simpeer-world', undefined, undefined, true);
  const a = await join('Avis');     // no quest stage: the would-be back-path killer
  const b = await join('Brannoc');  // a bystander beside the actor
  await peer.waitUntil(() => evs(peer, 'StoryLicense').some((e) => e['open'] === true), 'the peer is told the licence is open');
  forkHit(a.id);
  await a.c.waitUntil(() => server.forks.size === 1, 'the fork');
  await settle(300);
  assert.ok(server.phases.keyOf(a.charId, CELL), 'A is in their own world now');
  assert.equal(server.phases.keyOf(b.charId, CELL), undefined, 'B keeps the shared original');
});

test('wired: the first licensed blow forks; the bystander keeps, sees and talks to the original; death is B\'s fact only', async (t) => {
  const { server, peer, epoch, join, license, lastPeerState, forkHit } = await world(t);
  const a = await join('Avis');     // the bystander, beside B
  const b = await join('Brannoc');  // licensed
  await license(b);

  // An unlicensed request is refused outright (the peer vetoed the blow; nothing happens).
  forkHit(a.id);
  await settle();
  assert.equal(server.forks.size, 0);

  // B's first blow: withheld on the peer, which asks for the fork.
  const state = await lastPeerState(() => forkHit(b.id));
  assert.equal(server.forks.size, 1);
  const K = server.phases.keyOf(b.charId, CELL)!;
  assert.ok(K, 'B is in a phase of their own');
  assert.equal(server.phases.keyOf(a.charId, CELL), undefined, 'A stays in the base');
  assert.deepEqual(state['variants'], [{ ref: X, phase: K, combat: b.id, struck: b.id, blow: true, crime: true, seed: { hp: { c: 70, b: 100 } } }],
    'the first blow lands on the variant: it stands up wounded and fighting B, and replays B\'s blow (OT3-540/547)');
  assert.deepEqual((state['phaseRefs'] as Record<string, string[]>)[X], ['base'], 'the original: in the base only (A\'s world)');

  // A talks to the original during the fight: granted, and the hold parks the ORIGINAL.
  peer.inbox.events.length = 0;
  a.c.sendEvent('DialogueLock', { ref: R(50), cellKey: CELL, want: true });
  assert.equal(((await a.c.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);
  await peer.waitUntil(() => evs(peer, 'ActorAI').some((e) => e['hold'] === true), 'hold reaches the holder');
  assert.equal(evs(peer, 'ActorAI').find((e) => e['hold'] === true)!['vphase'], undefined, 'A parks the original, not B\'s copy');
  // B talking to their copy parks the copy; A letting go does not release B's.
  peer.inbox.events.length = 0;
  b.c.sendEvent('DialogueLock', { ref: R(50), cellKey: CELL, want: true });
  await b.c.waitEvent('DialogueLockResult');
  await peer.waitUntil(() => evs(peer, 'ActorAI').some((e) => e['hold'] === true), 'B\'s hold');
  assert.equal(evs(peer, 'ActorAI').find((e) => e['hold'] === true)!['vphase'], K, 'the lock is per (ref, phase)');
  peer.inbox.events.length = 0;
  a.c.sendEvent('DialogueLock', { ref: R(50), cellKey: CELL, want: false });
  await peer.waitUntil(() => evs(peer, 'ActorAI').some((e) => e['hold'] === false), 'A\'s release');
  const rel = evs(peer, 'ActorAI').filter((e) => e['hold'] === false);
  assert.deepEqual(rel.map((e) => e['vphase']), [undefined], 'only the original is let go');
  b.c.sendEvent('DialogueLock', { ref: R(50), cellKey: CELL, want: false });

  // The fight: the variant's bars and death reach B only.
  a.c.inbox.events.length = 0; b.c.inbox.events.length = 0;
  peer.sendEvent('ActorStatsDynamic', { ref: R(50), cellKey: CELL, epoch, vphase: K, hp: { c: 20, b: 100 }, mp: { c: 0, b: 0 }, ft: { c: 1, b: 1 } });
  // OT3-540: the holder reported on the copy, so it replayed the blow: a re-read (a restarted peer)
  // stands it up still struck by B, but never replays (reports) the assault again.
  const reread = await lastPeerState(() => peer.sendEvent('ResyncRequest', { cellKey: CELL }));
  assert.deepEqual(reread['variants'], [{ ref: X, phase: K, combat: b.id, struck: b.id, seed: { hp: { c: 20, b: 100 }, mp: { c: 0, b: 0 }, ft: { c: 1, b: 1 } } }],
    'the one-shot replay is gone after the first report; struck stays (OT3-547)');
  a.c.inbox.events.length = 0; b.c.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'Fargoth' });
  await b.c.waitUntil(() => evs(b.c, 'ActorDeath').length > 0, 'B sees the death');
  await settle(300);
  assert.equal(evs(a.c, 'ActorStatsDynamic').length + evs(a.c, 'ActorDeath').length + evs(a.c, 'WorldKillCount').length, 0,
    'A never sees the fight, the death or the tally');
  assert.deepEqual(evs(b.c, 'WorldKillCount').map((e) => e['refId']), ['Fargoth'], 'B is credited (GetDeadCount per character)');
  assert.equal(evs(b.c, 'ObjectEnabled').length, 0, 'the corpse stays on B\'s screen until their next load');
  assert.equal(server.forks.size, 0);
  const KB = server.phases.keyOf(b.charId, CELL);
  assert.ok(KB && KB !== K, 'B moved from the fork\'s phase to the dead:X phase');

  // The shared world never recorded the death; A re-enters and sees X; B re-enters and does not.
  const view = async (who: typeof a) => {
    who.c.sendCellChange('5,5', 5 * 8192, 5 * 8192, 0);
    await who.c.waitEvent('PlayerCellChange');
    who.c.inbox.events.length = 0;
    who.c.sendCellChange(CELL, 4096, 4096, 0);
    return (await who.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { deaths: string[]; disabled: string[] };
  };
  const va = await view(a);
  assert.equal(va.deaths.includes(X) || va.disabled.includes(X), false, 'A: X alive');
  const vb = await view(b);
  assert.equal(vb.disabled.includes(X), true, 'B: X gone');
  assert.equal(vb.deaths.includes(X), false, 'not a shared death');
  const after = await lastPeerState(() => peer.sendEvent('ResyncRequest', { cellKey: CELL }));
  assert.equal('variants' in after, false, 'no variant is stood up for a dead fact');
  assert.equal(((after['deaths'] as string[]) ?? []).includes(X), false);
  assert.deepEqual((after['phaseRefs'] as Record<string, string[]>)[X], ['base'], 'the original is tagged without B\'s phase: X is simply absent for B');
});

// OT3-670 (s446, release sweep 5): A destroyed the Heart of Lorkhan and stayed online; B's blows on
// B's own copy were ignored because the peer's one global store still held A's HeartDestroyed.
test('OT3-670 wired: the second player\'s fight with the Heart runs on their own HeartDestroyed, told to the peer before their copy', async (t) => {
  const dataDir = tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'script-classes.json'), JSON.stringify({
    lorkhanheart: { run: 'client', attachedTo: ['heart_akulakhan'], analysis: { globalsRead: ['HeartDestroyed'], globalsWritten: ['HeartDestroyed'] } },
  }));
  const { server, peer, join, forkHit } = await world(t, dataDir, 'simpeer-world', {});
  const a = await join('Avis');
  const b = await join('Brannoc');
  const HEART = 60;
  const globalsTo = (c: TestClient) => evs(c, 'GlobalVarUpdate').filter((e) => e['name'] === 'HeartDestroyed').map((e) => e['value']);
  const storedOf = (who: { charId: string }) => (server.playerStore.getCached(who.charId)?.globals ?? {})['HeartDestroyed'];

  // A: the first blow forks, the peer's copy of LorkhanHeart counts A's blows and writes for A.
  forkHit(a.id, HEART, 'heart_akulakhan');
  await peer.waitUntil(() => server.forks.size === 1, 'A forked the Heart');
  await settle();
  assert.deepEqual(globalsTo(peer), [], 'a neutral peer and A at 0: nothing to say');
  peer.sendEvent('GlobalVarUpdate', { name: 'HeartDestroyed', value: 1, by: a.id });
  await a.c.waitUntil(() => globalsTo(a.c).length === 1, 'A is told');
  assert.equal(storedOf(a), 1);
  assert.deepEqual(globalsTo(peer), [], 'nobody else fights the Heart: the peer keeps A\'s value');

  // B, with A still online and in the cell: the peer is given B's 0 BEFORE B's copy.
  peer.inbox.events.length = 0;
  forkHit(b.id, HEART, 'heart_akulakhan');
  await peer.waitUntil(() => server.forks.size === 2, 'B forked the Heart');
  const KB = server.phases.keyOf(b.charId, CELL)!;
  await peer.waitUntil(() => peer.inbox.events.some((e) => e.name === 'WorldCellState'
    && ((e.value as Body)['variants'] as { phase: string }[] | undefined)?.some((v) => v.phase === KB) === true), 'B\'s copy asked for');
  const names = peer.inbox.events.map((e) => (e.name === 'WorldCellState'
    && ((e.value as Body)['variants'] as { phase: string }[] | undefined)?.some((v) => v.phase === KB) ? 'copy' : e.name));
  assert.deepEqual(globalsTo(peer), [0], 'the peer\'s HeartDestroyed is B\'s');
  assert.ok(names.indexOf('GlobalVarUpdate') >= 0 && names.indexOf('GlobalVarUpdate') < names.indexOf('copy'), `the value first, then the copy (${names.join(',')})`);

  // B's blows count now: the write is B's alone; A keeps theirs and hears nothing.
  peer.sendEvent('GlobalVarUpdate', { name: 'HeartDestroyed', value: 1, by: b.id });
  await b.c.waitUntil(() => globalsTo(b.c).length === 1, 'B is told');
  assert.equal(storedOf(b), 1, 'B destroyed their own Heart');
  assert.equal(storedOf(a), 1);
  assert.equal(globalsTo(a.c).length, 1);
  assert.deepEqual(globalsTo(peer), [0], 'both fighters hold 1: the peer keeps it');
});

test('wired: B never sees X again after a restart; A later kills their own X and both share one phase key', async (t) => {
  const dataDir = tmpDataDir();
  {
    const w = await world(t, dataDir);
    const b = await w.join('Brannoc');
    await w.license(b);
    await w.lastPeerState(() => w.forkHit(b.id));
    const K = w.server.phases.keyOf(b.charId, CELL)!;
    w.peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch: w.epoch, vphase: K, deathNo: 1, killedRecordId: 'Fargoth' });
    await b.c.waitUntil(() => evs(b.c, 'ActorDeath').length > 0, 'death');
    await settle(300);
    b.c.close();
    w.peer.close();
    await w.close();
  }
  const w = await world(t, dataDir, 'simpeer-two');
  const b = await w.join('Brannoc', true);
  const a = await w.join('Avis');
  await settle(300);
  b.c.inbox.events.length = 0;
  b.c.sendCellChange('5,5', 5 * 8192, 5 * 8192, 0);
  await b.c.waitEvent('PlayerCellChange');
  b.c.sendCellChange(CELL, 4096, 4096, 0);
  const vb = (await b.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { disabled: string[] };
  assert.equal(vb.disabled.includes(X), true, 'after a restart B still never sees X');
  assert.equal(w.server.forks.sweep(), 0, 'a dead fact is not a stale fork');
  // A gets licensed, forks and kills their own X.
  await w.license(a);
  await w.lastPeerState(() => w.forkHit(a.id));
  const KA = w.server.phases.keyOf(a.charId, CELL)!;
  assert.notEqual(KA, w.server.phases.keyOf(b.charId, CELL));
  w.peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch: w.epoch, vphase: KA, deathNo: 1, killedRecordId: 'Fargoth' });
  await a.c.waitUntil(() => evs(a.c, 'ActorDeath').length > 0, 'A\'s death');
  await settle(300);
  assert.equal(w.server.phases.keyOf(a.charId, CELL), w.server.phases.keyOf(b.charId, CELL), 'both share the dead:X phase');
});

test('wired: walking away abandons the fork (B back in the base, X whole); a non-holder cannot ask', async (t) => {
  const { server, join, license, lastPeerState, forkHit, peer } = await world(t);
  const b = await join('Brannoc');
  await license(b);
  await lastPeerState(() => forkHit(b.id));
  assert.ok(server.phases.keyOf(b.charId, CELL));
  b.c.sendCellChange('20,20', 20 * 8192 + 100, 20 * 8192 + 100, 0);
  await b.c.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Brannoc' && p.cellKey === '20,20'), 'left');
  assert.equal(server.world.sweepVariants(), 1);
  assert.equal(server.forks.sweep(), 1);
  assert.equal(server.phases.wantedKeyOf(b.charId, CELL), undefined, 'the fork fact is gone');
  assert.equal(server.forks.size, 0);
  // A player connection cannot forge the request.
  b.c.sendEvent('ActorForkRequest', { cellKey: CELL, epoch: 0, ref: R(50), recordId: 'Fargoth', playerId: b.id });
  await settle();
  assert.equal(server.forks.size, 0);
  void peer;
});

// OT3-816 (s728 on 991aa2e6): a member who left mid-fight is no longer loaded when the fork ends;
// release() must still clear their stored `forked`, or they come back into the retired copy's phase.
test('OT3-816 wired: a member who logs out mid-fight comes back with no `forked` fact, in the base phase', async (t) => {
  const { server, join, license, lastPeerState, forkHit } = await world(t);
  const b = await join('Brannoc');
  await license(b);
  await lastPeerState(() => forkHit(b.id));
  assert.equal(server.playerStore.getCached(b.charId)?.facts?.[CELL]?.[X]?.t, 'forked');
  b.c.close();
  await b.c.waitUntil(() => !server.roster.inWorld().some((p) => p.name === 'Brannoc'), 'left');
  await b.c.waitUntil(() => server.playerStore.getCached(b.charId) === undefined, 'doc released');
  assert.equal(server.world.sweepVariants(), 1, 'nobody of the fork near: the copy is retired');
  server.forks.sweep();
  assert.equal(server.forks.size, 0, 'the fork ended');
  await settle(300);
  const back = await join('Brannoc', true);
  assert.equal(back.charId, b.charId);
  assert.equal(server.playerStore.getCached(b.charId)?.facts?.[CELL]?.[X], undefined, 'the fork\'s fact did not outlive it');
  assert.equal(server.phases.wantedKeyOf(b.charId, CELL), undefined, 'back in the base phase: the base actor stands');
  assert.equal(server.phases.keyOf(b.charId, CELL), undefined);
});

test('OT3-816 wired: a stale `forked` the sweep clears stands the base actor back up on the holder\'s screen', async (t) => {
  const { server, join } = await world(t);
  const b = await join('Brannoc');
  assert.ok(server.phaseFacts.set(b.charId, CELL, X, { t: 'forked', id: 'lost' }));
  await settle();
  b.c.inbox.events.length = 0;
  assert.equal(server.forks.sweep(), 1, 'no live fork owns it: stale');
  await b.c.waitUntil(() => evs(b.c, 'ObjectEnabled').some((e) => e['enabled'] === true && e['revive'] === true), 'the restoring delta');
  assert.equal(server.playerStore.getCached(b.charId)?.facts?.[CELL]?.[X], undefined);
});

test('OT3-553 wired: the victim\'s follower joins B\'s fork (its copy fights B, no blow replayed); with no fork of the victim it is refused', async (t) => {
  const { server, peer, epoch, join, license, lastPeerState, forkHit } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  await license(b);
  const sider = (playerId: number) => peer.sendEvent('ActorForkRequest',
    { cellKey: CELL, epoch, ref: R(51), recordId: 'guar', playerId, hp: { c: 40, b: 40 }, allyOf: R(50) });
  sider(b.id);
  await settle();
  assert.equal(server.forks.size, 0, 'a sider never starts a fork');
  await lastPeerState(() => forkHit(b.id));
  const K = server.phases.keyOf(b.charId, CELL)!;
  const state = await lastPeerState(() => sider(b.id));
  const vs = (state['variants'] as Body[]).filter((v) => v['ref'] === 'c:51:1');
  assert.deepEqual(vs, [{ ref: 'c:51:1', phase: K, combat: b.id, seed: { hp: { c: 40, b: 40 } } }],
    'the follower stands up in B\'s fight, fighting B, struck by nobody');
  assert.equal(server.phases.keyOf(b.charId, CELL), K, 'B\'s key did not move');
  assert.deepEqual((state['phaseRefs'] as Record<string, string[]>)['c:51:1'], ['base'], 'the original follower stays with A\'s world');
  sider(a.id);
  await settle();
  assert.equal(server.phases.keyOf(a.charId, CELL), undefined, 'A (no fight with the victim) is untouched');
  // A malformed allyOf is dropped, not read as a blow.
  peer.sendEvent('ActorForkRequest', { cellKey: CELL, epoch, ref: R(53), recordId: 'rat', playerId: b.id, allyOf: 'c:50:1' });
  await settle();
  assert.equal(server.forks.all()[0]!.actors.has('c:53:1'), false);
});

// OT3-808: a refused fork must not eat the withheld blow. Only a refusal that leaves nothing to fork
// (not_forkable: their own quest's `enabled` X, s723's werewolf) lands it on the peer's actor.
test('OT3-808 pure: only a not_forkable answer lands the withheld blow', () => {
  assert.equal(forkLandsBlow('not_forkable'), true);
  for (const o of ['forked', 'already', 'capped', 'unlicensed', 'no_player', 'refused'] as const) assert.equal(forkLandsBlow(o), false, o);
});

test('OT3-808 wired: the peer\'s withheld blow gets an answer; a fork refused as not_forkable tells it to land the blow', async (t) => {
  const { server, peer, epoch, join, license } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  await license(b);
  const ask = (playerId: number, token?: number, extra: Body = {}) => peer.sendEvent('ActorForkRequest',
    { cellKey: CELL, epoch, ref: R(50), recordId: 'Fargoth', playerId, hp: { c: 70, b: 100 }, ...(token !== undefined ? { token } : {}), ...extra });
  const answers = () => evs(peer, 'ActorForkResult');
  // A's quest brought a (non-story) rat in: nothing to fork, so the blow lands on the peer's actor.
  assert.ok(setFact(server.playerStore, a.charId, CELL, 'c:53:1', { t: 'enabled' }));
  peer.inbox.events.length = 0;
  ask(a.id, 7, { ref: R(53), recordId: 'rat' });
  await peer.waitUntil(() => answers().length === 1, 'the answer');
  assert.equal(answers()[0]!['token'], 7);
  assert.equal(answers()[0]!['land'], true, `refused (not_forkable): the held blow lands (${String(answers()[0]!['why'])})`);
  assert.equal(server.forks.size, 0);
  // B's licensed blow forks: the variant replays it, the peer only frees its token.
  peer.inbox.events.length = 0;
  ask(b.id, 8);
  await peer.waitUntil(() => answers().length === 1, 'the answer');
  assert.equal(answers()[0]!['token'], 8);
  assert.equal(answers()[0]!['land'], false, 'forked: nothing lands on the original');
  assert.equal(server.forks.size, 1);
  // No token (a spell's request, an older peer) and a sider get no answer.
  peer.inbox.events.length = 0;
  ask(a.id);
  ask(b.id, 9, { allyOf: R(51) });
  await settle();
  assert.equal(answers().length, 0);
});

test('OT3-563 wired: a companion forked by its leader stops following it (claim dropped, holder told); another\'s companion is not touched', async (t) => {
  const { server, peer, join, lastPeerState, forkHit } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  const recruit = async (who: typeof a, index: number) => {
    who.c.sendEvent('DialogueLock', { ref: R(index), cellKey: CELL, want: true });
    await who.c.waitEvent('DialogueLockResult', (v) => (v as { granted: boolean }).granted);
    who.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(index), follow: who.id });
    await peer.waitEvent('ActorAI', (v) => (v as { follow?: number }).follow === who.id);
    who.c.sendEvent('DialogueLock', { ref: R(index), cellKey: CELL, want: false });
  };
  await recruit(b, 52);
  await recruit(a, 54);
  const followedBy = (server.world as unknown as { followedBy: Map<string, { charId: string }> }).followedBy;
  assert.equal(followedBy.get('c:52:1')?.charId, b.charId);
  peer.inbox.events.length = 0;
  a.c.inbox.events.length = 0;
  // B's fourth blow on their own companion turns it (forkrule: the friendly hits are the engine's).
  await lastPeerState(() => forkHit(b.id, 52, 'guar'));
  assert.equal(server.forks.size, 1);
  await peer.waitUntil(() => evs(peer, 'ActorAI').some((e) => JSON.stringify(e['ref']) === JSON.stringify(R(52)) && !('follow' in e)), 'the holder drops the follow');
  assert.equal(followedBy.has('c:52:1'), false, 'the claim is gone: no replay to a restarted peer, no rebind on relog');
  await a.c.waitUntil(() => evs(a.c, 'ActorAI').some((e) => JSON.stringify(e['ref']) === JSON.stringify(R(52)) && !('follow' in e)),
    'A\'s puppet stops trailing B too');
  // A's blow on A's own companion is A's matter; B's fork never drops A's claim.
  forkHit(b.id, 54, 'guar');
  await settle(300);
  assert.equal(followedBy.get('c:54:1')?.charId, a.charId, 'B attacking A\'s companion does not end A\'s follow');
  assert.equal(server.world.dropFollowOnTurn(b.charId, 'c:54:1'), false);
});

// OT3-1063 finding 136 (s1341 on bada13b8): B's ColonyAssassin set the shared Capiton on Falco (an
// order on the original); B's blow forked Capiton into B's phase, and the ORIGINAL went on fighting the
// shared Falco in every world for a minute. The fork now stands the original down from the ordered
// fight (and the target from it), unless another character's order on it is still live.
test('finding 136 wired: an ordered NPC fight moves with the orderer\'s fork; another\'s order keeps it', async (t) => {
  const { server, peer, join, lastPeerState, forkHit } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  const standDowns = () => evs(peer, 'ScriptOrder').filter((e) => (e['args'] as { standDown?: string } | undefined)?.standDown !== undefined);
  server.world.onOrderedFight!('c:52:1', 'Falco Galenus', b.id);
  peer.inbox.events.length = 0;
  await lastPeerState(() => forkHit(b.id, 52, 'guar'));
  assert.equal(server.forks.size, 1);
  await peer.waitUntil(() => standDowns().length === 1, 'the holder is told to stand the original down');
  const o = standDowns()[0]!;
  assert.deepEqual(o['ref'], R(52));
  assert.equal(o['kind'], 'combat');
  assert.deepEqual(o['args'], { on: false, standDown: 'falco galenus' });
  assert.equal(o['by'], b.id);
  assert.equal(o['vphase'], undefined, 'the original, not the copy');
  // Both A and B ordered the fight on 54: B's fork leaves it running for A.
  server.world.onOrderedFight!('c:54:1', 'Falco Galenus', a.id);
  server.world.onOrderedFight!('c:54:1', 'Falco Galenus', b.id);
  peer.inbox.events.length = 0;
  forkHit(b.id, 54, 'guar');
  await settle(300);
  assert.equal(standDowns().length, 0, 'A\'s ordered fight on the original goes on');
  // A fork with no ordered fight sends nothing.
  assert.equal(server.world.standDownOrderedFight(server.roster.get(a.id)!, CELL, 'c:56:1'), false);
});

// ------------------------------------------------------------------ OT3-270 wired

const viewOf = async (who: { c: TestClient }) => {
  who.c.sendCellChange('5,5', 5 * 8192, 5 * 8192, 0);
  await who.c.waitEvent('PlayerCellChange');
  who.c.inbox.events.length = 0;
  who.c.sendCellChange(CELL, 4096, 4096, 0);
  return (await who.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { deaths: string[]; disabled: string[] };
};

test('OT3-270 wired: killing a quest giver blocks only the killer\'s quest; others still talk to him', async (t) => {
  const { server, peer, epoch, join, lastPeerState, forkHit } = await world(t);
  const a = await join('Avis');     // the killer: no licence needed for a non-story unique actor
  const b = await join('Brannoc');  // another player who still needs him
  const GIVER = 'c:60:1';
  await lastPeerState(() => forkHit(a.id, 60, 'quest_giver'));
  const K = server.phases.keyOf(a.charId, CELL)!;
  assert.ok(K, 'the attacker forked');
  peer.sendEvent('ActorDeath', { ref: R(60), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'quest_giver' });
  await a.c.waitUntil(() => evs(a.c, 'ActorDeath').length > 0, 'the killer sees the death');
  await settle(300);
  assert.equal(evs(b.c, 'ActorDeath').length, 0);
  assert.equal((await viewOf(a)).disabled.includes(GIVER), true, 'gone for the killer');
  const vb = await viewOf(b);
  assert.equal(vb.disabled.includes(GIVER) || vb.deaths.includes(GIVER), false, 'alive for everyone else');
  b.c.sendEvent('DialogueLock', { ref: R(60), cellKey: CELL, want: true });
  assert.equal(((await b.c.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true, 'B still takes quests from him');
  a.c.inbox.events.length = 0;
  a.c.sendEvent('DialogueLock', { ref: R(60), cellKey: CELL, want: true });
  const ra = (await a.c.waitEvent('DialogueLockResult')).value as { granted: boolean; reason?: string };
  assert.equal(ra.granted, false, 'the killer cannot talk to a man dead in their world');
});

const deathDoc = async (server: Awaited<ReturnType<typeof startServer>>) =>
  (await (server.world as unknown as { cells: { get(k: string): Promise<{ actorDeaths?: Record<string, { reset?: true; openWorld?: true; respawns?: true }> }> } })
    .cells.get(CELL)).actorDeaths ?? {};

test('OT3-270 wired: a hostile unique actor no quest needs is an open-world mob: shared death, no facts, back for everyone after 72 h (no tables)', async (t) => {
  const { server, peer, epoch, join } = await world(t);
  const a = await join('Avis'); // the killer / witness
  const BANDIT = 'c:61:1';
  peer.sendEvent('ActorDeath', { ref: R(61), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'bandit' });
  peer.sendEvent('ActorDeath', { ref: R(62), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'rat', respawns: true });
  await a.c.waitUntil(() => evs(a.c, 'ActorDeath').length >= 2, 'both deaths relayed (shared fights)');
  await settle(300);
  assert.deepEqual(evs(a.c, 'WorldKillCount').map((e) => e['refId']).sort(), ['bandit', 'rat'], 'the tally is still per character');
  assert.equal(server.phases.wantedKeyOf(a.charId, CELL), undefined, 'no fact: a hostile kill mints no peer key');
  const d = await deathDoc(server);
  assert.equal(d[BANDIT]!.openWorld, true);
  assert.equal(d[BANDIT]!.reset, undefined);
  assert.equal(d['c:62:1']!.respawns, true, 'Respawn-flagged: unchanged');
  server.api.world.advanceTime(10);
  const b = await join('Brannoc');
  assert.equal((await viewOf(b)).deaths.includes(BANDIT), true, 'ten hours on the corpse is still there for everyone');
  server.api.world.advanceTime(63);
  assert.equal((await viewOf(b)).deaths.includes(BANDIT), false, 'past 72 h it stands again for a newcomer');
  const va = await viewOf(a);
  assert.equal(va.deaths.includes(BANDIT) || va.disabled.includes(BANDIT), false, '...and for the killer too');
});

test('OT3-270 wired: a hostile unique actor a quest references: dead for the credited, back for others after 2 h', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } });
  const a = await join('Avis');
  const QB = 'c:63:1';
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit' });
  peer.sendEvent('ActorDeath', { ref: R(64), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'cave_bandit' });
  await a.c.waitUntil(() => evs(a.c, 'ActorDeath').length >= 2, 'deaths relayed');
  await settle(300);
  const d = await deathDoc(server);
  assert.equal(d[QB]!.reset, true, 'phase-relevant: the resetting death');
  assert.equal(d['c:64:1']!.openWorld, true, 'the unlisted one beside it: open world');
  assert.ok(server.phases.wantedKeyOf(a.charId, CELL), 'the witness holds dead:quest_bandit');
  server.api.world.advanceTime(2.5);
  const b = await join('Brannoc');
  const vb = await viewOf(b);
  assert.equal(vb.deaths.includes(QB) || vb.disabled.includes(QB), false, 'past 2 h it stands again for everyone else');
  assert.equal(vb.deaths.includes('c:64:1'), true, 'the open-world one waits its 72 h');
  assert.equal((await viewOf(a)).disabled.includes(QB), true, 'but stays gone for the witness');
});

// OT3-783 (s713, s712): a storied shared death is `dead` only for the witnesses it credited. B stood
// in the cell, the tally refused B (killEffectCheck enforce: a bystander), yet sharedDeath wrote
// B's `dead` too: B kept the warchiefs dead for good with no count, and B's quest was stranded.
test('OT3-783 wired: a storied shared death is dead only for the credited witness, not the refused bystander', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } });
  const a = await join('Avis');
  const b = await join('Brannoc');
  server.world.tallyCredit = (p) => p.id === a.id; // enforce: A fought it, B is a bystander
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit', killerPlayerId: a.id, hitters: [a.id] });
  await b.c.waitUntil(() => evs(b.c, 'ActorDeath').length >= 1, 'B sees the shared death');
  await settle(300);
  assert.equal((await deathDoc(server))['c:63:1']!.reset, true, 'a storied (resetting) shared death');
  assert.ok(server.phases.wantedKeyOf(a.charId, CELL), 'the credited killer holds dead:quest_bandit');
  assert.equal(server.phases.wantedKeyOf(b.charId, CELL), undefined, 'the refused bystander holds no fact on it');
  server.api.world.advanceTime(2.5);
  const vb = await viewOf(b);
  assert.equal(vb.deaths.includes('c:63:1') || vb.disabled.includes('c:63:1'), false, 'past 2 h it stands again for the bystander');
});

// OT3-1063 (finding 500): the Dreugh Warlord of Koal Cave writes no stage by dying, but the shrine gives its
// cuirass only to a character whose own dead count holds him (story-kills.json: a row with `reward`). One
// pilgrim's kill left him down for everybody for 72 game hours, like any beast of the open world.
test('finding 500 wired: a kill a shrine rewards is a storied death: back after 2 h for everyone but the killer', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', undefined, { warlord: [{ reward: 'cuirass' }] as never });
  const a = await join('Avis');
  const b = await join('Brannoc');
  server.world.tallyCredit = (p) => p.id === a.id;
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'warlord', killerPlayerId: a.id, hitters: [a.id] });
  await b.c.waitUntil(() => evs(b.c, 'ActorDeath').length >= 1, 'B sees the shared death');
  await settle(300);
  assert.equal((await deathDoc(server))['c:63:1']!.reset, true, 'a storied (resetting) shared death');
  assert.ok(server.phases.wantedKeyOf(a.charId, CELL), 'the killer keeps him dead');
  assert.equal(server.phases.wantedKeyOf(b.charId, CELL), undefined, 'the stranger holds no fact on him');
  server.api.world.advanceTime(2.5);
  assert.equal((await viewOf(b)).deaths.includes('c:63:1'), false, 'past 2 h he stands again for the stranger');
});

// OT3-1063 (finding 497): the Maar Gan dremora is Respawn-flagged and peaceful, and each pilgrim must taunt
// him alive (TT_MaarGan 30). A blow on such an actor landed in the shared world: one pilgrim's kill took
// him from every other for 12 to 72 game hours. The table names him, so he forks like a story actor;
// he is Respawn-flagged, so in the killer's own world he comes back after the vanilla 72 h.
test('finding 497 wired: a respawning quest actor forks: alive for the next player, back for the killer after 72 h', async (t) => {
  const { server, peer, epoch, join, lastPeerState, forkHit } = await world(t, tmpDataDir(), 'simpeer-world',
    undefined, undefined, true, { respawnQuestActors: ['dremora_ttmg'] });
  const a = await join('Avis');
  const b = await join('Brannoc');
  await peer.waitUntil(() => evs(peer, 'StoryLicense').some((v) => (v['actors'] as string[] | undefined)?.includes('dremora_ttmg')), 'the peer is told a blow on him forks');
  await lastPeerState(() => { forkHit(a.id, 50, 'dremora_ttmg'); });
  const K = server.phases.keyOf(a.charId, CELL)!;
  assert.ok(K, 'A fights their own copy');
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'dremora_ttmg', killerPlayerId: a.id, hitters: [a.id], respawns: true });
  const row = (c: string) => server.playerStore.getCached(c)?.facts?.[CELL]?.[X]?.t;
  for (let i = 0; i < 20 && row(a.charId) !== 'dead'; i++) await settle(100);
  assert.equal(row(a.charId), 'dead');
  assert.equal(row(b.charId), undefined, 'the next pilgrim finds him standing');
  assert.equal((await deathDoc(server))[X], undefined, 'no shared death');
  server.api.world.advanceTime(73);
  await settle(2500);
  assert.equal(row(a.charId), 'dead', 'not on top of his killer');
  a.c.sendCellChange('40,40', 40 * 8192 + 4096, 40 * 8192 + 4096, 0);
  for (let i = 0; i < 40 && row(a.charId) !== undefined; i++) await settle(200);
  assert.equal(row(a.charId), undefined, 'he respawned in the killer\'s world');
  assert.equal(server.playerStore.getCached(a.charId)?.respawnDue, undefined);
});

// OT3-1063 (finding 496): the party friend beside an escort whose own journal has not got its quest. The copy
// dies: they see the body, but their engine is told not to run its OnDeath (it wrote the failure stage
// of a quest they never took), no kill counts for them, and once they have left the giver is alive.
test('finding 496 wired: an escort dies beside a friend who is not on its quest: muted, no tally, and the giver is back once they leave', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world',
    { [CELL]: { 'c:50:0': { id: 'fargoth', ops: ['aifollow'], stages: ['eq:20', 'eq:100'] } as { id: string } } });
  const a = await join('Avis');
  const b = await join('Brannoc');
  const acct = (id: number) => server.roster.get(id)!.accountKey;
  a.c.sendEvent('PartyInvite', { acct: acct(b.id) });
  await a.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyInvite');
  b.c.sendEvent('PartyAccept', { acct: acct(a.id) });
  await b.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyAccept');
  a.c.sendEvent('JournalEntry', { questId: 'eq', index: 20 });
  await settle(300);
  server.roster.get(b.id)!.lastInputAt = Date.now(); // at the keyboard (party credit's presence rule)
  const row = (c: string) => server.playerStore.getCached(c)?.facts?.[CELL]?.[X];
  assert.equal(server.world.onEscortOrder!(server.roster.get(a.id)!, CELL, CELL, X, undefined), 'forked');
  assert.equal(row(b.charId)?.t, 'forked', 'the friend walks along with the same copy');
  assert.equal(server.playerStore.getCached(b.charId)?.escortGuests?.[X]?.home, CELL);
  assert.equal(server.playerStore.getCached(a.charId)?.escortGuests, undefined, 'the quest holder is no guest');
  assert.equal(server.playerStore.getCached(b.charId)?.escortWaits, undefined, 'it does not wait for the guest');
  const K = server.phases.keyOf(a.charId, CELL)!;
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'fargoth' });
  await b.c.waitUntil(() => evs(b.c, 'ActorDeath').length >= 1, 'the friend sees it die');
  await settle(300);
  assert.equal(evs(a.c, 'ActorDeath')[0]!['mute'], undefined);
  assert.equal(evs(b.c, 'ActorDeath')[0]!['mute'], true, "the friend's engine does not run the OnDeath");
  assert.equal(evs(a.c, 'WorldKillCount').some((v) => v['refId'] === 'fargoth'), true);
  assert.equal(evs(b.c, 'WorldKillCount').some((v) => v['refId'] === 'fargoth'), false, 'nor does the kill count for them');
  assert.equal(row(b.charId)?.t, 'dead', 'the body stays while they stand by it');
  b.c.sendCellChange('40,40', 40 * 8192 + 4096, 40 * 8192 + 4096, 0);
  for (let i = 0; i < 40 && row(b.charId) !== undefined; i++) await settle(200);
  assert.equal(row(b.charId), undefined, 'the giver is alive at home for them');
  assert.equal(row(a.charId)?.t, 'dead', 'and dead for the one who lost the escort');
  assert.equal(server.playerStore.getCached(b.charId)?.escortGuests, undefined);
});

// OT3-1063 (finding 646): with [sharing] scriptClasses off (live) the sim peer runs the same OnDeath script on the
// copy it holds, so its answer for the body can hold the item already: the killer's own report adds it once, not twice.
for (const early of [true, false]) test(`finding 646 wired: the holder's body already has the death script's item: the killer finds it once (report ${early ? 'before' : 'after'} the answer)`, async (t) => {
  const { server, peer, epoch, join, license, lastPeerState, forkHit } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:50:0': { id: 'fargoth' } } });
  const b = await join('Brannoc');
  await license(b);
  await lastPeerState(() => forkHit(b.id));
  const K = server.phases.keyOf(b.charId, CELL)!;
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'Fargoth', killerPlayerId: b.id });
  await peer.waitEvent('ContainerSeedAsk', (v) => (v as Body)['vphase'] === K, 3_000);
  const gift = () => b.c.sendEvent('ScriptEffect', { kind: 'additem', ref: R(50), cellKey: CELL, script: 'girasscript', args: { item: 'Gold_001', count: 2000 } });
  if (early) { gift(); await settle(200); }
  peer.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, vphase: K, contents: [{ id: 'gold_001', n: 2015 }] }); // 15 of his own
  await settle(300);
  if (!early) { gift(); await settle(200); }
  b.c.inbox.events.length = 0;
  b.c.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, contents: [] });
  await b.c.waitUntil(() => evs(b.c, 'ContainerState').length > 0, 'the body opens');
  assert.deepEqual((evs(b.c, 'ContainerState').pop()!['items'] as { id: string; n: number }[]).map((i) => [i.id, i.n]), [['gold_001', 2015]]);
});

// OT3-1063 (finding 645): THE BODY OF AN ESCORT. The copy that walks with a player is no fight's fork, and only a
// fork's body was asked for at the death: the walker's `dead` fact took the copy away and every open of the body on
// their screen was refused. Rabinna (MV_SlaveMule) dies in Vorar Helas' house, away from her home cell, and her own
// death script puts the 20 moon sugar on the body (finding 482).
for (const [how, away] of [['the player', false], ['an NPC', false], ['an NPC', true]] as const) {
  test(`finding 645 wired: whoever walked with an NPC loots its body when ${how} kills it ${away ? 'in another cell' : 'at home'}; a stranger cannot`, async (t) => {
    const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world',
      { [CELL]: { 'c:50:0': { id: 'fargoth', ops: ['aifollow'], stages: ['eq:20', 'eq:100'] } as { id: string } } });
    const a = await join('Avis');
    const c = await join('Cyrus'); // a stranger beside them
    a.c.sendEvent('JournalEntry', { questId: 'eq', index: 20 });
    await settle(300);
    assert.equal(server.world.onEscortOrder!(server.roster.get(a.id)!, CELL, CELL, X, undefined), 'forked');
    await settle(300);
    let at = CELL, ep = epoch;
    if (away) {
      at = 'Some House';
      const K0 = server.phases.keyOf(a.charId, CELL)!;
      peer.sendCellChange(at, 10, 20, 30);
      ep = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === at)).value as { epoch: number }).epoch;
      for (const p of [a, c]) p.c.sendCellChange(at, 10, 20, 30);
      await settle(500);
      peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch, ref: R(50), vphase: K0, toCellKey: at, x: 10, y: 20, z: 30 });
      await settle(500);
      assert.deepEqual((({ t: k, cell }: { t: string; cell?: string }) => [k, cell])(server.playerStore.getCached(a.charId)!.facts![CELL]![X] as { t: string; cell?: string }), ['moved', at], 'it walked along');
    }
    const K = server.phases.keyOf(a.charId, at)!;
    peer.inbox.events.length = 0;
    peer.sendEvent('ActorDeath', { ref: R(50), cellKey: at, epoch: ep, vphase: K, deathNo: 1, killedRecordId: 'fargoth', ...(how === 'the player' ? { killerPlayerId: a.id } : {}) });
    await settle(600);
    assert.equal(server.playerStore.getCached(a.charId)?.facts?.[CELL]?.[X]?.t, 'dead');
    assert.ok(evs(peer, 'ContainerSeedAsk').some((v) => v['vphase'] === K && v['cellKey'] === at), 'the holder is asked for the body');
    peer.sendEvent('ContainerOpen', { ref: R(50), cellKey: at, vphase: K, contents: [{ id: 'iron dagger', n: 1 }] });
    await settle(300);
    for (const p of [a, c]) p.c.sendEvent('ScriptEffect', { kind: 'additem', ref: R(50), cellKey: at, script: 'rabinna_death', args: { item: 'Ingred_Moon_Sugar_01', count: 20 } });
    a.c.sendEvent('ContainerOpRequest', { ref: R(50), cellKey: at, opId: 6, op: 'put', itemId: 'ingred_moon_sugar_01', n: 20, script: true }); // the engine's own report of it
    await settle(300);
    const open = async (p: typeof a) => {
      p.c.inbox.events.length = 0;
      p.c.sendEvent('ContainerOpen', { ref: R(50), cellKey: at, contents: [] });
      await settle(400);
      return ((evs(p.c, 'ContainerState').pop()?.['items'] ?? []) as { id: string; n: number }[]).map((i) => `${i.n} ${i.id.toLowerCase()}`).sort();
    };
    assert.deepEqual(await open(a), ['1 iron dagger', '20 ingred_moon_sugar_01'], 'the body opens for the one it walked with');
    a.c.sendEvent('ContainerOpRequest', { ref: R(50), cellKey: at, opId: 7, op: 'take', itemId: 'ingred_moon_sugar_01', n: 20 });
    await a.c.waitUntil(() => evs(a.c, 'ContainerOpResult').some((v) => v['opId'] === 7), 'answered');
    assert.equal(evs(a.c, 'ContainerOpResult').find((v) => v['opId'] === 7)!['ok'], true, 'and they take the sugar');
    assert.deepEqual((await open(c)).filter((i) => /dagger|sugar/.test(i)), [], 'the body is nothing to the stranger');
  });
}

// OT3-1063 (finding 642, OT3-1986): quests ask `Dead <X> = 1` of a target that stands once in the world (111 names on
// retail: every Morag Tong writ, Fjol, the Camonna Tong five). A killed theirs, then helps party friend B with
// the same quest: A stands in B's world, where X is alive, and B's kill counted for A again (tally 2, no line fits).
for (const how of ['shared', 'copy'] as const) {
  test(`finding 642 wired: a target already dead in my own world does not count twice when I help a friend kill theirs (${how} death)`, async (t) => {
    const { server, peer, epoch, join, lastPeerState, forkHit } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } });
    const b = await join('Brannoc');
    const a = await join('Avis');
    // A's own kill, earlier.
    server.phaseFacts.set(a.charId, CELL, 'c:63:1', { t: 'dead' });
    server.playerStore.update(a.charId, (d) => { d.kills = { quest_bandit: 1 }; });
    const acct = (id: number) => server.roster.get(id)!.accountKey;
    b.c.sendEvent('PartyInvite', { acct: acct(a.id) });
    await b.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyInvite');
    a.c.sendEvent('PartyAccept', { acct: acct(b.id) });
    await a.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyAccept');
    await settle(2500); // the party's shared view: B, the leader, is the anchor
    for (const p of [a, b]) server.roster.get(p.id)!.lastInputAt = Date.now();
    assert.equal(server.world.refPresentFor(server.roster.get(a.id)!, CELL, 'c:63:1'), true, "in B's world the bandit stands, for A too");
    let vphase: string | undefined;
    if (how === 'copy') {
      await lastPeerState(() => { forkHit(b.id, 63, 'quest_bandit'); });
      vphase = server.phases.keyOf(b.charId, CELL);
      assert.ok(vphase, 'B fights their own copy');
    }
    peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit', killerPlayerId: b.id, hitters: [b.id], ...(vphase ? { vphase } : {}) });
    await b.c.waitUntil(() => evs(b.c, 'WorldKillCount').some((v) => v['refId'] === 'quest_bandit'), 'B is credited');
    await settle(300);
    assert.equal(server.playerStore.getCached(b.charId)?.kills?.quest_bandit, 1);
    assert.equal(server.playerStore.getCached(a.charId)?.kills?.quest_bandit, 1, "A's own tally stays 1");
    assert.equal(evs(a.c, 'WorldKillCount').filter((v) => v['refId'] === 'quest_bandit').at(-1)?.['count'], 1, "and A's engine is told so (its own counter moved with the death it saw)");
  });
}

// OT3-3557 (finding 2596): the other way to a count of 2. A friend credited with a stage that rests on a kill gets the count with it (1800,
// quests.ts creditFell; fell1800.test.ts), not the death: the creature still stands in their own world.
for (const how of ['shared', 'copy'] as const) {
  test(`finding 2596 wired: a creature that dies once, on my count already with a friend's step, does not count twice when I kill it myself (${how} death)`, async (t) => {
    const { server, peer, epoch, join, lastPeerState, forkHit } = await world(t, tmpDataDir(), 'simpeer-world',
      { [CELL]: { 'c:63:0': { id: 'quest_stalker' }, 'c:64:0': { id: 'quest_rat' } } }, undefined, false, { killedOnce: ['Quest_Stalker'] });
    const a = await join('Avis');
    server.playerStore.update(a.charId, (d) => { d.kills = { quest_stalker: 1, quest_rat: 1 }; }); // what creditFell leaves: no fact
    assert.equal(server.world.refPresentFor(server.roster.get(a.id)!, CELL, 'c:63:1'), true, 'it stands in their world');
    const kill = async (index: number, id: string) => {
      let vphase: string | undefined;
      if (how === 'copy') {
        await lastPeerState(() => { forkHit(a.id, index, id); });
        vphase = server.phases.keyOf(a.charId, CELL);
        assert.ok(vphase, 'A fights their own copy');
      }
      const told = () => evs(a.c, 'WorldKillCount').filter((v) => v['refId'] === id);
      const before = told().length;
      peer.sendEvent('ActorDeath', { ref: R(index), cellKey: CELL, epoch, deathNo: 1, killedRecordId: id, killerPlayerId: a.id, hitters: [a.id], ...(vphase ? { vphase } : {}) });
      await a.c.waitUntil(() => told().length > before, `A is told the count of ${id}`);
      await settle(300);
      return told().at(-1)?.['count'];
    };
    assert.equal(await kill(63, 'quest_stalker'), 1, "their engine, whose own counter moved with the death it saw, is told that it is one");
    assert.equal(server.playerStore.getCached(a.charId)?.kills?.quest_stalker, 1, 'the line that asks for exactly one still fits');
    if (how === 'shared') { // whoever may die more than once is counted as before
      assert.equal(await kill(64, 'quest_rat'), 2);
      assert.equal(server.playerStore.getCached(a.charId)?.kills?.quest_rat, 2);
    }
  });
}

test('finding 2596 wired: the first death of a creature that dies once is counted', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_stalker' } } }, undefined, false, { killedOnce: ['quest_stalker'] });
  const a = await join('Avis');
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_stalker', killerPlayerId: a.id, hitters: [a.id] });
  await a.c.waitUntil(() => evs(a.c, 'WorldKillCount').some((v) => v['refId'] === 'quest_stalker' && v['count'] === 1), 'A is credited');
  assert.equal(server.playerStore.getCached(a.charId)?.kills?.quest_stalker, 1);
});

// Finding 1645: the two halves of 642 and 163. The test for "this very death" kept one name per ref, the last who took it:
// of two who take the same copies' deaths the other counted the first and none after it ("kill four of each").
for (const how of ['a friend in the party', 'nobody human killed them'] as const) {
  test(`finding 1645 wired: three of one kind fall, and both who own the deaths count three (${how})`, async (t) => {
    const refs = [63, 64, 65], party = how === 'a friend in the party';
    const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: Object.fromEntries(refs.map((i) => [`c:${i}:0`, { id: 'quest_bandit' }])) });
    const a = await join('Avis'), b = await join('Brannoc');
    if (party) {
      const acct = (id: number) => server.roster.get(id)!.accountKey;
      a.c.sendEvent('PartyInvite', { acct: acct(b.id) });
      await a.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyInvite');
      b.c.sendEvent('PartyAccept', { acct: acct(a.id) });
      await b.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyAccept');
    }
    for (const c of [a, b]) for (const i of refs) assert.equal(server.phaseFacts.set(c.charId, CELL, `c:${i}:1`, { t: 'enabled' }), true);
    await settle(2500); // the party's shared view
    for (const c of [a, b]) server.roster.get(c.id)!.lastInputAt = Date.now();
    for (const i of refs) {
      const key = server.phases.keyOf(a.charId, CELL)!; // each death gives them another
      assert.ok(key && key === server.phases.keyOf(b.charId, CELL), 'they share the copies');
      server.world.phaseStream.peerState(CELL, Object.fromEntries(refs.filter((x) => x >= i).map((x) => [`c:${x}:1`, [key]])));
      peer.sendEvent('ActorDeath', { ref: R(i), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit', ...(party ? { killerPlayerId: a.id, hitters: [a.id] } : {}) });
      await settle(400);
    }
    await settle(300);
    for (const [name, c] of [['the first', a], ['the second', b]] as const) {
      assert.deepEqual(refs.map((i) => server.playerStore.getCached(c.charId)?.facts?.[CELL]?.[`c:${i}:1`]?.t), ['dead', 'dead', 'dead'], `${name} holds the three deaths`);
      assert.equal(server.playerStore.getCached(c.charId)?.kills?.quest_bandit, 3, `${name} counts them`);
      assert.equal(evs(c.c, 'WorldKillCount').filter((v) => v['refId'] === 'quest_bandit').at(-1)?.['count'], 3, `${name}'s game is told so`);
    }
  });
}

// OT3-812: with no per-character credit rule every witness is credited, but the storied fact is the
// kill's owners': a death no human fought (a guard, a fall) is every witness's; a player's kill is theirs.
test('OT3-783 wired: with no per-character credit rule every witness of an unfought storied death holds it', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } });
  const a = await join('Avis');
  const b = await join('Brannoc');
  server.world.tallyCredit = undefined;
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit' });
  await b.c.waitUntil(() => evs(b.c, 'ActorDeath').length >= 1, 'B sees the shared death');
  await settle(300);
  assert.ok(server.phases.wantedKeyOf(a.charId, CELL), 'A holds it');
  assert.ok(server.phases.wantedKeyOf(b.charId, CELL), 'and so does B: nobody human fought it');
});

// OT3-812 (s716 on c3e811ae): under killEffectCheck "observe" (the default) the tally counts a
// bystander, so `credited` held B, and sharedDeath wrote B the `dead` fact and owed B Barilzar's band
// for A's kill: B never met a standing Barilzar. The storied fact and its loot are the owners' only.
test('OT3-812 wired: in observe mode a storied death is dead and owed quest loot for the killer only, not the counted witness', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } }, undefined, false,
    { questItems: ['mazed_band'], questCarriers: { quest_bandit: ['mazed_band'] } });
  const a = await join('Avis');
  const b = await join('Brannoc');
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit', killerPlayerId: a.id, hitters: [a.id] });
  await b.c.waitUntil(() => evs(b.c, 'ActorDeath').length >= 1, 'B sees the shared death');
  await a.c.waitUntil(() => evs(a.c, 'WorldKillCount').some((v) => v['refId'] === 'quest_bandit'), 'the killer\'s tally counts it');
  await settle(300);
  assert.equal(evs(b.c, 'WorldKillCount').some((v) => v['refId'] === 'quest_bandit'), false, 'OT3-1452: observe no longer counts the bystander');
  assert.equal((await deathDoc(server))['c:63:1']!.reset, true, 'a storied (resetting) shared death');
  assert.ok(server.phases.wantedKeyOf(a.charId, CELL), 'the killer holds dead:quest_bandit');
  assert.equal(server.phases.wantedKeyOf(b.charId, CELL), undefined, 'the observed bystander holds no fact on it');
  const owed = (c: string) => (server.playerStore.getCached(c) as { questLootOwed?: { ref: string }[] } | undefined)?.questLootOwed?.length ?? 0;
  assert.equal(owed(a.charId), 1, 'the killer is owed the band');
  assert.equal(owed(b.charId), 0, 'the bystander is owed nothing');
});

// OT3-785 (s712 try 2): questloot.ts says a shared corpse is looted from each character's own view
// while it lies there, and their view shows it (the base's death stays in `deaths`), but the
// credited killer's own `dead` fact made the ref absent from their phase: the open and the take were
// refused absent_in_phase. The killer may loot the shared corpse while the base's death row stands.
test('OT3-785 wired: the credited killer opens and loots the shared corpse of a storied death', async (t) => {
  const { server, peer, epoch, join, lastPeerState } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } });
  const a = await join('Avis');
  const b = await join('Brannoc'); // in the base phase beside A: the peer runs both phases, so the ref is tagged
  server.world.tallyCredit = (p) => p.id === a.id;
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit', killerPlayerId: a.id, hitters: [a.id] });
  await a.c.waitUntil(() => evs(a.c, 'ActorDeath').length >= 1, 'A sees the death');
  await settle(500);
  assert.ok(server.phases.wantedKeyOf(a.charId, CELL), 'A holds dead:quest_bandit');
  assert.equal(server.phases.wantedKeyOf(b.charId, CELL), undefined, 'B, in the base, holds no fact');
  const st = await lastPeerState(() => peer.sendEvent('ResyncRequest', { cellKey: CELL })); // the peer is sent both phases
  assert.deepEqual((st['phaseRefs'] as Record<string, string[]> | undefined)?.['c:63:1'], [BASE_PHASE], 'the corpse is tagged with the base only');
  assert.equal(server.world.refPresentFor(server.roster.get(a.id)!, CELL, 'c:63:1'), false, 'so it is absent from A\'s phase (the case this test is about)');
  const ITEM = 'iron dagger';
  a.c.sendEvent('ContainerOpen', { ref: R(63), cellKey: CELL, contents: [{ id: ITEM, n: 1 }] });
  const ask = await peer.waitEvent('ContainerSeedAsk', undefined, 3_000).catch(() => null);
  if (ask) peer.sendEvent('ContainerOpen', { ref: R(63), cellKey: CELL, contents: [{ id: ITEM, n: 1 }] });
  await a.c.waitUntil(() => evs(a.c, 'ContainerState').some((v) => (v['items'] as { id: string }[] | undefined)?.some((i) => i.id === ITEM)),
    'A is sent the corpse\'s contents (not refused absent_in_phase)');
  a.c.sendEvent('ContainerOpRequest', { ref: R(63), cellKey: CELL, opId: 7, op: 'take', itemId: ITEM, n: 1 });
  await a.c.waitUntil(() => evs(a.c, 'ContainerOpResult').some((v) => v['opId'] === 7), 'the take is answered');
  const r = evs(a.c, 'ContainerOpResult').find((v) => v['opId'] === 7)!;
  assert.equal(r['reason'], undefined, `the killer's take of the shared corpse was refused: ${String(r['reason'])}`);
  assert.equal(r['ok'], true);
});

// OT3-1063 (finding 069, live on release 7): three party members killed Thavere Vedrano in a
// private fight and every open and take of her body was refused absent_in_phase (19 times): the
// copy and its inventory were gone and their `dead` fact put the ref out of their phase. Now the
// holder is asked for the copy's body at its death, and each killer loots their own copy of it.
test('OT3-1063 finding 069 wired: each killer of a private fight loots their own copy of the body; a bystander never sees it', async (t) => {
  const { server, peer, epoch, join, license, lastPeerState, forkHit } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  const c = await join('Cyrus'); // a bystander in the base
  await license(a); await license(b);
  const acct = (id: number) => server.roster.get(id)!.accountKey;
  b.c.sendEvent('PartyInvite', { acct: acct(a.id) });
  await b.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyInvite');
  a.c.sendEvent('PartyAccept', { acct: acct(b.id) });
  assert.equal(((await a.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyAccept')).value as { ok: boolean }).ok, true);
  await lastPeerState(() => forkHit(b.id));
  const K = server.phases.keyOf(b.charId, CELL)!;
  assert.ok(K, 'B fights their own copy');
  assert.equal(server.phases.keyOf(a.charId, CELL), K, 'A, in B\'s party beside them, shares the fork');
  peer.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'Fargoth', killerPlayerId: b.id });
  const ask = (await peer.waitEvent('ContainerSeedAsk', (v) => (v as Body)['vphase'] === K, 3_000)).value as Body;
  assert.equal(ask['cellKey'], CELL, 'the holder is asked for the copy\'s body at its death');
  // The ask is sent before the cell state that takes the copy away (the `dead` fact's).
  const order = peer.inbox.events.map((e) => e.name);
  const askAt = order.indexOf('ContainerSeedAsk');
  const stateAt = order.indexOf('WorldCellState');
  assert.ok(stateAt === -1 || askAt < stateAt, `asked before the copy goes (${order.join(',')})`);
  const DAGGER = 'iron dagger';
  peer.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, vphase: K, contents: [{ id: DAGGER, n: 1 }, { id: 'gold_001', n: 12 }] });
  await settle(300);
  assert.equal(server.world.refPresentFor(server.roster.get(b.id)!, CELL, X), false, 'the body is out of the killers\' phase (the refused case)');

  const open = async (who: typeof a): Promise<{ id: string; n: number }[] | undefined> => {
    who.c.inbox.events.length = 0;
    who.c.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, contents: [] });
    await settle(400);
    const st = evs(who.c, 'ContainerState').pop();
    return st?.['items'] as { id: string; n: number }[] | undefined;
  };
  let opId = 100;
  const take = async (who: typeof a, itemId: string, n: number): Promise<Body> => {
    const id = ++opId;
    who.c.sendEvent('ContainerOpRequest', { ref: R(50), cellKey: CELL, opId: id, op: 'take', itemId, n });
    await who.c.waitUntil(() => evs(who.c, 'ContainerOpResult').some((v) => v['opId'] === id), 'answered');
    return evs(who.c, 'ContainerOpResult').find((v) => v['opId'] === id)!;
  };
  const sa = await open(a);
  assert.ok(sa?.some((i) => i.id === DAGGER), `A is sent the body's contents, not refused absent_in_phase (${JSON.stringify(sa)})`);
  assert.equal((await take(a, DAGGER, 1))['ok'], true, 'A takes the dagger');
  assert.equal((await take(a, DAGGER, 1))['reason'], 'gone', 'once');
  const sb = await open(b);
  assert.ok(sb?.some((i) => i.id === DAGGER), 'B\'s own copy still has it');
  assert.equal((await take(b, DAGGER, 1))['ok'], true, 'B takes their own');
  assert.equal((await take(b, 'gold_001', 12))['ok'], true, 'and the gold');
  // The bystander's original (alive, in the base) is never the killers' body.
  const doc = await server.world['cells'].get(CELL);
  assert.equal(doc.forkCorpses?.[X]?.chars.includes(c.charId), false, 'the bystander is no member');
  const rc = await take(c, DAGGER, 1);
  assert.equal(rc['ok'], false, 'the bystander takes nothing from the killers\' body');
  assert.equal(doc.containers[X]?.items.some((i) => i.id === DAGGER) ?? false, false, 'the original\'s row is untouched');
});

test('OT3-1063 finding 069 wired: no answer for the body, or nothing left after the paid quest items: it leaves the killers\' screens', async (t) => {
  const was = WorldState.FORK_CORPSE_WAIT_MS;
  WorldState.FORK_CORPSE_WAIT_MS = 400;
  t.after(() => { WorldState.FORK_CORPSE_WAIT_MS = was; });
  const { server, peer, epoch, join, license, lastPeerState, forkHit } = await world(t);
  const b = await join('Brannoc');
  await license(b);
  await lastPeerState(() => forkHit(b.id));
  const K = server.phases.keyOf(b.charId, CELL)!;
  b.c.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'Fargoth', killerPlayerId: b.id });
  await peer.waitEvent('ContainerSeedAsk', (v) => (v as Body)['vphase'] === K, 3_000);
  await settle(200);
  assert.equal(evs(b.c, 'ObjectEnabled').length, 0, 'the body stays while its answer is on its way');
  await b.c.waitUntil(() => evs(b.c, 'ObjectEnabled').some((e) => e['enabled'] === false), 'unanswered: the body is taken off B\'s screen');
  assert.equal(server.world.forkCorpseAsked(CELL, X), false);
  // Finding 2364: he is dead for B for good. The answer comes after all: the body lies there when B comes back, and it is B's.
  peer.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, vphase: K, contents: [{ id: 'iron dagger', n: 1 }] });
  await settle(300);
  b.c.sendCellChange('elsewhere', 0, 0, 0);
  await settle(200);
  b.c.inbox.events.length = 0;
  b.c.sendCellChange(CELL, 4096, 4096, 0);
  const st = (await b.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL)).value as { deaths?: string[]; disabled?: string[] };
  assert.deepEqual([[...(st.deaths ?? [])].includes(X), [...(st.disabled ?? [])].includes(X)], [true, false], 'he lies there');
  b.c.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, contents: [] });
  await b.c.waitUntil(() => evs(b.c, 'ContainerState').length > 0, 'the body opens');
  assert.deepEqual((evs(b.c, 'ContainerState').pop()!['items'] as { id: string }[]).map((i) => i.id), ['iron dagger']);
});

// OT3-1063 (finding 482): AN ITEM ITS OWN DEATH SCRIPT PUTS ON THE BODY. girasscript (OnDeath: AddItem
// Gold_001 2000, the debt HR_BillCollect asks for), enohlaaluscript (the Sanguine items handed in) and
// staceyscript (Skeleton_key) run on each killer's engine, after the server wrote the `dead` fact. The gift was
// refused as a conflict with that fact, the client's own put was answered as its echo, and the killers'
// copy of the body never held the item.
for (const early of [true, false]) test(`finding 482 wired: what the OnDeath script adds is on each killer's own body (script ${early ? 'before' : 'after'} the holder's answer)`, async (t) => {
  const { server, peer, epoch, join, license, lastPeerState, forkHit } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:50:0': { id: 'fargoth' } } });
  const b = await join('Brannoc');
  const c = await join('Cyrus'); // a bystander
  await license(b);
  await lastPeerState(() => forkHit(b.id));
  const K = server.phases.keyOf(b.charId, CELL)!;
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'Fargoth', killerPlayerId: b.id });
  await peer.waitEvent('ContainerSeedAsk', (v) => (v as Body)['vphase'] === K, 3_000);
  const gift = (who: typeof b, item: string, count: number) => who.c.sendEvent('ScriptEffect', { kind: 'additem', ref: R(50), cellKey: CELL,
    script: 'girasscript', args: { item, count } });
  if (early) { gift(b, 'Gold_001', 2000); await settle(200); }
  peer.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, vphase: K, contents: [{ id: 'iron dagger', n: 1 }] });
  await settle(300);
  if (!early) { gift(b, 'Gold_001', 2000); await settle(200); }
  gift(b, 'Gold_001', 2000); // OnDeath runs once: a second claim of the same item adds nothing
  gift(c, 'Gold_001', 2000); // no killer: nothing for the bystander
  await settle(200);
  b.c.inbox.events.length = 0;
  b.c.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, contents: [] });
  await b.c.waitUntil(() => evs(b.c, 'ContainerState').length > 0, 'the body opens');
  const items = evs(b.c, 'ContainerState').pop()!['items'] as { id: string; n: number }[];
  assert.deepEqual(items.map((i) => [i.id.toLowerCase(), i.n]).sort(), [['gold_001', 2000], ['iron dagger', 1]]);
  b.c.sendEvent('ContainerOpRequest', { ref: R(50), cellKey: CELL, opId: 1, op: 'take', itemId: 'gold_001', n: 2000 });
  await b.c.waitUntil(() => evs(b.c, 'ContainerOpResult').some((v) => v['opId'] === 1), 'answered');
  assert.equal(evs(b.c, 'ContainerOpResult').find((v) => v['opId'] === 1)!['ok'], true, 'the killer takes the debt');
  const doc = await server.world['cells'].get(CELL);
  assert.equal(Object.keys(doc.forkCorpses?.[X]?.views ?? {}).includes(c.charId), false, 'the bystander has no copy');
});

// OT3-1501 (finding 071): the in-session gap OT3-1481 left. Hiding the unanswered body is what a
// script Enabling that ref waits for (hunter3Script: 'GetDisabled == 1 ... Enable'): the killed
// hunter stood up again on the killer's screen ~8 s after the kill. A script's enable target
// stays the corpse it is; any other ref is still hidden (the test above).
test('OT3-1501 wired: an unanswered fork body some script Enables is not hidden (the script would stand it up)', async (t) => {
  const was = WorldState.FORK_CORPSE_WAIT_MS;
  WorldState.FORK_CORPSE_WAIT_MS = 400;
  t.after(() => { WorldState.FORK_CORPSE_WAIT_MS = was; });
  const { server, peer, epoch, join, license, lastPeerState, forkHit } = await world(t);
  server.world.scriptEnableTarget = (ck, rk) => ck === CELL && rk === X;
  const b = await join('Brannoc');
  await license(b);
  await lastPeerState(() => forkHit(b.id));
  const K = server.phases.keyOf(b.charId, CELL)!;
  b.c.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'Fargoth', killerPlayerId: b.id });
  await peer.waitEvent('ContainerSeedAsk', (v) => (v as Body)['vphase'] === K, 3_000);
  await b.c.waitUntil(() => server.world.forkCorpseAsked(CELL, X) === false, 'the ask timed out');
  await settle(300);
  assert.equal(evs(b.c, 'ObjectEnabled').some((e) => e['enabled'] === false), false, 'the body stays a corpse on B\'s screen');
});

// OT3-1445 (s963 on 2cdbf4ea): finding 069 hid every empty fork body 40 ms after the death, so
// dagoth_ur_1 (unique, nothing to drop) was disabled on A's engine before DagothUrCreature1's
// OnDeath swung the akula doors. An empty body is hidden only for a quest carrier (OT3-758);
// any other stays, an empty row its killer may open.
test('OT3-1445 wired: an empty fork body stays for its OnDeath unless a quest carrier was paid from it', async (t) => {
  const { server, peer, epoch, join, license, lastPeerState, forkHit } = await world(t, tmpDataDir(), 'simpeer-world', undefined, undefined, false,
    { questItems: ['bk_dbcontract'], questCarriers: { quest_bandit: ['bk_dbcontract'] } });
  const b = await join('Brannoc');
  await license(b);
  await lastPeerState(() => forkHit(b.id));
  const K = server.phases.keyOf(b.charId, CELL)!;
  b.c.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'Fargoth', killerPlayerId: b.id });
  await peer.waitEvent('ContainerSeedAsk', (v) => (v as Body)['vphase'] === K, 3_000);
  peer.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, vphase: K, contents: [] });
  await settle(400);
  assert.equal(evs(b.c, 'ObjectEnabled').some((e) => e['enabled'] === false), false, 'the empty body stays on the killer\'s screen (its OnDeath plays)');
  assert.equal(server.world.forkCorpseAsked(CELL, X), false, 'the answer was taken');
  b.c.inbox.events.length = 0;
  b.c.sendEvent('ContainerOpRequest', { ref: R(50), cellKey: CELL, opId: 1, op: 'take', itemId: 'iron dagger', n: 1 });
  await b.c.waitUntil(() => evs(b.c, 'ContainerOpResult').some((v) => v['opId'] === 1), 'answered');
  const r = evs(b.c, 'ContainerOpResult').find((v) => v['opId'] === 1)!;
  assert.notEqual(r['reason'], 'absent_in_phase', 'the killer\'s own empty body, not a refusal');
});

test('OT3-1445 wired: a quest carrier\'s empty fork body still leaves the killer\'s screen (OT3-758)', async (t) => {
  const { server, peer, epoch, join, license, lastPeerState, forkHit } = await world(t, tmpDataDir(), 'simpeer-world', undefined, undefined, false,
    { questItems: ['bk_dbcontract'], questCarriers: { fargoth: ['bk_dbcontract'] } });
  const b = await join('Brannoc');
  await license(b);
  await lastPeerState(() => forkHit(b.id));
  const K = server.phases.keyOf(b.charId, CELL)!;
  b.c.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'Fargoth', killerPlayerId: b.id });
  await peer.waitEvent('ContainerSeedAsk', (v) => (v as Body)['vphase'] === K, 3_000);
  peer.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, vphase: K, contents: [{ id: 'bk_dbcontract', n: 1 }] });
  await b.c.waitUntil(() => evs(b.c, 'ObjectEnabled').some((e) => e['enabled'] === false), 'the paid carrier\'s body is taken off B\'s screen');
});

// OT3-1103 (finding 010; DECISIONS-V2 2026-12-02, delegated): a named actor's corpse kept nothing
// for its killers. forkCorpseAnswered emptied the fork corpse of any `uniqueActors` record under
// [economy] noDrop, so Almalexia's Hopesfire and Vivec's Muatra never reached the character whose
// story kill it was. A licensed fork kill is per character (once each), so the killers loot their
// own copy, once; a bystander gets nothing; the quest items already paid are not in it; a relog
// and a restart serve the same row, so nothing is taken twice.
const HOPESFIRE = 'hopesfire';
const QNOTE = 'bk_almalexia_note';
const namedWorld = (t: test.TestContext, dataDir = tmpDataDir(), peerName = 'simpeer-world') => world(t, dataDir, peerName, undefined, undefined, false,
  { storyActors: { fargoth: ['fq'] }, uniqueActors: ['fargoth'], questItems: [QNOTE], questCarriers: { fargoth: [QNOTE] } }, undefined,
  { economy: { noDrop: true } });
const takeFrom = async (who: { c: TestClient }, opId: number, itemId: string, n = 1): Promise<Body> => {
  who.c.sendEvent('ContainerOpRequest', { ref: R(50), cellKey: CELL, opId, op: 'take', itemId, n });
  await who.c.waitUntil(() => evs(who.c, 'ContainerOpResult').some((v) => v['opId'] === opId), 'answered');
  return evs(who.c, 'ContainerOpResult').find((v) => v['opId'] === opId)!;
};
const openBody = async (who: { c: TestClient }): Promise<{ id: string; n: number }[] | undefined> => {
  who.c.inbox.events.length = 0;
  who.c.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, contents: [] });
  await settle(400);
  return evs(who.c, 'ContainerState').pop()?.['items'] as { id: string; n: number }[] | undefined;
};

test('OT3-1103 wired: two killers of a named actor (noDrop on) each loot its unique once; a bystander gets nothing; no quest item twice', async (t) => {
  const { server, peer, epoch, join, license, lastPeerState, forkHit } = await namedWorld(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  const c = await join('Cyrus'); // the bystander, in the base beside them
  await license(a); await license(b);
  const acct = (id: number) => server.roster.get(id)!.accountKey;
  b.c.sendEvent('PartyInvite', { acct: acct(a.id) });
  await b.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyInvite');
  a.c.sendEvent('PartyAccept', { acct: acct(b.id) });
  await a.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyAccept');
  await lastPeerState(() => forkHit(b.id));
  const K = server.phases.keyOf(b.charId, CELL)!;
  assert.equal(server.phases.keyOf(a.charId, CELL), K, 'both killers share the fork');
  peer.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'Fargoth', killerPlayerId: b.id });
  await peer.waitEvent('ContainerSeedAsk', (v) => (v as Body)['vphase'] === K, 3_000);
  peer.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, vphase: K, contents: [{ id: HOPESFIRE, n: 1 }, { id: QNOTE, n: 1 }] });
  await settle(300);
  assert.equal(evs(peer, 'ActorStripLoot').length, 0, 'the story kill is not stripped');
  const sa = await openBody(a);
  assert.deepEqual(sa?.map((i) => i.id), [HOPESFIRE], `A's copy holds the unique and not the paid quest item (${JSON.stringify(sa)})`);
  assert.equal((await takeFrom(a, 1, HOPESFIRE))['ok'], true, 'A takes Hopesfire');
  assert.equal((await takeFrom(a, 2, HOPESFIRE))['ok'], false, 'once');
  assert.equal((await takeFrom(a, 3, QNOTE))['ok'], false, 'the paid quest item is not on the body to take again');
  assert.equal((await takeFrom(b, 4, HOPESFIRE))['ok'], true, 'B takes their own Hopesfire');
  assert.equal((await takeFrom(b, 5, HOPESFIRE))['ok'], false, 'once');
  assert.equal((await takeFrom(c, 6, HOPESFIRE))['ok'], false, 'the bystander gets nothing');
  const doc = await server.world['cells'].get(CELL);
  assert.equal(doc.forkCorpses?.[X]?.chars.includes(c.charId), false, 'the bystander is no member');
  assert.equal(doc.containers[X]?.items.some((i) => i.id === HOPESFIRE) ?? false, false, 'the shared row holds no copy');
});

test('OT3-1103 wired: a killer\'s Hopesfire is not given again across a relog or a restart', async (t) => {
  const dataDir = tmpDataDir();
  {
    const w = await namedWorld(t, dataDir);
    const b = await w.join('Brannoc');
    await w.license(b);
    await w.lastPeerState(() => w.forkHit(b.id));
    const K = w.server.phases.keyOf(b.charId, CELL)!;
    w.peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch: w.epoch, vphase: K, deathNo: 1, killedRecordId: 'Fargoth', killerPlayerId: b.id });
    await w.peer.waitEvent('ContainerSeedAsk', (v) => (v as Body)['vphase'] === K, 3_000);
    w.peer.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, vphase: K, contents: [{ id: HOPESFIRE, n: 1 }] });
    await settle(300);
    assert.equal((await takeFrom(b, 1, HOPESFIRE))['ok'], true, 'B takes Hopesfire');
    // A relog: the same body, already looted by B.
    b.c.close();
    await settle(300);
    const b2 = await w.join('Brannoc', true);
    const s2 = await openBody(b2);
    assert.equal(s2?.some((i) => i.id === HOPESFIRE) ?? false, false, `after a relog B's copy is empty (${JSON.stringify(s2)})`);
    assert.equal((await takeFrom(b2, 2, HOPESFIRE))['ok'], false, 'and refuses a second take');
    b2.c.close();
    w.peer.close();
    await w.close();
  }
  const w = await namedWorld(t, dataDir, 'simpeer-two');
  const b = await w.join('Brannoc', true);
  await settle(300);
  const doc = await w.server.world['cells'].get(CELL);
  assert.ok(doc.forkCorpses?.[X], 'the killers\' row survives the restart');
  assert.equal((await takeFrom(b, 3, HOPESFIRE))['ok'], false, 'after a restart B cannot take Hopesfire again');
  // A re-sent death of the same copy (a replaying holder) mints no second body.
  w.peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch: w.epoch, deathNo: 2, killedRecordId: 'Fargoth' });
  await settle(400);
  assert.equal((await takeFrom(b, 4, HOPESFIRE))['ok'], false, 'nor after a replayed death');
});

// OT3-799 (s712 on a8e57a07): Dandras dies by his greeting's SetHealth 0 on A's client: a captured
// script kill, A's `dead` fact and no shared death. questLoot.onDead never ran and his body (out of
// A's phase) refused A's take of the contract. The captured kill of a quest carrier now pays its
// item to the characters holding `dead`, at once, as for a private kill (OT3-758).
test('OT3-799 wired: a captured script kill of a quest carrier pays its quest item to the killer', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } }, undefined, false,
    { questItems: ['bk_dbcontract'], questCarriers: { quest_bandit: ['bk_dbcontract'] } });
  const a = await join('Avis');
  const b = await join('Brannoc');
  a.c.sendEvent('ScriptEffect', { ref: R(63), cellKey: CELL, kind: 'kill', args: {}, script: 'dandrasgreet' });
  await a.c.waitUntil(() => server.phases.wantedKeyOf(a.charId, CELL) !== undefined, 'A\'s script kill is A\'s dead fact');
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit' });
  await a.c.waitUntil(() => evs(a.c, 'AdminGive').some((v) => v['recordId'] === 'bk_dbcontract'), 'A is paid the contract');
  await settle(300);
  assert.equal(evs(a.c, 'AdminGive').filter((v) => v['recordId'] === 'bk_dbcontract').length, 1, 'once');
  assert.equal(evs(b.c, 'AdminGive').filter((v) => v['recordId'] === 'bk_dbcontract').length, 0, 'not the bystander');
  // A second report (the holder's re-sent death) pays nothing more.
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 2, killedRecordId: 'quest_bandit' });
  await settle(400);
  assert.equal(evs(a.c, 'AdminGive').filter((v) => v['recordId'] === 'bk_dbcontract').length, 1, 'a duplicate pays nothing');
});

// OT3-799 (s712 on 31b30b2e): in the live game the peer never reports this death. A's `dead` fact
// hides the peer's Dandras in A's phase (facts.ts), it does not kill him, so no ActorDeath comes.
// The script kill alone, captured as A's fact, pays the quest item.
test('OT3-799 wired: the captured script kill alone (no peer death report) pays the quest item to the killer', async (t) => {
  const { server, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } }, undefined, false,
    { questItems: ['bk_dbcontract'], questCarriers: { quest_bandit: ['bk_dbcontract'] } });
  const a = await join('Avis');
  const b = await join('Brannoc');
  a.c.sendEvent('ScriptEffect', { ref: R(63), cellKey: CELL, kind: 'kill', args: {}, script: 'dandrasgreet' });
  await a.c.waitUntil(() => evs(a.c, 'AdminGive').some((v) => v['recordId'] === 'bk_dbcontract'), 'A is paid the contract with no peer death');
  await settle(300);
  assert.ok(server.phases.wantedKeyOf(a.charId, CELL), 'the kill is A\'s dead fact');
  assert.equal(evs(a.c, 'AdminGive').filter((v) => v['recordId'] === 'bk_dbcontract').length, 1, 'once');
  // OT3-807: the body is NOT taken off A's screen at the kill: Dandras's deathbed greeting still runs
  // on him (ForceGreeting returns early on a disabled actor).
  assert.equal(evs(a.c, 'ObjectEnabled').filter((v) => v['enabled'] === false && v['cellKey'] === CELL).length, 0,
    'the payment at the kill hid the body before its scene');
  assert.equal(evs(b.c, 'AdminGive').filter((v) => v['recordId'] === 'bk_dbcontract').length, 0, 'not the bystander');
  // The same kill reported again (a second client tick) pays nothing more.
  a.c.sendEvent('ScriptEffect', { ref: R(63), cellKey: CELL, kind: 'kill', args: {}, script: 'dandrasgreet' });
  await settle(400);
  assert.equal(evs(a.c, 'AdminGive').filter((v) => v['recordId'] === 'bk_dbcontract').length, 1, 'a repeat pays nothing');
});

// OT3-803 (s718 on 31b30b2e): A's fight ran on Almalexia's quest-enabled copy (an `enabled` fact, not
// forked), the peer holds her only in A's phase, and her death came as an ordinary shared death: a
// world death row and no `dead` fact for A, so B, whose own quest later enabled her, found her dead.
// A copy no base holds dies as the `dead` fact of the characters whose world holds it.
test('OT3-803 wired: the death of a copy only A\'s phase holds is A\'s dead fact, not a shared death', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } });
  const a = await join('Avis');
  const b = await join('Brannoc');
  const QB = 'c:63:1';
  assert.equal(server.phaseFacts.set(a.charId, CELL, QB, { t: 'enabled' }), true);
  await settle(300);
  const ka = server.phases.keyOf(a.charId, CELL);
  assert.ok(ka, 'A has a phase of their own');
  server.world.phaseStream.peerState(CELL, { [QB]: [ka!] }); // the peer holds her in A's phase only
  assert.equal(server.world.refInBase(CELL, QB), false);
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit', killerPlayerId: a.id, hitters: [a.id] });
  await settle(500);
  const fa = (server.world as unknown as { viewerFacts?: (c: string, k: string) => Record<string, { t: string }> | undefined }).viewerFacts?.(a.charId, CELL);
  assert.equal(fa?.[QB]?.t, 'dead', 'A holds her death as a fact');
  assert.equal((await deathDoc(server))[QB], undefined, 'no shared death row');
  const fb = (server.world as unknown as { viewerFacts?: (c: string, k: string) => Record<string, { t: string }> | undefined }).viewerFacts?.(b.charId, CELL);
  assert.equal(fb?.[QB], undefined, 'B (not in A\'s phase) holds nothing');
});

// Finding 1063 (co_10 in a party, 24 December): B's second blow at the leader's spriggan landed as B was shown their own world again,
// where she was dead already: nobody's world held the copy when it died, and it was filed as the shared world's death.
test('finding 1063 wired: a copy that dies when nobody\'s world holds it any more leaves no death to the shared world, and stands for the next one', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } });
  const a = await join('Avis');
  const b = await join('Brannoc');
  const QB = 'c:63:1';
  const vf = (id: string) => (server.world as unknown as { viewerFacts?: (c: string, k: string) => Record<string, { t: string }> | undefined }).viewerFacts?.(id, CELL);
  assert.equal(server.phaseFacts.set(a.charId, CELL, QB, { t: 'enabled' }), true);
  await settle(300);
  const ka = server.phases.keyOf(a.charId, CELL)!;
  server.world.phaseStream.peerState(CELL, { [QB]: [ka] });
  assert.equal(server.phaseFacts.set(a.charId, CELL, QB, { t: 'dead' }), true); // between the blow and the peer's report
  server.world.phaseStream.peerState(CELL, { [QB]: [ka] });
  assert.equal(server.world.refInBase(CELL, QB), false);
  peer.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit', killerPlayerId: a.id, hitters: [a.id] });
  await settle(500);
  assert.equal((await deathDoc(server))[QB], undefined, 'no shared death row: the shared world never had her');
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorRevive').length, 1, 'the simulator stands its one body up again');
  assert.equal(server.phaseFacts.set(b.charId, CELL, QB, { t: 'enabled' }), true);
  await settle(300);
  assert.equal(server.world.refPresentFor(server.roster.get(b.id)!, CELL, QB), true);
  server.world.phaseStream.peerState(CELL, { [QB]: [server.phases.keyOf(b.charId, CELL)!] });
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 2, killedRecordId: 'quest_bandit', killerPlayerId: b.id, hitters: [b.id] });
  await settle(500);
  assert.equal(vf(b.charId)?.[QB]?.t, 'dead', 'B\'s own kill is B\'s');
});

// OT3-1637 (finding 163): TR_MHAttack's fabricants are each character's `enabled` copies; two friends
// NOT in a party whose facts agree share one phase and one set. B (a bystander of A's kill, not
// credited by OT3-319's tally) took A's kill as a `dead` fact too, so splitting the "kill 4 of each"
// stranded both. The copy's death is now its owners' only; B's world keeps the fabricant.
test('OT3-1637 wired: a phase copy two unpartied friends share dies for its killer only, not the bystander', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } });
  const a = await join('Avis');
  const b = await join('Brannoc');
  const QB = 'c:63:1';
  assert.equal(server.phaseFacts.set(a.charId, CELL, QB, { t: 'enabled' }), true);
  assert.equal(server.phaseFacts.set(b.charId, CELL, QB, { t: 'enabled' }), true);
  await settle(300);
  const ka = server.phases.keyOf(a.charId, CELL);
  assert.ok(ka && ka === server.phases.keyOf(b.charId, CELL), 'A and B share one phase');
  server.world.phaseStream.peerState(CELL, { [QB]: [ka!] });
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit', killerPlayerId: a.id, hitters: [a.id] });
  await settle(500);
  const vf = (id: string) => (server.world as unknown as { viewerFacts?: (c: string, k: string) => Record<string, { t: string }> | undefined }).viewerFacts?.(id, CELL);
  assert.equal(vf(a.charId)?.[QB]?.t, 'dead', 'the killer holds the death');
  assert.equal(vf(b.charId)?.[QB]?.t, 'enabled', 'the bystander keeps their own copy standing');
});

// OT3-803 (s718 on 846a5381): the peer holds ONE object for her and it stayed A's corpse, so when B's
// own quest enabled her the dead body went to B's phase (OnDeath muted, forced greeting blocked, local
// script held). The peer is asked to stand its copy up again, and the ended fight's greeting record
// is forgotten, so a later phase is no bystander of it.
test('OT3-803 wired: after a phase copy\'s death the peer stands it up again and the fight record is forgotten', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } });
  const a = await join('Avis');
  const b = await join('Brannoc');
  const QB = 'c:63:1';
  assert.equal(server.phaseFacts.set(a.charId, CELL, QB, { t: 'enabled' }), true);
  await settle(300);
  server.world.phaseStream.peerState(CELL, { [QB]: [server.phases.keyOf(a.charId, CELL)!] });
  peer.sendEvent('ActorFought', { ref: R(63), cellKey: CELL, by: a.id }); // A's fight (OT3-715 record)
  await settle(200);
  const rows = () => server.quests.greetOwners.rowsIn(CELL).filter((r) => r.ref.key === QB).length;
  assert.equal(rows(), 1, 'A\'s fight is on record');
  peer.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit', killerPlayerId: a.id, hitters: [a.id] });
  await peer.waitEvent('ActorRevive', (v) => (v as { cellKey: string }).cellKey === CELL, 3_000);
  assert.equal(rows(), 0, 'the ended fight is forgotten');
  // B's own quest now brings her into B's phase: B is told nothing about A's fight.
  b.c.inbox.events.length = 0;
  server.quests.replayForcedGreetings(server.roster.get(b.id)!, CELL);
  assert.equal(evs(b.c, 'ForcedGreeting').length, 0, 'B is no bystander of the ended fight');
});

// OT3-813 (s718 on c3e811ae): Almalexia's ESM ref is enabled, so the base holds her as well
// (Sotha_Alma's start-up Disable is each character's own fact): the peer tagged her base+<A's key>,
// and OT3-803's `!refInBase` test sent A's kill down the shared path (no revive, B later saw the
// corpse). The killer's own `enabled` fact on the ref makes it a phase copy's death all the same.
test('OT3-813 wired: a copy the killer holds by an enabled fact dies in their phase even when the base holds the ref', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } });
  const a = await join('Avis');
  const b = await join('Brannoc');
  const QB = 'c:63:1';
  assert.equal(server.phaseFacts.set(a.charId, CELL, QB, { t: 'enabled' }), true);
  await settle(300);
  const ka = server.phases.keyOf(a.charId, CELL);
  assert.ok(ka, 'A has a phase of their own');
  server.world.phaseStream.peerState(CELL, { [QB]: [BASE_PHASE, ka!] }); // the base holds her too
  assert.equal(server.world.refInBase(CELL, QB), true, 'the case this test is about');
  peer.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit', killerPlayerId: a.id, hitters: [a.id] });
  await peer.waitEvent('ActorRevive', (v) => (v as { cellKey: string }).cellKey === CELL, 3_000);
  await settle(300);
  const facts = (c: string) => (server.world as unknown as { viewerFacts?: (c: string, k: string) => Record<string, { t: string }> | undefined }).viewerFacts?.(c, CELL);
  assert.equal(facts(a.charId)?.[QB]?.t, 'dead', 'A holds her death as a fact');
  assert.equal((await deathDoc(server))[QB], undefined, 'no shared death row');
  assert.equal(facts(b.charId)?.[QB], undefined, 'B, in the base beside A, takes no fact on A\'s copy');
});

// OT3-817 (s718 on 991aa2e6): the real order leaves A no `enabled` fact. Each character's Sotha_Alma
// first Disables Almalexia (ESM-enabled), then A's speech Enables her again: capture.ts takes that as
// "back to the world's state" and clears the fact, so OT3-813's test (A's `enabled` fact) never held
// and her death went shared. A ref some script of the cell Enables, which A's world shows at the kill,
// is A's copy all the same; B, whose own `disabled` fact still hides her, takes nothing.
test('OT3-817 wired: disable then enable (no fact left) still makes the killer\'s kill a phase copy\'s death', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world',
    { [CELL]: { 'c:63:0': { id: 'quest_bandit', ops: ['disable', 'enable'] } as { id: string } } });
  const a = await join('Avis');
  const b = await join('Brannoc');
  const QB = 'c:63:1';
  const cap = (server.world as unknown as { phaseCapture: { capture(ev: Record<string, unknown>): string } }).phaseCapture;
  const ev = (kind: string, who: { id: number; charId: string }) => cap.capture({ kind, origin: 'effect', cellKey: CELL, refKey: QB,
    args: {}, causerCharId: who.charId, fromId: who.id, system: false });
  const facts = (c: string) => (server.world as unknown as { viewerFacts?: (c: string, k: string) => Record<string, { t: string }> | undefined }).viewerFacts?.(c, CELL);
  ev('disable', a);
  ev('disable', b);
  await settle(200);
  assert.equal(facts(a.charId)?.[QB]?.t, 'disabled');
  ev('enable', a); // A's speech: back to the base, no fact
  await settle(300);
  assert.equal(facts(a.charId)?.[QB], undefined, 'the real order leaves A no fact on her');
  assert.equal(facts(b.charId)?.[QB]?.t, 'disabled');
  const ka = server.phases.keyOf(a.charId, CELL);
  server.world.phaseStream.peerState(CELL, { [QB]: [BASE_PHASE, ...(ka ? [ka] : [])] }); // the base holds her
  assert.equal(server.world.refInBase(CELL, QB), true, 'the OT3-813 case');
  peer.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit', killerPlayerId: a.id, hitters: [a.id] });
  await peer.waitEvent('ActorRevive', (v) => (v as { cellKey: string }).cellKey === CELL, 3_000);
  await settle(300);
  assert.equal(facts(a.charId)?.[QB]?.t, 'dead', 'A holds her death as a fact');
  assert.equal((await deathDoc(server))[QB], undefined, 'no shared death row');
  assert.equal(facts(b.charId)?.[QB]?.t, 'disabled', 'B, whose world does not show her, takes nothing');
});

// OT3-814 (s723 on c3e811ae): A's kills of the Skaal werewolves are phase copy deaths (OT3-803/813):
// A's `dead` fact, no shared row, and the relay skipped (phased), so A's client got only the fact's
// hide and never a death: the wolves' client-class OnDeath (WerewolfDead) never ran. A is now shown
// the peer's ActorDeath directly, before the hide (held DEATH_SHOW_MS), and credited OnDeath; B gets
// nothing.
for (const withBase of [false, true]) {
  test(`OT3-814 wired: the character who takes a phase copy's death sees it die and is credited OnDeath (${withBase ? 'base + A\'s key, OT3-813' : 'A\'s phase only'})`, async (t) => {
    const dir = tmpDataDir();
    writeFileSync(pathJoin(dir, 'script-classes.json'), JSON.stringify({ skaalwere1script: { run: 'client' } })); // classes on needs a table
    const { server, peer, epoch, join } = await world(t, dir, 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } },
      undefined, false, {}, { scriptClasses: true });
    const a = await join('Avis');
    const b = await join('Brannoc');
    const QB = 'c:63:1';
    assert.equal(server.phaseFacts.set(a.charId, CELL, QB, { t: 'enabled' }), true);
    await settle(300);
    const ka = server.phases.keyOf(a.charId, CELL);
    assert.ok(ka, 'A has a phase of their own');
    server.world.phaseStream.peerState(CELL, { [QB]: withBase ? [BASE_PHASE, ka!] : [ka!] });
    a.c.inbox.events.length = 0;
    b.c.inbox.events.length = 0;
    peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit', killerPlayerId: a.id, hitters: [a.id] });
    await a.c.waitUntil(() => evs(a.c, 'ActorDeath').length >= 1, 'A is shown the death');
    await a.c.waitUntil(() => evs(a.c, 'ActorOnDeath').length >= 1, 'A is credited OnDeath');
    const hidden = () => a.c.inbox.events.findIndex((e) => e.name === 'ObjectEnabled' && (e.value as Body)['enabled'] === false);
    const died = a.c.inbox.events.findIndex((e) => e.name === 'ActorDeath');
    assert.equal(hidden(), -1, 'the hide waits until the death has been on A\'s screen');
    // OT3-818 (s723 on 991aa2e6): the engine's OnDeath waits for the death ANIMATION to end, and a
    // creature's runs 2-4 s: a 2 s hide disabled each werewolf first. Still standing past 2.5 s.
    assert.ok(WorldState.DEATH_SHOW_MS >= 8000, 'the hold outlasts a death animation');
    const sentAt = Date.now();
    await settle(2_500);
    assert.equal(hidden(), -1, 'not hidden before its death animation can end');
    await a.c.waitUntil(() => hidden() >= 0, 'then the dead fact hides the body', 10_000);
    assert.ok(Date.now() - sentAt >= WorldState.DEATH_SHOW_MS - 1_000, 'held about DEATH_SHOW_MS');
    assert.ok(died < hidden(), 'the death comes before the hide');
    await settle(200);
    assert.equal(evs(a.c, 'ActorDeath').length, 1, 'once');
    assert.equal(evs(b.c, 'ActorDeath').length, 0, 'B, in the base, is shown no death of A\'s copy');
    assert.equal(evs(b.c, 'ActorOnDeath').length, 0, 'nor credited');
    assert.equal((await deathDoc(server))[QB], undefined, 'no shared death row');
  });
}

// OT3-1472 (s1344 on 91d737a5, finding 066): Hircine's aspect stands only in A's world (A's `enabled`
// fact) and B follows A. B lands the killing blows. Who sees the copy was read after A's death had
// been written, so B (seeing A's world, where it was now dead) dropped out: no death on B's screen and
// no OnDeath judgement, so quest.ondeath_not_own_world never named B. B is now shown the death, takes
// no fact of it, and is logged as left out of A's OnDeath; A alone is credited.
test('OT3-1472 wired: a follower who kills a copy only the anchor\'s world holds sees it die and is named not-own-world', async (t) => {
  const { onLog } = await import('../src/log');
  const notOwn: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (e.event === 'quest.ondeath_not_own_world') notOwn.push(e as never); }));
  const dir = tmpDataDir();
  writeFileSync(pathJoin(dir, 'script-classes.json'), JSON.stringify({ aspect1script: { run: 'client' } }));
  const { server, peer, epoch, join } = await world(t, dir, 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'bm_hircine_straspect' } } },
    undefined, false, {}, { scriptClasses: true });
  const a = await join('Avis');
  const b = await join('Brannoc');
  const QB = 'c:63:1';
  assert.equal(server.phaseFacts.set(a.charId, CELL, QB, { t: 'enabled' }), true, "A's hunt enabled the aspect");
  await settle(300);
  const ka = server.phases.keyOf(a.charId, CELL);
  assert.ok(ka, 'A has a phase of their own');
  const me = (id: number) => server.roster.get(id)!;
  assert.equal(server.social.partyInvite(me(a.id), me(b.id).accountKey), 'ok');
  assert.equal(server.social.partyAccept(me(b.id), me(a.id).accountKey), 'ok');
  await settle(300);
  assert.equal(server.world.ownWorldAgrees(me(b.id), CELL, QB), false, "following A: the aspect is A's world's");
  server.world.phaseStream.peerState(CELL, { [QB]: [ka!] });
  a.c.inbox.events.length = 0;
  b.c.inbox.events.length = 0;
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'bm_hircine_straspect', killerPlayerId: b.id, hitters: [a.id, b.id] });
  await a.c.waitUntil(() => evs(a.c, 'ActorOnDeath').length >= 1, 'A is credited OnDeath');
  await b.c.waitUntil(() => evs(b.c, 'ActorDeath').length >= 1, 'B, the killer, is shown the death');
  await settle(300);
  assert.equal(evs(b.c, 'ActorOnDeath').length, 0, "B is not credited A's OnDeath");
  const facts = (c: string) => (server.world as unknown as { viewerFacts?: (c: string, k: string) => Record<string, { t: string }> | undefined }).viewerFacts?.(c, CELL);
  assert.equal(facts(a.charId)?.[QB]?.t, 'dead', 'A holds the death');
  assert.notEqual(facts(b.charId)?.[QB]?.t, 'dead', "B's own world never had it: no fact");
  assert.equal(notOwn.length, 1, JSON.stringify(notOwn));
  assert.deepEqual(notOwn[0]?.['members'], ['Brannoc'], 'B is named');
});

// OT3-511 (s486): HR_MudcrabNest's crabs are no script's ref (not in phase-refs.json), but the hand-in
// INFO needs them dead (story-kills.json). As open-world mobs, the first Redoran's kill left a corpse
// for 72 h and every other Redoran's contract was stranded behind it.
test('OT3-511 wired: a hostile actor a quest stage needs dead (story-kills, no phase ref) resets after 2 h for the others', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', undefined,
    { mudcrab_hrmudcrabnest: [{ quest: 'hr_mudcrabnest', index: 100 }] });
  const a = await join('Avis');
  const NEST = 'c:65:1';
  peer.sendEvent('ActorDeath', { ref: R(65), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'mudcrab_hrmudcrabnest' });
  peer.sendEvent('ActorDeath', { ref: R(66), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'mudcrab' });
  await a.c.waitUntil(() => evs(a.c, 'ActorDeath').length >= 2, 'deaths relayed');
  await settle(300);
  const d = await deathDoc(server);
  assert.equal(d[NEST]!.reset, true, 'a quest kill target: the resetting death');
  assert.equal(d[NEST]!.openWorld, undefined);
  assert.equal(d['c:66:1']!.openWorld, true, 'an ordinary mudcrab beside it: open world');
  assert.ok(server.phases.wantedKeyOf(a.charId, CELL), 'the killer holds dead:mudcrab_hrmudcrabnest');
  server.api.world.advanceTime(2.5);
  const b = await join('Brannoc');
  const vb = await viewOf(b);
  assert.equal(vb.deaths.includes(NEST) || vb.disabled.includes(NEST), false, 'past 2 h the nest crab stands again for B');
  assert.equal((await viewOf(a)).disabled.includes(NEST), true, 'but stays gone for its killer');
});

// Finding 626 (HR_GuardSarethi): Athyn Sarethi's greeting sets the two assassins on Athyn himself
// (dialogueFights, finding 055). He is no phase ref and no kill target, so his death took the
// open-world rule: one player's quest left the Redoran councilor dead for everybody for 72 h.
test('finding 626 wired: a quest giver killed in the fight a conversation ordered is dead for its owner only, back for the others after 2 h', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', {}, undefined, false,
    { dialogueFights: [['athyn sarethi', 'arsyn salas', 'athyn sarethi']] });
  const a = await join('Avis');
  const b = await join('Brannoc'); // a stranger in the same room
  const LORD = 'c:67:1';
  server.world.onOrderedFight!('c:68:1', 'Athyn Sarethi', a.id);
  peer.sendEvent('ActorDeath', { ref: R(67), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'athyn sarethi' });
  peer.sendEvent('ActorDeath', { ref: R(69), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'bandit' });
  await b.c.waitUntil(() => evs(b.c, 'ActorDeath').length >= 2, 'deaths relayed');
  await settle(300);
  const d = await deathDoc(server);
  assert.equal(d[LORD]!.reset, true, 'a story death');
  assert.equal(d[LORD]!.openWorld, undefined);
  assert.equal(d['c:69:1']!.openWorld, true, 'an ordinary bandit beside him: open world');
  assert.ok(server.phases.wantedKeyOf(a.charId, CELL), 'dead for the character whose conversation set them on him');
  assert.equal(server.phases.wantedKeyOf(b.charId, CELL), undefined, 'no fact for the stranger');
  server.api.world.advanceTime(2.5);
  const vb = await viewOf(b);
  assert.equal(vb.deaths.includes(LORD) || vb.disabled.includes(LORD), false, 'past 2 h he stands again for the stranger');
  assert.equal((await viewOf(a)).disabled.includes(LORD), true, 'and stays dead for the owner of the quest');
});

// OT3-815 (s716 on 991aa2e6): A fought Barilzar (a resetting shared death) with B in the room, so B's
// client was told {mine:false} and blocks his ForceGreeting until told otherwise. When his death is
// forgotten (he stands again for everyone) the 6 h fight record went on telling every entry B was a
// bystander. Now it is dropped with the death, and B is told the greeting is B's again.
test('OT3-815 wired: a forgotten shared death ends its fight record and unblocks the bystander', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', undefined,
    { mudcrab_hrmudcrabnest: [{ quest: 'hr_mudcrabnest', index: 100 }] });
  const a = await join('Avis');
  const b = await join('Brannoc');
  const NEST = 'c:65:1';
  peer.sendEvent('ActorFought', { ref: R(65), cellKey: CELL, by: a.id });
  await b.c.waitUntil(() => evs(b.c, 'ForcedGreeting').some((v) => v['mine'] === false), 'B is told it is a bystander');
  peer.sendEvent('ActorDeath', { ref: R(65), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'mudcrab_hrmudcrabnest', hitters: [a.id] });
  await a.c.waitUntil(() => evs(a.c, 'ActorDeath').length >= 1, 'death relayed');
  await settle(300);
  assert.equal((await deathDoc(server))[NEST]!.reset, true, 'a resetting shared death');
  const rows = () => server.quests.greetOwners.rowsIn(CELL).filter((r) => r.ref.key === NEST).length;
  assert.equal(rows(), 1, 'A\'s fight is on record');
  b.c.inbox.events.length = 0;
  server.api.world.advanceTime(2.5);
  const c = await join('Cassia'); // an arrival reads the cell: the death is forgotten
  await b.c.waitUntil(() => evs(b.c, 'ForcedGreeting').some((v) => v['mine'] === true), 'B is unblocked');
  assert.equal(rows(), 0, 'the ended fight is forgotten');
  await settle(200);
  assert.equal(evs(c.c, 'ForcedGreeting').filter((v) => v['mine'] === false).length, 0, 'the arrival is told no bystander');
  b.c.inbox.events.length = 0;
  server.quests.replayForcedGreetings(server.roster.get(b.id)!, CELL);
  assert.equal(evs(b.c, 'ForcedGreeting').length, 0, 'a later entry replays nothing');
});

// OT3-634 (s486, sweep 4): forgetting the death is not enough. The engine re-stands only a
// Respawn-flagged record, and the peer keeps every cell's state, so the nest crab stayed a corpse
// on the peer and every puppet after its death was forgotten: B's hitn: found no live crab and B's
// tally never moved. The server now asks the holder to stand it up (ActorRevive), keeps asking
// until it does, and a hitter-less report of the old corpse is not a new death.
test('OT3-634 wired: a forgotten shared death is stood up on the holder, and B\'s own kill counts for B', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', undefined,
    { mudcrab_hrmudcrabnest: [{ quest: 'hr_mudcrabnest', index: 100 }] });
  const a = await join('Avis');
  const NEST = 'c:65:1';
  const revives = () => evs(peer, 'ActorRevive').filter((v) => v['cellKey'] === CELL);
  peer.sendEvent('ActorDeath', { ref: R(65), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'mudcrab_hrmudcrabnest', hitters: [a.id] });
  await a.c.waitUntil(() => evs(a.c, 'ActorDeath').length >= 1, 'death relayed');
  await settle(300);
  assert.equal(revives().length, 0, 'nothing to stand up while the death holds');
  server.api.world.advanceTime(2.5);
  const b = await join('Brannoc'); // B's entry is the send that forgets the death
  await peer.waitUntil(() => revives().length >= 1, 'the holder is asked to stand the crab up');
  const r = revives()[0]!;
  assert.equal(r['epoch'], epoch);
  assert.deepEqual(r['ref'], R(65), 'the forgotten crab, by its content ref');
  assert.equal((await deathDoc(server))[NEST], undefined, 'and the doc no longer has it dead');

  // A re-granted tracker reporting the old corpse (no blow named) is no new death: no record, no
  // tally for the bystander, and the revive goes again.
  const before = revives().length;
  const bTallies = () => evs(b.c, 'WorldKillCount').filter((v) => v['refId'] === 'mudcrab_hrmudcrabnest');
  peer.sendEvent('ActorDeath', { ref: R(65), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'mudcrab_hrmudcrabnest' });
  await peer.waitUntil(() => revives().length > before, 'the stale corpse report asks again');
  await settle(200);
  assert.equal((await deathDoc(server))[NEST], undefined, 'the stale corpse was not recorded');
  assert.equal(bTallies().length, 0, 'and counted for nobody');

  // The peer stood it up (its revive edge): relayed to B, and the asking stops.
  peer.sendEvent('ActorRevive', { ref: R(65), cellKey: CELL, epoch });
  await b.c.waitUntil(() => evs(b.c, 'ActorRevive').length >= 1, 'B hears the crab stand up');
  const settled = revives().length;
  b.c.sendCellChange(CELL, 4096, 4096, 0);
  await settle(300);
  assert.equal(revives().length, settled, 'no more revives once the holder confirmed');

  // B kills it (B's blows, the peer's hitters): a new death, on B's own tally (OT3-616 path).
  peer.sendEvent('ActorDeath', { ref: R(65), cellKey: CELL, epoch, deathNo: 2, killedRecordId: 'mudcrab_hrmudcrabnest', hitters: [b.id] });
  await b.c.waitUntil(() => bTallies().some((v) => v['count'] === 1), 'B\'s tally counts B\'s kill');
  assert.equal((await deathDoc(server))[NEST]?.reset, true, 'a fresh resetting death');
});

// OT3-1063 (finding 483): A SECOND PLAYER WAITING BESIDE THE BODY. A quest's kill target stands again two
// game hours after a stranger killed it, but the death was judged only when somebody was sent the cell's
// state. The next player on the same writ, standing there, saw a corpse for as long as nobody came in.
test('finding 483 wired: a kill target due again stands up for the player who waits beside it', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', undefined,
    { mudcrab_hrmudcrabnest: [{ quest: 'hr_mudcrabnest', index: 100 }] });
  const a = await join('Avis');
  await join('Brannoc'); // on the same quest, waiting
  const revives = (index: number) => evs(peer, 'ActorRevive').filter((v) => (v['ref'] as { __refnum?: { index: number } }).__refnum?.index === index);
  peer.sendEvent('ActorDeath', { ref: R(65), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'mudcrab_hrmudcrabnest', hitters: [a.id] });
  peer.sendEvent('ActorDeath', { ref: R(66), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'some bandit', hitters: [a.id] });
  await a.c.waitUntil(() => evs(a.c, 'ActorDeath').length >= 2, 'deaths relayed');
  await settle(5000);
  assert.equal(revives(65).length, 0, 'not before its two hours');
  server.api.world.advanceTime(2.5);
  await peer.waitUntil(() => revives(65).length >= 1, 'the holder is asked to stand it up, with nobody entering', 12_000);
  assert.equal((await deathDoc(server))['c:65:1'], undefined);
  assert.equal(revives(66).length, 0, 'an ordinary bandit keeps the corpse rule');
});

// The guild audit (docs/quest-audit/guilds.md, VA_VampCurse 90): a dialogue line starts the fight and the speaker's
// own script then writes nineteen stats at once, on the client that talked. The fight is the talker's fork, so the
// stats must be the copy's: on the shared NPC they would undo the state everyone else's quest still needs.
test('a dialogue duel\'s stat orders, right behind the claim, reach the talker\'s copy and never the shared NPC', async (t) => {
  const { peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:70:1': { id: 'mastrius' } } },
    undefined, false, {}, { scriptClasses: true });
  const a = await join('Avis');
  const b = await join('Brannoc');
  peer.sendEvent('ActorDisposition', { ref: R(70), cellKey: CELL, epoch, disposition: 50, ai: { fight: 30, flee: 10, alarm: 0 } });
  await b.c.waitEvent('ActorDisposition');
  a.c.sendEvent('DialogueLock', { ref: R(70), cellKey: CELL, want: true });
  await a.c.waitEvent('DialogueLockResult');
  a.c.sendEvent('ActorAI', { ref: R(70), cellKey: CELL, epoch: 0, combat: a.id });
  for (const [stat, value] of [['strength', 120], ['health', 380], ['longblade', 90]] as const)
    a.c.sendEvent('ScriptEffect', { ref: R(70), cellKey: CELL, kind: 'stat', args: { op: 'set', stat, value, order: true }, script: 'mastriusscript' });
  const orders = () => evs(peer, 'ScriptOrder').filter((e) => e['kind'] === 'stat');
  await peer.waitUntil(() => orders().length >= 3, 'the three stats reach the holder');
  await settle(300);
  assert.deepEqual(orders().map((e) => typeof e['vphase']), ['string', 'string', 'string'], 'all on the talker\'s copy');
});

test('OT3-270 wired: hostile kills in a cell mint no peer keys (budget)', async (t) => {
  const { server, peer, epoch, join } = await world(t);
  const players = [await join('Avis'), await join('Brannoc'), await join('Cyrus')];
  for (let i = 0; i < 12; i++) peer.sendEvent('ActorDeath', { ref: R(80 + i), cellKey: CELL, epoch, deathNo: 1, killedRecordId: `bandit${i}` });
  await players[0]!.c.waitUntil(() => evs(players[0]!.c, 'ActorDeath').length >= 12, 'deaths');
  await settle(300);
  for (const p of players) assert.equal(server.phases.wantedKeyOf(p.charId, CELL), undefined);
  assert.equal(server.phases.overlays(CELL), undefined, 'the cell stays unphased');
});

// OT3-278: whoever ends up holding `dead` for an actor is reported once, with its record id, so
// the server can give them the quest items its body carries (a private fight's corpse cannot be
// looted; a shared one after the grace).
test('pure: a fork copy\'s death and a shared death report who holds dead now (quest corpse loot)', () => {
  const h = harness();
  const dead: [string[], string, string | undefined, string][] = [];
  (h.forks as unknown as { deps: ForkDeps }).deps.onDead = (cs, _cell, ref, rid, how) => { dead.push([cs, ref, rid, how]); };
  assert.equal(h.forks.request(req(1)), 'forked');
  const K = h.keyOf('B')!;
  h.variants.set(`${CELL}|${X}|${K}`, { state: 'dead' });
  assert.equal(h.forks.onDeath({ cellKey: CELL, refKey: X, phase: K, witnesses: [1], deathNo: 1 }), true);
  assert.deepEqual(dead, [[['B'], X, 'fargoth', 'fork']]);
  h.forks.sharedDeath(CELL, 'c:77:0', [2, 3], 'Dagoth Vemyn');
  assert.deepEqual(dead[1], [['A', 'C'], 'c:77:0', 'dagoth vemyn', 'shared']);
});

// OT3-802 (s716): a server-ordered fork (a talker's fight) is requested WITHOUT a record id; its
// death names the record, and the quest loot must be paid with it (questloot returns on no record).
test('pure: a fork requested without a record id reports its death with the record the death names', () => {
  const h = harness();
  const dead: [string[], string, string | undefined, string][] = [];
  (h.forks as unknown as { deps: ForkDeps }).deps.onDead = (cs, _cell, ref, rid, how) => { dead.push([cs, ref, rid, how]); };
  assert.equal(h.forks.request({ cellKey: CELL, refKey: X, playerId: 1 }), 'forked');
  const K = h.keyOf('B')!;
  h.variants.set(`${CELL}|${X}|${K}`, { state: 'dead' });
  assert.equal(h.forks.onDeath({ cellKey: CELL, refKey: X, phase: K, recordId: 'Lich_Barilzar', witnesses: [1], deathNo: 1 }), true);
  assert.deepEqual(dead, [[['B'], X, 'lich_barilzar', 'fork']]);
});

// OT3-363: a dropped fight keeps the opponent's wounds for 5 minutes if the attacker returns.
test('pure: a dropped fight keeps the wounds for 5 minutes for the returning attacker; later, or for a stranger, the opponent is whole', () => {
  const clock = { t: 1000 };
  const h = harness({ hp: { c: 30, b: 100 }, clock });
  h.forks.request(req(1)); // the withheld blow left the original at 70
  const K = h.keyOf('B')!;
  h.forks.sweep(); // sees the variant live at 30 / 100
  h.variants.delete(`${CELL}|${X}|${K}`); // the attacker fled
  h.forks.sweep();
  assert.equal(h.forks.woundCount, 1);
  assert.deepEqual(h.told.filter(([id]) => id === 1).map(([, t]) => t), [FORK_ENDED_WOUNDED_TEXT], 'told the wounds are kept');
  clock.t += 60_000; // back after a minute: the variant starts at the kept health (30 beats the original's 70)
  assert.equal(h.forks.request(req(1)), 'forked');
  const K2 = h.keyOf('B')!;
  assert.deepEqual((h.variants.get(`${CELL}|${X}|${K2}`) as { seed?: unknown }).seed, { hp: { c: 30, b: 100 } });
  assert.equal(h.forks.woundCount, 0, 'taken once');
});

test('pure: wounds expire after 5 minutes, a death in the fork keeps nothing, a fall is said so', () => {
  const clock = { t: 1000 };
  const h = harness({ hp: { c: 30, b: 100 }, clock, fell: true });
  h.forks.request(req(1));
  const K = h.keyOf('B')!;
  h.forks.sweep();
  h.variants.delete(`${CELL}|${X}|${K}`);
  h.forks.sweep();
  assert.deepEqual(h.told.filter(([id]) => id === 1).map(([, t]) => t), [FORK_FELL_TEXT], 'the player who fell is told why');
  clock.t += WOUND_KEEP_MS + 1;
  h.forks.request(req(1));
  const K2 = h.keyOf('B')!;
  assert.deepEqual((h.variants.get(`${CELL}|${X}|${K2}`) as { seed?: unknown }).seed, { hp: { c: 70, b: 100 } }, 'too late: the original\'s health');
  h.forks.onDeath({ cellKey: CELL, refKey: X, phase: K2, witnesses: [1], deathNo: 1 });
  assert.equal(h.forks.woundCount, 0, 'a kill leaves no wounds');
});

// OT3-1476 (s1121 on 59a34a14): Sjoring's "master thief" line runs StartCombat on A's client, and
// the OT3-358 fork it opens named no record: phase.fork logged refId null, the fork's actor had
// no record id, and the fighter's peer story (OT3-670) and the death weakening (OT3-900) were
// asked about `undefined`. The content tables name it; the story gate still reads the request.
test('OT3-1476 pure: a script-started fork names its actor from the content tables', () => {
  const h = harness();
  const deps = (h.forks as unknown as { deps: ForkDeps }).deps;
  const asked: (string | undefined)[] = [];
  deps.recordOf = (cell, ref) => (cell === CELL && ref === 'c:62:1' ? 'Sjoring Hard-Heart' : undefined);
  deps.weaken = (rid) => { asked.push(rid); return undefined; };
  assert.equal(h.forks.request({ cellKey: CELL, refKey: 'c:62:1', playerId: 3 }), 'forked');
  const f = [...(h.forks as unknown as { forks: Map<string, { actors: Map<string, { recordId?: string }> }> }).forks.values()][0]!;
  assert.equal(f.actors.get('c:62:1')?.recordId, 'sjoring hard-heart', 'the fork knows whom it fights (was undefined)');
  assert.deepEqual(asked, ['sjoring hard-heart'], 'the death weakening is asked about the actor');
  // The story licence is the request's own: a script fork of a story actor is not refused by it.
  deps.recordOf = () => 'fargoth';
  assert.equal(h.forks.request({ cellKey: CELL, refKey: 'c:63:1', playerId: 1 }), 'forked');
});

test('OT3-1063 finding 196 pure: a friend who partied up mid-fight and saw the copy die takes the death (fact agrees with tally)', () => {
  const h = harness();
  assert.equal(h.forks.request(req(1)), 'forked', 'B fights alone: the fork has one member');
  const K = h.keyOf('B')!;
  // A (id 2) joins B's party after the first blow and follows B into K: a witness of the phase, not a member.
  h.facts.set('A', { [CELL]: {} });
  h.facts.set('C', { [CELL]: { [X]: { t: 'disabled' } } }); // C has its own fact on X: untouched
  assert.equal(h.forks.onDeath({ cellKey: CELL, refKey: X, phase: K, witnesses: [1, 2, 3], deathNo: 1 }), true);
  assert.deepEqual(h.facts.get('B')![CELL]![X], { t: 'dead' });
  assert.deepEqual(h.facts.get('A')![CELL]![X], { t: 'dead' }, 'the mid-fight joiner\'s own world keeps the actor dead');
  assert.deepEqual(h.facts.get('C')![CELL]![X], { t: 'disabled' }, 'a witness with its own fact keeps it');
});

// OT3-1063 finding 693: a member of a private fight who had fallen and come back elsewhere (or had walked out) when
// the others finished it got the `dead` fact all the same, and nothing else: no kill tally, no OnDeath (their engine
// was not in the cell), no party credit (not near). Almalexia, a writ's target, a House councillor: dead for them for
// good, with the stage their death gives out of reach. Someone who was not there keeps the actor, as a member who
// logged out does (OT3-816) and as a shared death's rule has it (OT3-783).
test('OT3-1063 finding 693 pure: a member who was not there when the copy fell keeps the actor; those who were hold the death', () => {
  const h = harness({ sharers: ['B', 'A'] });
  h.facts.set('B', {}); h.facts.set('A', {});
  assert.equal(h.forks.request(req(1)), 'forked');
  const K = h.keyOf('B')!;
  assert.equal(h.facts.get('A')![CELL]![X]!.t, 'forked', 'A is in the fight');
  assert.equal(h.forks.onDeath({ cellKey: CELL, refKey: X, phase: K, witnesses: [1], deathNo: 1 }), true);
  assert.deepEqual(h.facts.get('B')![CELL]![X], { t: 'dead' });
  assert.equal(h.facts.get('A')![CELL]?.[X], undefined, 'A had left: the actor stands again in A\'s world');
});

test('OT3-1063 finding 693 wired: a friend who fell and respawned elsewhere can still fight the boss the other one killed', async (t) => {
  const { server, peer, epoch, join, license, forkHit } = await world(t);
  const a = await join('Avis'), b = await join('Brannoc');
  await license(a); await license(b);
  const me = (id: number) => server.roster.get(id)!;
  assert.equal(server.social.partyInvite(me(a.id), me(b.id).accountKey), 'ok');
  assert.equal(server.social.partyAccept(me(b.id), me(a.id).accountKey), 'ok');
  await settle(300);
  const fact = (c: string) => (server.world as unknown as { viewerFacts(c: string, k: string): Record<string, { t: string }> | undefined }).viewerFacts(c, CELL)?.[X]?.t;
  forkHit(a.id);
  await a.c.waitUntil(() => fact(a.charId) === 'forked' && fact(b.charId) === 'forked', 'both are in the fight');
  const K = server.phases.keyOf(a.charId, CELL)!;
  b.c.sendCellChange('Seyda Neen, Arrille\'s Tradehouse', 0, 0, 0); // fell, and respawned there
  await b.c.waitUntil(() => me(b.id).cellKey !== CELL, 'B is elsewhere');
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'Fargoth', killerPlayerId: a.id, hitters: [a.id, b.id] });
  await a.c.waitUntil(() => fact(a.charId) === 'dead', 'A holds the death');
  await settle(200);
  assert.equal(fact(b.charId), undefined, 'B was not there: he stands again for B');
  server.social.partyLeave(me(a.id).accountKey); // beside A in the party B is shown A's world (partyphase.ts): B's own is what counts
  await settle(300);
  const v = await viewOf(b);
  assert.equal(v.disabled.includes(X) || v.deaths.includes(X), false, 'and B finds him on coming back');
});

// The same on the other private path: a boss the quest itself Enables (Almalexia in the Clockwork City) dies as a
// phase copy (OT3-803/813), where having hit her was enough, from anywhere: the friend she had just killed.
test('OT3-1063 finding 693 wired: a hitter who is elsewhere when a quest-enabled boss falls keeps her', async (t) => {
  const { server, peer, epoch, join } = await world(t, tmpDataDir(), 'simpeer-world', { [CELL]: { 'c:63:0': { id: 'quest_bandit' } } });
  const a = await join('Avis'), b = await join('Brannoc');
  const QB = 'c:63:1';
  for (const who of [a, b]) assert.equal(server.phaseFacts.set(who.charId, CELL, QB, { t: 'enabled' }), true);
  await settle(300);
  const fact = (c: string) => (server.world as unknown as { viewerFacts(c: string, k: string): Record<string, { t: string }> | undefined }).viewerFacts(c, CELL)?.[QB]?.t;
  server.world.phaseStream.peerState(CELL, { [QB]: [server.phases.keyOf(a.charId, CELL)!] });
  b.c.sendCellChange('Seyda Neen, Arrille\'s Tradehouse', 0, 0, 0);
  await b.c.waitUntil(() => server.roster.get(b.id)!.cellKey !== CELL, 'B is elsewhere');
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'quest_bandit', killerPlayerId: a.id, hitters: [a.id, b.id] });
  await a.c.waitUntil(() => fact(a.charId) === 'dead', 'A holds her death');
  await settle(300);
  assert.equal(fact(b.charId), 'enabled', 'B, killed by her a minute before, meets her again');
});

// OT3-1063 finding 790: A QUEST ITEM HANDED TO AN NPC WAS NOT ON THE BODY. A private kill's body was cleared of
// every quest item, because the killer is paid those at the death; but only what the NPC's own record carries is
// paid. Widowmaker given to Botrir, Chrysamere to Varus Vatinius, or Neminda's orders were gone with the kill.
test('finding 790 wired: a quest item handed to an NPC lies on the body of a private fight, once for each killer', async (t) => {
  const AXE = 'widowmaker_unique';
  const w = await world(t, undefined, undefined, { [CELL]: { 'c:50:0': { id: 'fargoth' } } }, undefined, false, { questItems: [AXE, QNOTE], questCarriers: { fargoth: [QNOTE] } });
  const b = await w.join('Brannoc'), c = await w.join('Cyrus');
  await w.license(b);
  b.c.sendEvent('ScriptEffect', { ref: R(50), cellKey: CELL, kind: 'additem', args: { item: AXE, count: 1 }, script: '@dialogue:fargoth' });
  await b.c.waitUntil(() => w.server.world.viewerFacts?.(b.charId, CELL)?.[X] !== undefined, 'the axe is handed over');
  const state = await w.lastPeerState(() => w.forkHit(b.id));
  const K = w.server.phases.keyOf(b.charId, CELL)!;
  assert.match(JSON.stringify(state), /widowmaker_unique/, 'the copy they fight carries the axe');
  w.peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch: w.epoch, vphase: K, deathNo: 1, killedRecordId: 'Fargoth', killerPlayerId: b.id });
  await w.peer.waitEvent('ContainerSeedAsk', (v) => (v as Body)['vphase'] === K, 3_000);
  w.peer.sendEvent('ContainerOpen', { ref: R(50), cellKey: CELL, vphase: K, contents: [{ id: AXE, n: 1 }, { id: QNOTE, n: 1 }, { id: 'iron dagger', n: 1 }] });
  await settle(300);
  assert.deepEqual((await openBody(b))?.map((i) => i.id).sort(), ['iron dagger', AXE], 'the axe lies there; the note was paid at the death');
  assert.equal((await takeFrom(b, 1, AXE))['ok'], true, 'the killer takes it');
  assert.equal((await takeFrom(b, 2, AXE))['ok'], false, 'once');
  assert.equal((await takeFrom(b, 3, QNOTE))['ok'], false, 'what was paid is not there a second time');
  assert.equal((await takeFrom(c, 4, AXE))['ok'], false, 'a bystander gets nothing');
});
