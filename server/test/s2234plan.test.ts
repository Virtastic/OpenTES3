// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2234 (findings 2281, 2301, 2300) without a browser: the levers, doors, floors and lines are where the run looks for them, the server's
// own credit code keeps A's word from B, and the run itself, played with a stand-in for the page, says PASS for the mended game, FAIL for
// the one before, and NOT JUDGED when something else went wrong.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { creditServer } from './creditserver';
import { srcMatch } from './srcassert';
import { buildEffectTables } from '../src/phase/effectcheck';
import { QUEST_PLACES } from '../src/core/questplace';
import { MW, code, dist, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2234'), gone = skipWithout(file);
const skip = gone || (MW && existsSync(join(MW, 'Bloodmoon.esm')) && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail Tribunal.esm + Bloodmoon.esm');
type P = { x: number; y: number; z: number };
type Step = { topic?: string; choice?: number; expectInfo: string };
type Pair = { cell: string; quest: string; from: number; word: number; gift?: number; npc: string; to: number; pays: string | number; guild?: string; before?: [string, number]; talk: Step[] };
type Stand = Record<string, unknown>;
interface Scen { CLAIMS: Record<string, string>; HALLS: string; INNER: string; LEVER1: string; DOOR1: string; LEVER6: string; DOOR6: string; PAST_X: number; CLICK_MS: number; AT: Record<'wakes' | 'lever1' | 'lever6' | 'near' | 'far', P>;
  VIVEC: Pair; STACEY: Pair; HANDS: Stand; chosen(only?: string): number[]; journey(ctx: unknown, only: number[], h: Stand): Promise<void>; [k: string]: unknown }
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2234: script classes on, three claims, a part alone by S2234_ONLY, and a JOURNEY.md row', { skip: gone }, async () => {
  const m = await load();
  assert.equal(m['managedPeer'], true);
  srcMatch(String(m['serverRules']), /scriptClasses\s*=\s*true/);
  assert.deepEqual(m.chosen(''), [2281, 2301, 2300]);
  assert.deepEqual(m.chosen('2300, 2281'), [2281, 2300]);
  assert.throws(() => m.chosen('2282'), /not one of/);
  srcMatch(journeyText(), journeyRow('s2234'), 'JOURNEY.md has the s2234 row');
});

test('s2234: the levers ask what 2281 says they ask, and everybody stands on the floor beside their lever', { skip }, async () => {
  const m = await load(), { db } = await retail();
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<{ type: string }>; sub: (r: unknown, k: string) => Buffer | undefined; zstr: (b: Buffer) => string };
  const floor = new Map<string, P[]>();
  for (const r of readRecords(join(MW!, 'Tribunal.esm'))) if (r.type === 'PGRD') {
    const p = sub(r, 'PGRP') ?? Buffer.alloc(0), pts: P[] = [];
    for (let o = 0; o + 16 <= p.length; o += 16) pts.push({ x: p.readInt32LE(o), y: p.readInt32LE(o + 4), z: p.readInt32LE(o + 8) });
    floor.set(zstr(sub(r, 'NAME')!).toLowerCase(), pts);
  }
  const only = (rec: string, cell: string) => { const l = placesOf(db, rec); assert.deepEqual(l.map((p) => p.cell), [cell.toLowerCase()], rec); return l[0]!.pos!; };
  const on = (p: P, cell: string) => floor.get(cell.toLowerCase())!.some((q) => q.x === p.x && q.y === p.y && Math.abs(q.z - p.z) <= 8);
  const [l1, d1, l6] = [only(m.LEVER1, m.HALLS), only(m.DOOR1, m.HALLS), only(m.LEVER6, m.INNER)];
  only(m.DOOR6, m.INNER);
  for (const [rec, door] of [[m.LEVER1, m.DOOR1], [m.LEVER6, m.DOOR6]] as const) {
    const s = code(scriptOn(db, rec).text);
    srcMatch(s, new RegExp(`if \\( "${m.DOOR6}"\\.state == 0 \\)[\\s\\S]*set "${door}"\\.state to 1[\\s\\S]*else[\\s\\S]*set "${door}"\\.state to 0`, 'i'), `${rec} asks door 6 which way to turn ${door}`);
  }
  assert.ok(dist(l1, m.AT.lever1) < 80 && dist(l6, m.AT.lever6) < 200, 'within reach of the levers');
  for (const [p, cell] of [[m.AT.lever6, m.INNER], [m.AT.near, m.HALLS], [m.AT.far, m.HALLS]] as const) assert.ok(on(p, cell), `${p.x},${p.y} is a path point of ${cell}`);
  assert.ok(m.AT.near.x < d1[0]! - 100 && m.PAST_X > d1[0]! + 50 && m.PAST_X < m.AT.far.x, 'door 1 is between the two');
  assert.deepEqual({ cellKey: m.HALLS, ...m.AT.wakes }, QUEST_PLACES[0]!.entry, 'where one wakes in the City');
});

