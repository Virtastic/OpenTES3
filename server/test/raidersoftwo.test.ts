// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2809: TWO FRIENDS AND THE TEN RAIDERS OF THE RAVEN ROCK MINE (CO_13 20). Each raider's script adds one to ColonyNord at its
// death, and Falco asks for exactly ten. Do both friends come to ten when two raiders fall in one moment, whoever strikes, and when
// one of them walks out before the last bodies have settled? The page is not here: it is played by its rule (a script reads the death
// when the fall has ended; a global goes out at most once a second, with the value it has by then). The dice are seeded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { DeathScenes } from '../src/core/deathscene';
import { WorldState } from '../src/core/worldstate';

const RAIDERS = Array.from({ length: 10 }, (_, i) => 60 + i), FAR = '6,6';
const REFS = { [CELL]: Object.fromEntries(RAIDERS.map((i) => [`c:${i}:0`, { id: `raider${i}` }])) };
const TABLES = { 'script-classes.json': { nordattack: { run: 'client', attachedTo: RAIDERS.map((i) => `raider${i}`), analysis: { onDeath: true, globalsRead: ['colonynord'], globalsWritten: ['colonynord'] } } } };
const ROUNDS = Number(process.env.RAIDER_ROUNDS ?? 4); // 20 were run on 2026-12-23, a minute long
const FALL_MS = 250, BEAT_MS = 100;
const indexOf = (b: Record<string, unknown>): number => ((b['ref'] as { __refnum?: { index: number } })?.__refnum?.index ?? 0);

/** One page: it counts a death it was told of when the fall has ended and it still stands in the cell. */
function page(w: GroupWorld, f: Friend) {
  let count = 0, sent = 0, seen = 0;
  const falling: { at: number }[] = [];
  const timer = setInterval(() => {
    const here = f.me.cellKey === CELL;
    const deaths = eventsOf(f.c, 'ActorDeath').filter((b) => b['mute'] !== true && RAIDERS.includes(indexOf(b)));
    for (; seen < deaths.length; seen++) falling.push({ at: Date.now() + FALL_MS });
    if (!here) falling.length = 0; // the script never read these
    while (falling.length > 0 && falling[0]!.at <= Date.now()) { falling.shift(); count++; }
    if (count !== sent) { sent = count; f.c.sendEvent('GlobalVarUpdate', { name: 'colonynord', value: count }); }
  }, BEAT_MS);
  return { stop: () => clearInterval(timer), get count() { return count; } };
}

test('OT3-2809: ten raiders, two at a time, two friends: both count exactly ten, however it falls', async (t) => {
  const was = [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS, WorldState.UNSENT_MS] as const;
  [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS, WorldState.UNSENT_MS] = [1500, 200, 200, 100, 0];
  t.after(() => { [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS, WorldState.UNSENT_MS] = was; });
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, REFS, TABLES);
  let seed = 13;
  const dice = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const kills = (f: Friend, i: number): number => w.server.playerStore.getCached(f.charId)?.kills?.[`raider${i}`] ?? 0;
  for (let round = 0; round < ROUNDS; round++) {
    const a = await w.join(`Avis${round}`), b = await w.join(`Brannoc${round}`), both = [a, b];
    w.party(a, b);
    const pages = both.map((f) => page(w, f)), leaves = round % 2 === 1 ? both[dice(2)]! : undefined;
    for (let k = 0; k < RAIDERS.length; k += 2) {
      const pair = [RAIDERS[k]!, RAIDERS[k + 1]!], by = pair.map(() => both[dice(2)]!);
      for (const [n, i] of pair.entries()) w.blow(by[n]!, i, `raider${i}`);
      const live = (i: number) => w.server.world.variants.inCell(CELL).find((v) => v.refKey === `c:${i}:1` && v.state === 'live');
      await until(() => pair.every((i) => live(i) !== undefined), `round ${round}: the fight with ${pair}`);
      for (const [n, i] of pair.entries()) w.copyDies(live(i)!.phase, i, by[n]!, `raider${i}`); // in one moment
      await until(() => both.every((f) => pair.every((i) => kills(f, i) === 1)), `round ${round}: ${pair} are on both counts`);
      await settle(dice(150));
    }
    if (leaves) { await w.walk(leaves, FAR); await settle(1200 + dice(400)); await w.walk(leaves, CELL); }
    const stored = (f: Friend) => w.server.playerStore.getCached(f.charId)?.globals?.['colonynord'];
    await until(() => both.every((f) => stored(f) === 10), `round ${round}: ${both.map((f, n) => `${f.name} page ${pages[n]!.count} stored ${stored(f)}`).join(', ')}${leaves ? `, ${leaves.name} had left` : ''}`, 20_000)
      .catch((e: Error) => { throw new Error(`${e.message}; now ${both.map((f, n) => `${f.name} page ${pages[n]!.count} stored ${stored(f)}`).join(', ')}`); });
    await settle(400);
    assert.deepEqual(pages.map((p) => p.count), [10, 10], `round ${round}: not eleven either`);
    for (const p of pages) p.stop();
    for (const f of both) f.c.close();
    await until(() => !w.server.roster.inWorld().some((p) => both.some((f) => f.charId === p.charId)), 'both gone');
  }
});
