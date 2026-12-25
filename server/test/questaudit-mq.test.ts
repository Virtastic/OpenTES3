// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The quest audit of the matrix presets main, tribunal and bloodmoon (docs/quest-audit/main-tribunal-bloodmoon.md),
// as one data-driven check over every plan: the retail files are scanned as the peer image build scans them,
// and each quest is held to the rules party credit, strangers and a relog need. Skipped without the retail ESMs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEffectTables } from '../src/phase/effectcheck';
import { Quests } from '../src/core/quests';
import type { Player, Roster } from '../src/core/players';
import { PlayerStore } from '../src/persist/playerstore';
import { CellStore } from '../src/persist/cellstore';
import { ContentTable } from '../src/core/content-table';
import { tmpDataDir } from './helpers';

const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(d, f))));
const skip = mw ? false : 'no retail Morrowind.esm + Tribunal.esm + Bloodmoon.esm under play/mwdata';
const files = (): string[] => ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(mw!, f));

/* eslint-disable @typescript-eslint/no-explicit-any */
let loaded: Promise<any> | undefined;
const data = (): Promise<any> => (loaded ??= (async () => {
  // @ts-ignore -- plain .mjs tools, no types
  const scanner = await import('../tools/scan-quests.mjs');
  const t = scanner.scan(files());
  const db = scanner.load(files());
  const tables = buildEffectTables(t.refEffects, t.quests);
  const infos = new Map<string, any>();
  for (const d of db.dials.values()) for (const i of d.infos.values()) infos.set(`info:${d.id}:${i.id}`, i);
  const textOf = (w: string): string => (w.startsWith('script:') ? db.scripts.get(w.slice(7)) : infos.get(w)?.result) ?? '';
  const refused = (q: string, i: number): boolean => [tables.choiceStages, tables.dreamStages, tables.bodyStages, tables.journeyStages]
    .some((m) => m?.get(q)?.has(i) === true);
  const rows: Array<{ q: string; i: number; writers: string[] }> = [];
  for (const [k, ws] of Object.entries(t.refEffects.writers as Record<string, string[]>)) {
    const at = k.lastIndexOf(':');
    const q = k.slice(0, at), i = Number(k.slice(at + 1));
    const first = Math.min(...(t.quests[q]?.stages ?? [i]).filter((s: number) => s > 0));
    if (t.quests[q] && i > first && !refused(q, i)) rows.push({ q, i, writers: ws }); // the stages party credit can hand on
  }
  return { ...scanner, t, db, tables, textOf, rows, refused };
})());
let planned: Promise<any[]> | undefined; // the matrix plans, built once for the tests below
const allPlans = (): Promise<any[]> => (planned ??= (async () => {
  // @ts-ignore -- plain .mjs tools, no types
  return (await import('../tools/quest-plans.mjs')).buildPlans(files()).plans as any[];
})());
const first = (bad: string[]): string => `${bad.length}: ${bad.slice(0, 8).join('; ')}`;

test('a credited stage never leaves behind the quest engine its line starts (findings 466, 467)', { skip }, async () => {
  const { rows, tables, textOf, parseScript, t, db } = await data();
  const bad: string[] = [];
  for (const { q, i, writers } of rows) {
    if (tables.clockStages?.has(`${q}:${i}`)) continue; // a day timer starting the next one: the member's own does it
    const starts = writers.map((w: string) => new Set([...textOf(w).matchAll(/^\s*startscript\s*,?\s*"?([\w']+)"?/gim)].map((m) => m[1]!.toLowerCase())));
    for (const id of starts[0] ?? []) {
      if (!starts.every((s: Set<string>) => s.has(id)) || t.scriptClasses[id]?.run !== 'client') continue;
      // An engine: it writes a stage, or a story global the dialogue after it asks for.
      const p = parseScript(db.scripts.get(id) ?? '');
      if (p.stagesSet.length === 0 && !p.effects.some((e: any) => e.op === 'set' && !e.ref && db.globals.has(e.args[0]) && !/^(day|month|gamehour|dayspassed)$/.test(e.args[0]))) continue;
      if (!(tables.stageScripts?.get(`${q}:${i}`) ?? []).includes(id)) bad.push(`${q}:${i} starts ${id}`);
    }
  }
  assert.equal(bad.length, 0, first(bad));
});

