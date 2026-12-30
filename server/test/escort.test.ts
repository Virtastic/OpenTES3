// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-271 (P9): escorts and follows of a phase-relevant NPC fork per character (phase/escort.ts)
// over the real fact index, destination index and variant registry. The ticket's acceptance at
// the routing level: two characters escort the same NPC concurrently, each with their own copy
// in their own phase, while a third still reaches the original at home; crossing cells keeps
// the copy (re-homed, not dropped); arrival, abandonment, death, the cap, the party, restart and
// relog; a non-phase-relevant follower keeps the shared one-owner claim.
import type { Msg } from '../src/l10n';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { srcMatch } from './srcassert';
import assert from 'node:assert/strict';
import { PhaseIndex, type CellFacts, type Fact } from '../src/phase/facts';
import { MovedIndex, touchedDestinations } from '../src/phase/relocate';
import { walked } from '../src/phase/layers';
import { VariantRegistry, withPeerVariants } from '../src/phase/variants';
import { EscortForks, ESCORT_GRACE_MS, ESCORT_REFUSED_TEXT, type EscortDeps, type EscortGuest } from '../src/phase/escort';
import { PhaseForks } from '../src/phase/fork';
import { ScriptOrders, type ScriptOrderDeps } from '../src/core/scriptorders';
import type { Player } from '../src/core/players';
import type { ObjRef } from '../src/proto/ref';
import type { JsLike } from '../src/proto/lser';

const HOME = '-3,-2';
const NEXT = '-3,-1';
const INSIDE = 'Balmora, Eight Plates';
const NPC = 'c:777:0';
const MERC = 'c:778:0'; // not phase-relevant

interface P { id: number; charId: string; cellKey: string; system?: boolean; bot?: boolean }

function rig(opts: { room?: () => boolean; party?: Record<string, string[]>; offQuest?: Set<string> } = {}) {
  const guests = new Map<string, Record<string, EscortGuest>>(); // finding 496: PlayerDoc.escortGuests
  const facts = new Map<string, Record<string, CellFacts>>();
  const players = new Map<number, P>();
  let clock = 1_000_000;
  const moved = new MovedIndex((c) => facts.get(c));
  const members = () => [...players.values()];
  const index = new PhaseIndex({ facts: (c) => facts.get(c), members, visible: (at, c) => at === c,
    arrivals: (c, cell) => moved.into(c, cell), arrivalCells: (c) => moved.cells(c) });
  const variants = new VariantRegistry();
  const told: [number, Msg][] = [];
  const rehomes: unknown[] = [];
  const quietWrites: boolean[] = [];
  const write = (c: string, cell: string, ref: string, f: Fact | undefined) => {
    const all = facts.get(c) ?? {};
    const before = all[cell]?.[ref];
    if (f) (all[cell] ??= {})[ref] = f;
    else if (all[cell]) { delete all[cell][ref]; if (!Object.keys(all[cell]).length) delete all[cell]; }
    facts.set(c, all);
    index.invalidate(c, cell);
    if (touchedDestinations(cell, before, f).length) { moved.invalidate(c); index.forget(c); }
  };
  const deps: EscortDeps = {
    player: (id) => players.get(id),
    online: () => members(),
    facts: (c, cell) => facts.get(c)?.[cell],
    allFacts: (c) => facts.get(c),
    writeFacts: (cs, cell, ref, f, quiet) => { quietWrites.push(quiet); for (const c of cs) write(c, cell, ref, walked(facts.get(c)?.[cell]?.[ref], f)); return true; },
    keyOf: (c, cell) => index.keyOf(c, cell),
    wantedKeyOf: (c, cell) => index.wantedKeyOf(c, cell),
    hasRoom: () => opts.room?.() ?? true,
    isPhaseRef: (_home, ref) => ref === NPC,
    requestVariant: (cell, ref, phase, o) => { const r = variants.request(cell, ref, phase, o); return r.ok ? { ok: true } : { ok: false, reason: r.reason }; },
    retireVariant: (cell, ref, phase) => variants.retire(cell, ref, phase) !== undefined,
    rehomeVariant: (peer, from, ref, phase, to, toPhase, pose) => { rehomes.push({ peer, from, to, toPhase }); return variants.rehome(from, ref, phase, to, toPhase, pose) !== undefined; },
    variantState: (cell, ref, phase) => variants.get(cell, ref, phase)?.state,
    sharers: (p) => [p.charId, ...(opts.party?.[p.charId] ?? [])],
    near: (c, cell) => members().some((p) => p.charId === c && p.cellKey === cell),
    holderOf: () => 9,
    onQuest: (c) => opts.offQuest?.has(c) !== true,
    guests: (c) => guests.get(c),
    setGuest: (c, ref, g) => { const m = guests.get(c) ?? {}; if (g) m[ref] = g; else delete m[ref]; guests.set(c, m); },
    tell: (id, text) => told.push([id, text]),
    now: () => clock,
  };
  const escorts = new EscortForks(deps);
  const add = (id: number, charId: string, cellKey = HOME) => { const p = { id, charId, cellKey }; players.set(id, p); return p; };
  /** The phase a viewer's request about NPC in `cell` reaches: the variant's key, or undefined = the original. */
  const route = (charId: string, cell: string) => variants.route(cell, NPC, index.keyOf(charId, cell));
  return { facts, players, deps, guests, escorts, variants, index, moved, add, route, told, rehomes, quietWrites, write, tick: (ms: number) => { clock += ms; }, fact: (c: string) => facts.get(c)?.[HOME]?.[NPC] };
}

