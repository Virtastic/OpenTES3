// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A PARTY OF TWO THAT LOSES ONE AT EVERY STEP. Plays quest plans of the retail game (server/tools/quest-plans.mjs) against
// the real server with the retail phase tables, with bots/questmodel.ts for the browsers and the sim peer: the leader plays
// a quest to its end with a friend beside them, and the friend's page closes over step k and comes back after it, for every
// k. Then the leader goes, and the friend must be able to play what they missed, alone, to the end: whatever party credit
// moved them past or left out, no line may be out of reach.
// What it cannot show is in questmodel.ts's header (no engine, no script of the game, no walking, no fight). A stage a script
// writes is written as the plan says; the globals the tables name with it are set as the script sets them.
// Not a test file (no .test.ts): imported by tribunaldrops.test.ts and bloodmoondrops.test.ts.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onLog } from '../src/log';
import { tmpDataDir } from './helpers';
import { loadLibs, ModelClient, openWorld, type Plan, type Step, type World } from '../bots/questmodel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const CONTENT = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => d && CONTENT.every((f) => existsSync(join(d, f))));
const RUNNER = existsSync(fileURLToPath(new URL('../../wasm-build/mp-scenarios/_qmcrew.mjs', import.meta.url)));
export const skip = !MW ? 'no retail data' : !RUNNER ? 'no wasm-build/ beside server/' : false;

/** Which side of Raven Rock: the friend chose as the leader did (stagesides1272.test.ts has the two sides). */
const SIDES = new Set(['colonyside']);
/** What each picks up for themselves on the way, and nobody has lines for them without (the note at Tharsten's trial). */
const OWN_COPY = new Set(['bk_bmtrial_unique']);
const AWAY = { cell: 'balmora, council club', pos: [0, 0, 0] as [number, number, number] };

/** What a script of the game does between two steps, or a quest played before, and no plan says: commands of the model,
 *  before the step to a stage. */
const BEFORE: Record<string, Record<number, string[]>> = {
  // SkaalAttack goes on to 4 with the last of the werewolves (wereskaalscript); at 3 every greeting is the attack's.
  bm_skaalattack: { 40: ['gvar:skaalattack:4'] },
  // Falx Carius's officer is one or the other (the game rolls it).
  bm_smugglers: { 45: ['gvar:luciuschosen:0'] },
  // The trial comes after the stones: Tharsten speaks of nothing else before them.
  bm_trial: { 10: ['quest:bm_stones:100'] },
};
/** Steps the plan has and one character does not play: the other road to the next stage, or the other side's. */
const NOT_ONE_ROAD: Record<string, number[]> = {
  bm_smugglers: [50], // somebody else in the fort, not Gaea
  bm_retribution: [50, 70], // the gem as a gift, or stolen; the road played is 60, off his body
  bm_brodirgrove: [40], // 40 is the first answer, 50 the second of the same menu
  co_11: [10], // Carnius's; the road played is Falco's
};
/** Steps the plan words so that this model cannot play them. */
const REWORD: Record<string, Record<number, Partial<Step> & Record<string, unknown>>> = {
  // With the book in the pack he asks in his greeting, before any topic, and the greeting's own lines take the answers.
  bm_brodirgrove: { 50: { topic: null, forced: true, expectInfo: '18734306931781631090', choices: [{ n: 1, expectInfo: '1527335051386222389' }, { n: 2, expectInfo: '188192166558639640' }] } },
  // His feet are on the border of the cell: whoever walks up to him stands in the next one.
  bm_bearhunt1: Object.fromEntries([45, 50, 60].map((i) => [i, { pos: [-172500, 196100, 984] }])),
};

export type Table = { world: World & { close(): Promise<void> }; plans: Plan[]; run(plan: Plan, drop: number | null, late?: boolean): Promise<string[]>; alone(plan: Plan): Promise<string | null> };

