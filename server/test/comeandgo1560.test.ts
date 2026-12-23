// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 1560 to 1564 together: three friends play one quest from its first step to its last while pages reload, crash, close by
// Exit or come back only to go again, and the server stops, or dies, in the middle. Whoever has the last step takes the next one,
// with whoever is there. In the end all three stand at the last step, and each step has paid each of them once.
// CG_SEEDS=1,2,3 runs other evenings (the server stops in the middle of both of these).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Quests } from '../src/core/quests';
import { page, rec, stage, threeOnTheRoad } from './deadline';
import { groupWorld, settle, until, type Friend } from './partygroup';

const FG = 'fighters guild', STEPS = Array.from({ length: 14 }, (_, i) => (i + 1) * 10), LAST = STEPS.at(-1)!;
const tables = { 'phase-quests.json': { fg_x: { name: 'X', stages: STEPS, standing: Object.fromEntries(STEPS.map((s) => [s, { rep: { [FG]: 1 } }])) } },
  'phase-ref-effects.json': { stages: {}, writers: Object.fromEntries(STEPS.map((s) => [`fg_x:${s}`, [`info:${s}`]])) } };

for (const seed of (process.env['CG_SEEDS'] ?? '311,320').split(',').map(Number)) test(`three friends, one quest, pages and the server coming and going (seed ${seed})`, async (t) => {
  let r = seed * 7919; const rnd = (n: number): number => { r = (r * 1103515245 + 12345) & 0x7fffffff; return (r >> 8) % n; };
  const was = Quests.MISSED_AFTER_MS; Quests.MISSED_AFTER_MS = 700; t.after(() => { Quests.MISSED_AFTER_MS = was; });
  const start = await threeOnTheRoad(t, tables), all: Friend[] = [start.a, start.b, start.c], log: string[] = [];
  let w = start.w;
  for (const f of all) w.server.playerStore.update(f.charId, (d) => { d.factions = { [FG]: { rank: 3, reputation: 20 } }; });
  for (const f of all) await stage(w, f, 'fg_x', 10);
  const base = new Map(all.map((f) => [f, rec(w, f).factions![FG]!.reputation!])), own = new Map(all.map((f) => [f, 0]));
  const here = (f: Friend): boolean => w.server.roster.inWorld().some((p) => p.charId === f.charId);
  const at = (f: Friend): number => rec(w, f)?.journal?.['fg_x'] ?? 0;
  const go = async (f: Friend): Promise<void> => {
    const exit = rnd(2) === 0; log.push(`${f.name} ${exit ? 'exits' : 'is cut off'}`);
    if (exit) f.c.sendEvent('PlayerLeaving', {}); else f.c.close();
    await until(() => !here(f), `${f.name} is gone`); f.c.close();
  };
  const back = async (f: Friend): Promise<void> => { log.push(`${f.name} is back`); await page(w, f); const c = f.c; t.after(() => c.close()); };
  for (let done = 10; done < LAST;) {
    const present = all.filter(here), move = rnd(10);
    if (move < 3 && present.length > 1) await go(present[rnd(present.length)]!);
    else if (move < 6) { const gone = all.filter((f) => !here(f)); if (gone.length) await back(gone[rnd(gone.length)]!); }
    else if (move === 6 && all.every((f) => at(f) === done)) { // steps that wait are in memory only (1560)
      const crash = rnd(2) === 0; log.push(crash ? 'the server dies' : 'the server restarts');
      await w.stop();
      if (crash) writeFileSync(join(w.dataDir, 'resume-tickets.json'), '');
      w = await groupWorld(t, { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 600 } }, undefined, tables, w.dataDir);
      await back(all[rnd(3)]!);
    } else {
      const able = present.filter((f) => at(f) === done);
      if (!able.length) { await settle(200); if (!present.length) await back(all[rnd(3)]!); continue; } // whoever is there waits for what they missed
      const f = able[rnd(able.length)]!; done += 10;
      for (const p of present) w.awake(p);
      log.push(`${f.name} ${done}`); await stage(w, f, 'fg_x', done); own.set(f, own.get(f)! + 1);
    }
  }
  for (const f of all) if (!here(f)) await back(f);
  await until(() => all.every((f) => at(f) === LAST), `all at ${LAST}: ${all.map((f) => `${f.name} ${at(f)}`).join(', ')}; ${log.join(', ')}`).catch((e: Error) => { throw new Error(`${e.message} | now ${all.map((f) => `${f.name} ${at(f)}`).join(', ')}`); });
  for (const f of all) assert.equal(rec(w, f).factions![FG]!.reputation! - base.get(f)!, STEPS.length - 1 - own.get(f)!, `${f.name}: each step pays once: ${log.join(', ')}`);
});