test('acceptance (routing): two characters escort the same NPC concurrently, a third finds the original', () => {
  const r = rig();
  r.add(1, 'a'); r.add(2, 'b'); r.add(3, 'c');
  assert.equal(r.escorts.start(1, HOME, HOME, NPC), 'forked');
  assert.equal(r.escorts.start(2, HOME, HOME, NPC), 'forked', 'the second player is not refused: they get their own');
  const ka = r.index.keyOf('a', HOME), kb = r.index.keyOf('b', HOME);
  assert.ok(ka && kb && ka !== kb, 'two forks, two phases');
  assert.equal(r.route('a', HOME), ka, 'a reaches their copy');
  assert.equal(r.route('b', HOME), kb, 'b reaches theirs');
  assert.equal(r.route('c', HOME), undefined, 'c reaches the original at home');
  assert.equal(r.variants.inCell(HOME).length, 2);
  assert.deepEqual(r.variants.inCell(HOME).map((v) => v.follow).sort(), [1, 2], 'each copy follows its own player');
  // The peer body: the original present only in the base phase; two escort rows carrying the order.
  const body: Record<string, unknown> = { cellKey: HOME, enabled: [], disabled: [], deaths: [] };
  withPeerVariants(body, r.variants.inCell(HOME), [ka!, kb!]);
  assert.deepEqual(body['phaseRefs'], { [NPC]: ['base'] });
  assert.equal((body['variants'] as { follow: number }[]).length, 2);
  assert.equal(r.escorts.start(1, HOME, HOME, NPC), 'already', 'a re-issued order is the same escort');
  assert.equal(r.variants.size, 2);
});

