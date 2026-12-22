// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 414: an escort abandoned past ESCORT_GRACE_MS (a long Recall trip) ended as an
// at-rest NPC, and only a fresh dialogue order could start it again. many retail escort NPCs
// issue AiFollow once (Paur Maston's "dangerous trip", Reeh-Jah's "must get home", Viatrix
// Petilia ...): after the stage is set the topic no longer re-orders, so the quest could never be
// finished. Vanilla keeps the AiFollow package: the NPC waits where it was left and follows again
// when the player comes back. The escort now waits and re-attaches when a member returns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PhaseIndex, type CellFacts, type Fact } from '../src/phase/facts';
import { MovedIndex, touchedDestinations } from '../src/phase/relocate';
import { walked } from '../src/phase/layers';
import { VariantRegistry } from '../src/phase/variants';
import { EscortForks, ESCORT_GRACE_MS, REATTACH_RETRY_MS, type EscortDeps, type EscortWait } from '../src/phase/escort';

const HOME = '-3,-2';
const NEXT = '-3,-1';
const NPC = 'c:777:0';
interface P { id: number; charId: string; cellKey: string }

function rig(opts: { room?: () => boolean } = {}) {
  const facts = new Map<string, Record<string, CellFacts>>();
  const players = new Map<number, P>();
  let clock = 1_000_000;
  const moved = new MovedIndex((c) => facts.get(c));
  const members = () => [...players.values()];
  const index = new PhaseIndex({ facts: (c) => facts.get(c), members, visible: (at, c) => at === c,
    arrivals: (c, cell) => moved.into(c, cell), arrivalCells: (c) => moved.cells(c) });
  const variants = new VariantRegistry();
  const waits = new Map<string, Record<string, EscortWait>>();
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
    writeFacts: (cs, cell, ref, f) => { for (const c of cs) write(c, cell, ref, walked(facts.get(c)?.[cell]?.[ref], f)); return true; },
    keyOf: (c, cell) => index.keyOf(c, cell),
    wantedKeyOf: (c, cell) => index.wantedKeyOf(c, cell),
    hasRoom: () => opts.room?.() ?? true,
    isPhaseRef: (_h, ref) => ref === NPC,
    requestVariant: (cell, ref, phase, o) => { const r = variants.request(cell, ref, phase, o); return r.ok ? { ok: true } : { ok: false, reason: r.reason }; },
    retireVariant: (cell, ref, phase) => variants.retire(cell, ref, phase) !== undefined,
    rehomeVariant: (_p, from, ref, phase, to, toPhase, pose) => variants.rehome(from, ref, phase, to, toPhase, pose) !== undefined,
    variantState: (cell, ref, phase) => variants.get(cell, ref, phase)?.state,
    near: (c, cell) => members().some((p) => p.charId === c && p.cellKey === cell),
    holderOf: () => 9,
    waits: (c) => waits.get(c),
    setWait: (c, ref, w) => { const all = { ...waits.get(c) }; if (w) all[ref] = w; else delete all[ref]; waits.set(c, all); },
    now: () => clock,
  };
  let escorts = new EscortForks(deps);
  const add = (id: number, charId: string, cellKey = HOME) => { const p = { id, charId, cellKey }; players.set(id, p); return p; };
  return { facts, players, get escorts() { return escorts; }, restart: () => { escorts = new EscortForks(deps); variants.clear(); }, waits, write, variants, index, add, tick: (ms: number) => { clock += ms; }, fact: (c: string) => facts.get(c)?.[HOME]?.[NPC] };
}

const ESC = { x: 100, y: 200, z: 300, duration: 0 };

test('finding 414: an escort abandoned in another cell waits there and follows again when its player returns', () => {
  const r = rig();
  const a = r.add(1, 'a');
  assert.equal(r.escorts.start(1, HOME, HOME, NPC, ESC), 'forked');
  a.cellKey = NEXT;
  r.escorts.onCellChange(9, HOME, NPC, r.index.keyOf('a', HOME)!, NEXT, { x: 5, y: 6, z: 7, rotZ: 0 });
  a.cellKey = 'far'; // Recall to Vivec
  r.escorts.sweep(); r.tick(ESCORT_GRACE_MS + 1); r.escorts.sweep();
  assert.equal(r.escorts.size, 0, 'abandoned: the copy is retired');
  assert.equal(r.fact('a')?.t, 'moved', 'it stands where it was left');
  r.tick(3_600_000);
  r.escorts.sweep();
  assert.equal(r.escorts.size, 0, 'still waiting while nobody is there');
  // The player walks back (a relog gives a new session id).
  r.players.delete(1);
  r.add(7, 'a', NEXT);
  r.escorts.sweep();
  const e = r.escorts.of('a', NPC);
  assert.ok(e, 'the escort re-attached with no dialogue');
  assert.equal(e!.playerId, 7);
  assert.deepEqual(e!.escortTo, ESC, 'the AiEscort destination is kept');
  const v = r.variants.get(NEXT, NPC, r.index.keyOf('a', NEXT)!);
  assert.ok(v && v.follow === 7, 'the copy follows the returning player');
});

