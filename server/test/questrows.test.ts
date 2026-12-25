// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2532: the quests of docs/quest-audit/main-tribunal-bloodmoon.md no browser run has played ("needs a run"), each played
// from its plan (tools/quest-plans.mjs) on the retail dialogue and the server's own party credit (storyreplay.ts):
//   lead   one plays every step, the friend beside them; a step the credit leaves to the friend the friend plays too;
//   turns  the two take the steps in turn, so each goes on from what the other's step gave them (both ways round);
//   late   the friend is away for one step, comes back, and catches up while the first goes on.
// What lies in the world to be taken (the note in Bedal Alen's drawer) each has taken for themselves by the next step.
// Whoever plays a step brings what the plan says comes from outside the quest (gold, a bought item, a standing), and
// nothing else: what an earlier step gives must have reached them. A script's step is its journal line with the globals and locals its
// tables give it. Not seen here: fights, walks, doors, and the bodies of the dead.
import test from 'node:test';
import assert from 'node:assert/strict';
import { retail } from './sideplan';
import { menuOf, talkStep } from './plantalk';
import { rig, storySkip } from './storyreplay';

interface Seam { rank?: number; clan?: string; k: string; npc?: string; id?: string; n?: number; name?: string; value?: number; quest?: string; what?: string; items?: string[]; counts?: { npc?: string; name: string; value: number } }
interface Step { act: string; stage: number; also?: { npc?: string; name: string; value: number }[]; again?: boolean; sameInfo?: string[]; npc?: string; cell?: string; topic?: string | null; expectInfo?: string; choices?: { n: number; expectInfo: string }[]; seams?: Seam[]; script?: string; why?: string }
interface Plan { id: string; steps: Step[]; stages: number[]; finished: number[] }
type R = Awaited<ReturnType<typeof rig>>;

const ROWS = (process.env['ROWS'] ?? '^(b2[abc]_|c2_sunder$|tr0[5-9]_|merc_calvus|ms_(armor_crafter|badpets|barbarianbook|battlebots|blackdart|bouncer|cluttercollector|crimsonplague|estatesale|holyelf|matchmaker|museum|natural|performers|scrollsales|summoner|thief|warlords))');

/** ROWS=. ROWS_STAND=1: every plan of the game, and what a step asks of the character themselves (a rank, a level, an earlier quest) both
 *  friends bring: 706 of 756 clean on 2026-12-23. Of the other 50 the
 *  replay cannot play 27 for one alone; the 23 it can were read, and none is a fault of the credit (docs/sp-with-friends/SESSION-LOG.md, pass 211). */
const STANDING = process.env['ROWS_STAND'] !== undefined;
const { ATTRIBUTES, SKILLS } = await import('../tools/quest-plans.mjs' as string) as { ATTRIBUTES: string[]; SKILLS: string[] };
/** `n` kills `npc`; a friend beside them shares it unless their own story still needs the dead (finding 1180). */
function die(r: R, n: string, npc: string, count: number): void {
  const f = n === 'a' ? 'b' : 'a', shared = r.sharesDeath(f, npc);
  for (const x of shared ? [n, f] : [n]) r.st[x]!.dead[npc] = Math.max(r.st[x]!.dead[npc] ?? 0, count);
}

/** What each of the two has made of their character: level, skills, attributes, reputation (the numbers of the engine's dialogue functions). */
const MADE = new WeakMap<R, Record<string, Record<string, number>>>();
const NEW = { 2: 0, 5: 0, 6: 1, 10: 40, ...Object.fromEntries(SKILLS.map((_, i) => [11 + i, 5])), ...Object.fromEntries([51, 52, 53, 54, 55, 56, 57].map((f) => [f, 40])) };
const made = (r: R, n: string): Record<string, number> => { let m = MADE.get(r); if (!m) MADE.set(r, m = { a: { ...NEW }, b: { ...NEW } }); return m[n]!; };
/** What two friends who play together have both done before: the rank, the level, the quests the step asks for. */
function stand(r: R, q: string, s: Step): void {
  for (const n of ['a', 'b']) {
    const f = made(r, n), up = (k: number, v: number): void => { f[k] = Math.max(f[k] ?? 0, v); };
    f[2] = 0;
    for (const x of s.seams ?? []) {
      if (x.k === 'faction' && (r.doc(n).factions?.[x.id!]?.rank ?? 0) < x.rank!) r.member(n, x.id!, x.rank!);
      else if (x.k === 'journal' && x.quest !== q && (r.stage(n, x.quest!) ?? -1) < x.value!) r.apply(n, `Journal ${x.quest} ${x.value}`, undefined, true);
      else if (x.k === 'level') up(6, x.value!);
      else if (x.k === 'pcreputation') up(5, x.value!);
      else if (x.k === 'skill') up(11 + SKILLS.indexOf(x.id!), x.value!);
      else if (x.k === 'attribute') up(x.id === 'strength' ? 10 : 50 + ATTRIBUTES.indexOf(x.id!), x.value!);
      else if (x.k === 'reputation') f[2] = 3; // ready for the next rank
      else if (x.k === 'vampire') { f[60] = 1; r.apply(n, 'set PCVampire to 1', undefined, true); r.member(n, `clan ${x.clan}`, 1); }
    }
  }
}