test('crossing cells: re-homed under the key there (not dropped), quiet facts, others unaffected; relog keeps the destination', () => {
  const r = rig();
  const a = r.add(1, 'a'); r.add(2, 'b'); r.add(3, 'c');
  r.escorts.start(1, HOME, HOME, NPC);
  r.escorts.start(2, HOME, HOME, NPC);
  const ka = r.index.keyOf('a', HOME)!;
  a.cellKey = INSIDE; // the player goes through the door first
  assert.equal(r.escorts.onCellChange(9, HOME, NPC, ka, INSIDE, { x: 1, y: 2, z: 3, rotZ: 0.25 }), true);
  const kIn = r.index.keyOf('a', INSIDE)!;
  assert.ok(kIn, 'a now holds a key inside');
  assert.deepEqual(r.rehomes, [{ peer: 9, from: HOME, to: INSIDE, toPhase: kIn }]);
  const v = r.variants.get(INSIDE, NPC, kIn)!;
  assert.ok(v && v.kind === 'escort' && v.from === HOME && v.follow === 1, 'same escort copy, filed inside');
  assert.equal(r.route('a', INSIDE), kIn);
  assert.equal(r.route('b', HOME), r.index.keyOf('b', HOME), "b's escort still at home");
  assert.equal(r.route('c', HOME), undefined);
  assert.deepEqual(r.fact('a'), { t: 'moved', cell: INSIDE, pos: [1, 2, 3], rot: [0, 0, 0.25], id: r.escorts.of('a', NPC)!.id });
  assert.ok(r.quietWrites.every((q) => q), 'the escort bookkeeping never pushes screen deltas');
  // Not swept by the fight forks' stale pass: an escort's forked id is owned.
  const forks = new PhaseForks({ player: () => undefined, online: () => r.players.values(), facts: () => undefined,
    allFacts: (c) => r.facts.get(c), writeFacts: () => { throw new Error('swept an escort'); }, keyOf: () => undefined,
    wantedKeyOf: () => undefined, requestVariant: () => ({ ok: true }), retireVariant: () => true, variantState: () => undefined,
    isStory: () => false, licensed: () => false, ownsId: (id) => r.escorts.owns(id) });
  assert.equal(forks.sweep(), 0);
});

// OT3-1063 finding 342: a quest stage mid-escort that writes another fact of the escorting
// character in the cell the copy walks in (a stage Disable/Enable there) moves their peer key.
// The escort copy stayed filed under the OLD key: on the peer it was in another phase than its
// player (AI and contact phase-filtered: it stopped following), and on their screen the NPC was
// gone (the copy streams under the old key, the original stays hidden by their escort fact).
test('a stage write mid-escort moves the escort copy to the members\' new key in that cell', () => {
  const r = rig();
  const a = r.add(1, 'a');
  r.escorts.start(1, HOME, HOME, NPC);
  const k = r.index.keyOf('a', HOME)!;
  a.cellKey = INSIDE;
  r.escorts.onCellChange(9, HOME, NPC, k, INSIDE, { x: 1, y: 2, z: 3, rotZ: 0 });
  const kIn = r.index.keyOf('a', INSIDE)!;
  r.rehomes.length = 0;
  r.write('a', INSIDE, 'c:900:1', { t: 'disabled' }); // the quest's stage Disables someone inside
  const kNew = r.index.keyOf('a', INSIDE)!;
  assert.notEqual(kNew, kIn, 'the stage moved their key');
  r.escorts.rekeyCell(INSIDE); // server.ts changeFact, at the write (the 2 s sweep also does it)
  assert.equal(r.route('a', INSIDE), kNew, 'their requests reach the escort copy under the new key');
  assert.equal(r.variants.get(INSIDE, NPC, kIn), undefined);
  assert.deepEqual(r.rehomes, [{ peer: 9, from: INSIDE, to: INSIDE, toPhase: kNew }], 'the holder re-tags the body');
  assert.equal(r.escorts.size, 1, 'the escort goes on');
  assert.equal(r.escorts.all()[0]!.phase, kNew);
  r.escorts.sweep();
  assert.equal(r.rehomes.length, 1, 'the sweep finds nothing more to do');
  const server = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
  srcMatch(server, /forks\.rekeyCell\(ck\); escorts\.rekeyCell\(ck, walk\);/, 'changeFact re-keys escorts at the write');
  srcMatch(server, /holderOf: \(cellKey\) => world\.holderOf\(cellKey\), \/\/ OT3-1063 finding 342/, 'the escort deps name the holder');
});

test('arrival: the quest positions the NPC -> the escort ends, the copy goes, the at-rest fact stays (relog/restart safe)', () => {
  const r = rig();
  const a = r.add(1, 'a');
  r.escorts.start(1, HOME, HOME, NPC);
  const k = r.index.keyOf('a', HOME)!;
  a.cellKey = NEXT;
  r.escorts.onCellChange(9, HOME, NPC, k, NEXT, { x: 5, y: 5, z: 0, rotZ: 0 });
  // The capture of PositionCell writes the at-rest fact (no id) for the causer.
  r.facts.get('a')![HOME]![NPC] = { t: 'moved', cell: '0,0', pos: [7, 7, 7], rot: [0, 0, 0] };
  r.moved.invalidate('a'); r.index.forget('a');
  r.escorts.sweep();
  assert.equal(r.escorts.size, 0);
  assert.equal(r.variants.size, 0, 'the escort copy is retired; the destination stands its at-rest copy');
  assert.deepEqual(r.moved.into('a', '0,0')?.map((x) => x.refKey), [NPC]);
  const fresh = new MovedIndex((c) => r.facts.get(c)); // a restart rebuilds the same answer
  assert.equal(fresh.homeOf('a', '0,0', NPC), HOME);
});

