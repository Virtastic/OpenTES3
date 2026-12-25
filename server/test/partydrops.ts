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
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onLog } from '../src/log';
import { tmpDataDir } from './helpers';
import { loadLibs, ModelClient, openWorld, relogDiff, type Plan, type Step, type World } from '../bots/questmodel';
import { SHARED_OUT } from '../src/core/stuckrepair';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
export const CONTENT = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => d && CONTENT.every((f) => existsSync(join(d, f))));
const RUNNER = existsSync(fileURLToPath(new URL('../../wasm-build/mp-scenarios/_qmcrew.mjs', import.meta.url)));
export const skip = !MW ? 'no retail data' : !RUNNER ? 'no wasm-build/ beside server/' : false;

/** Which side of Raven Rock: the friend chose as the leader did (stagesides1272.test.ts has the two sides). */
const SIDES = new Set(['colonyside']);
/** What each picks up for themselves on the way, and nobody has lines for them without: the note at Tharsten's trial, and the band on
 *  Barilzar's body, which is no step of the plan (the server owes it to everybody who holds the death: core/questloot.ts). */
const OWN_COPY = new Set(['bk_bmtrial_unique', 'mazed_band']);
/** Places only a script of the player's own quest leads into. */
const SEALED = /^(solstheim, mortrag glacier|sotha sil,)/i;
const AWAY = { cell: 'balmora, council club', pos: [0, 0, 0] as [number, number, number] };

/** What a script of the game does between two steps, or a quest played before, and no plan says: commands of the model,
 *  before the step to a stage (`own:<item>`: given to whoever has none). */
const BEFORE: Record<string, Record<number, string[]>> = {
  // SkaalAttack goes on to 4 with the last of the werewolves (wereskaalscript); at 3 every greeting is the attack's.
  bm_skaalattack: { 40: ['gvar:skaalattack:4'] },
  // Falx Carius's officer is one or the other (the game rolls it).
  bm_smugglers: { 45: ['gvar:luciuschosen:0'] },
  // luciusscript: he has walked up to them and had his say about the captain (each player's own page runs it).
  // The trial comes after the stones: Tharsten speaks of nothing else before them.
  bm_trial: { 10: ['quest:bm_stones:100'] },
  // The bowl of the quest's first stage lies on a table: the script that writes the stage is on it, and whoever goes on picked it up.
  ms_piernette: { 10: ['own:misc_beluelle_silver_bowl'], 90: ['own:misc_beluelle_silver_bowl'], 100: ['own:misc_beluelle_silver_bowl'] },
  // The bride's presents: whoever was credited past Savile Imayn's two questions buys their own for her, as she asks.
  b3_zainabbride: { 45: ['exquisite_shirt_01', 'exquisite_skirt_01', 'exquisite_shoes_01', 'potion_t_bug_musk_01'].map((i) => `own:${i}`) },
};
/** Steps the plan has and one character does not play: the other road to the next stage, or the other side's. */
const NOT_ONE_ROAD: Record<string, number[]> = {
  bm_smugglers: [50], // somebody else in the fort, not Gaea
  bm_retribution: [70], // the gem stolen; the road played is 60, off his body (REWORD)
  va_vampmarara: [10], // the plan's speaker sends every vampire away; Marara begins it herself at 20
  ic27_oracle_a: [45, 50], // Adusamsi says one of three goodbyes and is gone: 45 to whoever has the ice blade, 50 to whoever nobody sent
};
/** Stages after which the speaker talks on only in the same conversation (scan-quests.mjs SAME_TALK_STAGES): the topics of the rest. */
const TALKS_ON: Record<string, Record<number, string[]>> = { va_vampchild: { 70: ['killed by your kind', 'vilandon'] }, va_vampcurse: { 20: ['way to escape'] } };
/** Steps the plan words so that this model cannot play them. */
const REWORD: Record<string, Record<number, Partial<Step> & Record<string, unknown>>> = {
  // The plan has the gem as a gift (50); here it is taken off his body: a death and its loot are what two friends share.
  bm_retribution: { 50: { act: 'kill', stage: 60, script: 'sigvatrscript', topic: null, seams: [] } },
  // The plan begins with Carnius (10); the road played is Falco's, who sends you himself at 20.
  co_11: { 10: { stage: 20, npc: 'falco galenus', cell: '-25,19', pos: [-197322, 160351, 869], expectInfo: '13854314421121627306', seams: [{ k: 'global', name: 'colonyside', value: 1 }, { k: 'journal', quest: 'co_10', value: 100 }] } },
  // What the leader fetched before a step the friend was credited with, and the friend still needs when they hand in alone: Senilia's report,
  // Heler's death (he stands again for whoever wants him), and the money of the errand out of their own purse (credit gives no gold).
  mg_excavation: { 100: { seams: [{ k: 'item', id: 'bk_seniliasreport', n: 1 }] } },
  // Codus writes Cienne's entry only while he likes the player less than 70 (from there on his own): she is asked herself.
  ic10_cienne: { 1: { npc: 'cienne sintieve', cell: 'ald-ruhn, cienne sintieve: alchemist', pos: [-643, -374, -503], expectInfo: '30324210782742519402' } },
  ic16_haunting: { 50: { seams: [{ k: 'dead', npc: 'ancestor_guardian_heler', cell: 'heleran ancestral tomb', pos: [5504, 3904, 14496], refKey: 'c:333306:0' }] } },
  hh_rentcollector: { 100: { seams: [{ k: 'item', id: 'gold_001', n: 100 }] } },
  mg_paydues: { 100: { seams: [{ k: 'item', id: 'gold_001', n: 2000 }] } },
  // Stacey talks of the locket only to somebody who has put her gloves on.
  tg_ss_generosity1: { 100: { seams: [{ k: 'worn', id: 'common_glove_r_balmolagmer', name: 'tgglove' }] } },
  fg_deseledebt: { 100: { seams: [{ k: 'item', id: 'gold_001', n: 200 }] } },
  // His feet are on the border of the cell: whoever walks up to him stands in the next one.
  bm_bearhunt1: Object.fromEntries([45, 50, 60].map((i) => [i, { pos: [-172500, 196100, 984] }])),
};

/** Raven Rock played for Carnius Magius to the end, where the plan of a quest goes over to Falco or ends with him: the steps left
 *  out, and those said by Carnius instead. The rest of his line has plans of its own (co_6a, _8a, _9a, _12a, _13a). */
const CARNIUS = { act: 'talk', npc: 'carnius magius', cell: 'fort frostmoth, imperial cult shrine', pos: [3504, 4653, 16407] };
const HIS_SIDE = [{ k: 'global', name: 'colonyside', value: 2 }, { k: 'faction', id: 'east empire company', rank: 1 }];
const FOR_CARNIUS: Record<string, { without: number[]; says: Record<string, unknown>[] }> = {
  co_choice: { without: [40], says: [{ stage: 50, topic: 'aiding me', expectInfo: '3673208881304510560', choices: [{ n: 3, expectInfo: '21654105471991116184' }], seams: [] }] },
  co_4: { without: [30, 50, 90, 110], says: [
    { stage: 60, topic: 'decision', expectInfo: '16742146962583030910', choices: [{ n: 4, expectInfo: '56254389373526511' }], seams: HIS_SIDE },
    { stage: 100, topic: 'assignment', expectInfo: '10322196102108324547', choices: [], seams: HIS_SIDE }] },
  co_7: { without: [10, 90], says: [{ stage: 110, topic: 'seler favelnim', expectInfo: '163207604672914768', choices: [], seams: HIS_SIDE }] },
  co_10: { without: [20, 100], says: [{ stage: 110, topic: 'assignment', expectInfo: '151786714204938018', choices: [], seams: HIS_SIDE }] },
  co_11: { without: [20, 60], says: [{ stage: 70, topic: 'hire guards', expectInfo: '123201239136397700',
    choices: [{ n: 10, expectInfo: '7227139893029531887' }, { n: 12, expectInfo: '1866522593023819653' }], seams: HIS_SIDE }] },
};
/** Writs with two names on them. */
const WRITS_OF_TWO = new Set(['mt_writvendu', 'mt_writnavil']);
/** Those quests on Carnius's road, out of all the plans. */
export function carniusRoad(all: Plan[]): Plan[] {
  return all.filter((p) => FOR_CARNIUS[lc(p.id)]).map((p) => {
    const road = FOR_CARNIUS[lc(p.id)]!;
    const steps = [...p.steps.filter((s) => !road.without.includes(s.stage ?? -1)), ...road.says.map((s) => ({ ...CARNIUS, ...s }) as unknown as Step)];
    return { ...p, steps: steps.sort((a, b) => (a.stage ?? 0) - (b.stage ?? 0)) };
  });
}

/** Quests that ask for a talk and also end by the death of whom one should talk to, once it is in one's own count (read in the retail lines and scripts):
 *  Tienius Delitian's line for TR08_Hlaalu 170, Dilborn's script for MS_BarbarianBook 140 to 160. A friend's kill is such a death. */
const DEAD_ENDS: Record<string, string[]> = { tr08_hlaalu_alen: ['bedal alen'], tr08_hlaalu_berano: ['forven berano'], tr08_hlaalu_hloggar: ['hloggar the bloody'], ms_barbarianbook: ['drathas nerus'] };

/** One quest of a line, or the part of it between two stages. */
export type Leg = { id: string; from?: number; to?: number };
/** One of a party whose members are not at the same point: the lines this character plays, each played alone up to `at` quests and `steps`
 *  more steps before they meet. */
