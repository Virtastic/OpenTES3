// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A WHOLE CAREER IN EVERY GUILD AND HOUSE, WITH FRIENDS (partydrops.ts): the quests of one guild one after the other, in an order their plans
// allow. A stage of another quest of the same guild is never handed to anybody (partydrops.ts inTheLine): a quest that is shut for the friend
// stops the walk. careerdrops.test.ts plays each quest by itself, with what the plan takes for granted given; this one plays the way from one to the next.
// CAREER_WITNESS=lead|mate: in the Morag Tong's writs, who of the party is seen killing (finding 2371).
// CAREER_QUESTS=<quest ids>: only these of the line. CAREER_LINES=<part of names> (default: the two shortest), CAREER_HOW=<part of a way>, CAREER_LOG=<file>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openTable, skip, type Leg, type Table } from './partydrops';

type Way = { bad: string[]; stood: Record<string, string>; drops?: number; again?: string[] };
/** Each guild's quests; `not`: the other answer to a question whose first answer is played, and the two rescues nobody
 *  asks for, which change what is said later; `legs`: quests that wait for each other. Crassius Curio
 *  gives each of his last two orders only after the other: the way in is Reynel Uvirith's death unasked, which he pays for all the same. */
const GUILDS: Record<string, { of: RegExp; not?: RegExp; legs?: Record<string, Leg[]> }> = {
  fighters: { of: /^fg_/ }, thieves: { of: /^tg_/ }, mages: { of: /^mg_/ }, tong: { of: /^mt_/ }, legion: { of: /^il_/ },
  cult: { of: /^ic/, not: /_not$|_free$|^ic13_fight$|^ic14_(promise|demand|delay|tell|nottell)$/, legs: {
    ic9_slave_hiding: [], ic9_argonian_alms: [{ id: 'ic9_argonian_alms', to: 20 }, { id: 'ic9_slave_hiding' }, { id: 'ic9_argonian_alms' }],
    ic13_rumor: [], ic13_slave: [], ic13_rich: [{ id: 'ic13_rich', to: 10 }, { id: 'ic13_rumor' }, { id: 'ic13_slave' }, { id: 'ic13_rich' }],
    ic27_oracle_a: [], ic27_oracle: [{ id: 'ic27_oracle', to: 1 }, { id: 'ic27_oracle_a' }, { id: 'ic27_oracle' }] } }, temple: { of: /^tt_/ }, redoran: { of: /^hr_/ }, telvanni: { of: /^ht_/, legs: { ht_chroniclesnchuleft: [], ht_dwemerlaw: [{ id: 'ht_dwemerlaw', to: 100 }, { id: 'ht_chroniclesnchuleft' }, { id: 'ht_dwemerlaw' }] } },
  hlaalu: { of: /^hh_/, legs: { hh_destroyteluvirith: [{ id: 'hh_destroyteluvirith', from: 100 }] } },
};
const WAYS: Record<string, (t: Table, line: Leg[]) => Promise<Way>> = {
  alone: async (t, line) => ({ bad: await t.lineAlone(line), stood: {} }),
  'together from the first quest': (t, line) => t.joinsLate(line, 0),
  'the friend joins after a third': (t, line) => t.joinsLate(line, Math.ceil(line.length / 3)),
  'three, one drops out and comes back': (t, line) => t.threeFriends(line, 'drops'),
  'three, the leader leaves half-way': (t, line) => t.threeFriends(line, 'leader leaves', line.length >> 1),
};
// CAREER_LEAVES=8: besides, the leader leaves for good in the middle of a quest, at that many places of each line.
const LEAVES = Number(process.env.CAREER_LEAVES ?? 0);
for (let k = 0; k < LEAVES; k++) WAYS[`three, the leader gone inside a quest, ${k + 1} of ${LEAVES}`] = async (t, line) => {
  const at = Math.floor(((k + 0.5) * line.length) / LEAVES), mid = 1 + (k % 4), r = await t.threeFriends(line, 'leader leaves', at, mid);
  return { ...r, bad: r.bad.map((w) => `(${line[at]!.id} before step ${mid + 1}) ${w}`) };
};
/** Who has done the one is not asked for the other any more (the giver's own lines): it comes after. */
const AFTER: Record<string, string> = { mg_bethamez: 'mg_mzuleft', fg_silencemagistrate: 'fg_debtstoine', hr_oldflame: 'hr_taxcollector',
  fg_killhardheart: 'fg_bigbosses', ic29_crusher: 'ic28_urjorad' };
/** Shut for good in the original too. Who has done Adusamsi's errand before Lalatia sent them goes straight on to the next errand (IC28_Urjorad 1): a friend who
 *  was away when the leader was sent, and back when Adusamsi had the ring, is one of those (OT3-3430). */