test('arrival by order: "AiWander" from the escorting script ends it where the escort was going', () => {
  const r = rig();
  const a = r.add(1, 'a');
  r.escorts.start(1, HOME, HOME, NPC, { x: 9000, y: 100, z: 0, duration: 0 });
  a.cellKey = NEXT;
  r.escorts.onCellChange(9, HOME, NPC, r.index.keyOf('a', HOME)!, NEXT, { x: 5, y: 5, z: 0, rotZ: 0.1 });
  assert.equal(r.escorts.orderOnEscorted('a', NPC), true);
  assert.deepEqual(r.fact('a'), { t: 'moved', cell: NEXT, pos: [9000, 100, 0], rot: [0, 0, 0.1] });
  assert.equal(r.variants.size, 0);
  assert.equal(r.escorts.orderOnEscorted('a', NPC), false);
});

test('abandonment: away past the grace -> it stays at the last crossing point; never left home -> back home', () => {
  const r = rig();
  const a = r.add(1, 'a'); const b = r.add(2, 'b');
  r.escorts.start(1, HOME, HOME, NPC);
  r.escorts.start(2, HOME, HOME, NPC);
  a.cellKey = NEXT;
  r.escorts.onCellChange(9, HOME, NPC, r.index.keyOf('a', HOME)!, NEXT, { x: 5, y: 6, z: 7, rotZ: 0 });
  a.cellKey = 'far'; b.cellKey = 'far';
  r.escorts.sweep();
  r.tick(ESCORT_GRACE_MS - 1);
  r.escorts.sweep();
  assert.equal(r.escorts.size, 2, 'inside the grace');
  r.tick(2);
  r.escorts.sweep();
  assert.equal(r.escorts.size, 0);
  assert.deepEqual(r.fact('a'), { t: 'moved', cell: NEXT, pos: [5, 6, 7], rot: [0, 0, 0] }, 'a: where it was left');
  assert.equal(r.fact('b'), undefined, 'b: never left home -> the fork is dropped, home again');
  assert.equal(r.variants.size, 0);
  // Coming back within the grace resets it.
  const r2 = rig(); const c = r2.add(1, 'c');
  r2.escorts.start(1, HOME, HOME, NPC);
  c.cellKey = 'far'; r2.escorts.sweep(); r2.tick(ESCORT_GRACE_MS / 2);
  c.cellKey = HOME; r2.escorts.sweep(); r2.tick(ESCORT_GRACE_MS);
  r2.escorts.sweep();
  assert.equal(r2.escorts.size, 1);
});

test('restart: escorts are gone; a stale escort id on a moved fact is dropped (stays there), a stale forked is the fork sweep\'s', () => {
  const r = rig();
  r.add(1, 'a');
  r.facts.set('a', { [HOME]: { [NPC]: { t: 'moved', cell: NEXT, pos: [1, 1, 1], rot: [0, 0, 0], id: 'deadbeef' } } });
  r.escorts.sweep();
  assert.deepEqual(r.fact('a'), { t: 'moved', cell: NEXT, pos: [1, 1, 1], rot: [0, 0, 0] });
  // The player talks to it there: the script re-orders the follow -> a new escort from there.
  r.moved.invalidate('a'); r.index.forget('a');
  r.players.get(1)!.cellKey = NEXT;
  assert.equal(r.escorts.start(1, HOME, NEXT, NPC), 'forked');
  const k = r.index.keyOf('a', NEXT)!;
  const v = r.variants.get(NEXT, NPC, k)!;
  assert.ok(v.from === HOME && v.pose!.x === 1 && v.kind === 'escort', 'stood up where it was left, escorting');
});

