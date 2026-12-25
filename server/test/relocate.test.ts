// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-271 (P9): an NPC a quest moved to another cell, at rest. The destination index, the
// viewer body's `foreign` section (the NPC stands in the destination for the character, is
// hidden at home; everyone else the reverse), the destination peer key and its at-rest variant
// row (from / pose), routing of requests that name the original with the DESTINATION's cell key,
// relog / restart (the index rebuilds from the stored facts), and byte-identical bodies with no
// facts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PhaseIndex, applyViewerFacts, overlayOf, peerKeyOf, peerKeyOfOverlay, validFact, type CellFacts, type Fact } from '../src/phase/facts';
import { MovedIndex, arrivalsOf, foreignOf, touchedDestinations } from '../src/phase/relocate';
import { VariantRegistry, withPeerVariants, variantTagSets } from '../src/phase/variants';
import { peerPhaseView } from '../src/phase/peertags';
import { cellStateBody } from '../src/core/worldstate';
import { emptyCellDoc } from '../src/persist/cellstore';

const HOME = 'Vivec, Arena';
const DEST = '2,-9';
const MEHRA = 'c:812:0';
const moved = (cell = DEST, extra: Partial<Extract<Fact, { t: 'moved' }>> = {}): Fact =>
  ({ t: 'moved', cell, pos: [100, 200, 300], rot: [0, 0, 1.5], ...extra });

function store(init: Record<string, Record<string, CellFacts>> = {}) {
  const facts = new Map<string, Record<string, CellFacts>>(Object.entries(init));
  return {
    facts,
    of: (c: string) => facts.get(c),
    set: (c: string, cell: string, ref: string, f: Fact | undefined) => {
      const all = facts.get(c) ?? {};
      if (f) (all[cell] ??= {})[ref] = f;
      else if (all[cell]) { delete all[cell][ref]; if (Object.keys(all[cell]).length === 0) delete all[cell]; }
      facts.set(c, all);
    },
  };
}

test('pure: arrivals by destination, foreign rows, touched destinations, validFact id', () => {
  const m = arrivalsOf({ [HOME]: { [MEHRA]: moved(), 'c:9:0': moved(HOME), 'c:10:0': { t: 'dead' } } });
  assert.deepEqual([...m.keys()], [DEST], 'a same-cell move is not an arrival elsewhere');
  assert.deepEqual(m.get(DEST), [{ refKey: MEHRA, from: HOME, pos: [100, 200, 300], rot: [0, 0, 1.5] }]);
  assert.deepEqual(foreignOf(m.get(DEST)), { [MEHRA]: { from: HOME, x: 100, y: 200, z: 300, rotZ: 1.5 } });
  assert.equal(foreignOf([]), undefined);
  assert.deepEqual(touchedDestinations(HOME, undefined, moved()), [DEST]);
  assert.deepEqual(touchedDestinations(HOME, moved('a'), moved('b')).sort(), ['a', 'b']);
  assert.deepEqual(touchedDestinations(HOME, moved(HOME), { t: 'dead' }), []);
  assert.ok(validFact(moved(DEST, { id: 'abc' })));
  assert.ok(!validFact({ ...moved(), id: '' }));
  assert.ok(!validFact({ ...moved(), id: 5 }));
});

test('MovedIndex: one rebuild per character until a fact changes; relog/restart rebuild from facts', () => {
  const s = store({ a: { [HOME]: { [MEHRA]: moved() } } });
  const idx = new MovedIndex(s.of);
  assert.equal(idx.into('a', DEST)?.length, 1);
  idx.into('a', DEST); idx.into('a', HOME); idx.cells('a'); idx.homeOf('a', DEST, MEHRA);
  assert.equal(idx.rebuilds, 1, 'reads are lookups, not rebuilds');
  assert.equal(idx.homeOf('a', DEST, MEHRA), HOME);
  assert.equal(idx.homeOf('a', HOME, MEHRA), undefined);
  assert.equal(idx.into('b', DEST), undefined, 'another character: nothing');
  s.set('a', HOME, MEHRA, moved('3,3'));
  assert.equal(idx.into('a', '3,3'), undefined, 'stale until invalidated (changeFact does it)');
  idx.invalidate('a');
  assert.equal(idx.into('a', '3,3')?.length, 1);
  assert.equal(idx.into('a', DEST), undefined);
  // Relog / a server restart: a new index over the same stored facts says the same.
  const again = new MovedIndex(s.of);
  assert.deepEqual(again.cells('a'), ['3,3']);
  idx.retain(new Set());
  assert.equal(idx.cachedCharacters, 0, 'offline characters are forgotten');
});