const AS_IN_THE_ORIGINAL = /^cult, .*, afterwards: ic27_oracle stands at -1 /;
/** Iulus Truptor gives his errands in the order of their numbers. */
const number = (id: string): number => Number(/^ic_?(\d+)/.exec(id)?.[1] ?? 0) % 24; // the tokens and the oracle's from 24 on: whenever the rank is there
/** Stages of the same guild a plan takes for granted come first; then by rank. */
const inOrder = (plans: Table['plans'], { of, not, legs }: (typeof GUILDS)[string]): Leg[] => {
  const seams = (p: Table['plans'][number], k: string) => p.steps.flatMap((s) => (s.seams ?? []).filter((e) => e['k'] === k));
  const mine = new Map(plans.filter((p) => of.test(p.id.toLowerCase()) && !not?.test(p.id.toLowerCase()) && legs?.[p.id.toLowerCase()]?.length !== 0).map((p) => [p.id.toLowerCase(), p]));
  const needs = new Map([...mine].map(([id, p]) => [id, seams(p, 'journal').map((e) => String(e['quest']).toLowerCase()).concat(AFTER[id] ?? []).filter((q) => q !== id && mine.has(q))]));
  const rank = new Map([...mine].map(([id, p]) => [id, Math.max(0, ...seams(p, 'faction').map((e) => Number(e['rank'])))]));
  const left = new Set(mine.keys()), line: Leg[] = [];
  while (left.size) {
    const free = [...left].filter((id) => needs.get(id)!.every((q) => !left.has(q))).sort((a, b) => number(a) - number(b) || rank.get(a)! - rank.get(b)!);
    const id = free[0] ?? [...left][0]!; // two that take each other for granted: either is first
    left.delete(id);
    line.push(...(legs?.[id] ?? [{ id }]));
  }
  return line;
};

const pick = (env: string | undefined, dflt: RegExp): RegExp => (env ? new RegExp(env, 'i') : dflt);
const QUESTS = pick(process.env.CAREER_QUESTS, /./); // only these of a line
const guilds = Object.entries(GUILDS).filter(([name]) => pick(process.env.CAREER_LINES, /^(legion|temple)$/).test(name));

test('a career from the first quest to the last, with friends who come and go', { skip, timeout: 14_400_000 }, async (t) => {
  const table = await openTable(new RegExp(guilds.map(([, g]) => g.of.source).join('|'), 'i'), undefined, true);
  if (process.env.CAREER_WITNESS) table.witness.who = process.env.CAREER_WITNESS as 'lead' | 'mate';
  try {
    const bad: string[] = [], out: string[] = [], LOG = process.env.CAREER_LOG, fs = await import('node:fs');
    const jobs = guilds.flatMap(([name, g]) => { const line = inOrder(table.plans.filter((p) => QUESTS.test(p.id)), g); return Object.entries(WAYS).filter(([how]) => pick(process.env.CAREER_HOW, /./).test(how)).map(([how, play]) => ({ name, how, line, play })); });
    const work = async (): Promise<void> => {
      for (let j = jobs.shift(); j; j = jobs.shift()) {
        const { name, how, line, play } = j;
        const r = await play(table, line).catch((e: Error): Way => ({ bad: [`threw ${e.message.slice(0, 300)}`], stood: {} }));
        out.push(`${name}, ${how}: ${line.length} quests, ${r.bad.length} stops${r.drops === undefined ? '' : `, away ${r.drops} times`}; behind when they parted: ${JSON.stringify(r.stood)}; done again alone: ${r.again?.join(', ') || 'nothing'}`);
        bad.push(...r.bad.map((w) => `${name}, ${how}: ${w}`));
        if (LOG) fs.appendFileSync(LOG, [out.at(-1)!, ...r.bad.map((w) => `  ${name}, ${how}: ${w}`), ''].join('\n'));
      }
    };
    await Promise.all(Array.from({ length: Number(process.env.CAREER_AT_ONCE ?? 5) }, work));
    bad.push(...table.moved);
    if (LOG) fs.appendFileSync(LOG, table.moved.map((w) => `  ${w}\n`).join(''));
    out.push(...bad.filter((w) => AS_IN_THE_ORIGINAL.test(w)).map((w) => `shut as in the original: ${w}`));
    out.push(...[...table.withheld].map((w) => `not handed over: ${w}`));
    for (const o of out) t.diagnostic(o);
    if (LOG) fs.appendFileSync(LOG, [...table.withheld].map((w) => `not handed over: ${w}\n`).join(''));
    assert.deepEqual(bad.filter((w) => !AS_IN_THE_ORIGINAL.test(w)).slice(0, 20), []);
  } finally { await table.world.close(); }
});