test('death of the copy: dead for the escort only', () => {
  const r = rig();
  r.add(1, 'a'); r.add(2, 'b');
  r.escorts.start(1, HOME, HOME, NPC);
  const k = r.index.keyOf('a', HOME)!;
  assert.equal(r.escorts.onDeath({ cellKey: HOME, refKey: NPC, phase: k, witnesses: [1], deathNo: 1 }), true);
  assert.deepEqual(r.fact('a'), { t: 'dead' });
  assert.equal(r.fact('b'), undefined);
  assert.equal(r.escorts.onDeath({ cellKey: HOME, refKey: NPC, phase: 'x', witnesses: [], deathNo: 1 }), false);
});

test('cap: no slot -> refused, nothing written, told once, retry works once there is room', () => {
  let room = false;
  const r = rig({ room: () => room });
  r.add(1, 'a');
  assert.equal(r.escorts.start(1, HOME, HOME, NPC), 'capped');
  assert.equal(r.fact('a'), undefined);
  assert.equal(r.variants.size, 0);
  assert.deepEqual(r.told, [[1, ESCORT_REFUSED_TEXT]]);
  r.escorts.start(1, HOME, HOME, NPC);
  assert.equal(r.told.length, 1, 'told once per 10 s');
  room = true;
  assert.equal(r.escorts.start(1, HOME, HOME, NPC), 'forked', 'the script\'s next order succeeds');
});

test('party: the sharers escort one copy together; a member who holds a different fact stays out', () => {
  const r = rig({ party: { a: ['b', 'c'] } });
  r.add(1, 'a'); r.add(2, 'b'); r.add(3, 'c');
  r.facts.set('c', { [HOME]: { [NPC]: { t: 'dead' } } });
  r.index.forget('c');
  assert.equal(r.escorts.start(1, HOME, HOME, NPC), 'forked');
  assert.equal(r.index.keyOf('a', HOME), r.index.keyOf('b', HOME), 'one fork, one phase for the party');
  assert.equal(r.variants.size, 1);
  assert.equal(r.escorts.start(2, HOME, HOME, NPC), 'already', "b's script re-ordering is the same escort");
  assert.deepEqual(r.fact('c'), { t: 'dead' });
});

// OT3-1063 (finding 496): a friend who only walks along with a party member's escort, their own journal
// without that quest, was a full member of it: at the end the giver stood at the destination (or was
// dead) in THEIR world for good. mv_slavemule's Rabinna: the friend's own quest orders her to follow in
// Hla Oad, she is `moved` to Ebonheart for them, so start() answered `refused` for ever. The NPC is
// home again in their world once they have left it (not before: a party that follows the friend's
// world still needs it standing there for the quest holder's last line).
test('finding 496: a friend not on the quest gets the NPC back at home after the escort, and can start their own', () => {
  const offQuest = new Set(['b']);
  const r = rig({ party: { a: ['b'] }, offQuest });
  const a = r.add(1, 'a'), b = r.add(2, 'b');
  assert.equal(r.escorts.start(1, HOME, HOME, NPC), 'forked');
  a.cellKey = b.cellKey = INSIDE;
  r.escorts.onCellChange(9, HOME, NPC, r.index.keyOf('a', HOME)!, INSIDE, { x: 1, y: 2, z: 3, rotZ: 0 });
  r.escorts.sweep();
  assert.equal(r.escorts.of('b', NPC)?.members.length, 2, 'they walk it together');
  r.escorts.orderOnEscorted('a', NPC);
  r.escorts.sweep();
  assert.equal(r.fact('b')?.t, 'moved', 'beside it nothing vanishes');
  b.cellKey = HOME;
  r.escorts.sweep();
  assert.equal(r.fact('b'), undefined, "home again in the friend's world");
  assert.equal(r.fact('a')?.t, 'moved', "the quest holder's own world keeps the arrival");
  assert.equal(r.escorts.start(2, HOME, HOME, NPC), 'forked', "the friend's own escort starts");
});