function bring(r: R, n: string, s: Step): void {
  const st = r.st[n]!;
  for (const x of s.seams ?? []) {
    if (x.k === 'journal') { if ((r.stage(n, x.quest!) ?? -1) < x.value!) r.apply(n, `Journal ${x.quest} ${x.value}`, undefined, true); }
    else if (x.k === 'global') r.apply(n, `set ${x.name} to ${x.value}`, undefined, true);
    else if (x.k === 'disposition') st.disposition[x.npc!] = Math.min(100, Math.max(st.disposition[x.npc!] ?? 0, (r.D.npcs.get(x.npc!)?.disposition ?? 50) + x.value!)); // a plan's seam is a ModDisposition by that much
    else if (x.k === 'item') st.items[x.id!] = Math.max(st.items[x.id!] ?? 0, x.n ?? 1);
    else if (x.k === 'dead') {
      die(r, n, x.npc!, x.n ?? 1);
      if (x.counts?.npc) r.setLocal(n, x.counts.npc, x.counts.name, x.counts.value, true); else if (x.counts) r.apply(n, `set ${x.counts.name} to ${x.counts.value}`, undefined, true); // what their script adds up
    } else if (x.k === 'worn' || x.k === 'put' || x.k === 'spell' || x.k === 'led') { // done instead of written: what the speaker's script then reads off it
      if (x.k === 'worn') st.items[x.id!] = Math.max(st.items[x.id!] ?? 0, 1);
      for (const i of x.items ?? []) st.items[i] = Math.max(0, (st.items[i] ?? 0) - 1);
      if (x.npc) r.setLocal(n, x.npc, x.name!, x.value ?? 1, true); else if (x.name) r.apply(n, `set ${x.name} to 1`, undefined, true);
    } else if (x.k === 'local') r.setLocal(n, x.npc!, x.name!, x.value!, true);
    else if (x.k === 'unsupported') {
      let m = /^item (.+?) eq 0/.exec(x.what!); if (m) st.items[m[1]!] = 0;
      m = /^local (\w+) lt (-?\d+)/.exec(x.what!); if (m) r.setLocal(n, s.npc!, m[1]!, Number(m[2]) - 1, true);
    }
  }
}

/** What an earlier step asked of whoever played it and the other has to do for themselves: take what lies in the world, and be
 *  liked by the speaker (Ten-Tongues says TR09_Journalist 95 only from a liking of 80, as at 20). */
const lying = (r: R, n: string, s: Step): void => bring(r, n, { ...s, seams: (s.seams ?? []).filter((x) => x.k === 'item' || x.k === 'disposition') });

/** What the script that writes the stage sets on an actor besides, which no table names, for both here: each friend's contract with
 *  their own Calvus runs out by itself (30 days); Denegor's death script runs for whoever shares the death. (A friend without it
 *  is thanked by Hession for sparing him, MS_Bouncer 110: an end too.) */
const SCRIPT_LOCALS: Record<string, [string, string, number][]> = { 'merc_calvus:10': [['calvus horatius', 'companion', 0]], 'ms_bouncer:40': [['hession', 'hessdeath', 1]] };

/** `n` plays the step; what they hear instead of the planned line is said back when that ends it. */
function play(r: R, q: string, n: string, s: Step): string | null {
  if (STANDING) stand(r, q, s);
  bring(r, n, s);
  const f = STANDING ? made(r, n) : {};
  if (s.act !== 'talk') {
    if (s.act === 'kill') die(r, n, s.npc!, 1);
    const g = r.tables.stageGlobals.get(`${q}:${s.stage}`);
    for (const [k, v] of Object.entries(g?.set ?? {})) r.apply(n, `set ${k} to ${v}`, undefined, true);
    for (const [k, v] of Object.entries(g?.add ?? {})) r.apply(n, `set ${k} to ${Number(r.doc(n).globals?.[k] ?? 0) + Number(v)}`, undefined, true);
    for (const x of s.also ?? []) if (x.npc) r.setLocal(n, x.npc, x.name, x.value, true); else r.apply(n, `set ${x.name} to ${x.value}`, undefined, true); // what the script sets with it (Droth_var, for Geon Auline)
    for (const [npc, k, v] of SCRIPT_LOCALS[`${q}:${s.stage}`] ?? []) for (const x of ['a', 'b']) r.setLocal(x, npc, k, v, true);
    r.write(n, q, s.stage);
    return null;
  }
  const topic = s.topic ?? 'greeting', npc = s.npc!;
  const say = (a: ReturnType<R['ask']>, on: string): void => {
    r.apply(n, a.result ?? '', npc);
    r.st[n]!.talked.add(npc);
    const m = menuOf(on, String(a.info), a.result, r.openMenu(n, npc));
    if (m) r.menu(n, npc, m); else if (r.openMenu(n, npc)) r.menu(n, npc);
  };
  let bye = '';
  if (s.topic && !r.openMenu(n, npc)) { // the greeting comes first, unless a menu left open takes its place
    const hello = r.ask(n, npc, 'greeting', s.cell!, undefined, f);
    if (hello.info !== null) say(hello, 'greeting');
    if (/^\s*goodbye/im.test(hello.result ?? '')) bye = `greeting ${hello.info} says goodbye; `;
  }
  // Any other line may come first: what it writes is written, and the topic is asked again.
  const why = talkStep(s, { ask: (c) => r.ask(n, npc, topic, s.cell!, c, f), say: (a) => say(a, topic), left: () => r.openMenu(n, npc)?.info, drop: () => r.menu(n, npc),
    roll: (x) => { r.apply(n, `set random100 to ${x}`, undefined, true); }, through: () => true });
  return (r.stage(n, q) ?? -1) >= s.stage ? null : bye + (why ?? 'the line writes nothing');
}

