// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 812 (OT3-2262): two friends in a party, one further in the story. The follower sees the
// leader's world, but some 320 scripts show or hide their own object from the character's OWN journal and
// globals on every frame (Raven Rock's houses by ColonyState): the follower's script undid what the server
// had shown, the server put it back, the script undid it again, without end.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { groupWorld, contentRef, settle, eventsOf, GROUP_CELL, type Friend, type GroupWorld } from './partygroup';
import { heldOwn, type Fact } from '../src/phase/facts';
import { tmpDataDir } from './helpers';

const HOUSE = 'c:20:1', INDEX = 20; // the tables name Morrowind.esm 0, the session's content list 1
const REFS = { [GROUP_CELL]: { [`c:${INDEX}:0`]: { id: 'colony_house', ops: ['enable', 'disable'], stages: [] } } } as never;

/** A browser engine as far as one self-toggling object goes: the script runs once a frame, a held ref
 *  (`own` on the ObjectEnabled, `hold` in a cell state) stands as the server says (mwmp/viewhold.hpp). */
class Engine {
  shown = true;
  own: boolean | undefined;
  flips = 0;
  reports = 0;
  constructor(private readonly f: Friend, public wants: boolean) {}
  private set(on: boolean): void { if (this.shown !== on) { this.shown = on; this.flips++; } }
  frame(): void {
    const evs = this.f.c.inbox.events.splice(0);
    for (const e of evs) {
      const v = e.value as { cellKey?: string; enabled?: boolean; own?: boolean; };
      if (e.name === 'ObjectEnabled') {
        if (v.own !== undefined) this.own ??= v.own; else this.own = undefined;
        this.set(v.enabled !== false);
      }
    }
    const reads = this.own ?? this.shown;
    if (reads === this.wants) return;
    this.reports++;
    const held = this.own !== undefined;
    if (held) this.own = this.wants; else this.set(this.wants);
    this.f.c.sendEvent('ObjectEnabled', { ref: contentRef(INDEX), cellKey: GROUP_CELL, enabled: this.wants, script: 'Colony_E_2_F', ...(held ? { held: true } : {}) });
  }
}
const frames = async (n: number, ...es: Engine[]): Promise<void> => { for (let i = 0; i < n; i++) { for (const e of es) e.frame(); await settle(16); } };
const factOf = (w: GroupWorld, f: Friend): Fact | undefined => w.server.world.viewerFacts?.(f.charId, GROUP_CELL)?.[HOUSE];

async function twoFriends(t: TestContext): Promise<{ w: GroupWorld; a: Friend; b: Friend }> {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  return { w, a, b };
}

test('finding 812: the follower sees the leader\'s house, however often their own script hides it', async (t) => {
  const { w, a, b } = await twoFriends(t);
  const B = new Engine(b, false); // their colony is not that far: the script hides the house
  await frames(15, B);
  assert.equal(factOf(w, b)?.t, 'disabled');
  assert.equal(B.shown, false, 'alone, they see their own colony');

  w.party(a, b);
  await frames(70, B);
  assert.equal(B.shown, true, 'the leader\'s house stands');
  assert.ok(B.flips <= 2, `the house flickered: ${B.flips} changes in a second`); // hidden alone, shown in the party
  assert.ok(B.reports <= 2, `their script was reported ${B.reports} times`);
  assert.equal(factOf(w, b)?.t, 'disabled', 'their own colony is as it was');
  assert.equal(factOf(w, a), undefined);
});

test('finding 812: a script that starts in the party is put right once', async (t) => {
  const { w, a, b } = await twoFriends(t);
  w.party(a, b);
  await settle(300);
  const B = new Engine(b, false);
  await frames(70, B);
  assert.equal(B.shown, true);
  assert.ok(B.flips <= 2, `the house flickered: ${B.flips} changes in a second`); // its own first frame, and back
  assert.equal(factOf(w, b)?.t, 'disabled', 'their own colony has it hidden');
});

test('finding 812: their own story reaches that stage in the party: it is theirs, and the hold ends', async (t) => {
  const { w, a, b } = await twoFriends(t);
  const B = new Engine(b, false);
  await frames(10, B);
  w.party(a, b);
  await frames(30, B);
  assert.equal(B.own, false, 'held against their own script');
  const flips = B.flips;
  B.wants = true;
  await frames(30, B);
  assert.notEqual(factOf(w, b)?.t, 'disabled', 'their colony has the house now');
  assert.equal(B.own, undefined, 'both worlds agree: nothing is held');
  assert.equal(B.flips, flips, 'nothing moved on their screen');
  assert.equal(B.shown, true);
});

test('finding 812: the party is over: everybody sees their own world, and it stays so', async (t) => {
  const { w, a, b } = await twoFriends(t);
  const B = new Engine(b, false);
  await frames(10, B);
  w.party(a, b);
  await frames(30, B);
  assert.equal(B.shown, true);
  w.server.social.partyLeave(b.me.accountKey);
  await frames(40, B);
  assert.equal(B.shown, false, 'their own colony again');
  assert.equal(B.own, undefined);
  const flips = B.flips;
  await frames(30, B);
  assert.equal(B.flips, flips);
});