test('viewer bodies: the mover sees Mehra at the destination, not at home; others the reverse', () => {
  const s = store({ a: { [HOME]: { [MEHRA]: moved() } } });
  const idx = new MovedIndex(s.of);
  const body = (cell: string, c?: string) => cellStateBody(cell, emptyCellDoc(), [], false, c, undefined,
    c ? s.of(c)?.[cell] : undefined, c ? idx.into(c, cell) : undefined) as Record<string, unknown>;
  const aHome = body(HOME, 'a'), aDest = body(DEST, 'a');
  assert.ok((aHome['disabled'] as string[]).includes(MEHRA), 'hidden at home for the mover');
  assert.equal('foreign' in aHome, false);
  assert.deepEqual(aDest['foreign'], { [MEHRA]: { from: HOME, x: 100, y: 200, z: 300, rotZ: 1.5 } }, 'stands in the destination');
  const bHome = body(HOME, 'b'), bDest = body(DEST, 'b');
  assert.equal((bHome['disabled'] as string[]).includes(MEHRA), false, 'everyone else: at home');
  assert.equal('foreign' in bDest, false);
  // No facts at all: byte-identical to a body built without the new argument.
  assert.equal(JSON.stringify(bDest), JSON.stringify(cellStateBody(DEST, emptyCellDoc(), [], false, 'b')));
  const plain: Record<string, unknown> = { enabled: [], disabled: [], moved: {}, locks: {} };
  applyViewerFacts(DEST, plain, undefined, undefined);
  assert.deepEqual(plain, { enabled: [], disabled: [], moved: {}, locks: {} });
});

test('peer keys: the mover has a non-base key in the destination; an escort id makes it unique', () => {
  const rows = arrivalsOf({ [HOME]: { [MEHRA]: moved() } }).get(DEST)!;
  const o = overlayOf(undefined, DEST, rows);
  assert.deepEqual(o, { arrived: [MEHRA], at: [`${MEHRA}@100,200,300,150`] });
  // Finding 763: two characters whose quests put her in two places of the cell do not share a copy.
  const other = overlayOf(undefined, DEST, [{ ...rows[0]!, pos: [500, 200, 300] }]);
  assert.notEqual(peerKeyOfOverlay(o), peerKeyOfOverlay(other));
  assert.deepEqual(peerPhaseView({ enabled: [], disabled: [] }, { K: o })?.phaseRefs, {}, 'arrived alone tags nothing on the peer (as a fork id alone)');
  assert.equal(peerKeyOf({}, DEST), undefined);
  const escA = overlayOf(undefined, DEST, [{ ...rows[0]!, id: 'e1' }]);
  const escB = overlayOf(undefined, DEST, [{ ...rows[0]!, id: 'e2' }]);
  assert.deepEqual(escA, { arrived: [MEHRA], forked: ['e1'] });
  assert.notEqual(JSON.stringify(escA), JSON.stringify(escB));
  // Home: hidden (disabled) for the mover on the peer too.
  assert.deepEqual(overlayOf({ [MEHRA]: moved() }, HOME), { disabled: [MEHRA] });
});