export async function openTable(pick: RegExp): Promise<Table> {
  let tables = process.env.OMW_TEST_TABLES;
  const files = CONTENT.map((f) => join(MW!, f));
  if (!tables) {
    tables = tmpDataDir();
    // A process of its own: what the scan holds in memory is gone before the world starts.
    execFileSync('sh', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW!, tables], { stdio: 'ignore' });
  }
  const libs = await loadLibs(), built = libs.plans.buildPlans(files, {});
  Object.assign(libs.s710.PACE, { states: false, move: 0, snap: 0, seam: 0, global: 5, poll: 5 });
  const plans = (built.plans as Plan[]).filter((p) => pick.test(p.id) && p.steps.length > 0).map((p) => ({ ...p,
    steps: p.steps.filter((s) => !NOT_ONE_ROAD[lc(p.id)]?.includes(s.stage ?? -1)).map((s) => ({ ...s, ...REWORD[lc(p.id)]?.[s.stage ?? -1] })) }));
  const world = await openWorld(built.plans, MW!, tables, { libs });
  const table = JSON.parse(readFileSync(join(tables, 'phase-quests.json'), 'utf8')) as Record<string, { globals?: Record<string, { set?: Record<string, number>; add?: Record<string, number> }> }>;
  const kills = JSON.parse(readFileSync(join(tables, 'story-kills.json'), 'utf8')) as Record<string, { quest: string; index: number; from?: number; source?: string }[]>;
  // Whom a script of their own switches on at a stage (Constans Atrius, Eno Romari).
  const comes = new Set(Object.values(JSON.parse(readFileSync(join(tables, 'phase-refs.json'), 'utf8')) as Record<string, Record<string, { id?: string; ops?: string[]; stages?: string[] }>>)
    .flatMap((refs) => Object.values(refs)).filter((v) => v?.ops?.includes('enable') && (v.stages?.length ?? 0) > 0).map((v) => lc(v.id)));
  const text: string[] = [];
  onLog((e) => { if (/player\.death|quest\.party/.test(String(e['event']))) text.push(JSON.stringify(e)); });
  const ctx = { log: () => {}, sleep: (ms: number) => nap(Math.min(ms, 10)), serverLogSince: (mark: number) => ({ text: text.slice(mark).join('\n'), mark: text.length }), deathsOf: () => 0 };
  let n = 0;

  const joined = async (name: string, again = false): Promise<ModelClient> => { const c = await ModelClient.join(world, name, again); c.keepsMenus = true; return c; };
  const awake = (c: ModelClient): void => { const p = world.server.roster.get(c.playerId); if (p) p.lastInputAt = Date.now(); };
  /** That script, on this player's own game: without its report the server, once somebody else has made it, holds the speaker for
   *  absent in this one's world, and rightly. Somebody they have a fact of their own about (dead, switched off) stays as they are. */
  const appear = async (c: ModelClient, npc: string, cell: string, pos: [number, number, number]): Promise<void> => {
    const fact = (): unknown => (world.data.at.get(npc) ?? []).map((p) => world.server.world.viewerFacts?.(c.charId, p.cell)?.[p.refKey!]).find(Boolean);
    if (!comes.has(npc) || fact()) return;
    await c.go(cell, pos);
    await c.cmd(`mwscript:${npc}:"${npc}"->enable`);
    for (const until = Date.now() + 2_000; !fact() && Date.now() < until;) await nap(5);
  };
  /** One step of the quest by `c`: null, or why it cannot be played. */
  const step = async (c: ModelClient, plan: Plan, s: Step): Promise<string | null> => {
    awake(c);
    c.playing = { plan, step: s };
    try {
      if (s.act === 'script' || s.act === 'kill') {
        const g = table[lc(plan.id)]?.globals?.[String(s.stage)];
        for (const [k, v] of Object.entries(g?.set ?? {})) await c.cmd(`gvar:${k}:${v}`);
        for (const [k, v] of Object.entries(g?.add ?? {})) await c.cmd(`gvar:${k}:${(c.me.globals[k] ?? 0) + v}`);
        if (s.act === 'script') c.asScript();
      }
      for (const cmd of BEFORE[lc(plan.id)]?.[s.stage ?? 0] ?? []) await c.cmd(cmd);
      if (s.act === 'talk' && s.npc && s.cell && s.pos) await appear(c, lc(s.npc), s.cell, s.pos as [number, number, number]);
      // A thing they have is not given to them again: some lines ask for exactly one (Louis's journal and amulet).
      const seams = (s.seams ?? []).filter((e) => e['k'] !== 'item' || (c.me.items[lc(e['id'])] ?? 0) < Number(e['n'] ?? 1));
      await libs.s710.playStep(ctx, c, built.cells, plan, { ...s, seams }, 0);
      return null;
    } catch (e) { return String((e as Error).message).split('\n')[0]!.slice(0, 260); }
  };
  /** What the step takes for granted from other quests: both have played those. */
  const sameAs = async (c: ModelClient, e: Record<string, unknown>): Promise<void> => {
    if (e['k'] === 'journal' && (c.me.journal[lc(e['quest'])] ?? -1) < Number(e['value'])) await c.cmd(`quest:${String(e['quest'])}:${String(e['value'])}`);
    else if (e['k'] === 'global' && SIDES.has(lc(e['name']))) await c.cmd(`gvar:${lc(e['name'])}:${String(e['value'])}`);
    else if (e['k'] === 'faction') await c.cmd(`faction:${String(e['id'])}:${String(e['rank'])}`);
    else if (e['k'] === 'item' && OWN_COPY.has(lc(e['id'])) && !((c.me.items[lc(e['id'])] ?? 0) > 0)) await c.cmd(`give:${lc(e['id'])}`);
    else if (e['k'] === 'skill') await c.cmd(`setskill:${String(e['id'])}:${String(e['value'])}`);
  };
  const stageOf = (c: ModelClient, plan: Plan): number => c.me.journal[lc(plan.id)] ?? -1;
  /** A menu left open for them (finding 436) is asked again at the next talk: they give the answer the plan gives last. */
  const answer = async (c: ModelClient, plan: Plan): Promise<void> => {
    for (const [i, s] of plan.steps.entries()) {
      const menu = s.npc ? c.keptMenu(lc(s.npc)) : undefined;
      if (!menu || lc(menu['quest']) !== lc(plan.id)) continue;
      if (s.cell && s.pos) await c.go(s.cell, s.pos);
      await c.cmd(`bot:menu:${lc(s.npc)}`);
      for (const later of plan.steps.slice(i)) for (const ch of ((later as Any).choices ?? []) as { n: number }[]) if (lc(later.npc) === lc(s.npc) && c.openChoices.includes(ch.n)) { await c.cmd(`bot:choice:${ch.n}`); break; }
      await c.cmd('bot:bye');
      return;
    }
  };
  /** The rest of the quest, alone, from wherever this character stands. */
  const finish = async (c: ModelClient, plan: Plan): Promise<string | null> => {
    // A step that cannot be played may be one of two roads (Hroldar dead at CO_9a 60: his own 70 is gone, Carnius asks after his
    // death and writes 90). Then a line somebody still says must take them past it: no script or kill is taken for granted.
    let stuck: string | null = null;
    await answer(c, plan);
    for (const s of plan.steps) {
      if (s.stage !== undefined && stageOf(c, plan) >= s.stage) continue;
      if (stuck && s.act !== 'talk') continue;
      const from = stageOf(c, plan), why = await step(c, plan, s);
      // Another line than the planned one that moves the quest as far is as good.
      if (!why || (s.stage !== undefined && stageOf(c, plan) >= s.stage)) { if (s.stage !== undefined) stuck = null; } else stuck ??= `stands at ${from} and cannot play ${s.act} ${s.stage ?? ''} (${s.npc ?? s.script ?? ''}): ${why}`;
    }
    return stuck;
  };
  /** Every message sent before is answered: the server has taken what the step wrote. */
  const taken = async (c: ModelClient, plan: Plan): Promise<void> => {
    for (const until = Date.now() + 5_000; Date.now() < until; await nap(5)) {
      const doc = world.server.playerStore.getCached(c.charId) as { journal?: Record<string, number> } | undefined;
      const have = Object.entries(doc?.journal ?? {}).find(([q]) => lc(q) === lc(plan.id))?.[1] ?? -1;
      if (have >= stageOf(c, plan)) break;
    }
    await nap(20);
  };

  const alone = async (plan: Plan): Promise<string | null> => {
    const c = await joined(`solo${++n}`);
    try { return await finish(c, plan); } finally { c.close(); }
  };

  /** The leader's quest with a friend: gone over step `drop`, or (late) not there before it. */
  const run = async (plan: Plan, drop: number | null, late = false): Promise<string[]> => {
    const id = ++n, bad: string[] = [], beside: string[] = [];
    const lead = await joined(`lead${id}`);
    let mate = await joined(`mate${id}`);
    const together = (): void => {
      world.server.social.partyInvite(player(lead), player(mate).accountKey);
      world.server.social.partyAccept(player(mate), player(lead).accountKey);
    };
    const player = (c: ModelClient) => world.server.roster.get(c.playerId)!;
    try {
      if (!late) together();
      for (const [i, s] of plan.steps.entries()) {
        const gone = !late && i === drop;
        if (late && i < drop!) { // the leader is alone so far
          const why = await step(lead, plan, s);
          if (why && !(s.stage !== undefined && stageOf(lead, plan) >= s.stage)) return [`the leader cannot play ${s.act} ${s.stage ?? ''}: ${why}`];
          await taken(lead, plan);
          continue;
        }
        if (late && i === drop) together();
        if (gone) { mate.close(); await mate.tc.closed; }
        else {
          if (s.cell && s.pos) await mate.go(s.cell, s.pos);
          else if (mate.cell !== lead.cell) await mate.go(lead.cell, lead.pos);
          for (const e of s.seams ?? []) if (late ? SIDES.has(lc(e['name'])) : drop === null || i < drop || SIDES.has(lc(e['name']))) await sameAs(mate, e);
          awake(mate);
        }
        const fell = lc(s.npc), had = mate.me.dead[fell] ?? 0;
        const why = await step(lead, plan, s);
        if (why && !(s.stage !== undefined && stageOf(lead, plan) >= s.stage)) { bad.push(`the leader cannot play ${s.act} ${s.stage ?? ''}: ${why}`); return bad; }
        await taken(lead, plan);
        // A death that was the friend's too ran its script on their game as well.
        if (!gone && s.act === 'kill' && (mate.me.dead[fell] ?? 0) > had) {
          for (const k of kills[fell] ?? []) if (k.source?.startsWith('script:') && stageOf(mate, { id: k.quest } as Plan) >= (k.from ?? -1) && stageOf(mate, { id: k.quest } as Plan) < k.index) await mate.cmd(`quest:${k.quest}:${k.index}`);
          await taken(mate, plan);
        }
        if (gone) {
          const was = mate;
          mate = await joined(was.name, true);
          await mate.cameBack(was);
          continue;
        }
        // The first line of a quest is each one's own, and so is whatever credit leaves to them. Beside the leader they see
        // the leader's world, where the victim may lie dead already: what cannot be done here is done alone, below.
        if (!late && s.stage !== undefined && stageOf(mate, plan) < s.stage && (drop === null || i < drop)) {
          const own = await step(mate, plan, s);
          if (own) beside.push(`(beside the leader, ${s.act} ${s.stage}: ${own})`); else await taken(mate, plan);
        }
      }
      lead.close();
      await lead.tc.closed;
      for (const until = Date.now() + 10_000; world.server.partyPhase.partyWorldOf(player(mate), mate.cell) !== undefined && Date.now() < until;) await nap(20);
      // They leave the place once, as anybody does between two sittings: a death that was not theirs (finding 1180) is on
      // their screen for as long as they stay.
      const back = { cell: mate.cell, pos: mate.pos };
      await mate.go(AWAY.cell, AWAY.pos);
      const lent = (): boolean => Object.values((world.server.playerStore.getCached(mate.charId) as { respawnDue?: Record<string, { atH: number }> } | undefined)?.respawnDue ?? {}).some((d) => d.atH <= world.hours());
      for (const until = Date.now() + 8_000; lent() && Date.now() < until;) await nap(50);
      await nap(50);
      await mate.go(back.cell, back.pos);
      await nap(50);
      // Anybody can win somebody over: the friend is liked as much as the leader was.
      for (const [npc, n] of Object.entries(lead.me.liked)) mate.me.liked[npc] = Math.max(n, mate.me.liked[npc] ?? 0);
      const left = await finish(mate, plan);
      if (left) bad.push([left, ...beside].join(' '));
      return bad;
    } finally { if (!lead.closed) lead.close(); if (!mate.closed) mate.close(); }
  };
  return { world, plans, run, alone };
}