test('a credited stage hands on what its line counts (finding 465)', { skip }, async () => {
  const { rows, tables, textOf, db } = await data();
  const bad: string[] = [];
  for (const { q, i, writers } of rows) {
    if (writers.length !== 1) continue;
    const text = textOf(writers[0]);
    // The one-line count beside the stage's own Journal call, in the same run of lines.
    for (const m of text.matchAll(/^\s*set\s+"?(\w+)"?\s+to\s+\(?\s*(\w+)\s*\+\s*\d+\s*\)?\s*$/gim)) {
      const g = m[1]!.toLowerCase();
      if (g !== m[2]!.toLowerCase() || !db.globals.has(g) || /^(day|month|dayspassed)$/.test(g)) continue;
      const above = text.slice(0, m.index).split(/\r?\n/).reverse();
      const block = above.findIndex((l: string) => /^\s*(if|elseif|else|endif)\b/i.test(l)); // up to the block's own if
      const run = above.slice(0, block < 0 ? undefined : block).join('\n');
      if (!new RegExp(`\\bjournal\\s*,?\\s*"?${q}"?\\s*,?\\s*${i}\\b`, 'i').test(run)) continue;
      if (tables.stageGlobals?.get(`${q}:${i}`)?.add[g] === undefined) bad.push(`${q}:${i} counts ${g}`);
    }
  }
  assert.equal(bad.length, 0, first(bad));
});

test('the day timers party credit hands on write their stages themselves (finding 468)', { skip }, async () => {
  const { tables, t } = await data();
  const handed = new Set([...(tables.stageScripts?.values() ?? [])].flat());
  const bad: string[] = [];
  for (const [key, id] of tables.clockStages ?? []) {
    const [q, i] = [key.slice(0, key.lastIndexOf(':')), Number(key.slice(key.lastIndexOf(':') + 1))];
    if (!t.quests[q]) bad.push(`${key} is no quest`);
    else if (id === '*') continue; // finding 1290: a deadline in an NPC's own script, which every engine runs for itself
    // Started by a creditable stage it must be handed on, or by a first stage every character writes alone.
    else if (!handed.has(id) && !['nibaniwaitoneday', 'gaenortimer'].includes(id)) bad.push(`${key} by ${id}, never handed on (${i})`);
  }
  assert.equal(bad.length, 0, first(bad));
  assert.equal(tables.clockStages?.get('colony_update:30'), 'colonytimer');
  assert.equal(tables.clockStages?.has('tr_mhattack:30'), false, 'a kill count is not a clock (finding 163)');
  assert.equal(tables.clockStages?.get('co_9:100'), 'colonyreporttimer', 'finding 1290: the five hours of the report');
  assert.deepEqual([...(tables.clockStages ?? [])].filter(([, id]) => id === '*').map(([k]) => k), ['bm_bearhunt1:105'], 'finding 1290: the only deadline an NPC keeps');
});

// Finding 470. A friend takes over at any step: the topic the step is asked by must be one they were credited with, whenever
// it is the credited line's own topic or one its text links. Every plan of the presets, every pair of steps.
test('a credited friend knows the topics the credited line gave, so the next step can be asked (finding 470)', { skip }, async () => {
  const { t, tables, db, refused, topicLinks } = await data();
  const bad: string[] = [];
  let asked = 0;
  for (const p of (await allPlans()).filter((x: any) => x.kind === 'quest' && t.quests[x.id])) {
    const steps = (p.steps ?? []) as any[];
    const first = Math.min(...(t.quests[p.id].stages ?? []).filter((s: number) => s > 0));
    for (let k = 1; k < steps.length; k++) {
      const topic = steps[k].topic;
      if (steps[k].act !== 'talk' || !topic) continue;
      for (const s of steps.slice(0, k)) {
        if (s.act !== 'talk' || !(s.stage > first) || refused(p.id, s.stage)) continue;
        const line = db.dials.get(s.topic ?? '')?.infos.get(String((s.choices ?? []).at(-1)?.expectInfo ?? s.expectInfo));
        if (!line || (s.topic !== topic && !topicLinks(db, line).includes(topic))) continue;
        asked++;
        if (!tables.stageTopics?.get(`${p.id}:${s.stage}`)?.includes(topic)) bad.push(`${p.id}:${s.stage} -> ${steps[k].stage} "${topic}"`);
      }
    }
  }
  assert.ok(asked > 100, `only ${asked} pairs judged`);
  assert.equal(bad.length, 0, `${bad.length}: ${bad.slice(0, 8).join('; ')}`);
  assert.ok(tables.stageTopics?.get('tr_blade:45')?.includes('dwemer battle shield'), 'TR_Blade 50 is asked by it');
  // The server keeps every topic the scanner lists (its cap is above the longest list).
  for (const [q, row] of Object.entries(t.quests as Record<string, { topics?: Record<string, string[]> }>)) for (const [i, l] of Object.entries(row.topics ?? {})) assert.equal(tables.stageTopics?.get(`${q}:${i}`)?.length, l.length, `${q}:${i} keeps its ${l.length} topics`);
});