test('finding 496: the escorted NPC dies: a friend not on the quest does not lose the giver; one on it does', () => {
  const r = rig({ party: { a: ['b', 'c'] }, offQuest: new Set(['b']) });
  r.add(1, 'a'); const b = r.add(2, 'b'), c = r.add(3, 'c');
  r.escorts.start(1, HOME, HOME, NPC);
  const phase = r.index.keyOf('a', HOME)!;
  assert.equal(r.escorts.guestOf('b', HOME, NPC, phase), true, 'no tally and no OnDeath for the guest');
  assert.equal(r.escorts.guestOf('c', HOME, NPC, phase), false);
  assert.deepEqual(r.escorts.walkersOf({ cellKey: HOME, refKey: NPC, phase }), { id: r.escorts.of('a', NPC)!.id, chars: ['a', 'c'], owner: 'a', home: HOME }, 'finding 645: the body is theirs to loot, not the guest\'s');
  assert.equal(r.escorts.onDeath({ cellKey: HOME, refKey: NPC, phase, witnesses: [1, 2, 3], deathNo: 1 }), true);
  r.escorts.sweep();
  assert.deepEqual(r.fact('b'), { t: 'dead' }, 'the body lies there while they stand by it');
  b.cellKey = c.cellKey = INSIDE;
  r.escorts.sweep();
  assert.equal(r.fact('b'), undefined, 'the giver is alive at home for the friend');
  assert.deepEqual(r.fact('c'), { t: 'dead' }, 'a member on the quest failed it too');
  assert.deepEqual(r.fact('a'), { t: 'dead' });
});

test('finding 2265: a friend who only came along, and struck: the death is theirs too, and it stays theirs', () => {
  const r = rig({ party: { a: ['b', 'c'] }, offQuest: new Set(['b', 'c']) });
  r.add(1, 'a'); const b = r.add(2, 'b'), c = r.add(3, 'c');
  r.escorts.start(1, HOME, HOME, NPC);
  const phase = r.index.keyOf('a', HOME)!;
  assert.deepEqual(r.escorts.walkersOf({ cellKey: HOME, refKey: NPC, phase, struck: [2] })?.chars, ['a', 'b'], 'and the body');
  assert.equal(r.escorts.onDeath({ cellKey: HOME, refKey: NPC, phase, witnesses: [1, 2], struck: [2], deathNo: 1 }), true);
  b.cellKey = c.cellKey = INSIDE;
  r.escorts.sweep();
  assert.deepEqual(r.fact('b'), { t: 'dead' });
  assert.equal(r.fact('c'), undefined, 'who only stood by has it alive at home');
});

test('finding 2265: a friend who came along and has the quest by now: the death is theirs, and it stays theirs', () => {
  const offQuest = new Set(['b', 'c']);
  const r = rig({ party: { a: ['b', 'c'] }, offQuest });
  const all = [r.add(1, 'a'), r.add(2, 'b'), r.add(3, 'c')];
  r.escorts.start(1, HOME, HOME, NPC);
  for (const p of all) p.cellKey = INSIDE;
  r.escorts.onCellChange(9, HOME, NPC, r.index.keyOf('a', HOME)!, INSIDE, { x: 1, y: 2, z: 3, rotZ: 0 });
  offQuest.delete('c'); // the line is theirs now; the mark of the guest is still on their record
  const phase = r.index.keyOf('a', INSIDE)!;
  assert.equal(r.escorts.onDeath({ cellKey: INSIDE, refKey: NPC, phase, witnesses: [1, 2, 3], deathNo: 1 }), true);
  for (const p of all) p.cellKey = HOME;
  r.escorts.sweep(); r.escorts.sweep();
  assert.deepEqual(r.fact('c'), { t: 'dead' }, 'on the quest: dead for them, wherever they go');
  assert.equal(r.fact('b'), undefined, 'only along: alive at its place again');
});