/** Every plan of the table: alone, together, and with the friend gone over each step in turn. The complaints, one line each. */
export async function playAll(t: Table, atOnce = 10): Promise<{ bad: string[]; runs: number }> {
  const bad: string[] = [], todo = [...t.plans];
  let runs = 0;
  await Promise.all(Array.from({ length: atOnce }, async () => {
    for (let p = todo.shift(); p; p = todo.shift()) {
      const why = await t.alone(p).catch((e: Error) => `threw ${e.message.slice(0, 200)}`);
      runs++;
      if (why) { bad.push(`${p.id}, one player: ${why}`); continue; } // the quest itself: no word on the party
      for (const k of [null, ...p.steps.keys()]) {
        const at = k === null ? 'nobody gone' : `the friend gone over ${p.steps[k]!.stage ?? `step ${k}`}`;
        for (const b of await t.run(p, k).catch((e: Error) => [`threw ${e.message.slice(0, 200)}`])) bad.push(`${p.id}, ${at}: ${b}`);
        runs++;
      }
      // Somebody who comes along late has not begun: they play it all afterwards, whatever was done beside them. From the
      // middle of the quest on; from every step with OMW_DROPS=all, which takes twice as long.
      for (const k of p.steps.keys()) if (process.env.OMW_DROPS === 'all' ? k > 0 : k > 0 && k === p.steps.length >> 1) {
        for (const b of await t.run(p, k, true).catch((e: Error) => [`threw ${e.message.slice(0, 200)}`])) bad.push(`${p.id}, the friend there from ${p.steps[k]!.stage ?? `step ${k}`} on: ${b}`);
        runs++;
      }
    }
  }));
  return { bad, runs };
}
