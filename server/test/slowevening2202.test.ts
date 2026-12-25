// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 2200 and 2202 together: three friends go through a house, room by room, each through every door at a moment of their own. One has
// a line up to three seconds late, one a computer that loads a room for up to eight. Whoever is in first says the word, once everybody
// has clicked the door, and people run on as soon as it is said. In the end nobody lacks a step, and each step has paid each of them once.
// SE_SEEDS=1,2,3 plays other evenings, SE_ROOMS=12 longer ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rec } from './deadline';
import { eventsOf, groupWorld, settle, until, type Friend } from './partygroup';

const FG = 'fighters guild', ROOMS = Number(process.env['SE_ROOMS'] ?? 5), STEPS = Array.from({ length: ROOMS * 2 }, (_, i) => (i + 1) * 10 + 10), LAST = STEPS.at(-1)!;
const tables = { 'phase-quests.json': { fg_x: { name: 'X', stages: [10, ...STEPS], standing: Object.fromEntries(STEPS.map((s) => [s, { rep: { [FG]: 1 } }])) } },
  'phase-ref-effects.json': { stages: {}, writers: Object.fromEntries(STEPS.map((s) => [`fg_x:${s}`, [`info:${s}`]])) } };

for (const seed of (process.env['SE_SEEDS'] ?? '1,2').split(',').map(Number)) test(`a slow line and a slow computer, room by room (seed ${seed})`, async (t) => {
  let r = seed * 7919; const rnd = (n: number): number => { r = (r * 1103515245 + 12345) & 0x7fffffff; return (r >> 8) % n; };
  const w = await groupWorld(t, { limits: { harness: true, maxConnsPerIp: 32, loginPerMinPerIp: 60, cellLoadsPer10s: 0 } }, undefined, tables);
  const all = [await w.join('Avis'), await w.join('Brannoc'), await w.join('Cael')], log: string[] = [];
  w.party(all[0]!, all[1]!, all[2]!);
  const lag = new Map<Friend, number>(), load = new Map<Friend, () => number>(), t0 = Date.now();
  all.forEach((f, i) => { const k = (i + seed) % 3; lag.set(f, k === 1 ? [300, 1000, 3000][rnd(3)]! : 40); load.set(f, () => (k === 2 ? 2_000 + rnd(6_000) : 200 + rnd(600))); });
  const own = new Map(all.map((f) => [f, 0]));
  for (const f of all) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['fg_x'] = 10; d.factions = { [FG]: { rank: 3, reputation: 20 } }; });
  const note = (s: string) => log.push(`${((Date.now() - t0) / 1000).toFixed(1)} ${s}`);
  const says = (f: Friend, name: string, v: Record<string, never> | object) => setTimeout(() => f.c.sendEvent(name, v as never), lag.get(f)!);
  const at = (f: Friend) => rec(w, f).journal?.['fg_x'];
  let step = 0;
  const free = new Map(all.map((f) => [f, Promise.resolve()]));
  for (let room = 0; room < ROOMS; room++) {
    const cell = `house, room ${room}`, inside: Friend[] = [];
    const clicks = all.map(async (f) => {
      await free.get(f); await settle(rnd(1_500));
      w.awake(f); note(`${f.name} clicks the door of ${room}`); says(f, 'UiBusy', { busy: true, kind: 'loading' });
      free.set(f, (async () => { await settle(load.get(f)!()); inside.push(f); note(`${f.name} is in ${room}`); setTimeout(() => f.c.sendCellChange(cell, 0, 0, 0), lag.get(f)!); })());
    });
    await Promise.all(clicks);
    for (let i = 0; i < 2; i++) {
      const last = step === 0 ? 10 : STEPS[step - 1]!;
      let by: Friend | undefined;
      await until(() => (by = inside.find((f) => at(f) === last)) !== undefined, `somebody in room ${room} is at ${last}: ${all.map(at)}\n${log.join('\n')}`, 25_000);
      note(`${by!.name} says ${STEPS[step]}`);
      says(by!, 'JournalEntry', { questId: 'fg_x', index: STEPS[step]! }); own.set(by!, own.get(by!)! + 1);
      step++;
      if (rnd(2) === 0) await settle(rnd(800));
    }
  }
  await Promise.all(free.values());
  await until(() => all.every((f) => at(f) === LAST), `all at ${LAST}: ${all.map(at)}\n${log.join('\n')}`, 20_000).catch((e: unknown) => { throw e; });
  await settle(500);
  for (const f of all) {
    const told = eventsOf(f.c, 'JournalEntry').filter((e) => e['questId'] === 'fg_x' && e['index'] !== 10).map((e) => e['index'] as number);
    assert.deepEqual(told, [...told].sort((x, y) => x - y), `${f.name}: in order`);
    assert.equal(told.length + own.get(f)!, STEPS.length, `${f.name}: each once`);
    assert.equal(rec(w, f).factions?.[FG]?.reputation, 20 + told.length, `${f.name}: paid for what they were given`);
  }
});