test('finding 496: a restart mid-escort, a quest taken meanwhile, and a kill of their own', () => {
  const offQuest = new Set(['b', 'c', 'd']);
  const r = rig({ party: { a: ['b', 'c', 'd'] }, offQuest });
  const all = [r.add(1, 'a'), r.add(2, 'b'), r.add(3, 'c'), r.add(4, 'd')];
  r.escorts.start(1, HOME, HOME, NPC);
  for (const p of all) p.cellKey = INSIDE;
  r.escorts.onCellChange(9, HOME, NPC, r.index.keyOf('a', HOME)!, INSIDE, { x: 1, y: 2, z: 3, rotZ: 0 });
  const after = new EscortForks(r.deps); // the server restarted: no escort lives, the records do
  after.sweep();
  assert.equal(r.fact('b')?.t, 'moved');
  offQuest.delete('c'); // took the quest beside it
  r.write('d', HOME, NPC, { t: 'dead' }); // killed it themselves afterwards
  for (const p of all.slice(1)) p.cellKey = HOME;
  after.sweep(); after.sweep();
  assert.equal(r.fact('b'), undefined, 'released after a restart as well');
  assert.equal(r.fact('c')?.t, 'moved', 'on the quest by now: it stays where it is');
  assert.deepEqual(r.fact('d'), { t: 'dead' }, 'their own kill is not undone');
  assert.deepEqual([...r.guests.values()].flatMap((g) => Object.keys(g)), [], 'no mark is left');
});

test('finding 210: the copy follows the leader again after a relog, or a member when the leader logs out', () => {
  const r = rig({ party: { a: ['b'] } });
  r.add(1, 'a'); r.add(2, 'b');
  assert.equal(r.escorts.start(1, HOME, HOME, NPC), 'forked');
  const k = r.index.keyOf('a', HOME)!;
  // a relogs: session 1 gone, session 11 is the same character
  r.players.delete(1); r.add(11, 'a');
  r.escorts.sweep();
  assert.equal(r.variants.get(HOME, NPC, k)!.follow, 11, 'the copy follows the relogged leader');
  // a logs out; b walks on beside the copy
  r.players.delete(11);
  r.escorts.sweep();
  assert.equal(r.variants.get(HOME, NPC, k)!.follow, 2, 'the party member takes the escort on');
  assert.equal(r.escorts.of('b', NPC)!.playerId, 2);
});

test('finding 296: the leader dies mid-escort and respawns far away; the member beside the copy walks it on', () => {
  const r = rig({ party: { a: ['b'] } });
  r.add(1, 'a'); r.add(2, 'b');
  assert.equal(r.escorts.start(1, HOME, HOME, NPC), 'forked');
  const k = r.index.keyOf('a', HOME)!;
  // a dies: the body lies beside the copy through the death wait, which keeps following it
  r.tick(60_000); r.escorts.sweep();
  assert.equal(r.variants.get(HOME, NPC, k)!.follow, 1, 'a body beside the copy is still the leader');
  // the respawn puts a (same session) at the respawn point, far from the copy; b is beside it
  r.players.get(1)!.cellKey = 'Seyda Neen, Census and Excise Office';
  r.escorts.sweep();
  assert.equal(r.variants.get(HOME, NPC, k)!.follow, 1, 'a brief absence (a door crossing) does not hand it over');
  for (let i = 0; i < 10; i++) { r.tick(2_000); r.escorts.sweep(); }
  assert.equal(r.variants.get(HOME, NPC, k)!.follow, 2, 'the member beside the copy takes the escort on');
  assert.equal(r.escorts.of('b', NPC)!.playerId, 2);
  assert.ok(r.escorts.of('a', NPC), 'a is still a member of the escort');
});

test('not phase-relevant: no fork (the shared one-owner follower claim decides)', () => {
  const r = rig();
  r.add(1, 'a');
  assert.equal(r.escorts.start(1, HOME, HOME, MERC), 'not_relevant');
  assert.equal(r.escorts.start(1, HOME, HOME, 'n:5'), 'not_relevant');
  assert.equal(r.variants.size, 0);
});

// ---------------------------------------------------------------- ScriptOrders wiring

interface Sent { name: string; body: Record<string, JsLike> }
function fp(id: number, name: string, system = false): Player & { sent: Sent[] } {
  const sent: Sent[] = [];
  return { id, name, charId: `char-${name}`, cellKey: HOME, system, sent,
    peer: { sendEvent: (n: string, b: Record<string, JsLike>) => { sent.push({ name: n, body: b }); } } } as unknown as Player & { sent: Sent[] };
}
const ref = (key: string): ObjRef => ({ kind: 'ref', index: Number(key.split(':')[1]), contentFile: 0, key });

