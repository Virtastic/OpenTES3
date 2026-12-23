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
  // The bride's presents: whoever was credited past Savile Imayn's two questions buys their own for her, as she asks.
  b3_zainabbride: { 45: ['exquisite_shirt_01', 'exquisite_skirt_01', 'exquisite_shoes_01', 'potion_t_bug_musk_01'].map((i) => `own:${i}`) },
};
/** Steps the plan has and one character does not play: the other road to the next stage, or the other side's. */
const NOT_ONE_ROAD: Record<string, number[]> = {
  bm_smugglers: [50], // somebody else in the fort, not Gaea
  bm_retribution: [70], // the gem stolen; the road played is 60, off his body (REWORD)
  va_vampmarara: [10], // the plan's speaker sends every vampire away; Marara begins it herself at 20
};
/** Stages after which the speaker talks on only in the same conversation (scan-quests.mjs SAME_TALK_STAGES): the topics of the rest. */
const TALKS_ON: Record<string, Record<number, string[]>> = { va_vampchild: { 70: ['killed by your kind', 'vilandon'] }, va_vampcurse: { 20: ['way to escape'] } };
/** Steps the plan words so that this model cannot play them. */
const REWORD: Record<string, Record<number, Partial<Step> & Record<string, unknown>>> = {
  // The plan has the gem as a gift (50); here it is taken off his body: a death and its loot are what two friends share.
  bm_retribution: { 50: { act: 'kill', stage: 60, script: 'sigvatrscript', topic: null, seams: [] } },
  // The plan begins with Carnius (10); the road played is Falco's, who sends you himself at 20.
  co_11: { 10: { stage: 20, npc: 'falco galenus', cell: '-25,19', pos: [-197322, 160351, 869], expectInfo: '13854314421121627306', seams: [{ k: 'global', name: 'colonyside', value: 1 }, { k: 'journal', quest: 'co_10', value: 100 }] } },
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
/** Those quests on Carnius's road, out of all the plans. */
export function carniusRoad(all: Plan[]): Plan[] {
  return all.filter((p) => FOR_CARNIUS[lc(p.id)]).map((p) => {
    const road = FOR_CARNIUS[lc(p.id)]!;
    const steps = [...p.steps.filter((s) => !road.without.includes(s.stage ?? -1)), ...road.says.map((s) => ({ ...CARNIUS, ...s }) as unknown as Step)];
    return { ...p, steps: steps.sort((a, b) => (a.stage ?? 0) - (b.stage ?? 0)) };
  });
}

/** One quest of a line, or the part of it between two stages. */
export type Leg = { id: string; from?: number; to?: number };
export type Table = { withheld: Set<string>; lineAlone(line: Leg[]): Promise<string[]>; joinsLate(line: Leg[], join: number): Promise<{ bad: string[]; stood: Record<string, string> }>;
  threeFriends(line: Leg[], how: 'drops' | 'leader leaves', at?: number, mid?: number): Promise<{ bad: string[]; stood: Record<string, string>; drops: number }>; world: World & { close(): Promise<void> }; plans: Plan[]; carnius: Plan[]; run(plan: Plan, drop: number | null, late?: boolean, got?: (lead: Record<string, number>, mate: Record<string, number>) => void): Promise<string[]>; tables: string; alone(plan: Plan): Promise<string | null>; afterStranger(plan: Plan, theirs?: Plan): Promise<string | null>; across(one: Plan, other: Plan): Promise<string[]> };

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
  const table = JSON.parse(readFileSync(join(tables, 'phase-quests.json'), 'utf8')) as Record<string, { globals?: Record<string, { set?: Record<string, number>; add?: Record<string, number> }> }>;
  const kills = JSON.parse(readFileSync(join(tables, 'story-kills.json'), 'utf8')) as Record<string, { quest: string; index: number; from?: number; by?: string; source?: string }[]>;
  // Whom a script of their own switches on at a stage (Constans Atrius, Eno Romari).
  const comes = new Map(Object.values(JSON.parse(readFileSync(join(tables, 'phase-refs.json'), 'utf8')) as Record<string, Record<string, { id?: string; ops?: string[]; stages?: string[] }>>)
    .flatMap((refs) => Object.values(refs)).filter((v) => v?.ops?.includes('enable') && (v.stages?.length ?? 0) > 0).map((v) => [lc(v.id), v.stages!.map(lc)]));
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
        const own = /^own:(.+)$/.exec(cmd)?.[1];
        if (!own) await c.cmd(cmd); else if (!((c.me.items[own] ?? 0) > 0)) await c.cmd(`give:${own}`);
      }
      if (s.act === 'talk' && s.npc && s.cell && s.pos) await appear(c, lc(s.npc), s.cell, s.pos as [number, number, number]);
      // A thing they have is not given to them again: some lines ask for exactly one (Louis's journal and amulet).
      // Nor is somebody killed again whose death is counted for them: the runner knows only the last count it was told.
      const seams = (s.seams ?? []).filter((e) => (e['k'] !== 'item' || (c.me.items[lc(e['id'])] ?? 0) < Number(e['n'] ?? 1))
        && (e['k'] !== 'dead' || !!e['counts'] || !!e['name'] || (c.me.dead[lc(e['npc'])] ?? 0) < Number(e['n'] ?? 1)));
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
    } catch (e) { return String((e as Error).message).split('\n')[0]!.slice(0, 260); }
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

  const alone = async (plan: Plan): Promise<string | null> => {
    const c = await joined(`solo${++n}`);
    try { return await finish(c, plan); } finally { c.close(); }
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
    for (const k of kills[fell] ?? []) if (k.source?.startsWith('script:') && (!k.by || k.index === heard) && at(k.quest) >= (k.from ?? (k.quest === lc(plan.id) ? -1 : 0)) && at(k.quest) < k.index) await c.cmd(`quest:${k.quest}:${k.index}`);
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
      got?.(lead.me.gained, mate.me.gained);
      return bad;
    } finally { if (!lead.closed) lead.close(); if (!mate.closed) mate.close(); }
  };
  /** Every line of a topic (null: of the greetings). */
  const linesOf = (topic: string | null): string[] => [...world.data.db.dials.values()].filter((d: Any) => (topic === null ? /^greeting \d/i.test(String(d.id)) : lc(d.id) === topic)).flatMap((d: Any) => [...d.infos.keys()].map(String));
  /** The quests of the line somebody plays: a step never hands them a stage of these, or a quest that is shut for them would go unseen. */
  const plays = new WeakMap<ModelClient, Set<string>>();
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
    if (s.stage !== undefined && stageOf(c, plan) >= s.stage) return null;
    // Saenus's own script lets him go once the smugglers are done (luciusscript); his greeting ends in Goodbye from then on, and Gaea has the next line.
    if (lc(plan.id) === 'bm_cariusgone' && s.stage === 10) await c.cmd('gvar:luciuschosen:2');
    let why = await step(c, plan, s);
    if (why && s.npc && c.keptMenu(lc(s.npc))) await answer(c, plan);
    // Anybody can win somebody over, but only who must: some lines are for those who are not liked (Kaushad's first).
    if (why && s.act === 'talk' && s.npc && (c.me.liked[lc(s.npc)] ?? 0) < 100 && !(s.stage !== undefined && stageOf(c, plan) >= s.stage)) {
      c.me.liked[lc(s.npc)] = 100; // the Archcanon asks for 70
      why = await step(c, plan, inLine(c, s));
      if (why && c.keptMenu(lc(s.npc))) await answer(c, plan);
    }
    return s.stage !== undefined && stageOf(c, plan) >= s.stage ? null : why;
  };
  const leg = (l: Leg): Plan => {
    const plan = plans.find((p) => lc(p.id) === l.id);
    if (!plan) throw new Error(`no plan ${l.id}`);
    // Brara Morvayn's word is 60 from somebody of the house and 50 from anybody else, once Sarethi has given his.
    const steps = l.id === 'b5_morvaynhort' ? plan.steps.map((s) => (s.stage === 60 ? { ...s, stage: 50 } : s)) : plan.steps;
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
      if (s.stage !== undefined && stageOf(c, plan) >= s.stage) continue;
      if (stuck && s.act !== 'talk') continue;
      const from = stageOf(c, plan), why = await lineStep(c, plan, inLine(c, s));
      if (!why || (s.stage !== undefined && stageOf(c, plan) >= s.stage)) { if (s.stage !== undefined) stuck = null; } else stuck ??= `${who}: ${l.id} stands at ${from} and cannot play ${s.act} ${s.stage ?? ''} (${s.npc ?? s.script ?? ''}): ${why}`;
    }
    await taken(c, plan);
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
    const plan = leg(l);
    let stuck: string | null = null;
    for (const s of plan.steps) {
      await before?.();
      const lead = team[0]!.c;
      if (stageOf(lead, plan) >= (s.stage ?? Infinity) || (stuck && s.act !== 'talk')) continue;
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
      const why = await lineStep(lead, plan, inLine(lead, s));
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
    }
    return stuck;
  };
  const inParty = (lead: ModelClient, mate: ModelClient): void => {
    world.server.social.partyInvite(who(lead), who(mate).accountKey);
    world.server.social.partyAccept(who(mate), who(lead).accountKey);
  };
  /** The quests in which `mate` is behind `lead`, theirs/the leader's. */
  const behind = (line: Leg[], lead: ModelClient, mate: ModelClient): Record<string, string> => Object.fromEntries([...new Set(line.map((l) => l.id))]
    .filter((q) => (mate.me.journal[q] ?? -1) < (lead.me.journal[q] ?? -1)).map((q) => [q, `${mate.me.journal[q] ?? '-'}/${lead.me.journal[q]}`]));
  /** The party is over for `mate`: they go back and play the whole line alone. */
  const goesBack = async (mate: ModelClient, line: Leg[], name: string): Promise<string[]> => {
    world.server.social.partyLeave(who(mate).accountKey);
    await mate.go(AWAY.cell, AWAY.pos);
    const lent = (): boolean => Object.values((world.server.playerStore.getCached(mate.charId) as { respawnDue?: Record<string, { atH: number }> } | undefined)?.respawnDue ?? {}).some((d) => d.atH <= world.hours());
    for (const until = Date.now() + 8_000; lent() && Date.now() < until;) await nap(50);
    return wholeLine(mate, line, `${name}, afterwards`);
  };
  /** The leader has played `line` up to leg `join` when a friend who has played none of it joins the party. They go on together to the
   *  end. Then the friend goes back and plays the whole line alone. `stood`: where the friend was behind when they parted. */
  const joinsLate = async (line: Leg[], join: number): Promise<{ bad: string[]; stood: Record<string, string> }> => {
    const id = ++n, lead = await joined(`ahead${id}`), mate = await joined(`later${id}`);
    inTheLine(line, lead, mate);
    try {
      const bad = await wholeLine(lead, line.slice(0, join), 'the leader, alone');
      if (bad.length) return { bad, stood: {} };
      inParty(lead, mate);
      const team = [{ c: lead, late: false }, { c: mate, late: join > 0 }];
      for (const l of line.slice(join)) { const stuck = await legTogether(team, l); if (stuck) return { bad: [stuck], stood: {} }; }
      const stood = behind(line, lead, mate);
      world.server.social.partyLeave(who(mate).accountKey);
      lead.close();
      await lead.tc.closed;
      return { bad: await goesBack(mate, line, 'the friend'), stood };
    } finally { if (!lead.closed) lead.close(); if (!mate.closed) mate.close(); }
  };
  /** Three friends from the first line on. 'drops': the third logs out in the middle of a quest and is back one or two steps later, over
   *  and over (each time at another point of a quest). 'leader leaves': the leader leaves the party for good before leg `at`, the second leads on.
   *  In the end each of those who stayed plays alone whatever is left of the line. */
  const threeFriends = async (line: Leg[], how: 'drops' | 'leader leaves', at = 0, mid = 0): Promise<{ bad: string[]; stood: Record<string, string>; drops: number }> => {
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
    const parted: Record<string, string> = {}; // where a friend stood behind the one who left, at that moment
    const leaves = async (): Promise<void> => {
      const was = team.shift()!.c;
      left = true;
      for (const { c } of team) for (const [q, w] of Object.entries(behind(line, was, c))) parted[`${c.name} ${q}`] = w;
      world.server.social.partyLeave(who(was).accountKey);
      await was.go(AWAY.cell, AWAY.pos);
      was.close();
      await was.tc.closed;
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
        if (stuck) return { bad: [stuck], stood: parted, drops };
      }
      await comesBack();
      const lead = team[0]!.c, stood = Object.assign({}, ...team.slice(1).map(({ c }) => behind(line, lead, c))) as Record<string, string>;
      const bad: string[] = [];
      for (const { c } of team.slice(1)) world.server.social.partyLeave(who(c).accountKey);
      for (const { c } of team.slice(1)) bad.push(...await goesBack(c, line, c.name));
      return { bad, stood: how === 'drops' ? stood : { ...parted, ...stood }, drops };
    } finally { for (const c of all) if (!c.closed) c.close(); }
  };
  /** One character plays the line alone: what does not go here is not the party's doing. */
  const lineAlone = async (line: Leg[]): Promise<string[]> => {
    const c = await joined(`line${++n}`);
    inTheLine(line, c);
    try { return await wholeLine(c, line, 'alone'); } finally { c.close(); }
  };
  return { world, tables, withheld, lineAlone, joinsLate, threeFriends, plans, carnius: carniusRoad((built.plans as Plan[]).filter((p) => pick.test(p.id))), run, alone, afterStranger, across };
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