test('finding 414: an escort abandoned at home re-attaches there; a quest order or a changed fact cancels the wait', () => {
  const r = rig();
  const a = r.add(1, 'a');
  r.escorts.start(1, HOME, HOME, NPC);
  a.cellKey = 'far';
  r.escorts.sweep(); r.tick(ESCORT_GRACE_MS + 1); r.escorts.sweep();
  assert.equal(r.fact('a'), undefined);
  a.cellKey = HOME;
  r.escorts.sweep();
  assert.ok(r.escorts.of('a', NPC), 'back home: it follows again');
  // A "wait here" order (AiWander from the quest's dialogue) ends the escort for good.
  assert.equal(r.escorts.orderOnEscorted('a', NPC), true);
  a.cellKey = 'far'; r.escorts.sweep(); a.cellKey = HOME; r.escorts.sweep();
  assert.equal(r.escorts.of('a', NPC), undefined, 'an ended (not abandoned) escort never re-attaches');
  // Abandoned, then the order arrives while it waits: the wait is cancelled.
  r.escorts.start(1, HOME, HOME, NPC);
  a.cellKey = 'far'; r.escorts.sweep(); r.tick(ESCORT_GRACE_MS + 1); r.escorts.sweep();
  assert.equal(r.escorts.orderOnEscorted('a', NPC), false, 'no running escort');
  a.cellKey = HOME; r.escorts.sweep();
  assert.equal(r.escorts.of('a', NPC), undefined, 'the order cancelled the wait');
  r.write('a', HOME, NPC, undefined); // (each block starts from the NPC at home)
  // Abandoned, then the quest moved or killed the NPC: the fact changed, no re-attach.
  r.escorts.start(1, HOME, HOME, NPC);
  a.cellKey = 'far'; r.escorts.sweep(); r.tick(ESCORT_GRACE_MS + 1); r.escorts.sweep();
  r.write('a', HOME, NPC, { t: 'dead' });
  a.cellKey = HOME; r.escorts.sweep();
  assert.equal(r.escorts.of('a', NPC), undefined, 'a dead NPC does not follow');
});

test('finding 414: a restart (every escort gone) and a logout keep the wait', () => {
  const r = rig();
  const a = r.add(1, 'a');
  r.escorts.start(1, HOME, HOME, NPC, ESC);
  a.cellKey = NEXT;
  r.escorts.onCellChange(9, HOME, NPC, r.index.keyOf('a', HOME)!, NEXT, { x: 5, y: 6, z: 7, rotZ: 0 });
  r.restart();
  r.escorts.sweep();
  assert.deepEqual(r.escorts.of('a', NPC)?.escortTo, ESC, 'resumed after the restart');
  // Logout: their facts are unloaded, the escort ends with nobody in it; the stored wait stays.
  const doc = r.facts.get('a')!; const w = r.waits.get('a')!;
  r.players.delete(1); r.facts.delete('a'); r.waits.delete('a');
  r.escorts.sweep();
  assert.equal(r.escorts.size, 0);
  r.facts.set('a', doc); r.waits.set('a', w); r.index.forget('a');
  r.add(8, 'a', NEXT);
  r.escorts.sweep();
  assert.equal(r.escorts.of('a', NPC)?.playerId, 8, 'resumed after the relog');
});

test('finding 414: the client reporting an at-rest puppet does not cancel the wait; arrival and a lost copy', () => {
  const r = rig();
  const a = r.add(1, 'a');
  r.escorts.start(1, HOME, HOME, NPC);
  a.cellKey = 'far'; r.escorts.sweep(); r.tick(ESCORT_GRACE_MS + 1); r.escorts.sweep();
  assert.equal(r.escorts.orderOnEscorted('a', NPC, false), false);
  a.cellKey = HOME; r.escorts.sweep();
  assert.ok(r.escorts.of('a', NPC), 'still waiting, so it follows again');
  // The copy is lost on the peer: not stood up again every 2 s.
  r.variants.clear(); r.escorts.sweep(); r.escorts.sweep();
  assert.equal(r.escorts.size, 0);
  r.tick(REATTACH_RETRY_MS + 1); r.escorts.sweep();
  assert.equal(r.escorts.size, 1);
  // The quest positions the NPC: arrived, nothing waits.
  r.write('a', HOME, NPC, { t: 'moved', cell: NEXT, pos: [9, 9, 9], rot: [0, 0, 0] });
  a.cellKey = NEXT; r.escorts.sweep(); r.escorts.sweep();
  assert.equal(r.escorts.size, 0);
  assert.equal(r.waits.get('a')?.[NPC], undefined);
});

test('finding 515: an escort refused because the town is full starts by itself when a slot frees (the dialogue orders it once)', () => {
  let room = false;
  const r = rig({ room: () => room });
  const a = r.add(1, 'a');
  assert.equal(r.escorts.start(1, HOME, HOME, NPC, ESC), 'capped');
  assert.equal(r.fact('a'), undefined, 'nothing written yet');
  r.tick(REATTACH_RETRY_MS + 1); r.escorts.sweep();
  assert.equal(r.escorts.size, 0, 'still full');
  room = true;
  a.cellKey = 'far';
  r.tick(REATTACH_RETRY_MS + 1); r.escorts.sweep();
  assert.equal(r.escorts.size, 0, 'not while they are away');
  a.cellKey = HOME;
  r.tick(REATTACH_RETRY_MS + 1); r.escorts.sweep();
  assert.deepEqual(r.escorts.of('a', NPC)?.escortTo, ESC, 'the NPC follows after all, to the same place');
  // A later order to that NPC (wait here) while refused forgets it.
  const q = rig({ room: () => room });
  room = false;
  q.add(1, 'a');
  q.escorts.start(1, HOME, HOME, NPC);
  q.escorts.orderOnEscorted('a', NPC);
  room = true;
  q.tick(REATTACH_RETRY_MS + 1); q.escorts.sweep();
  assert.equal(q.escorts.size, 0);
});
