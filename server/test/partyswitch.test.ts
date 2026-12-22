// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// WHO LEAVES A PARTY, JOINS ANOTHER AND COMES BACK (OT3-2240): whose people, doors and bodies do they see? Five characters
// whose own stories differ in two cells change parties, leaders and places in every order. After each step each one's screen,
// as the live events left it, must be the world they stand in now, and nobody's own record may have changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';
import type { Fact } from '../src/phase/facts';

const NEXT = '0,1', FAR = '20,20';
const key = (i: number) => `c:${i}:1`;
const REFS = Object.fromEntries([CELL, NEXT].map((cell, n) => [cell, Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => [`c:${50 + n * 10 + i}:0`, { id: `person${n}${i}`, ops: ['disable', 'enable', 'lock'] }]))]));

/** `hidden`: not there alive (hidden, or dead). */
interface Screen { hidden: Set<string>; locks: Map<string, number | null> }
/** What the live events of the inbox leave on a screen, cell by cell. */
function screenOf(f: Friend, cell: string): Screen {
  const s: Screen = { hidden: new Set(), locks: new Map([[key(cell === CELL ? 51 : 61), 20]]) };
  for (const e of f.c.inbox.events) {
    const v = e.value as Body;
    if (v?.['cellKey'] !== cell) continue;
    const ref = (v['ref'] as { __refnum?: { index: number } } | undefined)?.__refnum;
    if (e.name === 'WorldCellState' || e.name === 'CellSnapshotReplace') {
      s.hidden = new Set([...(v['disabled'] as string[]), ...(v['deaths'] as string[])]); // a body on the floor is somebody gone too
      for (const [k, l] of Object.entries(v['locks'] as Record<string, { lockLevel?: number }>)) s.locks.set(k, l.lockLevel ?? null); // a lock it does not name stays as it is
    } else if (ref && e.name === 'ObjectEnabled') { if (v['enabled'] === true) s.hidden.delete(key(ref.index)); else s.hidden.add(key(ref.index)); }
    else if (ref && e.name === 'ObjectLock') s.locks.set(key(ref.index), (v['lockLevel'] as number | undefined) ?? null);
  }
  return s;
}
/** People of the shared world who are not there until somebody's quest brings them. */
const ABSENT = new Set([52, 55, 62, 65].map(key));
/** A rented room in each cell: locked in the content files. */
const LOCKED = [51, 61].map(key);
const TABLES = { 'phase-locks.json': Object.fromEntries([CELL, NEXT].map((cell, n) => [cell, { [`c:${51 + n * 10}:0`]: { level: 20 } }])) };
/** What a character's story shows in a cell (`base`: its first ref): who is not there, and the locked doors. */
const storyOf = (facts: Record<string, Fact> | undefined, base: number) => ({
  hidden: [0, 1, 2, 3, 4, 5].map((i) => key(base + i)).filter((k) => { const f = facts?.[k]; return f?.t === 'dead' || f?.t === 'disabled' || (ABSENT.has(k) && f?.t !== 'enabled'); }),
  locked: [0, 1, 2, 3, 4, 5].map((i) => key(base + i)).flatMap((k) => {
    const f = facts?.[k], level = f?.t === 'lock' ? f.level : LOCKED.includes(k) ? 20 : 0;
    return level > 0 ? [`${k}=${level}`] : [];
  }),
});
const shown = (s: Screen) => ({ hidden: [...s.hidden].sort(), locked: [...s.locks].filter(([, l]) => l !== null && l > 0).map(([k, l]) => `${k}=${l}`).sort() });

const rng = (seed: number) => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const FACTS: Fact[] = [{ t: 'dead' }, { t: 'disabled' }, { t: 'lock', level: 40 }, { t: 'lock', level: 0 }], BROUGHT: Fact[] = [{ t: 'enabled' }, { t: 'dead' }];

/** Everybody's screen against the world they stand in, and everybody's record against what it was. */
function wrong(w: GroupWorld, all: Friend[], before: Map<Friend, string>): string[] {
  const bad: string[] = [];
  for (const f of all) {
    const st = w.server.playerStore.getCached(f.charId);
    if (JSON.stringify(st?.facts ?? {}) !== before.get(f)) bad.push(`${f.name}'s own record changed`);
    for (const cell of [CELL, NEXT]) {
      if (f.me.cellKey !== CELL && f.me.cellKey !== NEXT) continue;
      const viewer = w.server.partyPhase.worldOf(f.me, cell)!;
      const want = JSON.stringify(storyOf(w.server.playerStore.getCached(viewer)?.facts?.[cell], cell === CELL ? 50 : 60)), got = JSON.stringify(shown(screenOf(f, cell)));
      if (want !== got) bad.push(`${f.name} in ${f.me.cellKey}, ${cell}: sees ${got}, their world (${all.find((x) => x.charId === viewer)?.name}) has ${want}`);
    }
  }
  return bad;
}

for (const where of ['beside the door', 'somewhere else']) {
  test(`a door locked, or opened, in the leader's story is as their own again for a friend who leaves the party ${where}`, async (t) => {
    const w = await groupWorld(t, {}, REFS, TABLES);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    for (const [i, level] of [[50, 90], [51, 0]] as const) w.server.phaseFacts.set(a.charId, CELL, key(i), { t: 'lock', level });
    for (const f of [a, b]) { await w.walk(f, FAR); await w.walk(f, CELL); }
    w.party(a, b);
    await until(() => shown(screenOf(b, CELL)).locked.join() === `${key(50)}=90`, 'Brannoc sees the doors of Avis');
    if (where === 'somewhere else') { await w.walk(b, FAR); await settle(4000); }
    w.server.social.partyLeave(b.me.accountKey);
    await settle(400);
    if (where === 'somewhere else') await w.walk(b, CELL);
    await settle(400);
    assert.deepEqual(shown(screenOf(b, CELL)).locked, [`${key(51)}=20`]);
  });
}