test("s2234: Vivec and Stacey answer B as the run expects, and turn away whoever has A's stage", { skip }, async () => {
  const m = await load(), { db } = await retail();
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => { info: string | null; result?: string } };
  const d = f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x)));
  for (const o of [m.VIVEC, m.STACEY]) {
    assert.ok(placesOf(db, o.npc).some((p) => p.cell === o.cell.toLowerCase()), `${o.npc} is in ${o.cell}`);
    const ask = (stage: number, topic: string, choice?: number) => f.answer(d, { npc: o.npc, topic, cell: o.cell,
      state: { journal: { [o.quest]: stage, ...(o.before ? { [o.before[0]]: o.before[1] } : {}) }, factions: o.guild ? { [o.guild]: 1 } : {}, funcs: { 43: 0 }, ...(choice ? { choice } : {}) } });
    const topic = o.talk[0]!.topic!;
    let last = '';
    for (const s of o.talk) { const r = ask(o.gift ?? o.from, topic, s.choice); assert.equal(r.info, s.expectInfo, `${o.npc}: ${topic} ${s.choice ?? ''}`); last = code(r.result ?? ''); }
    srcMatch(last, new RegExp(`Journal "?${o.quest}"? ${o.to}`, 'i'));
    srcMatch(last, o.guild ? new RegExp(`ModPCFacRep ${o.pays} "${o.guild}"`, 'i') : new RegExp(`additem "?${o.pays}"? 1`, 'i'), 'the pay');
    assert.notEqual(ask(o.word, topic).info, o.talk[0]!.expectInfo, `${o.quest} ${o.word}: nothing any more`);
  }
});

// The first control run (65b8c54f, 24 December): the levers alone file no door's number, for the doors' script is the world's, and the page
// watches only its own scripts' objects and, for six seconds, whatever was clicked on.
test('s2234: only a click on door 6 itself files its number, so the run makes one, and the lever comes while the page still watches', { skip }, async () => {
  const m = await load(), { db } = await retail();
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { scriptClasses: unknown } };
  const classes = scan(defaultContentList(MW!)).scriptClasses, run = (id: string): string | undefined => {
    const c = classes as { scripts?: Record<string, { run: string }> } & Record<string, { run: string }>;
    return (c.scripts ?? c)[id]?.run;
  };
  for (const d of [m.DOOR1, m.DOOR6]) assert.equal(run(scriptOn(db, d).name.toLowerCase()), 'world', d);
  for (const l of [m.LEVER1, m.LEVER6]) assert.equal(run(scriptOn(db, l).name.toLowerCase()), 'client', l);
  const lua = readFileSync(join(import.meta.dirname, '..', '..', 'openmw', 'files', 'data', 'scripts', 'mp', 'quests.lua'), 'utf8');
  assert.ok(m.CLICK_MS <= Number(/^local MEMBER_WATCH_SECONDS = (\d+)/m.exec(lua)![1]) * 1000 - 1_000);
});

