// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: A PARTY OF TWO AT DIFFERENT POINTS OF THEIR STORIES, AND A STRANGER, IN ONE PLACE, ON THE REAL
// SERVER: anything in any order. questmpmix.test.ts holds four strangers to the game each would have alone.
// In a party two correct rules meet (whose world, whose kill, whose turn), and what broke there broke between
// two fixes; so this one asks after every step what must hold whatever was done:
//   1. whoever stands here with a story of their own in this place is not simulated in everybody's world;
//   2. nobody meets two bodies of one NPC, nor one that their world says is dead or gone;
//   3. for one character an NPC is killed at most once, and one that is killed does not live on anywhere;
//   4. what a quest gave an NPC is on the body its owner meets, wherever that body stands, and nothing that
//      nobody who shares the body gave;
//   5. whoever struck the last blow at the end of their own duel has the kill, and who has not begun theirs
//      has not: the arena brings the opponent only to somebody who has never killed him.
// The places are the Arena Pit's duel (an NPC of another cell, brought here while nobody has killed him), a
// companion's walk, an NPC a quest sets down, and a private fight. PM_SEEDS=1,2,3 and PM_STEPS=60 run more.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, questWorld, settle, type Body } from './questmpworld';
import { WorldState } from '../src/core/worldstate';
import { itemsOf } from '../src/phase/layers';
import { peerKeyOf, type CellFacts } from '../src/phase/facts';
import type { Player } from '../src/core/players';

const RIVAL = 70, MATE = 80, CLERK = 81, THUG = 82; // the duel's opponent, who walks along, who is set down, who is fought
const HOME = 'ald-ruhn, venim manor private quarters', FAR = '40,40';
const NAMES: Record<number, string> = { [RIVAL]: 'bolvyn venim', [MATE]: 'mate', [CLERK]: 'clerk', [THUG]: 'thug' };
const ALL = [RIVAL, MATE, CLERK, THUG];
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
interface Mine { duel: number; brought: boolean; away: boolean; walks: boolean; gifts: string[] }

