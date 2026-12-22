// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// THE LATE LINES OF THE JOINABLE FACTIONS, TWO PLAYERS (partydrops.ts): the four Ashlander camps up to the naming, the
// three vampire clans and the cure, the Twin Lamps and the three strongholds. Together, with one gone over each step, with
// one who comes late, and an hour after a stranger. Raven Rock with a friend who drops is bloodmoondrops.test.ts's; here is Carnius's side of it and the two sides together.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openTable, playAll, skip } from './partydrops';

const LINES = process.env.CAREER ? new RegExp(process.env.CAREER, 'i')
  : /^(a2_1_|a2_6_|b[1-4]_|va_|ms_vampirecure|mg_vampirecure|hh_twinlamps|ms_jobashaabolitionist|h[hrt]_stronghold)/i;

const LOG = process.env.CAREER_LOG;
const tell = async (what: string, bad: string[]): Promise<void> => { if (LOG) (await import('node:fs')).writeFileSync(`${LOG}.${what}`, bad.join('\n')); };
const caught = (e: Error): string => `threw ${e.message.slice(0, 200)}`;

test('the late lines of camps, clans, Twin Lamps and strongholds are never out of a friend\'s reach', { skip, timeout: 3_600_000 }, async (t) => {
  const table = await openTable(LINES);
  try {
    const { bad, runs } = await playAll(table, 6);
    for (const p of table.plans) { const why = await table.afterStranger(p).catch(caught); if (why) bad.push(`${p.id}, an hour after a stranger: ${why}`); }
    t.diagnostic(`${table.plans.length} quests, ${runs + table.plans.length} runs`);
    await tell('late', bad);
    assert.deepEqual(bad.slice(0, 20), []);
  } finally { await table.world.close(); }
});

/** Falco's man and Carnius's man over the same thing: what one side's plan does, against the other side's. */
const ACROSS: [string, string][] = [['co_choice', 'co_choice'], ['co_7', 'co_7'], ['co_10', 'co_10'], ['co_11', 'co_11'], ['co_6', 'co_6a'], ['co_8', 'co_8a'], ['co_9', 'co_9a'], ['co_12', 'co_12a'], ['co_13', 'co_13a'], ['co_13', 'co_12a'], ['co_12', 'co_13a']];
/** Carnius's opening of a quest Falco opens for his own. */
const HIS_OPENING: Record<string, number> = { co_7: 20, co_10: 10, co_choice: 25 };

test('Raven Rock on both sides: for Carnius to the end, after a stranger, and two friends who chose differently', { skip, timeout: 3_600_000 }, async (t) => {
  const table = await openTable(/^co_/i);
  const id = (p: { id: string }): string => p.id.toLowerCase();
  const falco = (q: string) => { const p = table.plans.find((x) => id(x) === q)!; return { ...p, steps: p.steps.filter((s) => s.stage !== HIS_OPENING[q]) }; };
  const carnius = (q: string) => table.carnius.find((x) => id(x) === q) ?? table.plans.find((x) => id(x) === q)!;
  try {
    const { bad, runs } = await playAll({ ...table, plans: table.carnius }, 6);
    let more = 0;
    const tried = async (what: string, run: Promise<string | null | string[]>): Promise<void> => { more++; for (const why of [await run.catch(caught)].flat()) if (why) bad.push(`${what}: ${why}`); };
    for (const p of [...table.plans, ...table.carnius]) await tried(`${p.id}, an hour after a stranger`, table.afterStranger(p));
    for (const [f, c] of ACROSS) {
      await tried(`${f} for Falco, an hour after a stranger's ${c} for Carnius`, table.afterStranger(falco(f), carnius(c)));
      await tried(`${c} for Carnius, an hour after a stranger's ${f} for Falco`, table.afterStranger(carnius(c), falco(f)));
      await tried(`${f} for Falco beside a friend's ${c} for Carnius`, table.across(falco(f), carnius(c)));
      await tried(`${c} for Carnius beside a friend's ${f} for Falco`, table.across(carnius(c), falco(f)));
    }
    t.diagnostic(`${table.plans.length + table.carnius.length} quests, ${runs + more} runs`);
    await tell('ravenrock', bad);
    assert.deepEqual(bad.slice(0, 20), []);
  } finally { await table.world.close(); }
});