export type Uneven = { name: string; level?: number; lines: { line: Leg[]; at: number; steps?: number }[] };
export type Table = { withheld: Set<string>; witness: { who?: 'lead' | 'mate' }; moved: string[]; lineAlone(line: Leg[]): Promise<string[]>; joinsLate(line: Leg[], join: number): Promise<{ bad: string[]; stood: Record<string, string>; again: string[] }>;
  threeFriends(line: Leg[], how: 'drops' | 'leader leaves', at?: number, mid?: number): Promise<{ bad: string[]; stood: Record<string, string>; drops: number; again: string[] }>; takingTurns(line: Leg[], at: number[], how: 'turns' | 'relay', say?: (line: string) => void): Promise<{ bad: string[]; lost: string[]; turns: number }>; uneven(seed: number, lines: Uneven[], turns: number, say?: (line: string) => void): Promise<string[]>; world: World & { close(): Promise<void> }; plans: Plan[]; carnius: Plan[]; run(plan: Plan, drop: number | null, late?: boolean, got?: (lead: Record<string, number>, mate: Record<string, number>) => void): Promise<string[]>; tables: string; alone(plan: Plan): Promise<string | null>; afterStranger(plan: Plan, theirs?: Plan): Promise<string | null>; across(one: Plan, other: Plan): Promise<string[]>;
  clash(one: Plan, other: Plan, at: number, by: number, when: 'before' | 'middle' | 'minute', lead: 0 | 1 | null): Promise<{ bad: string[]; beside: string[] }> };

/** `scriptClasses`: as the game ships (on), unless a test asks for the other setting. `startup`: the world's own rows of whom the start of the
 *  game hides are there (as on the live world), so a friend sees them exactly when somebody's story has brought them. */