// (c) and (d): what a step needs must survive strangers and a relog. An NPC below Fight 80 is fought in the
// attacker's own copy (OT3-270); a hostile one only when it is phase-relevant or a quest's kill target, else a
// stranger's kill takes it from everyone for up to 72 h. Items need no row here: loose ones, chests and corpses
// are each character's own (OT3-165, OT3-82). A script step must run on the player's own engine, and its placed
// owner's locals must be kept with the character (finding 185).
// Finding 471 (OT3-1960): two friends side by side play a plan, one of them takes every step. The rule 'adjacent' read the
// step off the quest's whole stage list, so the other was "too far behind" wherever the plan passes a stage by.
test('a friend who stood where the writer stood is never told to catch up (finding 471)', { skip }, async () => {
  const { tables: t } = await data();
  const dir = tmpDataDir(), players = new PlayerStore(dir, 'w1'), cells = new CellStore(dir);
  let told = 0;
  const who = (n: string): Player => ({ id: n === 'a' ? 1 : 2, name: n, accountKey: n, charId: n, rank: 0, inWorld: true, cellKey: '0,0', lastInputAt: Date.now(),
    peer: { sendEvent: (e: string) => void (e === 'ChatMessage' && n === 'b' && told++) } }) as unknown as Player;
  const list = [who('a'), who('b')];
  const has = (m: Map<string, Set<number>> | undefined) => (q: string, i: number): boolean => m?.get(q)?.has(i) === true;
  const quests = new Quests({ roster: { inWorld: () => list, activeForAccount: (a: string) => list.find((p) => p.accountKey === a) } as unknown as Roster,
    cells, players, regressAllowed: () => false, partyMembers: () => ['a', 'b'], partyCreditRule: () => 'adjacent', questStages: (q: string) => t.questStages.get(q),
    alternativeStages: (q: string, x: number, y: number) => t.stageAlternatives.get(q)?.has(`${x}:${y}`) === true,
    choiceStage: has(t.choiceStages), dreamStage: has(t.dreamStages), bodyStage: has(t.bodyStages), journeyStage: has(t.journeyStages), pickStage: has(t.pickStages) } as unknown as ConstructorParameters<typeof Quests>[0]);
  const own = (q: string, i: number): boolean => [t.choiceStages, t.dreamStages, t.bodyStages, t.journeyStages, t.pickStages].some((m) => has(m)(q, i));
  const bad: string[] = [];
  let steps = 0;
  for (const p of (await allPlans()).filter((x: any) => x.kind === 'quest' && t.questStages.has(x.id))) {
    const at: number[] = p.steps.map((s: any) => s.stage).filter((s: any) => s !== undefined);
    for (let k = 1; k < at.length; k++) {
      const [was, now] = [at[k - 1]!, at[k]!];
      if (now <= was || !t.questStages.get(p.id).includes(now) || t.questStages.get(p.id).some((s: number) => s > was && s < now && own(p.id, s))) continue;
      for (const c of ['a', 'b']) players.update(c, (doc) => { doc.journal = { [p.id]: was }; doc.journalLog = []; }, 'debounced');
      told = 0; steps++;
      quests.handleEvent(list[0]!, 'JournalEntry', new Map<string, unknown>([['questId', p.id], ['index', now]]) as never);
      if (told > 0) bad.push(`${p.id} ${was} -> ${now}`);
    }
  }
  await players.close?.(); await cells.close?.();
  assert.ok(steps > 1000, `only ${steps} steps checked`);
  assert.equal(bad.length, 0, `friends in step told to catch up, ${first(bad)}`);
});

// Finding 472 (OT3-2003): the retail files hold this shape in one house; a new match means a fight a friend shared is not shared now.
test('the deaths only the orderer owns are Ignatius\'s robots (finding 472)', { skip }, async () => {
  const { t } = await data();
  assert.deepEqual(Object.fromEntries(Object.entries(t.quests as Record<string, any>).filter(([, r]) => r.ownDeaths).map(([q, r]) => [q, r.ownDeaths.length])),
    { ms_battlebots1: 2, ms_battlebots2: 8 });
  assert.deepEqual(t.quests.ms_battlebots1.ownDeaths, ['centurion_sphere_bbot1', 'centurion_steam_bbot2']);
});

// Finding 473 (OT3-2036): the endings different answers lead to are held by the ending-choice rule (093, 094) everywhere but
// here, so the rule that a jump never crosses to another answer's ending changes one quest. A new row wants a look.
test('the only alternative endings no older rule keeps are Ignatius\'s wager and its refusal (finding 473)', { skip }, async () => {
  const { t, tables } = await data();
  const open = Object.entries(t.quests as Record<string, any>).flatMap(([q, r]) => (r.endings ?? []).filter((g: number[]) => !g.every((i) => tables.choiceStages?.get(q)?.has(i))).map((g: number[]) => `${q} ${g.join('/')}`));
  assert.deepEqual(open, ['ms_battlebots1 60/90']);
});