test('ScriptOrders: a phase-relevant follow forks (never claimed, never forwarded); capped is refused and told; others claim as before', async () => {
  const peer = fp(100, 'peer', true);
  const players = new Map<number, Player & { sent: Sent[] }>([[100, peer]]);
  const claims: string[] = [];
  let outcome: 'forked' | 'already' | 'capped' | 'refused' | 'not_relevant' = 'forked';
  const ended = new Set<string>();
  const deps: ScriptOrderDeps = {
    holderOf: () => 100, player: (id) => players.get(id), phaseRefused: () => true, // the original is absent for an escorter
    claimFollow: async (p, r) => { claims.push(`${p.charId}|${r.key}`); return 'ok'; },
    escort: (_p, r) => (r.key === NPC ? outcome : 'not_relevant'),
    variantRoute: (_p, _c, refKey) => (refKey === NPC ? 'K' : undefined),
    escortOrderEnd: (p, refKey) => { if (refKey !== NPC) return false; ended.add(p.charId); return true; },
  };
  const orders = new ScriptOrders(deps);
  const a = fp(1, 'a'); players.set(1, a);
  const follow = (key: string) => ({ kind: 'ai', cellKey: HOME, ref: ref(key), args: { package: 'follow', target: 'player', order: true } as Record<string, JsLike> });
  assert.equal(await orders.handle(a, follow(NPC)), 'escort_forked');
  assert.equal(peer.sent.length, 0, 'nothing reaches the shared original');
  assert.deepEqual(claims, []);
  const b = fp(2, 'b'); players.set(2, b);
  outcome = 'capped';
  assert.equal(await orders.handle(b, follow(NPC)), 'escort_capped');
  assert.deepEqual(b.sent.map((s) => s.body['why']), ['escort_capped']);
  // A non-follow order on the escorted NPC ends the escort and is not forwarded.
  assert.equal(await orders.handle(a, { kind: 'ai', cellKey: HOME, ref: ref(NPC), args: { package: 'wander', range: 0, duration: 0, order: true } }), 'escort_ended');
  assert.ok(ended.has('char-a'));
  // Any other order on their copy carries vphase to the holder.
  deps.escortOrderEnd = () => false;
  assert.equal(await orders.handle(a, { kind: 'aisetting', cellKey: HOME, ref: ref(NPC), args: { op: 'set', setting: 'hello', value: 0, order: true } }), 'forwarded');
  assert.equal(peer.sent.at(-1)!.body['vphase'], 'K');
  // A non-phase-relevant follower: today's shared claim (phaseRefused true would refuse it first,
  // so give it a present ref).
  deps.phaseRefused = () => false;
  assert.equal(await orders.handle(a, follow(MERC)), 'forwarded');
  assert.deepEqual(claims, [`char-a|${MERC}`]);
  assert.equal(peer.sent.at(-1)!.body['vphase'], undefined);
});

// OT3-323: staff end a stuck escort (/forks end <id> [here]).
test('staffEnd: the copy is retired; the NPC goes home for the members, or stays where it stands with `here`', () => {
  for (const here of [false, true]) {
    const r = rig();
    const a = r.add(1, 'a');
    r.escorts.start(1, HOME, HOME, NPC);
    const k = r.index.keyOf('a', HOME)!;
    a.cellKey = NEXT;
    r.escorts.onCellChange(9, HOME, NPC, k, NEXT, { x: 5, y: 6, z: 7, rotZ: 0 });
    const id = r.escorts.of('a', NPC)!.id;
    assert.equal(r.escorts.staffEnd('nope', 'Adm', here), undefined);
    const out = r.escorts.staffEnd(id, 'Adm', here)!;
    assert.deepEqual(out, { cellKey: NEXT, home: HOME, members: 1, at: here ? NEXT : HOME });
    assert.equal(r.escorts.size, 0);
    assert.equal(r.variants.size, 0, 'the peer copy is retired');
    assert.deepEqual(r.fact('a'), here ? { t: 'moved', cell: NEXT, pos: [5, 6, 7], rot: [0, 0, 0] } : undefined);
  }
});
