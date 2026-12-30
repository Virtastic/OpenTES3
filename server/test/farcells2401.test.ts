// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2401: at every quest effect of anybody, and every two seconds, the server recounted every cell every
// character online had ever changed. It needs those in sight and those the simulator holds; the answers must stay the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PhaseIndex, type CellFacts, type Fact, type PhaseMember } from '../src/phase/facts';
import { DEFAULT_PHASE_CAPS, PhaseBudget } from '../src/phase/budget';
import { cellsAround, cellsVisible } from '../src/core/movement';

type Facts = Record<string, CellFacts>;

test('finding 2401: phases admitted, released and shown are those of the full count, through 5,000 random steps: walks, parties, quests, logins, logouts, restarts', () => {
  let seed = 11;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const cells = [...Array.from({ length: 24 }, (_, i) => `${i % 6},${Math.floor(i / 6)}`), 'Balmora, Guild of Mages', 'Vivec, Arena Pit'];
  const facts = new Map<string, Facts>(), all: PhaseMember[] = [];
  const fact = (): Fact => ([{ t: 'dead' }, { t: 'disabled' }, { t: 'enabled' }, { t: 'forked', id: `f${rnd(3)}` }] as Fact[])[rnd(4)]!;
  for (let i = 0; i < 30; i++) {
    const charId = `c${i}`, f: Facts = {};
    for (const c of cells) if (rnd(3) === 0) f[c] = { [`c:${rnd(3)}:0`]: fact() };
    if (i % 7 !== 6) facts.set(charId, f); // and some with nothing of their own
    all.push({ id: i + 1, charId, cellKey: cells[rnd(cells.length)] });
  }
  let members = [...all], now = 0;
  const lead = new Map<number, string>(); // whose world a member sees where the two are together (a party)
  const world = (m: PhaseMember, cellKey: string): string => { const l = lead.get(m.id); const at = members.find((x) => x.charId === l)?.cellKey; return l && at !== undefined && cellsVisible(at, cellKey) ? l : m.charId; };
  const arrived = new Map<string, Map<string, unknown[]>>(); // quest people who stand elsewhere for one character
  for (let i = 0; i < 30; i += 3) arrived.set(`c${i}`, new Map([[cells[rnd(cells.length)]!, [{ refKey: `c:${50 + i}:0`, from: 'far', f: { t: 'moved', cell: 'x', pos: [1, 2, 3], rot: [0, 0, 0] }, pos: [1, 2, 3], rot: [0, 0, 0] }]]]));
  const mk = (around?: typeof cellsAround) => new PhaseIndex({ facts: (c) => facts.get(c), members: () => members, visible: cellsVisible, worldOf: world,
    arrivals: (c, k) => arrived.get(c)?.get(k) as never, arrivalCells: (c) => arrived.get(c)?.keys() ?? [], ...(around ? { around } : {}) },
  new PhaseBudget({ ...DEFAULT_PHASE_CAPS, perCell: 4, perRegion: 14, reservePerCell: 1, reservePerRegion: 3, releaseGraceMs: 1500 }, { regionOf: () => 'r', now: () => now }));
  let old = mk(), idx = mk(cellsAround), switched = 0, alone = 0;
  old.reconcile(); idx.reconcile(); // as after the first login
  for (let step = 0; step < 5000; step++) {
    now += 200;
    const m = members[rnd(members.length)]!, what = rnd(6);
    let one = false; // the server counts only who walked, unless others see the world through them
    if (what < 3) { m.cellKey = rnd(20) === 0 ? undefined : cells[rnd(cells.length)]; one = ![...lead.values()].includes(m.charId) && rnd(4) > 0; }
    else if (what === 3) { if (lead.has(m.id)) lead.delete(m.id); else lead.set(m.id, members[rnd(members.length)]!.charId); }
    else if (what === 4) members = members.length > 20 ? members.filter((x) => x !== m) : [...all];
    else {
      const c = cells[rnd(cells.length)]!, f = facts.get(m.charId);
      if (f) for (const [i, ix] of [old, idx].entries()) ix.change(m.charId, c, () => { if (i === 0) { if (f[c] && rnd(2) === 0) delete f[c]; else f[c] = { ...f[c], [`c:${rnd(3)}:0`]: fact() }; } return true; });
    }
    if (rnd(150) === 0) { old = mk(); idx = mk(cellsAround); one = false; } // the server starts again
    if (one) alone++;
    const [a, b] = [idx, old].map((ix) => [...(one ? ix.reconcileFor(m) : ix.reconcile())].sort().join('|'));
    assert.equal(a, b, `step ${step}: the cells that changed`);
    if (b) switched++;
    for (const c of cells) {
      assert.equal(JSON.stringify(idx.overlays(c) ?? null), JSON.stringify(old.overlays(c) ?? null), `step ${step}: what the simulator holds in ${c}`);
      for (const x of members) assert.equal(idx.keyOf(x.charId, c), old.keyOf(x.charId, c), `step ${step}: ${x.charId} in ${c}`);
    }
    assert.equal(JSON.stringify(idx.budget!.cappedList(now)), JSON.stringify(old.budget!.cappedList(now)), `step ${step}: who waits for a place`);
    assert.equal(idx.maxFactsPerCharacter, old.maxFactsPerCharacter);
  }
  assert.ok(switched > 500 && alone > 500, `phases came and went (${switched} steps, ${alone} times one walker counted)`);
  console.log(`${switched} steps changed what the simulator holds, ${alone} counted one walker only`);
});

test('finding 2401: a recount does not look into the cells of a long game that nobody is near', () => {
  const members: PhaseMember[] = [], facts = new Map<string, Facts>();
  let looked = 0;
  for (let p = 0; p < 20; p++) {
    members.push({ id: p + 2, charId: `c${p}`, cellKey: `${p},0` });
    const own = Object.fromEntries(Array.from({ length: 1000 }, (_, c) => [`${c % 40},${Math.floor(c / 40)}`, { [`c:${p}:1`]: { t: 'dead' } as Fact }]));
    for (const c of Object.keys(own)) { const v = own[c]!; Object.defineProperty(own, c, { enumerable: true, configurable: true, get: () => { looked++; return v; } }); }
    facts.set(`c${p}`, own);
  }
  const idx = new PhaseIndex({ facts: (c) => facts.get(c), members: () => members, visible: cellsVisible, around: cellsAround },
    new PhaseBudget(DEFAULT_PHASE_CAPS, { regionOf: () => 'r' }));
  idx.reconcile();
  const derived = idx.recomputes;
  assert.ok(derived <= 20 * 9, `${derived} cells worked out at the first count, of 20,000`);
  looked = 0;
  idx.reconcile();
  assert.ok(looked <= 2000, `${looked} looks at the next one, of 20,000 cells`);
  assert.equal(Object.keys(idx.overlays('3,0') ?? {}).length > 0, true, 'and who stands there has their phase');
});