const RUNNER = fileURLToPath(new URL('../../wasm-build/mp-scenarios/_qmrun.mjs', import.meta.url));
test('strangers and a relog cannot take a plan\'s people, kills or scripts away', { skip: skip || (existsSync(RUNNER) ? false : 'no wasm-build') }, async () => {
  const { t, db } = await data();
  // @ts-ignore -- plain .mjs tools, no types
  const [{ presetsOf }, { readRecords, zstr, sub }] = await Promise.all([import(RUNNER), import('../tools/esm-reader.mjs')]);
  const actors = new Map<string, { fight: number; respawns: boolean }>();
  for (const f of files()) for (const r of readRecords(f)) {
    if (r.type !== 'NPC_' && r.type !== 'CREA') continue;
    actors.set(zstr(sub(r, 'NAME')).toLowerCase(), { fight: sub(r, 'AIDT')?.readUInt8(2) ?? 0, respawns: ((sub(r, 'FLAG')?.readUInt32LE(0) ?? 0) & (r.type === 'CREA' ? 2 : 4)) !== 0 });
  }
  const relevant = new Set(Object.values(t.refs as Record<string, Record<string, { id: string }>>).flatMap((c) => Object.values(c)).map((r) => String(r.id).toLowerCase()));
  const kept = new Set(Object.values(t.clientLocals as Record<string, Record<string, string>>).flatMap((c) => Object.keys(c)));
  const placed = new Map<string, string[]>();
  for (const [k, p] of db.placed) placed.set(String(p.id).toLowerCase(), [...(placed.get(String(p.id).toLowerCase()) ?? []), k]);
  // What the server itself takes for a story death, the counted ones of finding 691 with it (the eight Grahl of BM_FrostGiant1).
  const table = await ContentTable.load(tmpDataDir());
  table.setStoryKills(t.storyKills); table.setPhaseRefs(t.refs); table.setScriptClasses(t.scriptClasses);
  const guarded = (npc: string): boolean => { const refs: string[] = placed.get(npc) ?? []; return refs.length > 0 && refs.every((k) => table.storyRelevant(db.placed.get(k).cell, k, npc)); };
  const plans = (await allPlans()).filter((p) => ['main', 'tribunal', 'bloodmoon'].includes(presetsOf(p)[0]));
  assert.ok(plans.length > 200, `only ${plans.length} plans`);
  const mortal: string[] = [], shared: string[] = [], wrongEngine: string[] = [], lost: string[] = [];
  for (const p of plans) for (const s of p.steps ?? []) {
    for (const npc of [s.npc, ...(s.seams ?? []).filter((x: any) => x.k === 'dead').map((x: any) => x.npc)]) {
      const a = npc ? actors.get(npc) : undefined;
      if (!a) continue;
      if (a.fight >= 80 && !relevant.has(npc) && !t.storyKills[npc] && !guarded(npc)) mortal.push(`${p.id} ${npc}`);
      if (a.respawns) shared.push(`${p.id} ${npc}`);
    }
    if (s.act !== 'script' && s.act !== 'kill') continue;
    const c = t.scriptClasses[s.script];
    if (!c || c.run === 'world') { wrongEngine.push(`${p.id}:${s.stage} ${s.script} ${c?.run}`); continue; }
    if (c.run === 'client') for (const o of c.attachedTo ?? []) for (const k of placed.get(o) ?? []) if (!kept.has(k)) lost.push(`${p.id} ${s.script}@${k}`);
  }
  assert.deepEqual([...new Set(mortal)], [], 'a hostile speaker or kill nobody protects');
  // Respawn-flagged guards die for everyone and come back: each of these lines has more than one speaker
  // (four High Fane ordinators; any royal guard, any Hand, or anyone in Mournhold for TR_MHAttack 100/105).
  // Gindrala's dreamer is enabled by each character's own quest: he dies in the phase that holds him (OT3-817).
  // So are the first riekling at the Good Beast and the rats of the plague hall: shown and hidden by each character's journal.
  assert.deepEqual([...new Set(shared)].sort(), ['a1_sleeperdreamer02 dreamer_talker02', 'b8_meetvivec ordinator_high fane', 'bm_beasts bm_riekling_be_unique1', 'ms_crimsonplague rat_plague_hall1', 'ms_crimsonplague rat_plague_hall1a', 'tr_mhattack guard_helseth_attack', 'tr_mhattack guard_highord_attack']);
  assert.equal(wrongEngine.length, 0, first(wrongEngine));
  assert.equal(lost.length, 0, first(lost));
});