test("s2234: the server's credit code leaves B where B is, and logs it as a slip", { skip }, async () => {
  const m = await load();
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { refEffects: never; quests: never } };
  const t = scan(defaultContentList(MW!)), tables = buildEffectTables(t.refEffects, t.quests);
  for (const o of [m.VIVEC, m.STACEY]) {
    const s = creditServer(['a', 'b'], tables);
    for (const l of ['a', 'b']) s.setJournal(l, o.quest, o.from);
    assert.equal(s.write('a', o.quest, o.word).b!.stage, o.from, o.quest);
    assert.equal(tables.slipStages?.get(o.quest)?.has(o.word), true, 'quest.party_credit_slip is the reason');
    for (const i of [o.gift, o.to]) if (i) assert.equal(s.write('b', o.quest, i).b?.stage ?? i, i, `${o.quest} ${i} is still B's`);
  }
});

/** The run with a stand-in for engine and page. `mended`: the game after the three mends; `odd`: what goes wrong besides. */
async function play(m: Scen, only: number[], mended: boolean, odd: { unclicked?: boolean; quiet?: boolean; talk?: string; wall?: boolean; pull?: boolean } = {}) {
  const said: string[] = [], server: string[] = [], num: Record<string, number> = { [m.DOOR1]: 0, [m.DOOR6]: 0 };
  const filed: Record<string, number> = {}; // what the server has of the doors: only the number of one that was clicked on just before
  let drawn = false, x = 0, marker = 0, clicked = '';
  type C = { name: string; j: Record<string, number>; rep: number };
  const client = (name: string) => ({ name, j: {} as Record<string, number>, rep: 0, waitFor: async () => true, eval: async () => '', walk: async () => {}, close: async () => {}, luaErrors: () => [] as string[],
    cmd: async (c: string) => {
      const g = /^gvar:[^:]+:(-?\d+)$/.exec(c), s = /^snapto:(-?\d+)/.exec(c);
      if (g) marker = Number(g[1]);
      if (s) x = Number(s[1]);
      if (/^walk:/.test(c)) x = drawn && !odd.wall ? x + 60 : Math.min(x + 60, 1_120);
    } });
  const ctx = { log: (l: string) => { said.push(l); }, sleep: async () => {}, launchClient: async (n: string) => client(n), serverLogTail: () => server.join('\n') };
  const h: Stand = { BOOT: {}, STEP: 1, hasExpr: () => '', waitClasses: async () => {}, toughen: async () => {}, partyUp: async () => {}, jump: async () => {},
    pair: async (_: unknown, tag: string) => ({ a: client(`${tag}-a`), b: other = client(`${tag}-b`) }), seamRank: async () => {}, standingOf: async (c: C) => ({ rank: 1, reputation: c.rep }),
    globalOf: async () => marker, runLine: async (_: unknown, __: unknown, ___: string, line: string) => { marker = num[/"([^"]+)"\.state/.exec(line)![1]!]!; },
    activateAnswer: async (_: unknown, __: unknown, rec: string) => { // the levers' own scripts
      if (odd.pull) return { missed: true };
      if (rec === m.DOOR6) { if (!odd.unclicked) clicked = rec; return { missed: false }; }
      const door = rec === m.LEVER1 ? m.DOOR1 : m.DOOR6, open = num[m.DOOR6] === 0 ? 1 : 0;
      num[door] = open;
      if (door === m.DOOR1) drawn = open === 1;
      if (clicked === door && !mended) filed[door] = open;
      clicked = '';
      return { missed: false };
    },
    reloadPage: async () => { drawn = false; for (const k of Object.keys(num)) num[k] = filed[k] ?? 0; },
    stored: async () => ({ memberVars: mended ? {} : { [m.INNER.toLowerCase()]: { 'c:1:2': { state: 1 } } } }),
    cellOf: async () => m.HALLS, poseOf: async () => ({ x, y: 0, z: 0 }),
    stageByHook: async (_: unknown, c: C, q: string, n: number) => {
      c.j[q] = n;
      if (!other || c.name !== other.name.replace(/b$/, 'a') || ![m.VIVEC, m.STACEY].some((o) => o.quest === q && o.word === n)) return;
      if (!mended) other.j[q] = n;
      else if (!odd.quiet) server.push(`x ${JSON.stringify({ ts: new Date().toISOString(), event: 'quest.party_credit_slip', questId: q, index: n, from: c.name, to: other.name })}`);
    },
    stageNow: async (c: C, q: string) => c.j[q] ?? null, stageWithin: async (c: C, q: string, n: number) => c.j[q] === n, reaches: async (c: C, q: string, n: number) => assert.equal(c.j[q], n),
    converse: async (_: unknown, c: C, npc: string) => {
      if (odd.talk) throw new Error(odd.talk);
      const o = npc === m.VIVEC.npc ? m.VIVEC : m.STACEY;
      if (c.j[o.quest] !== (o.gift ?? o.from)) throw new Error(`[${c.name}] topic was answered by INFO 1, expected ${o.talk[0]!.expectInfo}`);
      c.j[o.quest] = o.to; c.rep += 5;
    },
    countUntil: async (_: unknown, c: C) => (c.j[m.VIVEC.quest] === 50 ? 1 : 0) };
  let other: (C & Record<string, unknown>) | undefined;
  const err = await m.journey(ctx, only, h).then(() => null, (e: Error) => e);
  return { err, said, lines: said.filter((l) => l.startsWith('VERDICT ')) };
}