async function mix(t: test.TestContext, seed0: number, steps: number): Promise<Map<string, number>> {
  let seed = seed0;
  const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const w = await questWorld(t, {}, {
    storyKills: { [NAMES[RIVAL]!]: [{ quest: 'duel', index: 50 }], [NAMES[THUG]!]: [{ quest: 'feud', index: 20 }] },
    tables: {
      'actor-homes.json': { [HOME]: { [`c:${RIVAL}:0`]: 1 }, [CELL]: { [`c:${MATE}:0`]: 1, [`c:${CLERK}:0`]: 1, [`c:${THUG}:0`]: 1 } },
      'phase-refs.json': {
        [HOME]: { [`c:${RIVAL}:0`]: { id: NAMES[RIVAL], ops: ['move'] } },
        [CELL]: { [`c:${RIVAL}:0`]: { id: NAMES[RIVAL], ops: ['move'], home: HOME }, ...Object.fromEntries([MATE, CLERK, THUG].map((i) => [`c:${i}:0`, { id: NAMES[i] }])) },
      },
    },
    config: { limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 10_000 } } });
  const { server, peer } = w;
  const people = ['Ada', 'Bo', 'Cy'], who: Who[] = [];
  const mine: Mine[] = people.map(() => ({ duel: 0, brought: false, away: false, walks: false, gifts: [] }));
  const join = async (n: string, again = false): Promise<Who> => {
    const p = await w.join(n, again);
    server.roster.get(p.id)!.inChargen = false;
    return p;
  };
  for (const n of people) who.push(await join(n));
  const player = (n: number): Player => server.roster.get(who[n]!.id)!;
  const world = server.world as unknown as { viewerOf(p: Player, cellKey: string): string | undefined };
  const key = (p: Player): string => server.world.avatarPhaseKey(p, CELL) ?? 'base';
  const homeOf = (i: number): string => (i === RIVAL ? HOME : CELL);
  const factsOf = (charId: string, cell: string): CellFacts => (server.playerStore.getCached(charId)?.facts?.[cell] ?? {}) as CellFacts;
  const fact = (charId: string, i: number) => factsOf(charId, homeOf(i))[K(i)];
  const kills = (charId: string, i: number): number => server.playerStore.getCached(charId)?.kills?.[NAMES[i]!] ?? 0;
  const copy = (p: Player, i: number) => { const v = server.world.variants.get(CELL, K(i), key(p)); return v?.state === 'live' ? v : undefined; };
  let partied = false, deaths = 0, gift = 0;
  const together = async (leader: number): Promise<void> => {
    (server.social as unknown as { spamSent: Map<string, unknown> }).spamSent.clear(); // an invitation again so soon is refused
    await w.party(who[leader]!, who[1 - leader]!);
    assert.equal(server.social.partyMembers(player(0).accountKey).length, 2, 'Ada and Bo are a party');
    partied = true;
  };
  await together(0);

  /** The simulator: `n` strikes the copy they stand before, and it falls. */
  const strike = async (n: number, i: number, last: boolean): Promise<void> => {
    const at = { ref: R(i), cellKey: CELL, epoch: w.epoch, vphase: key(player(n)) };
    peer.sendEvent('ActorHitBy', { ...at, by: who[n]!.id });
    if (last) peer.sendEvent('ActorDeath', { ...at, deathNo: ++deaths, killedRecordId: NAMES[i]!, hitters: [who[n]!.id] });
    await settle(120);
  };
  type Op = [string, () => Promise<void>];
  const can = (n: number): Op[] => {
    const m = mine[n]!, p = who[n]!, me = player(n), out: Op[] = [];
    if (!m.away) {
      if (m.duel < 30) out.push(['challenge', async () => { p.c.sendEvent('JournalEntry', { questId: 'duel', index: 30 }); m.duel = 30; }]);
      // The arena's script asks the character's own count, as GetDeadCount does.
      if (m.duel === 30 && !m.brought && kills(p.charId, RIVAL) === 0) out.push(['enters-the-pit', async () => {
        p.c.sendEvent('ScriptEffect', { ref: R(RIVAL), cellKey: HOME, kind: 'move', args: { x: 1, y: 1, z: -325, rotZ: 0, destCellKey: CELL }, script: 'vivecarenascript' });
        m.brought = true;
      }]);
      if (copy(me, RIVAL)) out.push(['wins-the-duel', async () => {
        const own = m.brought && fact(p.charId, RIVAL)?.t === 'moved' && world.viewerOf(me, CELL) === p.charId;
        const begun = (x: number): boolean => (server.playerStore.getCached(who[x]!.charId)?.journal?.['duel'] ?? 0) > 0;
        const before = people.map((_, x) => (begun(x) ? -1 : kills(who[x]!.charId, RIVAL)));
        await strike(n, RIVAL, true);
        before.forEach((c, x) => { if (c >= 0) assert.equal(kills(who[x]!.charId, RIVAL), c, `${people[x]} has no duel yet: another's win would cost them their own (seed ${seed0}, after ${log.join(' ')})`); });
        if (own) assert.equal(fact(p.charId, RIVAL)?.t, 'dead', `${people[n]} won their own duel`);
      }]);
      if (fact(p.charId, MATE)?.t !== 'dead' && world.viewerOf(me, CELL) === p.charId) out.push([m.walks ? 'wait-here' : 'follow-me', async () => {
        p.c.sendEvent('DialogueLock', { ref: R(MATE), cellKey: CELL, want: true });
        await settle(60);
        p.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(MATE), ...(m.walks ? {} : { follow: p.id }) });
        await settle(60);
        p.c.sendEvent('DialogueLock', { ref: R(MATE), cellKey: CELL, want: false });
        m.walks = !m.walks;
      }]);
      if (fact(p.charId, CLERK)?.t !== 'dead') {
        out.push(['sets-down', async () => {
          p.c.sendEvent('ScriptEffect', { ref: R(CLERK), cellKey: CELL, kind: 'move', args: { x: 4200 + 100 * rnd(3), y: 4300, z: 10, rotZ: 0 }, script: '@dialogue:clerk' });
        }]);
        out.push(['gives', async () => {
          const item = `letter${++gift}`;
          p.c.sendEvent('ScriptEffect', { ref: R(CLERK), cellKey: CELL, kind: 'additem', args: { item, count: 1 }, script: '@dialogue:clerk' });
          m.gifts.push(item);
        }]);
      }
      if (copy(me, THUG)) out.push(['kills', () => strike(n, THUG, true)], ['strikes', () => strike(n, THUG, false)]);
      else if (fact(p.charId, THUG)?.t !== 'dead' && server.world.variants.get(CELL, K(THUG), key(me)) === undefined) out.push(['attacks', async () => { await w.blow(p, THUG); }]);
    }
    out.push([m.away ? 'comes-back' : 'walks-off', async () => {
      m.away = !m.away;
      const [cell, x] = m.away ? [FAR, 332_000] : [CELL, 4096];
      p.c.sendCellChange(cell, x, x, 0);
      await settle(100);
    }]);
    out.push(['relogs', async () => {
      p.c.close();
      await settle(200);
      who[n] = await join(people[n]!, true);
      mine[n]!.away = false;
    }]);
    if (n < 2) out.push([partied ? 'leaves-the-party' : 'makes-a-party', async () => {
      if (!partied) return together(rnd(2)); // either of them leads
      server.social.partyLeave(me.accountKey);
      partied = false;
    }]);
    return out;
  };

  const log: string[] = [], done = new Map<string, number>();
  const check = async (): Promise<void> => {
    await w.reread();
    const state = w.peerState()!, told = `seed ${seed0}, after ${log.join(' ')}`;
    const tags = (state['phaseRefs'] as Record<string, string[]> | undefined) ?? {}, rows = (state['variants'] as Body[] | undefined) ?? [];
    const off = (i: number): boolean => (state['disabled'] as string[]).includes(K(i)) || (state['deaths'] as string[]).includes(K(i));
    const bodies = (k: string, i: number): Body[] => rows.filter((v) => v['ref'] === K(i) && v['phase'] === k);
    for (let n = 0; n < who.length; n++) {
      const p = player(n), name = `${people[n]}: ${told}`;
      for (const i of ALL) { // 3
        const dead = fact(p.charId, i)?.t === 'dead', count = kills(p.charId, i);
        assert.ok(count <= 1, `${NAMES[i]} killed ${count} times by ${name}`);
        if (server.world.variants.get(CELL, K(i), key(p))?.state !== 'dead') assert.equal(count === 1, dead, `${NAMES[i]} counted ${count}, ${dead ? 'dead' : 'alive'} for ${name}`);
      }
      if (mine[n]!.away) continue;
      const owner = world.viewerOf(p, CELL) ?? p.charId, k = key(p);
      // Not a gift alone: what an NPC at home was given is laid on it for its owner, and splits no world (facts.ts peerKeyOf).
      const story = peerKeyOf(factsOf(owner, CELL), CELL) !== undefined || Object.values(factsOf(owner, HOME)).some((f) => f.t === 'moved' && f.cell === CELL);
      if (story) assert.notEqual(k, 'base', `a story here, and simulated in everybody's world: ${name}`); // 1
      for (const i of ALL) { // 2
        const own = bodies(k, i), shared = i !== RIVAL && !off(i) && (tags[K(i)]?.includes(k) ?? true) ? 1 : 0, f = fact(owner, i);
        assert.ok(shared + own.length <= 1, `${shared + own.length} bodies of ${NAMES[i]} for ${name}`);
        if (f?.t === 'dead') assert.equal(shared + own.length, 0, `${NAMES[i]} is dead and stands there for ${name}`);
        if (i === RIVAL) assert.equal(own.length, f?.t === 'moved' && server.world.variants.get(CELL, K(i), k)?.state !== 'dead' ? 1 : 0, `the opponent in the pit for ${name}`);
      }
      const f = fact(owner, CLERK), had = people.findIndex((_, x) => who[x]!.charId === owner); // 4
      if (f?.t !== 'dead') {
        const items = Object.keys(itemsOf(f) ?? {});
        assert.deepEqual(items.filter((x) => x.startsWith('letter')).sort(), [...mine[had]!.gifts].sort(), `the clerk's letters on record: ${name}`);
        const row = bodies(k, CLERK)[0];
        // Friends whose stories have him at the same place share one body: it carries what any of them gave (inventory.ts
        // variantInvDelta), and each finds their own on it.
        const sharing = people.flatMap((_, x) => (mine[x]!.away || key(player(x)) !== k ? [] : Object.keys(itemsOf(fact(world.viewerOf(player(x), CELL) ?? who[x]!.charId, CLERK)) ?? {})));
        if (row) assert.deepEqual(Object.keys({ ...(row['inv'] as object | undefined), ...(row['pack'] as object | undefined) }).filter((x) => x.startsWith('letter')).sort(), [...new Set(sharing)].sort(), `the clerk's letters on the body: ${name}`);
      }
    }
  };
  for (let s = 0; s < steps; s++) {
    for (let n = 0; n < who.length; n++) { const p = server.roster.get(who[n]!.id); if (p) p.lastInputAt = Date.now(); }
    const n = rnd(who.length), ops = can(n), [what, go] = ops[rnd(ops.length)]!;
    log.push(`${people[n]}:${what}`);
    done.set(what, (done.get(what) ?? 0) + 1);
    await go();
    await settle(250);
    for (let left = 14; ; await settle(250)) { try { await check(); break; } catch (e) { if (--left <= 0) throw e; } }
  }
  t.diagnostic(`seed ${seed0}: ${[...done].map(([k, v]) => `${k} ${v}`).join(', ')}`);
  return done;
}

const all = new Map<string, number>();
for (const s of (process.env['PM_SEEDS'] ?? '2,704').split(',').map(Number)) {
  test(`two friends at different points of their stories and a stranger, anything in any order (seed ${s})`, { timeout: 600_000 }, async (t) => {
    const was = WorldState.REST_RISE_MS;
    WorldState.REST_RISE_MS = 150;
    t.after(() => { WorldState.REST_RISE_MS = was; });
    for (const [what, n] of await mix(t, s, Number(process.env['PM_STEPS'] ?? 40))) all.set(what, (all.get(what) ?? 0) + n);
  });
}
// The seeds that always run must come by every place, or they prove nothing. (Seed 2 meets the friend with no duel of
// their own at the leader's, finding 567.)
test('the seeds came by every place', { skip: process.env['PM_SEEDS'] !== undefined || process.env['PM_STEPS'] !== undefined }, () => {
  const never = ['enters-the-pit', 'wins-the-duel', 'follow-me', 'wait-here', 'sets-down', 'gives', 'attacks', 'kills', 'relogs', 'walks-off', 'comes-back', 'leaves-the-party', 'makes-a-party'].filter((w) => !all.has(w));
  assert.deepEqual(never, [], 'nobody did this: choose other seeds');
});