test('PhaseIndex: destination demand and keys come from the arrivals; others stay base', () => {
  const s = store({ a: { [HOME]: { [MEHRA]: moved() } }, c: { [HOME]: { [MEHRA]: moved() } } });
  const idx = new MovedIndex(s.of);
  const members = [{ id: 1, charId: 'a', cellKey: DEST }, { id: 2, charId: 'b', cellKey: DEST }, { id: 3, charId: 'c', cellKey: DEST }];
  const pi = new PhaseIndex({ facts: s.of, members: () => members, visible: (at, c) => at === c,
    arrivals: (c, cell) => idx.into(c, cell), arrivalCells: (c) => idx.cells(c) });
  const ka = pi.keyOf('a', DEST);
  assert.ok(ka !== undefined, 'the mover has a key in the destination');
  assert.equal(pi.keyOf('b', DEST), undefined, 'a player without the fact: base');
  assert.equal(pi.keyOf('c', DEST), ka, 'two characters with the same relocation at rest share one phase');
  assert.notEqual(pi.viewerKeyOf('a', DEST), undefined, 'the viewer key follows the arrival too');
  assert.deepEqual(pi.overlays(DEST), { [ka!]: { arrived: [MEHRA], at: [`${MEHRA}@100,200,300,150`] } });
  // A move to another destination: invalidated entries re-derive.
  s.set('a', HOME, MEHRA, moved('5,5'));
  idx.invalidate('a'); pi.invalidate('a', DEST); pi.invalidate('a', '5,5');
  assert.equal(pi.keyOf('a', DEST), undefined);
  assert.ok(pi.keyOf('a', '5,5') !== undefined);
});

test('variants in a foreign cell: request, row (from/pose, no retag of anything here), stream set, routing by the destination key', () => {
  const r = new VariantRegistry();
  const res = r.request(DEST, MEHRA, 'K', { from: HOME, pose: { x: 1, y: 2, z: 3, rotZ: 0.5 }, kind: 'rest' });
  assert.ok(res.ok && res.created);
  assert.equal(r.route(DEST, MEHRA, 'K'), 'K', 'a K viewer naming the original with the DESTINATION cell key reaches the copy');
  assert.equal(r.route(HOME, MEHRA, 'K'), undefined, 'the home cell has no copy: the original there');
  assert.equal(r.route(DEST, MEHRA, undefined), undefined, 'a base viewer in the destination: nothing (the original is not here)');
  const body: Record<string, unknown> = { cellKey: DEST, enabled: [], disabled: [], deaths: [] };
  const inForce = withPeerVariants(body, r.inCell(DEST), ['K']);
  assert.equal(inForce.length, 1);
  assert.deepEqual(body['variants'], [{ ref: MEHRA, phase: 'K', from: HOME, pose: { x: 1, y: 2, z: 3, rotZ: 0.5 } }]);
  assert.equal('phaseRefs' in body, false, 'the original is not in this cell: nothing here is retagged');
  assert.deepEqual(variantTagSets(inForce), [['K']], 'streams under its own [K] set');
  const inactive: Record<string, unknown> = { cellKey: DEST, enabled: [], disabled: [] };
  assert.deepEqual(withPeerVariants(inactive, r.inCell(DEST), []), [], 'K not active here: not stood up');
  // A repeat with a new pose refreshes it in place.
  r.request(DEST, MEHRA, 'K', { pose: { x: 9, y: 9, z: 9, rotZ: 0 } });
  assert.equal(r.get(DEST, MEHRA, 'K')!.pose!.x, 9);
  assert.equal(r.size, 1);
});

test('variant re-home: same identity, new cell and phase, `from` keeps the home, a resting copy there is replaced', () => {
  const r = new VariantRegistry();
  r.request(HOME, MEHRA, 'K', { kind: 'escort', follow: 7 });
  r.request(DEST, MEHRA, 'K2', { from: HOME, kind: 'rest' });
  const v = r.rehome(HOME, MEHRA, 'K', DEST, 'K2', { x: 5, y: 6, z: 7, rotZ: 0 })!;
  assert.equal(v.cellKey, DEST);
  assert.equal(v.phase, 'K2');
  assert.equal(v.from, HOME);
  assert.equal(v.kind, 'escort', 'the escort body wins the slot');
  assert.equal(v.follow, 7);
  assert.equal(r.size, 1);
  assert.equal(r.get(HOME, MEHRA, 'K'), undefined);
  const back = r.rehome(DEST, MEHRA, 'K2', HOME, 'K3')!;
  assert.equal(back.from, undefined, 'back home: an ordinary variant again');
  assert.equal(r.rehome('nowhere', MEHRA, 'K', DEST, 'K'), undefined);
});
