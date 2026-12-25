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
/** What a character's story shows in a cell (`base`: its first ref): who is not there, and the locked doors.
 *  `own`: what the one who looks has opened in their own story is open for them beside anybody (finding 1567). */
const storyOf = (facts: Record<string, Fact> | undefined, base: number, own?: Record<string, Fact>) => ({
  hidden: [0, 1, 2, 3, 4, 5].map((i) => key(base + i)).filter((k) => { const f = facts?.[k]; return f?.t === 'dead' || f?.t === 'disabled' || (ABSENT.has(k) && f?.t !== 'enabled'); }),
  locked: [0, 1, 2, 3, 4, 5].map((i) => key(base + i)).flatMap((k) => {
    const f = facts?.[k], mine = own?.[k], level = mine?.t === 'lock' && mine.level === 0 ? 0 : f?.t === 'lock' ? f.level : LOCKED.includes(k) ? 20 : 0;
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
      const want = JSON.stringify(storyOf(w.server.playerStore.getCached(viewer)?.facts?.[cell], cell === CELL ? 50 : 60, st?.facts?.[cell] as Record<string, Fact> | undefined)), got = JSON.stringify(shown(screenOf(f, cell)));
      if (want !== got) bad.push(`${f.name} in ${f.me.cellKey}, ${cell}: sees ${got}, their world (${all.find((x) => x.charId === viewer)?.name}) has ${want}`);
    }
  }
  return bad;
}

test('the leader logs out beside a friend: who their story had taken away stands there again, and their locked door is open', async (t) => {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const [i, f] of [[50, { t: 'disabled' }], [53, { t: 'dead' }], [54, { t: 'lock', level: 40 }]] as const) w.server.phaseFacts.set(a.charId, CELL, key(i), f);
  for (const f of [a, b]) { await w.walk(f, FAR); await w.walk(f, CELL); }
  w.party(a, b);
  await until(() => screenOf(b, CELL).hidden.has(key(50)) && screenOf(b, CELL).hidden.has(key(53)) && screenOf(b, CELL).locks.get(key(54)) === 40, 'Brannoc sees the world of Avis');
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === a.name), 'Avis is gone');
  await until(() => w.server.partyPhase.worldOf(b.me, CELL) === b.charId, 'Brannoc is in their own world');
  await settle(600);
  assert.deepEqual(shown(screenOf(b, CELL)), { hidden: [], locked: [`${key(51)}=20`] });
});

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

for (const seed of (process.env['OMW_SWITCH_SEEDS'] ?? '1,2,3').split(',').map(Number)) {
  test(`five friends change parties, leaders and places: everybody sees the world they stand in (order ${seed})`, async (t) => {
    const w = await groupWorld(t, { limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 600 } }, REFS, TABLES);
    const all: Friend[] = [];
    for (const n of ['Avis', 'Brannoc', 'Cyra', 'Dralas', 'Edras']) all.push(await w.join(n));
    const r = rng(seed * 7919), pick = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
    for (const f of all) for (const [cell, base] of [[CELL, 50], [NEXT, 60]] as const) for (let i = 0; i < 6; i++) {
      if (r() < 0.5) assert.equal(w.server.phaseFacts.set(f.charId, cell, key(base + i), pick(ABSENT.has(key(base + i)) ? BROUGHT : FACTS)), true);
    }
    const cells = (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }>; markDirty(k: string): void } }).cells;
    for (const [cell, base] of [[CELL, 50], [NEXT, 60]] as const) {
      const doc = await cells.get(cell);
      for (let i = 0; i < 6; i++) if (ABSENT.has(key(base + i))) (doc.enabled ??= {})[key(base + i)] = false;
      cells.markDirty(cell);
    }
    // Everybody comes in fresh: the screen starts from the cell state.
    for (const f of all) { await w.walk(f, FAR); await w.walk(f, CELL); }
    await settle(400);
    const before = new Map(all.map((f) => [f, JSON.stringify(w.server.playerStore.getCached(f.charId)?.facts ?? {})]));
    assert.deepEqual(wrong(w, all, before), [], 'before any party');
    const social = w.server.social, partyOf = (f: Friend) => (social as unknown as { d: { store: { partyOf(a: string): { leader: string; members: string[] } | undefined } } }).d.store.partyOf(f.me.accountKey);
    const did: string[] = [];
    for (let step = 0; step < 40; step++) {
      const a = pick(all), b = pick(all.filter((f) => f !== a)), roll = r();
      if (roll < 0.35) { if (partyOf(b)) social.partyLeave(b.me.accountKey); social.partyInvite(a.me, b.me.accountKey); did.push(`${a.name}+${b.name}:${social.partyAccept(b.me, a.me.accountKey)}`); }
      else if (roll < 0.5) did.push(`${a.name} leaves:${social.partyLeave(a.me.accountKey)}`);
      else if (roll < 0.6) did.push(`${a.name} kicks ${b.name}:${social.partyKick(a.me, b.me.accountKey)}`);
      else if (roll < 0.7) did.push(`${a.name} leads->${b.name}:${social.partyLead(a.me, b.me.accountKey)}`);
      else if (roll < 0.8) did.push(`${a.name} syncs ${b.name}:${social.partySync(a.me, b.me.accountKey)}`);
      else if (roll < 0.92) { const to = pick([CELL, NEXT, FAR]); if (to === a.me.cellKey) continue; did.push(`${a.name}->${to}`); await w.walk(a, to); }
      else {
        did.push(`${a.name} relogs`);
        a.c.close();
        await until(() => !w.server.roster.inWorld().some((p) => p.name === a.name), 'gone');
        await settle(300);
        const left = all.filter((f) => f !== a);
        let gone = wrong(w, left, before);
        for (let i = 0; i < 25 && gone.length > 0; i++) { await settle(120); gone = wrong(w, left, before); }
        assert.deepEqual(gone, [], `while ${a.name} is away: ${did.slice(-8).join(', ')}`);
        a.c = await TestClient.connect(w.server.port);
        const c = a.c;
        t.after(() => c.close());
        await c.joinExisting(a.name);
        c.sendCellChange(CELL, 4096, 4096, 0);
        await until(() => w.server.roster.inWorld().some((p) => p.name === a.name && p.cellKey === CELL), 'back');
        a.me = w.server.roster.inWorld().find((p) => p.name === a.name)!;
        a.id = a.me.id;
      }
      await settle(120);
      let bad = wrong(w, all, before);
      for (let i = 0; i < 25 && bad.length > 0; i++) { await settle(120); bad = wrong(w, all, before); } // the parting grace and the 2 s pass
      assert.deepEqual(bad, [], did.slice(-8).join(', '));
    }
  });
}