/** Steps that are another way through the quest: one man is sent to Marena, and the others then say no (90 and 100, or 110). */
const OTHER_WAY: Record<string, number[]> = { ms_matchmaker: [90, 100] };
/** What the way left out would have brought. */
const BRINGS: Record<string, Seam[]> = { 'ms_matchmaker:110': [{ k: 'global', name: 'matchmakegoval', value: 3 }] };
const stepsOf = (p: Plan): Step[] => p.steps.filter((s) => s.act !== 'hook' && !OTHER_WAY[p.id]?.includes(s.stage))
  .map((s) => ({ ...s, seams: [...(s.seams ?? []), ...(BRINGS[`${p.id}:${s.stage}`] ?? [])] }));
const name = (s: Step): string => `${s.stage} (${s.npc ?? s.script})`;

/** What goes wrong in one way of playing `p`: `who(i)` plays step i, the friend is away at step `out`. */
async function round(p: Plan, how: string, who: (i: number) => string, out = -1): Promise<{ bad: string[]; own: Set<number> }> {
  const r = await rig(), bad: string[] = [], own = new Set<number>(), steps = stepsOf(p);
  const need = (n: string, i: number): boolean => (r.stage(n, p.id) ?? -1) < steps[i]!.stage;
  const catchUp = (n: string, to: number): void => {
    for (let i = 0; i <= to; i++) if (need(n, i)) { own.add(steps[i]!.stage); for (let k = 0; k < i; k++) lying(r, n, steps[k]!); const w = play(r, p.id, n, steps[i]!); if (w) { bad.push(`${p.id} ${how}: ${n} at ${r.stage(n, p.id) ?? 'nothing'} cannot play ${name(steps[i]!)}: ${w}`); return; } }
  };
  r.away('b', out === 0);
  try {
    for (let i = 0; i < steps.length && bad.length === 0; i++) {
      const w = who(i), f = w === 'a' ? 'b' : 'a';
      if (need(w, i)) { for (let k = 0; k < i; k++) lying(r, w, steps[k]!); const x = play(r, p.id, w, steps[i]!); if (x) { bad.push(`${p.id} ${how}: ${w} at ${r.stage(w, p.id) ?? 'nothing'} cannot play ${name(steps[i]!)}: ${x}`); break; } }
      if (out < 0) catchUp(f, i);
      else if (i === out) r.away('b', false); // back after the step they missed
      else if (i > out) catchUp('b', i);
      if (i + 1 === out) r.away('b', true);
    }
  } finally { await r.close(); }
  return { bad, own };
}

test('every quest nobody has run yet is played by one, by two in turns, and by a friend who missed a step', { skip: storySkip() }, async (t) => {
  const { files } = await retail();
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: Plan[] } };
  const plans = buildPlans(files, {}).plans.filter((p) => new RegExp(ROWS).test(p.id) && stepsOf(p).length > 0);
  for (const p of plans) await t.test(p.id, async () => { // one verdict per quest, so a run cut short still says something
    const bad: string[] = [], t0 = Date.now();
    const steps = stepsOf(p), lead = await round(p, 'lead', () => 'a');
    bad.push(...lead.bad);
    if (process.env['ROWS_SAY']) console.log(`${Date.now() - t0} ms ${p.id}: ${steps.map((s) => s.stage).join(' ')}; the friend's own: ${[...lead.own].join(' ') || '-'}`);
    for (const k of [0, 1]) bad.push(...(await round(p, `turns ${k}`, (i) => (i % 2 === k ? 'a' : 'b'))).bad);
    for (let i = 0; i < steps.length; i++) bad.push(...(await round(p, `late at ${steps[i]!.stage}`, () => 'a', i)).bad);
    if (process.env['ROWS_SAY']) console.log(`VERDICT ${p.id}: ${bad.length ? bad.join(' || ') : 'ok'}`);
    assert.equal(bad.length, 0, bad.slice(0, 12).join('\n'));
  });
});