export async function openTable(pick: RegExp, scriptClasses?: boolean, startup = false): Promise<Table> {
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
  const world = await openWorld(built.plans, MW!, tables, { libs, ...(scriptClasses === undefined ? {} : { scriptClasses }) });
  if (startup) for (const id of world.data.hidden) for (const p of world.data.at.get(id) ?? []) if (p.refKey) world.server.world.setSharedEnabled(p.cell, p.refKey, false);
  const table = JSON.parse(readFileSync(join(tables, 'phase-quests.json'), 'utf8')) as Record<string, { branches?: number[]; handIn?: Record<string, Record<string, number>>; globals?: Record<string, { set?: Record<string, number>; add?: Record<string, number> }> }>;
  const kills = JSON.parse(readFileSync(join(tables, 'story-kills.json'), 'utf8')) as Record<string, { quest: string; index: number; from?: number; by?: string; source?: string }[]>;
  // Whom a script of their own switches on at a stage (Constans Atrius, Eno Romari).
  const comes = new Map(Object.values(JSON.parse(readFileSync(join(tables, 'phase-refs.json'), 'utf8')) as Record<string, Record<string, { id?: string; ops?: string[]; stages?: string[] }>>)
    .flatMap((refs) => Object.values(refs)).filter((v) => v?.ops?.includes('enable') && (v.stages?.length ?? 0) > 0).map((v) => [lc(v.id), v.stages!.map(lc)]));
  // Whom a stage sends away.
  const goes = new Map<string, string[]>();
  for (const refs of Object.values(JSON.parse(readFileSync(join(tables, 'phase-refs.json'), 'utf8')) as Record<string, Record<string, { id?: string; ops?: string[]; stages?: string[] }>>))
    for (const v of Object.values(refs)) if (v?.ops?.includes('disable')) goes.set(lc(v.id), [...(goes.get(lc(v.id)) ?? []), ...(v.stages ?? []).map(lc)]);
  const text: string[] = [];
  onLog((e) => { if (/player\.death|quest\.party/.test(String(e['event']))) text.push(JSON.stringify(e)); });
  const ctx = { log: () => {}, sleep: (ms: number) => nap(Math.min(ms, 10)), serverLogSince: (mark: number) => ({ text: text.slice(mark).join('\n'), mark: text.length }), deathsOf: () => 0 };
  let n = 0;

  const joined = async (name: string, again = false): Promise<ModelClient> => { const c = await ModelClient.join(world, name, again); c.keepsMenus = c.opensMenus = true; return c; };
  const borrows = (c: ModelClient): boolean => { const p = world.server.roster.get(c.playerId); return p !== undefined && world.server.partyPhase.partyWorldOf(p, c.cell) !== undefined; };
  const awake = (c: ModelClient): void => { const p = world.server.roster.get(c.playerId); if (p) p.lastInputAt = Date.now(); };
  /** That script, on this player's own game: without its report the server, once somebody else has made it, holds the speaker for
   *  absent in this one's world, and rightly. Somebody they have a fact of their own about (dead, switched off) stays as they are. */
  const appear = async (c: ModelClient, npc: string, cell: string, pos: [number, number, number]): Promise<void> => {
    const fact = (): unknown => (world.data.at.get(npc) ?? []).map((p) => world.server.world.viewerFacts?.(c.charId, p.cell)?.[p.refKey!]).find(Boolean);
    if (!comes.has(npc) || fact()) return;
    // Beside a leader they may see somebody their own story has not brought yet: no script of theirs has run (finding 1602).
    if (borrows(c) && !comes.get(npc)!.some((s) => (c.me.journal[s.slice(0, s.lastIndexOf(':'))] ?? -1) >= Number(s.slice(s.lastIndexOf(':') + 1)))) return;
    await c.go(cell, pos);
    await c.cmd(`mwscript:${npc}:"${npc}"->enable`);
    for (const until = Date.now() + 2_000; !fact() && Date.now() < until;) await nap(5);
  };
  const stageOf = (c: ModelClient, plan: Plan): number => c.me.journal[lc(plan.id)] ?? -1;
  /** The step is behind them: its stage, or the other one of two ends (a writ paid as seen or as unseen, 100 or 110). */
  const past = (c: ModelClient, plan: Plan, s: Step): boolean => {
    const at = stageOf(c, plan), ends = table[lc(plan.id)]?.branches ?? [];
    if (s.stage === undefined || at >= s.stage) return s.stage !== undefined;
    const other = s.act === 'talk' && ends.includes(at) && ends.includes(s.stage);
    if (other) withheld.add(`${c.name}: ${lc(plan.id)} ended at ${at}, the plan's end is ${s.stage}`);
    return other;
  };
  /** Whoever writes a stage by taking a thing has it (the Dwemer cube, the Mazed Band; the totem out of its chest): the stage stands here already, so
   *  the runner does not go for it. */
  const fetched = async (c: ModelClient, s: Step): Promise<void> => {
    if (s.act !== 'script' || !s.reach) return;
    const things = [...(s.reach.takes ? [s.reach.npc] : []), ...(s.seams ?? []).filter((e) => e['k'] === 'item').map((e) => String(e['id']))];
    for (const id of things) if (!((c.me.items[lc(id)] ?? 0) > 0)) await c.cmd(`give:${lc(id)}`);
  };
  /** Enemies a quest counts fell beside a friend, and are dead for them too: their own scripts counted each of them on the friend's page (finding
   *  1552), and the script that waits for the last one writes the friend's stage, wherever between `from` and it their quest stands. */
  const countedBeside = async (c: ModelClient, plan: Plan, s: Step): Promise<void> => {
    const group = SHARED_OUT.find((g) => g.quest === lc(plan.id) && (s.seams ?? []).some((e) => lc((e['counts'] as { name?: string } | undefined)?.name) === g.global));
    if (!group || !group.dead.every((id) => (c.me.dead[id] ?? 0) >= group.each)) return;
    if ((c.me.globals[group.global] ?? 0) < group.need) await c.cmd(`gvar:${group.global}:${group.need}`);
    const at = stageOf(c, plan);
    if (s.act === 'script' && s.stage !== undefined && at >= group.from && at < s.stage) { await c.cmd(`quest:${plan.id}:${s.stage}`); await taken(c, plan); }
  };
  /** One step of the quest by `c`: null, or why it cannot be played. */
  const step = async (c: ModelClient, plan: Plan, s: Step): Promise<string | null> => {
    awake(c);
    // A thing credited to them in a talk comes a moment later (finding 2220): nobody walks to the next person sooner than that.
    const owed = (): boolean => ((world.server.roster.get(c.playerId)?.owedGives ?? []) as { held?: unknown }[]).some((g) => g.held !== undefined);
    if (owed()) { for (const until = Date.now() + 3_000; owed() && Date.now() < until;) await nap(20); await nap(30); }
    c.playing = { plan, step: s };
    try {
      if (s.act === 'script' || s.act === 'kill') {
        const g = table[lc(plan.id)]?.globals?.[String(s.stage)];
        for (const [k, v] of Object.entries(g?.set ?? {})) await c.cmd(`gvar:${k}:${v}`);
        for (const [k, v] of Object.entries(g?.add ?? {})) await c.cmd(`gvar:${k}:${(c.me.globals[k] ?? 0) + v}`);
        if (s.act === 'script') { c.asScript(); await fetched(c, s); }
      }
      // A friend's kills that are theirs too were counted by the dead one's script on this player's page as well (Karstaag's trolls, finding 1552).
      for (const e of plan.steps.find((x) => x.stage === s.stage && x.act === s.act)?.seams ?? []) {
        const sum = e['k'] === 'dead' && (c.me.dead[lc(e['npc'])] ?? 0) >= Number(e['n'] ?? 1) ? e['counts'] as { npc?: string; name: string; value: number } | undefined : undefined;
        if (sum && !sum.npc && (c.me.globals[lc(sum.name)] ?? 0) < sum.value) await c.cmd(`gvar:${lc(sum.name)}:${sum.value}`);
      }
      for (const cmd of BEFORE[lc(plan.id)]?.[s.stage ?? 0] ?? []) {
        const own = /^own:(.+)$/.exec(cmd)?.[1], [, quest, at] = /^quest:(.+):(\d+)$/.exec(cmd) ?? [];
        if (quest && plays.get(c)?.has(lc(quest))) { // no more than a seam does: BM_Stones 100 from here hid the mace that belongs to it
          if ((c.me.journal[lc(quest)] ?? -1) < Number(at)) withheld.add(`${c.name}: ${quest} ${at}, they stand at ${c.me.journal[lc(quest)] ?? '-'}, for ${s.act} ${s.stage ?? ''} (${s.npc ?? s.script ?? ''})`);
          continue;
        }
        if (!own) await c.cmd(cmd); else if (!((c.me.items[own] ?? 0) > 0)) await c.cmd(`give:${own}`);
      }
      if (s.act === 'talk' && s.npc && s.cell && s.pos) await appear(c, lc(s.npc), s.cell, s.pos as [number, number, number]);
      // A thing they have is not given to them again: some lines ask for exactly one (Louis's journal and amulet).
      // Nor is somebody killed again whose death is counted for them: the runner knows only the last count it was told.
      const seams = (s.seams ?? []).filter((e) => (e['k'] !== 'item' || (c.me.items[lc(e['id'])] ?? 0) < Number(e['n'] ?? 1))
        && (e['k'] !== 'dead' || !!e['counts'] || !!e['name'] || (c.me.dead[lc(e['npc'])] ?? 0) < Number(e['n'] ?? 1)));
      // One of several is theirs already (the rat in the house, beside the leader): they go where the others stand (the storage).
      for (const [i, e] of seams.entries()) {
        const spots = e['k'] === 'dead' ? e['spots'] as { cell: string; pos: number[]; refKey: string }[] | undefined : undefined;
        const num = (k: string): string => k.split(':').slice(0, 2).join(':');
        const left = spots?.filter((sp) => !Object.entries(world.server.world.viewerFacts?.(c.charId, sp.cell) ?? {}).some(([k, f]) => num(k) === num(sp.refKey) && (f as { t?: string }).t === 'dead'));
        if (left?.length && left.length < spots!.length) seams[i] = { ...e, ...left[0], spots: left };
      }
      const rest = TALKS_ON[lc(plan.id)]?.[s.stage ?? -1];
      if (rest) {
        for (const e of seams) if (e['k'] === 'item') await c.cmd(`give:${lc(e['id'])}`);
        await c.go(s.cell!, s.pos as [number, number, number]);
        await c.cmd(`bot:talk:${lc(s.npc)}`);
        if (s.topic) await c.cmd(`bot:topic:${lc(s.topic)}`);
        for (const ch of ((s as Any).choices ?? []) as { n: number }[]) await c.cmd(`bot:choice:${ch.n}`);
        for (const topic of rest) await c.cmd(`bot:topic:${topic}`);
        await c.cmd('bot:bye');
        return stageOf(c, plan) > s.stage! ? null : `the talk went no further than ${stageOf(c, plan)}`;
      }
      await libs.s710.playStep(ctx, c, built.cells, plan, { ...s, seams }, 0);
      return null;
    } catch (e) { return String((e as Error).message).split('\n')[0]!.slice(0, 900); }
  };
  /** What the step takes for granted from other quests: both have played those. */
  const sameAs = async (c: ModelClient, e: Record<string, unknown>): Promise<void> => {
    if (e['k'] === 'journal' && (c.me.journal[lc(e['quest'])] ?? -1) < Number(e['value'])) await c.cmd(`quest:${String(e['quest'])}:${String(e['value'])}`);
    else if (e['k'] === 'global' && SIDES.has(lc(e['name']))) await c.cmd(`gvar:${lc(e['name'])}:${String(e['value'])}`);
    else if (e['k'] === 'faction') await c.cmd(`faction:${String(e['id'])}:${String(e['rank'])}`);
    else if (e['k'] === 'item' && OWN_COPY.has(lc(e['id'])) && !((c.me.items[lc(e['id'])] ?? 0) > 0)) await c.cmd(`give:${lc(e['id'])}`);
    else if (e['k'] === 'vampire') await c.cmd(`mwscript:player:StartScript "Vampire_${String(e['clan'])}_PC"`); // one coffin, one clan
    else if (e['k'] === 'skill') await c.cmd(`setskill:${String(e['id'])}:${String(e['value'])}`);
  };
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
      // Credited with the find and with nothing after it: the thing still lies there for them (finding 784; questcontainers.test.ts).
      if (s.stage !== undefined && stageOf(c, plan) === s.stage) await fetched(c, s);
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

  const wrote = new Map<string, Set<string>>(); // the quests a plan writes in when it is played alone
  const alone = async (plan: Plan): Promise<string | null> => {
    const c = await joined(`solo${++n}`);
    try { const why = await finish(c, plan); wrote.set(plan.id, new Set(Object.keys(c.me.journal))); return why; } finally { c.close(); }
  };

  /** Somebody they never met has done the quest an hour of the game before; now they come, alone. */
  const afterStranger = async (plan: Plan, theirs = plan): Promise<string | null> => {
    const a = await joined(`far${++n}`);
    try { const why = await finish(a, theirs); if (why) return `the stranger ${why}`; await taken(a, theirs); await a.go(AWAY.cell, AWAY.pos); } finally { a.close(); }
    await a.tc.closed;
    for (const then = world.hours() + 1; world.hours() < then;) await nap(100);
    return alone(plan);
  };

  /** A death that was the friend's too ran its script on their game as well. */
  const diedBeside = async (c: ModelClient, plan: Plan, fell: string, had: number): Promise<void> => {
    if (!((c.me.dead[fell] ?? 0) > had)) return;
    const at = (q: string): number => c.me.journal[lc(q)] ?? -1;
    // The plan's own quest may begin with the death; another one must be under way.
    // Finding 1619: a script on a thing they carry (the Fork of Horripilation): in the pack, or in the hand.
    const mine = (kills[fell] ?? []).filter((k) => k.by && (c.me.items[lc(k.by)] ?? 0) > 0 && at(k.quest) >= (k.from ?? 0)).map((k) => k.index);
    const heard = c.me.worn.some((w) => (kills[fell] ?? []).some((k) => lc(k.by) === w)) ? Math.max(...mine) : Math.min(...mine);
    const mineToWrite = (k: { quest: string; index: number }): boolean => !c.witness || !k.quest.startsWith('mt_writ') || (c.witness === 'seen') === (k.index === 75 || k.index === 80);
    // The count of the fallen fabricants is read only during the attack on Mournhold, which is each player's own.
    const reads = (k: { source?: string }): boolean => k.source !== 'script:tribfabattackcheck' || c.me.globals['fabattack'] === 1;
    for (const k of kills[fell] ?? []) if (mineToWrite(k) && reads(k) && k.source?.startsWith('script:') && (!k.by || k.index === heard) && at(k.quest) >= (k.from ?? (k.quest === lc(plan.id) ? -1 : 0)) && at(k.quest) < k.index) await c.cmd(`quest:${k.quest}:${k.index}`);
    await taken(c, plan);
  };

  /** Two friends in one party, each on a road of their own, step by step in turns; then each goes on alone. */
  const across = async (one: Plan, other: Plan): Promise<string[]> => {
    const id = ++n, pair = [{ c: await joined(`one${id}`), plan: one }, { c: await joined(`other${id}`), plan: other }] as const;
    const who = (c: ModelClient) => world.server.roster.get(c.playerId)!;
    try {
      world.server.social.partyInvite(who(pair[0].c), who(pair[1].c).accountKey);
      world.server.social.partyAccept(who(pair[1].c), who(pair[0].c).accountKey);
      for (let i = 0; i < Math.max(one.steps.length, other.steps.length); i++) for (const [k, { c, plan }] of pair.entries()) {
        const s = plan.steps[i], friend = pair[1 - k]!.c;
        if (!s) continue;
        if (s.cell && s.pos) await friend.go(s.cell, s.pos);
        awake(friend);
        if (s.stage !== undefined && stageOf(c, plan) >= s.stage) continue;
        const fell = lc(s.npc), had = friend.me.dead[fell] ?? 0;
        await step(c, plan, s); // what fails here is asked again below
        await taken(c, plan);
        if (s.act === 'kill') await diedBeside(friend, pair[1 - k]!.plan, fell, had);
      }
      const bad: string[] = [];
      for (const { c } of pair) { world.server.social.partyLeave(who(c).accountKey); await c.go(AWAY.cell, AWAY.pos); }
      const lent = (c: ModelClient): boolean => Object.values((world.server.playerStore.getCached(c.charId) as { respawnDue?: Record<string, { atH: number }> } | undefined)?.respawnDue ?? {}).some((d) => d.atH <= world.hours());
      for (const until = Date.now() + 8_000; pair.some(({ c }) => lent(c)) && Date.now() < until;) await nap(50);
      for (const { c, plan } of pair) { const why = await finish(c, plan); if (why) bad.push(why); await c.go(AWAY.cell, AWAY.pos); }
      return bad;
    } finally { for (const { c } of pair) if (!c.closed) c.close(); }
  };

  /** Two people, each on a quest of their own, and somebody both quests have to do with (questclash.ts): `one` needs them at step `at`, `other` does
   *  something to them at step `by`. `when`: the other one is that far before `one` begins ('before') or gets there ('middle'), or both do it in the
   *  same moment ('minute'). `lead`: null for strangers, else whose party it is; then each goes along with the other, in the leader's world, and what
   *  could not be done there (`beside`) is done alone after they have parted. `bad`: what could not be finished at all, or is on the wrong record. */
  const clash = async (one: Plan, other: Plan, at: number, by: number, when: 'before' | 'middle' | 'minute', lead: 0 | 1 | null): Promise<{ bad: string[]; beside: string[] }> => {
    const id = ++n, pair = [{ c: await joined(`need${id}`), plan: one }, { c: await joined(`does${id}`), plan: other }] as const;
    const bad: string[] = [], beside: string[] = [], stuck = new Set<0 | 1>();
    /** A model page goes from town to town in no time. A walk takes longer than the server's pass of 2 s, in which somebody whose death was not theirs
     *  (finding 1180) stands again for them once they have left the place. */
    const lent = (c: ModelClient, gone = false): boolean => Object.values((world.server.playerStore.getCached(c.charId) as { respawnDue?: Record<string, { cell: string; atH: number }> } | undefined)?.respawnDue ?? {}).some((d) => d.atH <= world.hours() && (!gone || d.cell !== who(c).cellKey));
    const walked = async (gone = true): Promise<void> => { for (const until = Date.now() + 8_000; pair.some(({ c }) => lent(c, gone)) && Date.now() < until;) await nap(50); };
    /** The steps of one of them from `from` up to (not including) `to`. In a party the other one comes along, but not when each has a step of their own. */
    const part = async (k: 0 | 1, from: number, to: number, along = true): Promise<void> => {
      const { c, plan } = pair[k], friend = pair[1 - k]!;
      for (const s of plan.steps.slice(from, to)) {
        if (stuck.has(k)) return; // the rest once they have parted: a later step would be prepared for somebody who had this one
        if (s.stage !== undefined && stageOf(c, plan) >= s.stage) continue;
        if (lead !== null && along && s.cell && s.pos) { await pair[lead]!.c.go(s.cell, s.pos); await friend.c.go(s.cell, s.pos); await walked(); }
        for (const x of pair) awake(x.c);
        const fell = lc(s.npc), had = friend.c.me.dead[fell] ?? 0, why = await again(c, plan, s);
        await taken(c, plan);
        if (why) stuck.add(k);
        if (why) beside.push(`${k === lead ? 'leader' : lead === null ? 'stranger' : 'follower'} ${plan.id} ${s.act} ${s.stage ?? ''} (${s.npc ?? s.script ?? ''}): ${why}`);
        if (lead !== null && s.act === 'kill') await diedBeside(friend.c, friend.plan, fell, had);
      }
    };
    /** Whoever a stranger has just killed for everybody stands again a little later (finding 1470): not a word about this pair. */
    const again = async (c: ModelClient, plan: Plan, s: Step): Promise<string | null> => {
      for (let i = 0; ; i++) {
        const why = await step(c, plan, s);
        if (!why || (s.stage !== undefined && stageOf(c, plan) >= s.stage)) return null;
        if (i === 0 && s.cell && s.pos && lent(c)) { // a body that is not theirs lies here: out, and in again
          for (const x of pair) if (x.c === c || lead !== null) await x.c.go(AWAY.cell, AWAY.pos);
          await walked();
          if (lead !== null) { await pair[lead]!.c.go(s.cell, s.pos); await pair[1 - lead]!.c.go(s.cell, s.pos); }
          continue;
        }
        if (i >= 3 || !/no GetDeadCount|seen standing|they lie dead/.test(why)) return why;
        await nap(3_000);
      }
    };
    try {
      if (lead !== null) {
        world.server.social.partyInvite(who(pair[lead]!.c), who(pair[1 - lead]!.c).accountKey);
        world.server.social.partyAccept(who(pair[1 - lead]!.c), who(pair[lead]!.c).accountKey);
      }
      if (when !== 'before') await part(0, 0, at);
      if (when === 'minute') {
        await part(1, 0, by);
        await Promise.all([part(0, at, at + 1, false), part(1, by, by + 1, false)]);
        for (let i = 1; at + i < one.steps.length || by + i < other.steps.length; i++) { await part(0, at + i, at + i + 1); await part(1, by + i, by + i + 1); }
      } else {
        await part(1, 0, by + 1);
        await part(0, when === 'before' ? 0 : at, one.steps.length);
        await part(1, by + 1, other.steps.length);
      }
      if (lead !== null) {
        world.server.social.partyLeave(who(pair[1 - lead]!.c).accountKey);
        for (const { c } of pair) await c.go(AWAY.cell, AWAY.pos);
        await walked(false);
      }
      for (const { c, plan } of pair) { let why = await finish(c, plan); for (let i = 0; why && i < 3 && /no GetDeadCount|seen standing/.test(why); i++) { await nap(3_000); why = await finish(c, plan); }
        const fell = why && DEAD_ENDS[lc(plan.id)]?.find((d) => lc(why!).includes(`(${d})`) && (c.me.dead[d] ?? 0) > 0);
        if (fell) beside.push(`${plan.id}: ends by the death of ${fell}, which is in their own count`);
        else if (why) bad.push(`${plan.id} ${why} [their count of the dead: ${JSON.stringify(c.me.dead)}]`); }
      // Neither has a stage of the other's quest, unless their own writes one when it is played alone.
      for (const [k, { c, plan }] of pair.entries()) {
        const theirs = lc(pair[1 - k]!.plan.id);
        if (lead === null && c.me.journal[theirs] !== undefined && !wrote.get(plan.id)?.has(theirs)) bad.push(`${plan.id}: a stranger's ${theirs} ${c.me.journal[theirs]} is in their journal`);
      }
      for (const { c } of pair) c.close();
      for (const { c, plan } of pair) for (const d of await relogDiff(world, c)) bad.push(`${plan.id}, after a new login: ${d}`);
      return { bad, beside };
    } finally { for (const { c } of pair) if (!c.closed) c.close(); }
  };

  /** Before anybody's things are counted: what was credited to them in a talk comes 1.5 s later (finding 2220). */
  const onTheWay = (c: ModelClient): string[] => ((world.server.roster.get(c.playerId)?.owedGives ?? []) as { id: string; n: number; held?: unknown }[]).flatMap((g) => (g.held === undefined ? [] : Array.from({ length: g.n }, () => lc(g.id))));
  const allCame = async (c: ModelClient): Promise<void> => {
    for (const until = Date.now() + 5_000; onTheWay(c).length > 0 && Date.now() < until;) await nap(20);
    await nap(50);
  };
  /** The leader's quest with a friend: gone over step `drop`, or (late) not there before it. `got`: what was handed to each. */
  const run = async (plan: Plan, drop: number | null, late = false, got?: (lead: Record<string, number>, mate: Record<string, number>) => void): Promise<string[]> => {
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
        const coming = new Map<string, number>();
        if (gone) for (const i of onTheWay(mate)) coming.set(i, (coming.get(i) ?? 0) + 1); else await allCame(mate); // nobody is at the next speaker within 1.5 s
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
        if (!gone && s.act === 'kill') await diedBeside(mate, plan, fell, had);
        if (!gone) await countedBeside(mate, plan, s);
        if (gone) {
          const was = mate;
          mate = await joined(was.name, true);
          await mate.cameBack(was);
          for (const [i, k] of Object.entries(was.me.gained)) mate.me.gained[i] = (mate.me.gained[i] ?? 0) + k;
          // What was still on its way when they left is in their pack now, and was never told to a page.
          // No more than that: this model never says PlayerItemAcquired for its own line's thing, as a page does, so the server puts that one in again.
          for (const [i, k] of coming) mate.me.gained[i] = (mate.me.gained[i] ?? 0) + Math.min(k, Math.max(0, (mate.me.items[i] ?? 0) - (was.me.items[i] ?? 0)));
          continue;
        }
        // The first line of a quest is each one's own, and so is whatever credit leaves to them. Beside the leader they see
        // the leader's world, where the victim may lie dead already: what cannot be done here is done alone, below.
        if (!late && s.stage !== undefined && stageOf(mate, plan) < s.stage && (drop === null || i < drop)) {
          const own = await step(mate, plan, s);
          if (own) beside.push(`(beside the leader, ${s.act} ${s.stage}: ${own})`); else await taken(mate, plan);
        }
      }
      if (got) await allCame(lead);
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
      // Credited past the step that asks for membership: who wants the guild's pay joins it first, as in the original (Persius Mercius, "vas").
      for (const x of plan.steps) if (x.stage !== undefined && stageOf(mate, plan) >= x.stage) for (const e of x.seams ?? []) if (e['k'] === 'faction') await sameAs(mate, e);
      // Finding 1620: the credit left the reward to their own hand-in, and their journal is at its stage already.
      for (const x of plan.steps) {
        const due = x.act === 'talk' && x.stage !== undefined && stageOf(mate, plan) >= x.stage ? table[lc(plan.id)]?.handIn?.[String(x.stage)] : undefined;
        if (!due || !Object.entries(due).every(([i, k]) => (mate.me.items[i] ?? 0) >= k)) continue;
        // By hand: the runner passes over a step whose stage is reached.
        try {
          await appear(mate, lc(x.npc), x.cell!, x.pos as [number, number, number]);
          await mate.go(x.cell!, x.pos as [number, number, number]);
          await mate.cmd(`bot:talk:${lc(x.npc)}`);
          if (x.topic) await mate.cmd(`bot:topic:${lc(x.topic)}`);
          for (const ch of ((x as Any).choices ?? []) as { n: number }[]) await mate.cmd(`bot:choice:${ch.n}`);
          await mate.cmd('bot:bye');
        } catch (e) { bad.push(`their own hand-in at ${x.stage}: ${String((e as Error).message).split('\n')[0]!.slice(0, 200)}`); }
      }
      const left = await finish(mate, plan);
      if (left) bad.push([left, ...beside].join(' '));
      if (got) await allCame(mate);
      got?.(lead.me.gained, mate.me.gained);
      return bad;
    } finally { if (!lead.closed) lead.close(); if (!mate.closed) mate.close(); }
  };
  /** Every line of a topic (null: of the greetings). */
  const linesOf = (topic: string | null): string[] => [...world.data.db.dials.values()].filter((d: Any) => (topic === null ? /^greeting \d/i.test(String(d.id)) : lc(d.id) === topic)).flatMap((d: Any) => [...d.infos.keys()].map(String));
  /** The quests of the line somebody plays: a step never hands them a stage of these, or a quest that is shut for them would go unseen. */
  const plays = new WeakMap<ModelClient, Set<string>>();
  /** Who of a party is seen at the death a writ asks for: nobody (unset), whoever strikes, or the friend beside them. */
  const witness: { who?: 'lead' | 'mate' } = {};
  const moved: string[] = []; // whoever was seen and lost the stage a guard asks for; the walk goes on
  const withheld = new Set<string>(); // what a step took for granted and they had not reached: who, the quest and stage, for which step
  const inTheLine = (line: Leg[], ...who: ModelClient[]): void => { for (const c of who) plays.set(c, new Set(line.map((l) => l.id))); };
  /** A line of quests in the order the story has them. What a step takes for granted from another quest is not given to somebody
   *  who has it already: a journal is never turned back to it. */
  const inLine = (c: ModelClient, s: Step): Step => {
    // After a whole story they have gold, rank and enemies the plan knows nothing of: another line that moves the quest as far is as good
    // (Curio's with 500 gold in the purse).
    const choices = ((s as Any).choices ?? []) as { n: number }[];
    const lacks = (e: Record<string, unknown>): boolean => e['k'] === 'journal' && (c.me.journal[lc(e['quest'])] ?? -1) < Number(e['value']);
    for (const e of s.seams ?? []) if (lacks(e) && plays.get(c)?.has(lc(e['quest']))) withheld.add(`${c.name}: ${lc(e['quest'])} ${String(e['value'])}, they stand at ${c.me.journal[lc(e['quest'])] ?? '-'}, for ${s.act} ${s.stage ?? ''} (${s.npc ?? s.script ?? ''})`);
    // Deaths that are theirs already are not died again.
    const dead = (s.seams ?? []).filter((e) => e['k'] === 'dead' && (c.me.dead[lc(e['npc'])] ?? 0) >= Number(e['n'] ?? 1));
    const sameInfo = s.act === 'talk' ? linesOf(s.topic ? lc(s.topic) : null) : [];
    return { ...s, sameInfo, choices: choices.map((ch) => ({ ...ch, sameInfo })), seams: (s.seams ?? []).filter((e) => !dead.includes(e) && (e['k'] !== 'journal' || (lacks(e) && !plays.get(c)?.has(lc(e['quest']))))) } as unknown as Step;
  };
  /** A step of a line; what an earlier talk left open is answered first (Yngling asks for his money at once). */
  const lineStep = async (c: ModelClient, plan: Plan, s: Step): Promise<string | null> => {
    if (s.npc && c.keptMenu(lc(s.npc))) await answer(c, plan);
    // A question of another quest (Aryon, whether to teach something for the daedra skin): one answer is as good as another, the last says no.
    if (s.npc && c.keptMenu(lc(s.npc))) {
      if (s.cell && s.pos) await c.go(s.cell, s.pos);
      await c.cmd(`bot:menu:${lc(s.npc)}`);
      const n = c.openChoices.at(-1);
      if (n !== undefined) await c.cmd(`bot:choice:${n}`);
      await c.cmd('bot:bye');
    }
    if (s.stage !== undefined && stageOf(c, plan) >= s.stage) return null;
    // Saenus's own script lets him go once the smugglers are done (luciusscript); his greeting ends in Goodbye from then on, and Gaea has the next line.
    if (lc(plan.id) === 'bm_cariusgone' && s.stage === 10) await c.cmd('gvar:luciuschosen:2');
    // Who has the pillow book before Aengoth speaks of it is asked where they found it.
    if (lc(plan.id) === 'tg_badgandosa' && s.stage === 10 && (c.me.items['bk_boethiahpillowbook'] ?? 0) > 0) {
      await c.go(s.cell!, s.pos as [number, number, number]);
      for (const cmd of [`bot:talk:${lc(s.npc)}`, `bot:topic:${lc(s.topic)}`, 'bot:choice:3', 'bot:bye']) await c.cmd(cmd);
      if (stageOf(c, plan) >= 10) return null;
    }
    let why = await step(c, plan, s);
    if (why && s.npc && c.keptMenu(lc(s.npc))) await answer(c, plan);
    // Dead for them since they stood beside a friend's blow and left before the script read it: the server has it played on their page when they
    // come (finding 1430). Only if it did: then the script writes its stage, unseen, or brings the second one, whom they kill themselves.
    if (why && s.act === 'kill' && s.npc && c.scenes.has(lc(s.npc)) && !past(c, plan, s)) {
      withheld.add(`${c.name}: ${lc(plan.id)}: ${lc(s.npc)}'s death was played again for them`);
      if (s.then) { c.sceneBrings(lc(s.then), s.cell!); why = await step(c, plan, { ...s, npc: s.then, then: undefined, seams: [] }); } else await c.cmd(`quest:${plan.id}:${Math.max(...(s.oneOf ?? [s.stage!]))}`);
      await taken(c, plan);
    }
    // Anybody can win somebody over, but only who must: some lines are for those who are not liked (Kaushad's first).
    if (why && s.act === 'talk' && s.npc && (c.me.liked[lc(s.npc)] ?? 0) < 100 && !(s.stage !== undefined && stageOf(c, plan) >= s.stage)) {
      c.me.liked[lc(s.npc)] = 100; // the Archcanon asks for 70
      why = await step(c, plan, inLine(c, s));
      if (why && c.keptMenu(lc(s.npc))) await answer(c, plan);
    }
    return past(c, plan, s) ? null : why;
  };
  const leg = (l: Leg): Plan => {
    const plan = plans.find((p) => lc(p.id) === l.id);
    if (!plan) throw new Error(`no plan ${l.id}`);
    // Brara Morvayn's word is 60 from somebody of the house and 50 from anybody else, once Sarethi has given his.
    let steps = l.id === 'b5_morvaynhort' ? plan.steps.map((s) => (s.stage === 60 ? { ...s, stage: 50 } : s)) : plan.steps;
    // Azura speaks before the Temple to everybody whose own journal has Almalexia's end (script tribend, finding 1410): no plan has that step.
    if (l.id === 'tr_sothasil') steps = [...steps, { act: 'script', stage: 110, script: 'tribend', cell: 'mournhold, plaza brindisi dorom', pos: [0, 0, 0], seams: [] } as unknown as Step];
    return { ...plan, steps: steps.filter((s) => (s.stage ?? 0) >= (l.from ?? -Infinity) && (s.stage ?? 0) <= (l.to ?? Infinity)) };
  };
  /** One leg played by one character: null, or the first step that did not go. */
  const oneLeg = async (c: ModelClient, l: Leg, who: string): Promise<string | null> => {
    const plan = leg(l);
    let stuck: string | null = null;
    await answer(c, plan);
    for (const s of plan.steps) {
      // Credited with the find and with nothing after it: the thing still lies there for them (finding 784; questcontainers.test.ts).
      if (s.stage !== undefined && stageOf(c, plan) === s.stage) await fetched(c, s);
      if (past(c, plan, s)) continue;
      if (stuck && s.act !== 'talk') continue;
      const from = stageOf(c, plan), why = await lineStep(c, plan, inLine(c, s));
      if (!why || (s.stage !== undefined && stageOf(c, plan) >= s.stage)) { if (s.stage !== undefined) stuck = null; } else stuck ??= `${who}: ${l.id} stands at ${from} and cannot play ${s.act} ${s.stage ?? ''} (${s.npc ?? s.script ?? ''}): ${why}`;
    }
    await taken(c, plan);
    if (process.env.WALK_SAY) writeFileSync(process.env.WALK_SAY, `${new Date().toISOString().slice(11, 19)} ${stuck ?? `${who}: ${l.id} done`}\n`, { flag: 'a' });
    return stuck;
  };
  /** The whole line. A leg that did not go is tried again after each later one: a line may be shut only for a while. (From the draugr's
   *  end until Tharsten has called the hunt nobody in the village asks about the fort, and after the Wild Hunt nobody does any more:
   *  the original's rules, the same for somebody who goes there alone without asking first.) */
  const wholeLine = async (c: ModelClient, line: Leg[], who: string): Promise<string[]> => {
    let shut: { l: Leg; why: string }[] = [];
    for (const l of line) {
      const why = await oneLeg(c, l, who), still: typeof shut = [];
      for (const x of shut) if (x.l.id !== l.id) { const w = await oneLeg(c, x.l, who); if (w) still.push({ l: x.l, why: w }); }
      shut = why ? [...still, { l, why }] : still;
    }
    const bad = shut.map((x) => x.why);
    return bad;
  };
  const who = (c: ModelClient) => world.server.roster.get(c.playerId)!;
  /** One quest of a line, played by a party: team[0] leads. The others are credited what they are credited, and say each line the game
   *  lets them say. `late`: they have missed something, so no quest, rank, skill or topic is given to them for a line. `before`
   *  runs ahead of each step and may change the team. */
  type Mate = { c: ModelClient; late: boolean };
  const legTogether = async (team: Mate[], l: Leg, before?: () => Promise<void>): Promise<string | null> => {
    const whole = leg(l), writ = witness.who !== undefined && l.id.startsWith('mt_writ');
    // Whoever was seen writes 80, whoever was not 90 (75 and 85 at the first of two deaths): one death, not both stages one after the other.
    const plan = writ ? { ...whole, steps: whole.steps.filter((s) => s.act !== 'kill' || s.stage === 80) } : whole;
    let stuck: string | null = null;
    for (const planned of plan.steps) {
      await before?.();
      for (const [i, m] of team.entries()) m.c.witness = !writ ? undefined : i === (witness.who === 'lead' ? 0 : 1) ? 'seen' : 'unseen';
      // The stage of whoever strikes: with 85 behind them (the first of two names) a step of 80 would pass for done.
      const s = writ && planned.act === 'kill' ? { ...planned, stage: team[0]!.c.witness === 'seen' ? 80 : 90 } : planned;
      // ... in the plan as well: the runner takes a death whose other stage (80) lies behind them for played.
      const now = s === planned ? plan : { ...plan, steps: plan.steps.map((x) => (x === planned ? s : x)) };
      if (writ && s.act === 'kill') {
        for (const { c } of team) if (c.witness === 'seen') world.server.quests.raiseBounty(who(c), 1000); // the simulator tells of the crime before the death (finding 398)
        if (WRITS_OF_TWO.has(l.id)) for (const { c } of team) if (stageOf(c, plan) >= 10 && stageOf(c, plan) < 75) { await c.cmd(`quest:${plan.id}:${c.witness === 'seen' ? 75 : 85}`); await taken(c, plan); }
      }
      const lead = team[0]!.c;
      if (past(lead, plan, s) || (stuck && s.act !== 'talk')) continue;
      const theirs = stageOf(lead, plan), fell = lc(s.npc);
      const beside: { m: Mate; shut: boolean; was: number; had: number }[] = [];
      for (const m of team.slice(1)) {
        // Nobody walks into these: the player's own script takes them there (Hircine, Almalexia).
        const mate = m.c, shut = SEALED.test(s.cell ?? lead.cell) && stageOf(mate, plan) < 0;
        if (shut) { if (SEALED.test(mate.cell)) await mate.go(AWAY.cell, AWAY.pos); } else if (s.cell && s.pos) await mate.go(s.cell, s.pos); else if (mate.cell !== lead.cell) await mate.go(lead.cell, lead.pos);
        for (const until = Date.now() + 3_000; lc(who(mate).cellKey) !== lc(mate.cell) && Date.now() < until;) await nap(5); // the server has them there
        awake(mate);
        beside.push({ m, shut, was: stageOf(mate, plan), had: mate.me.dead[fell] ?? 0 });
      }
      let why = await lineStep(lead, now, inLine(lead, s));
      // Eight teams at once want the same two goblin chiefs: each waits for its turn, for minutes when it has to.
      for (let turn = 0; why && turn < 3 && /did not die/.test(why); turn++) why = await lineStep(lead, now, inLine(lead, s));
      if (why) { stuck ??= `the leader: ${l.id} cannot play ${s.act} ${s.stage ?? ''}: ${why}`; continue; } // somebody else may have the next line
      if (s.stage !== undefined) stuck = null;
      await taken(lead, plan);
      for (const { m: { c: mate, late }, shut, was, had } of beside) {
        if (s.act === 'kill') await diedBeside(mate, plan, fell, had);
        if (!shut) await countedBeside(mate, plan, s);
        if (s.stage === undefined || stageOf(mate, plan) >= s.stage || s.act === 'kill' || shut) continue;
        // A script of the place writes it for them too when their quest stands where the leader's stood; a first line of a script asks for more.
        if (s.act !== 'talk' && ((was < 0 && late) || was !== theirs)) continue;
        mate.untaught = late;
        const theirsToSay = inLine(mate, s);
        await lineStep(mate, plan, !late ? theirsToSay : { ...theirsToSay, seams: (s.seams ?? []).filter((e) => e['k'] === 'item' || (e['k'] === 'global' && SIDES.has(lc(e['name'])))) });
        mate.untaught = false;
        await taken(mate, plan);
      }
      // Twelve of the writs pay 100 for either stage: whoever was moved from 80 to 90 is to be found out right after the death.
      if (writ && s.act === 'kill') {
        await nap(50); // the friend's own stage has come back to whoever struck, if it does
        for (const { c } of team) if (c.witness === 'seen' && stageOf(c, plan) >= 75 && stageOf(c, plan) !== 80) moved.push(`${c.name} was seen killing for ${l.id} and stands at ${stageOf(c, plan)} after it: no guard takes the writ`);
      }
    }
    // A guard takes the writ of one who was seen at exactly 80, or at the 100 they are paid from there (finding 2371).
    for (const { c } of team) if (c.witness === 'seen' && stageOf(c, plan) > 75 && ![80, 100].includes(stageOf(c, plan))) moved.push(`${c.name} was seen killing for ${l.id} and stands at ${stageOf(c, plan)} at the end: no guard takes the writ`);
    for (const { c } of team) c.witness = undefined;
    return stuck;
  };
  const inParty = (lead: ModelClient, mate: ModelClient): void => {
    world.server.social.partyInvite(who(lead), who(mate).accountKey);
    world.server.social.partyAccept(who(mate), who(lead).accountKey);
  };
  /** The quests in which `mate` is behind `lead`, theirs/the leader's. */
  const behind = (line: Leg[], lead: ModelClient, mate: ModelClient): Record<string, string> => Object.fromEntries([...new Set(line.map((l) => l.id))]
    .filter((q) => (mate.me.journal[q] ?? -1) < (lead.me.journal[q] ?? -1)).map((q) => [q, `${mate.me.journal[q] ?? '-'}/${lead.me.journal[q]}`]));
  /** What they play of the line alone; `again` is told each quest they had to go back for, from where to where. */
  const catchesUp = async (c: ModelClient, line: Leg[], name: string, again: string[]): Promise<string[]> => {
    const had = { ...c.me.journal }, bad = await wholeLine(c, line, name);
    for (const q of new Set(line.map((l) => l.id))) if ((c.me.journal[q] ?? -1) > (had[q] ?? -1)) again.push(`${q} ${had[q] ?? '-'}->${c.me.journal[q]}`);
    return bad;
  };
  /** The party is over for `mate`: they go back and play the whole line alone. */
  const goesBack = async (mate: ModelClient, line: Leg[], name: string, again: string[] = []): Promise<string[]> => {
    world.server.social.partyLeave(who(mate).accountKey);
    await mate.go(AWAY.cell, AWAY.pos);
    const lent = (): boolean => Object.values((world.server.playerStore.getCached(mate.charId) as { respawnDue?: Record<string, { atH: number }> } | undefined)?.respawnDue ?? {}).some((d) => d.atH <= world.hours());
    for (const until = Date.now() + 8_000; lent() && Date.now() < until;) await nap(50);
    return catchesUp(mate, line, `${name}, afterwards`, again);
  };
  /** The leader has played `line` up to leg `join` when a friend who has played none of it joins the party. They go on together to the
   *  end. Then the friend goes back and plays the whole line alone. `stood`: where the friend was behind when they parted. */
  const joinsLate = async (line: Leg[], join: number): Promise<{ bad: string[]; stood: Record<string, string>; again: string[] }> => {
    const id = ++n, lead = await joined(`ahead${id}`), mate = await joined(`later${id}`);
    inTheLine(line, lead, mate);
    try {
      const bad = await wholeLine(lead, line.slice(0, join), 'the leader, alone');
      if (bad.length) return { bad, stood: {}, again: [] };
      inParty(lead, mate);
      const team = [{ c: lead, late: false }, { c: mate, late: join > 0 }];
      for (const l of line.slice(join)) { const stuck = await legTogether(team, l); if (stuck) return { bad: [stuck], stood: {}, again: [] }; }
      const stood = behind(line, lead, mate);
      world.server.social.partyLeave(who(mate).accountKey);
      lead.close();
      await lead.tc.closed;
      const again: string[] = [];
      return { bad: await goesBack(mate, line, 'the friend', again), stood, again };
    } finally { if (!lead.closed) lead.close(); if (!mate.closed) mate.close(); }
  };
  /** Three friends from the first line on. 'drops': the third logs out in the middle of a quest and is back one or two steps later, over
   *  and over (each time at another point of a quest). 'leader leaves': the leader leaves the party for good before leg `at`, the second leads on.
   *  Whoever leads now first plays alone what they are behind in: nobody gives it to them, and the next quests may ask for it.
   *  In the end each of those who stayed plays alone whatever is left of the line. */
  const threeFriends = async (line: Leg[], how: 'drops' | 'leader leaves', at = 0, mid = 0): Promise<{ bad: string[]; stood: Record<string, string>; drops: number; again: string[] }> => {
    const id = ++n, all = [await joined(`first${id}`), await joined(`second${id}`), await joined(`third${id}`)];
    inTheLine(line, ...all);
    const team: Mate[] = all.map((c) => ({ c, late: false }));
    let step = 0, drops = 0, gone: ModelClient | null = null;
    const comesBack = async (): Promise<void> => {
      if (!gone) return;
      const was = gone;
      gone = null;
      const c = await joined(was.name, true);
      inTheLine(line, c);
      all.push(c);
      await c.cameBack(was);
      team.push({ c, late: true });
    };
    // For good, before step `mid` of leg `at` (0: before the leg).
    let leg = -1, left = false;
    const again: string[] = [];
    const parted: Record<string, string> = {}; // where a friend stood behind the one who left, at that moment
    const leaves = async (): Promise<void> => {
      const was = team.shift()!.c;
      left = true;
      for (const { c } of team) for (const [q, w] of Object.entries(behind(line, was, c))) parted[`${c.name} ${q}`] = w;
      world.server.social.partyLeave(who(was).accountKey);
      await was.go(AWAY.cell, AWAY.pos);
      was.close();
      await was.tc.closed;
      for (const { c } of team) await c.go(AWAY.cell, AWAY.pos);
      await catchesUp(team[0]!.c, line.slice(0, leg), 'the new leader', again); // what stays shut shows at the end
    };
    const before = async (): Promise<void> => {
      if (how !== 'drops') { if (leg === at && step++ === mid) await leaves(); return; }
      const k = step++ % 11; // one step at 3; two at 7 and 8
      if ((k === 3 || k === 7) && !gone) { gone = team.pop()!.c; drops++; gone.close(); await gone.tc.closed; }
      else if (k === 4 || k === 9) await comesBack();
    };
    try {
      inParty(all[0]!, all[1]!);
      inParty(all[0]!, all[2]!);
      for (const [i, l] of line.entries()) {
        leg = i;
        let stuck = await legTogether(team, l, before);
        if (how === 'leader leaves' && i === at) {
          if (!left) await leaves(); // the leg has fewer steps
          stuck = await legTogether(team, l); // the next one leads now, from where their own quest stands
        }
        if (stuck) return { bad: [stuck], stood: parted, drops, again };
      }
      await comesBack();
      const lead = team[0]!.c, stood = Object.assign({}, ...team.slice(1).map(({ c }) => behind(line, lead, c))) as Record<string, string>;
      const bad: string[] = [];
      for (const { c } of team.slice(1)) world.server.social.partyLeave(who(c).accountKey);
      for (const { c } of how === 'drops' ? team.slice(1) : team) bad.push(...await goesBack(c, line, c.name, again));
      return { bad, stood: how === 'drops' ? stood : { ...parted, ...stood }, drops, again };
    } finally { for (const c of all) if (!c.closed) c.close(); }
  };
  /** AN EVENING OF FRIENDS WHO ARE NOT AT THE SAME POINT. Each has played some lines alone, one far, one not at all. They form a party; then,
   *  in any order (`seed`), one of them plays a step or a few of a line of their own while those who are there stand beside. When a step cannot be
   *  played in the leader's world the leader lines the party up on whoever plays (Sync Up). In between: one logs out and is back later, one
   *  leaves and joins again, the lead is passed on, all go their own way for a while and meet again. After every step: nothing of it is in the
   *  journal, the guilds or the world of a friend who is not on that quest or is further on. At the end each plays alone all that is left. */
  const uneven = async (seed0: number, whom: Uneven[], turns: number, say: (line: string) => void = () => {}): Promise<string[]> => {
    let seed = seed0 * 7919 + 17;
    const rnd = (k: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % k; };
    const id = ++n, bad: string[] = [], all: { u: Uneven; c: ModelClient; in: boolean }[] = [];
    const doc = (c: ModelClient) => world.server.playerStore.getCached(c.charId) as { journal?: Record<string, number>; factions?: unknown; facts?: Record<string, Record<string, Any>>; globals?: unknown } | undefined;
    const factsOf = (c: ModelClient): Map<string, string> => new Map(Object.entries(doc(c)?.facts ?? {}).flatMap(([cell, refs]) => Object.entries(refs).map(([r, f]) => [`${cell} ${world.data.recOf(r) ?? r}`, String(f.t)] as [string, string])));
    const next = (c: ModelClient, line: Leg[]): { plan: Plan; todo: Step[] } | null => {
      for (const l of line) { const plan = leg(l), todo = plan.steps.filter((s) => s.stage !== undefined && stageOf(c, plan) < s.stage); if (todo.length) return { plan, todo }; }
      return null;
    };
    const party = () => all.filter((m) => m.in);
    const lead = (m: { c: ModelClient }) => { const p = world.server.social['d'].store.partyOf(who(m.c).accountKey); if (p && p.leader !== who(m.c).accountKey) { const l = all.find((x) => !x.c.closed && who(x.c).accountKey === p.leader); if (l) world.server.social.partyLead(who(l.c), who(m.c).accountKey); } };
    try {
      for (const u of whom) {
        const c = await joined(`${u.name}${id}`);
        inTheLine(u.lines.flatMap((l) => l.line), c);
        all.push({ u, c, in: false });
        for (const { line, at, steps = 0 } of u.lines) {
          for (const why of await wholeLine(c, line.slice(0, at), `${u.name}, alone before they met`)) bad.push(why);
          const cut = line[at] ? leg(line[at]!) : null;
          for (const s of cut?.steps.slice(0, steps) ?? []) { const why = await lineStep(c, cut!, inLine(c, s)); if (why) bad.push(`${u.name}, alone before they met: ${cut!.id} ${s.stage}: ${why}`); }
          if (cut) await taken(c, cut);
        }
        if (bad.length) return bad;
      }
      const join = (m: typeof all[number]) => { const l = party()[0]; if (l && l !== m) inParty(party().find((x) => world.server.social['d'].store.partyOf(who(x.c).accountKey)?.leader === who(x.c).accountKey)?.c ?? l.c, m.c); m.in = true; };
      for (const m of all) join(m);
      for (let t = 0; t < turns; t++) {
        const m = all[rnd(all.length)]!, k = rnd(24);
        if (k === 0) { say(`${m.u.name} logs out and is back`); const was = m.c; was.close(); await was.tc.closed; m.c = await joined(was.name, true); inTheLine(m.u.lines.flatMap((l) => l.line), m.c); await m.c.cameBack(was); }
        else if (k === 1 && m.in && party().length > 1) { say(`${m.u.name} leaves the party`); world.server.social.partyLeave(who(m.c).accountKey); m.in = false; }
        else if (k === 2 && m.in) { say(`${m.u.name} leads`); lead(m); }
        else if (k <= 5) for (const x of all) if (!x.in) { say(`${x.u.name} joins again`); join(x); }
        const mine = m.u.lines.map((l) => next(m.c, l.line)).filter((x) => x !== null);
        if (!mine.length) continue;
        const { plan, todo } = mine[rnd(mine.length)]!;
        const along = all.filter((x) => x !== m && x.in && m.in && rnd(5) > 0);
        for (const s of todo.slice(0, 1 + rnd(4))) {
          if (stageOf(m.c, plan) >= s.stage!) continue;
          const beside: { x: typeof m; had: number; was: number; journal: string; guilds: string; facts: Map<string, string> }[] = [];
          for (const x of along) {
            if (SEALED.test(s.cell ?? m.c.cell)) continue;
            if (s.cell && s.pos) await x.c.go(s.cell, s.pos); else if (x.c.cell !== m.c.cell) await x.c.go(m.c.cell, m.c.pos);
            for (const until = Date.now() + 3_000; lc(who(x.c).cellKey) !== lc(x.c.cell) && Date.now() < until;) await nap(5);
            awake(x.c);
            await taken(x.c, plan);
            beside.push({ x, had: x.c.me.dead[lc(s.npc)] ?? 0, was: stageOf(x.c, plan), journal: JSON.stringify(doc(x.c)?.journal), guilds: JSON.stringify(doc(x.c)?.factions), facts: factsOf(x.c) });
          }
          const from = stageOf(m.c, plan);
          let why = await lineStep(m.c, plan, inLine(m.c, s)), how = '';
          if (why && borrows(m.c)) { // the leader's world has not got them: the party plays in this one's story
            const l = party().find((x) => world.server.social['d'].store.partyOf(who(x.c).accountKey)?.leader === who(x.c).accountKey);
            if (l) world.server.social.partySync(who(l.c), who(m.c).accountKey);
            for (const until = Date.now() + 5_000; borrows(m.c) && Date.now() < until;) await nap(20);
            await nap(400); // their page is told whom it sees now
            how = ` (in ${m.u.name}'s story)`;
            why = await lineStep(m.c, plan, inLine(m.c, s));
          }
          await taken(m.c, plan);
          say(`${m.u.name} ${plan.id} ${from} -> ${s.stage}${how}, beside: ${beside.map((b) => `${b.x.u.name} at ${b.was}`).join(', ') || 'nobody'}${why ? `: ${why}` : ''}`);
          for (const b of beside) {
            if (s.act === 'kill') await diedBeside(b.x.c, plan, lc(s.npc), b.had);
            if (b.was >= 0 && b.was < s.stage!) continue; // on the quest and behind: credit has its rules
            await taken(b.x.c, plan);
            const now = factsOf(b.x.c), changed = [...now].filter(([r, f]) => b.facts.get(r) !== f).concat([...b.facts].filter(([r]) => !now.has(r)).map(([r]) => [r, 'gone']));
            const line = `${m.u.name} played ${plan.id} ${s.stage} (${s.act} ${s.npc ?? s.script ?? ''}) beside ${b.x.u.name} at ${b.was}`;
            if (JSON.stringify(doc(b.x.c)?.journal) !== b.journal) say(`  JOURNAL ${line}: ${diff(b.journal, JSON.stringify(doc(b.x.c)?.journal))}`);
            if (JSON.stringify(doc(b.x.c)?.factions) !== b.guilds) say(`  GUILDS ${line}: ${b.guilds} -> ${JSON.stringify(doc(b.x.c)?.factions)}`);
            if (changed.length) say(`  FACTS ${line}: ${changed.map((x) => x.join('=')).join(', ')}`);
          }
          if (why) break;
        }
      }
      for (const m of all) if (m.in) world.server.social.partyLeave(who(m.c).accountKey);
      for (const m of all) for (const { line } of m.u.lines) bad.push(...(await goesBack(m.c, line, m.u.name)));
      return bad;
    } finally { for (const m of all) if (!m.c.closed) m.c.close(); }
  };
  /** WHO IS AHEAD LEADS, THEN WHO IS BEHIND, on one and the same line. Everybody has played it alone up to their own leg `at`. Then the lead goes
   *  round: whoever has it plays up to three of their own next steps, the others beside them. 'relay': the third comes only when the first has
   *  played half of what they had left, and the first goes home for good three turns later. At the end each plays alone what is left, and has
   *  what somebody has who played the line alone: `lost` names every quest that stands lower and at no ending of its own, thing not got, and person dead or gone. */
  const takingTurns = async (line: Leg[], at: number[], how: 'turns' | 'relay', say: (line: string) => void = () => {}): Promise<{ bad: string[]; lost: string[]; turns: number }> => {
    const id = ++n, bad: string[] = [], tried = new Map<string, number>(), quests = new Set(line.map((l) => l.id));
    type One = { name: string; c: ModelClient; here: boolean; got: Record<string, number> };
    const social = world.server.social, crew: One[] = [];
    const todo = (m: One): { plan: Plan; s: Step }[] => { // the first leg with something left that has not failed three times
      for (const l of line) {
        const plan = leg(l), left = plan.steps.filter((s) => s.stage !== undefined && stageOf(m.c, plan) < s.stage);
        if (left.length && (tried.get(`${m.name} ${plan.id} ${stageOf(m.c, plan)}`) ?? 0) < 3) return left.map((s) => ({ plan, s }));
      }
      return [];
    };
    const left = (m: One): number => line.reduce((k, l) => { const plan = leg(l); return k + plan.steps.filter((s) => s.stage !== undefined && stageOf(m.c, plan) < s.stage).length; }, 0);
    const gone = (c: ModelClient): Set<string> => new Set(Object.values((world.server.playerStore.getCached(c.charId) as { facts?: Record<string, Record<string, Any>> } | undefined)?.facts ?? {})
      .flatMap((refs) => Object.entries(refs).filter(([, f]) => f.t === 'dead' || f.t === 'disabled').map(([r, f]) => `${world.data.recOf(r) ?? r} ${f.t}`)));
    const got = (m: One): Record<string, number> => { const o = { ...m.got }; for (const [i, k] of Object.entries(m.c.me.gained)) o[i] = (o[i] ?? 0) + k; return o; };
    const comes = (m: One): void => { const l = crew.find((x) => x.here); if (l) inParty(crew.find((x) => x.here && social['d'].store.partyOf(who(x.c).accountKey)?.leader === who(x.c).accountKey)?.c ?? l.c, m.c); m.here = true; };
    const lone = await joined(`lone${id}`);
    inTheLine(line, lone);
    try {
      const [, ...own] = await Promise.all([wholeLine(lone, line, 'alone').then((w) => { bad.push(...w); }), ...at.map(async (k, i): Promise<One> => {
        const m = { name: ['first', 'second', 'third'][i]!, c: await joined(`${['first', 'second', 'third'][i]}${id}`), here: false, got: {} };
        inTheLine(line, m.c);
        for (const why of await wholeLine(m.c, line.slice(0, k), `${m.name}, alone before they met`)) bad.push(why);
        return m;
      })]);
      crew.push(...own);
      if (bad.length) return { bad, lost: [], turns: 0 };
      comes(crew[0]!); comes(crew[1]!);
      if (how === 'turns' && crew[2]) comes(crew[2]);
      const half = left(crew[0]!) >> 1;
      let turn = 0, since = -1, idle = 0;
      for (; turn < 400 && idle < crew.length; turn++) {
        if (how === 'relay' && since < 0 && left(crew[0]!) <= half) { since = turn; comes(crew[2]!); say('the third comes'); }
        if (how === 'relay' && since >= 0 && turn === since + 3) {
          say(`the first goes home at ${todo(crew[0]!)[0]?.plan.id ?? 'the end'}`);
          social.partyLeave(who(crew[0]!.c).accountKey);
          await allCame(crew[0]!.c);
          crew[0]!.here = false; crew[0]!.got = got(crew[0]!);
          crew[0]!.c.close(); await crew[0]!.c.tc.closed;
        }
        const here = crew.filter((x) => x.here), m = here[turn % here.length]!;
        const p = social['d'].store.partyOf(who(m.c).accountKey), l = p && here.find((x) => who(x.c).accountKey === p.leader);
        if (l && l !== m) social.partyLead(who(l.c), who(m.c).accountKey);
        for (const until = Date.now() + 5_000; borrows(m.c) && Date.now() < until;) await nap(20);
        await nap(50);
        const steps = todo(m).slice(0, 3);
        idle = steps.length ? 0 : idle + 1;
        for (const { plan, s } of steps) {
          if (stageOf(m.c, plan) >= s.stage!) continue;
          const beside: { x: One; had: number; was: number }[] = [];
          for (const x of here) {
            if (x === m || (SEALED.test(s.cell ?? m.c.cell) && stageOf(x.c, plan) < 0)) continue;
            if (s.cell && s.pos) await x.c.go(s.cell, s.pos); else if (x.c.cell !== m.c.cell) await x.c.go(m.c.cell, m.c.pos);
            for (const until = Date.now() + 3_000; lc(who(x.c).cellKey) !== lc(x.c.cell) && Date.now() < until;) await nap(5);
            awake(x.c);
            beside.push({ x, had: x.c.me.dead[lc(s.npc)] ?? 0, was: stageOf(x.c, plan) });
          }
          const from = stageOf(m.c, plan), why = await lineStep(m.c, plan, inLine(m.c, s));
          await taken(m.c, plan);
          for (const b of beside) { if (s.act === 'kill') await diedBeside(b.x.c, plan, lc(s.npc), b.had); await countedBeside(b.x.c, plan, s); await taken(b.x.c, plan); }
          say(`${m.name} ${plan.id} ${from} -> ${s.stage}, beside: ${beside.map((b) => `${b.x.name} ${b.was} -> ${stageOf(b.x.c, plan)}`).join(', ') || 'nobody'}${why ? `: ${why}` : ''}`);
          for (const b of beside) if (stageOf(b.x.c, plan) < b.was) bad.push(`${b.x.name}: ${plan.id} went back from ${b.was} to ${stageOf(b.x.c, plan)} beside ${m.name}`);
          if (why) { const k = `${m.name} ${plan.id} ${from}`; tried.set(k, (tried.get(k) ?? 0) + 1); break; }
        }
      }
      const lost: string[] = [];
      const alone = gone(lone);
      const ends = (q: string): number[] => (table[q] as { branches?: number[] } | undefined)?.branches ?? []; // another ending is no loss
      for (const m of crew) {
        if (m.c.closed) { const was = m.c; m.c = await joined(was.name, true); inTheLine(line, m.c); await m.c.cameBack(was); }
        bad.push(...await goesBack(m.c, line, m.name));
        await allCame(m.c);
        const have = got(m), dead = gone(m.c);
        for (const q of quests) {
          const theirs = m.c.me.journal[q] ?? -1, whole = lone.me.journal[q] ?? -1;
          if (theirs < whole) { if (ends(q).includes(theirs)) say(`${m.name}: ${q} ended at ${theirs}, alone ${whole}`); else lost.push(`${m.name}: ${q} stands at ${theirs}, alone ${whole}`); }
        }
        // Not a writ: whose victim is dead before the order gets the money for it with the order, as in the original.
        for (const [i, k] of Object.entries(lone.me.gained)) if (i !== 'gold_001' && !i.startsWith('writ_') && (have[i] ?? 0) < k) lost.push(`${m.name}: ${have[i] ?? 0} of ${k} ${i}`);
        // Whom a stage they have reached themselves sends away is no loss: the lone player was not at that place again.
        const sent = (g: string): boolean => g.endsWith(' disabled') && (goes.get(lc(g.slice(0, -9))) ?? []).some((at) => { const [q, i] = at.split(':'); return (m.c.me.journal[q!] ?? -1) >= Number(i); });
        for (const g of dead) if (!alone.has(g) && !sent(g)) lost.push(`${m.name}: ${g}, not so alone`);
      }
      return { bad, lost, turns: turn };
    } finally { lone.close(); for (const m of crew) if (!m.c.closed) m.c.close(); }
  };
  const diff = (a: string, b: string): string => { const x = JSON.parse(a ?? '{}') as Record<string, number>, y = JSON.parse(b ?? '{}') as Record<string, number>; return Object.keys(y).filter((k) => x[k] !== y[k]).map((k) => `${k} ${x[k] ?? '-'} -> ${y[k]}`).join(', '); };
  /** One character plays the line alone: what does not go here is not the party's doing. */
  const lineAlone = async (line: Leg[]): Promise<string[]> => {
    const c = await joined(`line${++n}`);
    inTheLine(line, c);
    try { return await wholeLine(c, line, 'alone'); } finally { c.close(); }
  };
  return { world, tables, withheld, witness, moved, lineAlone, joinsLate, threeFriends, uneven, takingTurns, plans, carnius: carniusRoad((built.plans as Plan[]).filter((p) => pick.test(p.id))), run, alone, afterStranger, across, clash };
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
