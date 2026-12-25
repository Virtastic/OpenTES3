// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: ONE PLAYER'S QUEST NEEDS SOMEBODY, ANOTHER PLAYER'S QUEST KILLS, HIDES, MOVES, LEADS AWAY OR CHANGES THEM (questclash.ts). Every such pair
// of the retail plans on the real server: as strangers (the other one's quest first, half-way, and in the same moment) and as two friends of one party who
// stand in different quests, either of them leading. Both must be able to finish; what a friend cannot do beside the leader is listed and done after.
//   OMW_TEST_TABLES=<a built set> [CLASH=<part of a quest or a person>] [CLASH_PART=3/8] [CLASH_HOW="strangers friends"] [CLASH_OUT=<file>] [CLASH_ALL=1]
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { openTable, skip } from './partydrops';
import { clashes, type Clash } from './questclash';

/** Played with the suite: a talk against a kill, one moved by two quests. The whole list takes three hours (CLASH_ALL=1). */
const FEW = /^(tr08_hlaalu_alen\|tr08_hlaalu_alen_a|bm_draugr\|bm_skaalattack)$/;
const only = process.env.CLASH ? new RegExp(process.env.CLASH, 'i') : null, [part, parts] = (process.env.CLASH_PART ?? '1/1').split('/').map(Number) as [number, number];
const HOW = (process.env.CLASH_HOW ?? 'strangers friends').split(' ');

test('two quests that want one person differently: both can be finished', { skip, timeout: 7_200_000 }, async (t) => {
  const table = await openTable(/./, undefined, true), bad: string[] = [], beside: string[] = [];
  const say = (s: string): void => { if (process.env.CLASH_OUT) appendFileSync(process.env.CLASH_OUT, s + '\n'); };
  try {
    const plans = table.plans.filter((p) => p.kind === 'quest' && (p as { class?: string }).class !== 'unplayable' && !p.quest), byId = new Map(plans.map((p) => [p.id, p]));
    // One run for each pair and step (what is only given to somebody: one for each quest that gives it); others between the two are met on the way.
    const seen = new Set<string>(), all = clashes(plans, table.tables).filter((c) => { const k = c.how === 'given' ? `${c.who}|${c.other}` : `${c.one}|${c.other}|${c.at}|${c.by}`; return !seen.has(k) && !!seen.add(k); });
    const mine = all.filter((c) => (process.env.CLASH_ALL || only ? !only || only.test(`${c.one} ${c.other} ${c.who}`) : FEW.test(`${c.one}|${c.other}`))).filter((_, i) => i % parts === part - 1);
    const ids = [...new Set(mine.flatMap((c) => [c.one, c.other]))], stops = new Set<string>(), queue = [...ids];
    const many = async (f: () => Promise<boolean>): Promise<void> => { await Promise.all(Array.from({ length: 16 }, async () => { while (await f()); })); };
    await many(async () => { const id = queue.shift(); if (!id) return false; const why = await table.alone(byId.get(id)!).catch((e: Error) => `threw ${e.message}`); if (why) { stops.add(id); say(`ALONE ${id}: ${why}`); } return true; });
    const runs: { c: Clash; when: 'before' | 'middle' | 'minute'; lead: 0 | 1 | null }[] = mine.filter((c) => !stops.has(c.one) && !stops.has(c.other)).flatMap((c) => [
      ...(HOW.includes('strangers') ? (['before', 'middle', 'minute'] as const).map((when) => ({ c, when, lead: null })) : []),
      ...(HOW.includes('friends') ? (['before', 'middle', 'minute'] as const).flatMap((when) => ([0, 1] as const).map((lead) => ({ c, when, lead }))) : [])]);
    // One way after the other: the nine runs of a pair would all want the same enemies at once.
    const way = (r: (typeof runs)[number]): string => `${r.lead ?? '-'}${r.when}`;
    runs.sort((a, b) => (way(a) < way(b) ? -1 : way(a) > way(b) ? 1 : 0));
    const total = runs.length;
    await many(async () => {
      const r = runs.shift();
      if (!r) return false;
      const name = `${r.c.one} needs ${r.c.who} (${r.c.need}), ${r.c.other} has them ${r.c.how}, ${r.when}, ${r.lead === null ? 'strangers' : r.lead ? `${r.c.other} leads` : `${r.c.one} leads`}`;
      const got = await table.clash(byId.get(r.c.one)!, byId.get(r.c.other)!, r.c.at, r.c.by, r.when, r.lead).catch((e: Error) => ({ bad: [`threw ${e.message.slice(0, 200)}`], beside: [] as string[] }));
      for (const b of got.bad) { bad.push(`${name}: ${b}`); say(`BAD ${name}: ${b}`); }
      for (const b of got.beside) { beside.push(`${name}: ${b}`); say(`BESIDE ${name}: ${b}`); }
      if (runs.length % 100 === 0) say(`LEFT ${runs.length} of ${total}`);
      return true;
    });
    say(`DONE ${all.length} clashes in the data, ${mine.length} of them here, ${stops.size} plans stop alone, ${total} runs, ${bad.length} bad, ${beside.length} beside`);
    t.diagnostic(`${mine.length} clashes, ${total} runs, ${beside.length} steps that waited until the party had parted`);
    assert.deepEqual(bad.slice(0, 20), []);
  } finally { await table.world.close(); }
});