test('finding 812: coming back to the cell, the state names what is held, for the follower alone', async (t) => {
  const { w, a, b } = await twoFriends(t);
  const c = await w.join('Cassia');
  const B = new Engine(b, false);
  await frames(10, B);
  w.party(a, b);
  await frames(20, B);
  const back = async (f: Friend): Promise<Record<string, unknown> | undefined> => {
    await w.walk(f, '40,40');
    f.c.inbox.events.length = 0;
    await w.walk(f, GROUP_CELL);
    await f.c.waitUntil(() => eventsOf(f.c, 'WorldCellState').some((e) => e['cellKey'] === GROUP_CELL), 'the cell state');
    return eventsOf(f.c, 'WorldCellState').find((e) => e['cellKey'] === GROUP_CELL);
  };
  assert.deepEqual((await back(b))?.['hold'], { [HOUSE]: false });
  assert.equal((await back(a))?.['hold'], undefined);
  assert.equal((await back(c))?.['hold'], undefined);
});

test('finding 812: what is held, from the two characters\' facts', () => {
  const base = { dead: false };
  const held = (own?: Fact, theirs?: Fact, lies = false, shows = true) => heldOwn('0,0', base, shows, lies, own, theirs);
  assert.equal(held({ t: 'disabled' }), false);
  assert.equal(held(undefined, { t: 'disabled' }), true);
  assert.equal(held({ t: 'disabled' }, { t: 'disabled' }), undefined);
  assert.equal(held({ t: 'enabled' }, undefined, false, false), true, 'the content starts it hidden');
  assert.equal(held(undefined, { t: 'dead' }), true, 'killed in the leader\'s world: gone there');
  assert.equal(held(undefined, { t: 'dead' }, true), undefined, 'or lying there: it shows in both');
  assert.equal(held({ t: 'disabled' }, { t: 'dead' }, true), false);
  assert.equal(held({ t: 'disabled' }, { t: 'moved', cell: 'elsewhere', pos: [0, 0, 0], rot: [0, 0, 0] }), undefined, 'where it stands is no script\'s toggle');
  assert.equal(held({ t: 'disabled' }, { t: 'forked', id: 'f1' } as Fact), undefined);
});

// ---- the engine's half ------------------------------------------------------------------------------
const CPP = join(import.meta.dirname, '../../openmw/apps/openmw');
const noCpp = existsSync(join(CPP, 'mwmp/viewhold.hpp')) ? false : 'the engine sources are not here';

test('finding 812: a held ref: the script reads and changes its own value, the object stays', { skip: noCpp }, () => {
  const dir = tmpDataDir(), src = join(dir, 'viewhold.cpp'), bin = join(dir, 'viewhold');
  writeFileSync(src, `#include "${CPP}/mwmp/viewhold.hpp"
#include <cassert>
int main() {
  using H = MWMP::ViewHolds<int>; H h;
  assert(!h.any() && h.own(7) == nullptr && h.toggle(7, false) == H::Toggle::Free);
  h.hold(7, false);
  assert(h.any() && h.own(7) && *h.own(7) == false && h.toggle(8, true) == H::Toggle::Free);
  for (int i = 0; i < 100; ++i) assert(h.toggle(7, false) == H::Toggle::Same); // its script, every frame
  assert(h.toggle(7, true) == H::Toggle::Changed && h.toggle(7, true) == H::Toggle::Same && *h.own(7));
  h.hold(7, false); assert(*h.own(7)); // said again by an older message: the script's word is newer
  const auto own = h.release(7);
  assert(own && *own && !h.release(7) && !h.any() && h.toggle(7, false) == H::Toggle::Free);
}
`);
  execFileSync(process.env['CXX'] ?? 'c++', ['-std=c++20', '-Wall', '-Werror', '-o', bin, src]);
  execFileSync(bin);
});

test('finding 812: Enable, Disable and GetDisabled ask it', { skip: noCpp }, () => {
  const cpp = readFileSync(join(CPP, 'mwscript/miscextensions.cpp'), 'utf8');
  const op = (name: string) => { const at = cpp.indexOf(`class ${name} `); assert.ok(at > 0, name); return cpp.slice(at, cpp.indexOf('\n        };', at)); };
  assert.match(op('OpEnable'), /viewHeldToggle\(ptr, true\)[^\n]*\n\s*return;\n\s*MWBase::Environment::get\(\)\.getWorld\(\)->enable\(ptr\)/);
  assert.match(op('OpDisable'), /viewHeldToggle\(ptr, false\)[^\n]*\n\s*return;\n\s*MWBase::Environment::get\(\)\.getWorld\(\)->disable\(ptr\)/);
  assert.match(op('OpGetDisabled'), /viewHeldState\(ptr\)/);
});