test('s2234, played with a stand-in: PASS for the mended game, FAIL in all three for the one before, each by itself', { skip: gone }, async () => {
  const m = await load(), all = [2281, 2301, 2300];
  const good = await play(m, all, true);
  assert.equal(good.err, null, good.err?.message);
  assert.equal(good.lines.filter((l) => /^VERDICT \d+ PASS: /.test(l)).length, 3);
  const old = await play(m, all, false);
  assert.ok(old.err);
  assert.equal(old.lines.filter((l) => /^VERDICT \d+ FAIL: /.test(l)).length, 3);
  srcMatch(old.lines.join('\n'), /B was put at b8_meetvivec 55[^\n]*answered by INFO/);
  for (const s of [/SHOWS 2281: RECORD .*"state":1/, /SHOWS 2281: after the reload.* door 1 is at 0, door 6 at 1/, /SHOWS 2300: the journals: A at tg_ss_churchpolice 60, B at 60/]) assert.ok(old.said.some((l) => s.test(l)), String(s));
  for (const n of all) {
    assert.equal((await play(m, [n], true)).lines.length, 1);
    assert.equal((await play(m, [n], false)).lines[0]!.startsWith(`VERDICT ${n} FAIL`), true);
  }
});

test('s2234, played with a stand-in: what is not the finding is NOT JUDGED', { skip: gone }, async () => {
  const m = await load();
  const says = async (n: number, odd: object, re: RegExp) => { const r = await play(m, [n], true, odd); assert.ok(r.err); assert.ok(re.test(r.lines[0]!), r.lines[0]); };
  await says(2281, { pull: true }, /^VERDICT 2281 NOT JUDGED: .*no act_sotha_lever1a near A/);
  for (const n of [2301, 2300]) {
    await says(n, { quiet: true }, new RegExp(`^VERDICT ${n} NOT JUDGED: .*no quest.party_credit_slip`));
    await says(n, { talk: 'could not get within 160 u' }, new RegExp(`^VERDICT ${n} NOT JUDGED: `));
    await says(n, { talk: 'topic was answered by INFO 7, expected 8' }, new RegExp(`^VERDICT ${n} FAIL: .*is not paid`));
  }
  // As it was played first: without the click the old game passes too, which is why the click is there.
  assert.equal((await play(m, [2281], false, { unclicked: true })).err, null);
  const wall = await play(m, [2281], true, { wall: true }); // the walk cannot tell: the number alone
  assert.equal(wall.err, null, wall.err?.message);
  assert.ok(wall.said.some((l) => /the walk tells nothing here/.test(l)));
});
