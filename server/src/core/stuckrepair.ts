// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2198 (OT3-1063 finding 942): CHARACTERS LEFT STUCK BY DEFECTS THAT ARE FIXED NOW.
//
// A fix stops new cases; a character who met the defect before it stays as they are. These rules put such a record
// right at the login. THE BAR: a rule is here only when the record itself proves the defect, that is, no way of
// playing leads to it. Where a healthy character could look the same there is no rule, and staff decide with the player
// (docs/PLAYTEST-OPS.md, "Characters stuck since before the Christmas release").
//
// A repaired record no longer matches its rule, so each runs once. [persist] stuckRepair: "apply" (the default),
// "report" (log only) or "off". One log line per repaired login, players.stuck_repair, by character id.
import type { PlayerDoc } from '../persist/playerstore';
import { RESPAWN_DEAD_HOURS } from '../phase/respawndead';
import { putDocGlobal } from './quests';

export type StuckRepairMode = 'off' | 'report' | 'apply';
export interface StuckRepair { finding: number; what: string }

export interface StuckRepairTables {
  stageAsked(questId: string, idx: number): readonly string[] | undefined;
  stageTopics(questId: string, idx: number): readonly string[] | undefined;
  phaseRefId(cellKey: string, refKey: string): string | undefined;
  phaseRefsOf(id: string): readonly { cellKey: string; refKey: string }[];
  killedOnce: ReadonlySet<string>;
  respawnQuestActors: ReadonlySet<string>;
}

/** Finding 469: the scripts that give orders without naming the NPC, and the one speaker who starts each.
 *  Not MirisaTeleport: a dying monster starts it, and it has moved Mirisa before it needs a target. Karrod's own
 *  script can start KarrodMovement too (bribed); all it does without a name is stand somebody still. */
export const SCRIPT_SPEAKER: Readonly<Record<string, string>> = {
  karrodmovement: 'king hlaalu helseth', helsmovescript: 'king hlaalu helseth', ingmarteleport: 'ingmar',
  scrollsales: 'ten-tongues_weerhat', moveahnassi: 'ahnassi', movesarandas: 'ienas sarandas', teleporttanusea: 'tanusea veloth',
};

/** Finding 640: slave -> the local on Savile Imayn that the same line sets to 1 with the sale. */
export const SLAVE_SALES: Readonly<Record<string, string>> = {
  'manilian scerius': 'manilianbought', 'jadier mannick': 'jadierbought', ciralinde: 'ciralindebought', menelras: 'menelrasbought',
  "s'bakha": 'sbakhabought', davina: 'davinabought',
};
export const UNDERGROUND = 'tel aruhn, underground';

/** Finding 465: the six Skaal rituals. Only its own stone writes a ritual's 100, and it adds one to `stones` beside it. */
export const RITUALS = ['bm_water', 'bm_earth', 'bm_trees', 'bm_beasts', 'bm_sun', 'bm_wind'] as const;

/** Finding 481: where Navil Ienith stands (Morrowind.esm). His script places Ranes beside whoever hits him. */
export const NAVIL = { cellKey: "dren plantation, dren's villa", index: 269206, x: 3807, y: 3409, z: 15448 } as const;

/** Findings 466, 467: scripts that are certainly running while a quest stands where `at` says: the only lines that write
 *  those stages start them, and they stop (if ever) only by moving the quest on. */
const RUNS_WHILE: readonly { finding: number; script: string; quest: string; at(idx: number, global: (name: string) => number): boolean }[] = [
  { finding: 466, script: 'colonytimer', quest: 'co_1', at: (i) => i === 50 || i === 310 },            // never stops
  { finding: 466, script: 'matchmakertimer', quest: 'ms_matchmaker', at: (i) => i === 90 || i === 100 || i === 110 }, // stops at 118
  { finding: 466, script: 'warlord_ascript', quest: 'ms_warlords_a', at: (i) => i === 30 },            // writes 35
  // KarrodFightStart leaves 0 on the script's first pass outside the throne room, and 70 needs it past 0.
  { finding: 467, script: 'karrodmovement', quest: 'tr_champion', at: (i, g) => i >= 20 && i < 70 && g('karrodfightstart') === 0 },
];

/** A map's value under a key of any case (names come as the engine spells them). */
function ci<T>(map: Record<string, T> | undefined, name: string): T | undefined {
  if (!map) return undefined;
  if (name in map) return map[name];
  for (const k of Object.keys(map)) if (k.toLowerCase() === name) return map[k];
  return undefined;
}

/** Repairs `doc` in place and says what it did ([] = nothing to repair). `nowH` = the world's absolute game hours. */
export function repairStuck(t: StuckRepairTables, doc: PlayerDoc, nowH: number): StuckRepair[] {
  const out: StuckRepair[] = [];
  const stage = (q: string): number => ci(doc.journal, q) ?? -1;
  const killed = (id: string): number => ci(doc.kills, id) ?? 0;

  for (const r of RUNS_WHILE) {
    if (doc.scripts?.some((s) => s.toLowerCase() === r.script) || !r.at(stage(r.quest), (g) => ci(doc.globals, g) ?? 0)) continue;
    (doc.scripts ??= []).push(r.script);
    const npc = SCRIPT_SPEAKER[r.script];
    if (npc) (doc.scriptTargets ??= {})[r.script] = npc;
    out.push({ finding: r.finding, what: `started ${r.script}` });
  }

  for (const s of doc.scripts ?? []) {
    const npc = SCRIPT_SPEAKER[s.toLowerCase()];
    if (!npc || ci(doc.scriptTargets, s.toLowerCase()) !== undefined) continue;
    (doc.scriptTargets ??= {})[s] = npc;
    out.push({ finding: 469, what: `${s} runs on ${npc}` });
  }

  // At 6 a stone writes BM_Stones 80 and sets -1: a count below the rituals done never gets there.
  const done = RITUALS.filter((q) => stage(q) >= 100).length, stones = ci(doc.globals, 'stones') ?? 0;
  if (stage('bm_stones') < 80 && stones >= 0 && stones < done) {
    putDocGlobal((doc.globals ??= {}), 'stones', done);
    out.push({ finding: 465, what: `stones ${stones} -> ${done}` });
  }

  const savile = t.phaseRefsOf('savile imayn')[0];
  const sales = savile && doc.memberVars?.[savile.cellKey]?.[savile.refKey];
  if (sales) for (const [slave, bought] of Object.entries(SLAVE_SALES)) {
    if (ci(sales, bought) !== 1) continue;
    const rows = t.phaseRefsOf(slave), below = rows.find((r) => r.cellKey === UNDERGROUND);
    // Nothing sets the status back to 0: 2 is bought, 3 is freed. Gone or dead in this character's world: too late.
    if (!below || rows.some((r) => ['dead', 'disabled'].includes(doc.facts?.[r.cellKey]?.[r.refKey]?.t ?? ''))) continue;
    if (rows.some((r) => (ci(doc.memberVars?.[r.cellKey]?.[r.refKey], 'slavestatus') ?? 0) !== 0)) continue;
    const vars = ((doc.memberVars![UNDERGROUND] ??= {})[below.refKey] ??= {});
    vars[Object.keys(vars).find((k) => k.toLowerCase() === 'slavestatus') ?? 'slavestatus'] = 2;
    out.push({ finding: 640, what: `${slave} is bought` });
  }

  for (const [id, n] of Object.entries(doc.kills ?? {})) {
    if (n <= 1 || !t.killedOnce.has(id.toLowerCase())) continue;
    doc.kills![id] = 1;
    out.push({ finding: 642, what: `${id} died ${n} times` });
  }

  for (const [cell, refs] of Object.entries(doc.facts ?? {})) for (const [ref, f] of Object.entries(refs)) {
    if (f.t !== 'dead' || doc.respawnDue?.[ref]) continue;
    const id = t.phaseRefId(cell, ref)?.toLowerCase();
    if (id === undefined || !t.respawnQuestActors.has(id)) continue;
    (doc.respawnDue ??= {})[ref] = { cell, atH: nowH + RESPAWN_DEAD_HOURS };
    out.push({ finding: 497, what: `${id} stands up again` });
  }

  // His script places Ranes once, when he is hit or dies, and keeps `doOnce`. No Ranes killed and none owed: it is lost.
  const wanted = (q: string): boolean => stage(q) > 0 && stage(q) < 100;
  if ((wanted('mt_writnavil') || wanted('tg_killienith')) && killed('ranes ienith') === 0 && !ci(doc.owedSpawns, 'ranes ienith')) {
    const hit = Object.entries(doc.memberVars?.[NAVIL.cellKey] ?? {}).some(([ref, v]) => ref.startsWith(`c:${NAVIL.index}:`) && ci(v, 'doonce') === 1);
    if (hit || killed('navil ienith') > 0) {
      (doc.owedSpawns ??= {})['ranes ienith'] = { cellKey: NAVIL.cellKey, x: NAVIL.x, y: NAVIL.y, z: NAVIL.z };
      out.push({ finding: 481, what: 'ranes ienith is owed' });
    }
  }

  if (doc.topics?.length) {
    const known = new Set(doc.topics.map((x) => x.toLowerCase())), before = new Set(known);
    const stages = new Set([...(doc.journalLog ?? []).map((e) => `${e.q.toLowerCase()}:${e.i}`), ...Object.entries(doc.journal ?? {}).map(([q, i]) => `${q.toLowerCase()}:${i}`)]);
    for (const k of stages) {
      const at = k.lastIndexOf(':'), q = k.slice(0, at), i = Number(k.slice(at + 1));
      const asked = t.stageAsked(q, i);
      if (!asked || asked.some((x) => before.has(x))) continue; // whoever heard the line knows the topic it stands under
      const add = (t.stageTopics(q, i) ?? []).filter((x) => !known.has(x));
      if (add.length === 0) continue;
      for (const x of add) known.add(x);
      doc.topics.push(...add);
      out.push({ finding: 470, what: `${add.length} topics of ${k}` });
    }
  }
  return out;
}

/** The login step: judge a copy, write only when something is proved, and say so in one line without names. */
export function stuckRepairAtLogin(mode: StuckRepairMode, t: StuckRepairTables, charId: string, doc: PlayerDoc, nowH: number,
  write: (fn: (d: PlayerDoc) => void) => void, logFn: (event: string, fields: Record<string, unknown>) => void): StuckRepair[] {
  if (mode === 'off') return [];
  let repairs: StuckRepair[];
  try { repairs = repairStuck(t, structuredClone(doc), nowH); } catch (err) {
    logFn('players.stuck_repair_failed', { charId, error: (err as Error).message }); // a repair must never cost the login
    return [];
  }
  if (repairs.length === 0) return repairs;
  if (mode === 'apply') write((d) => { repairStuck(t, d, nowH); });
  logFn('players.stuck_repair', { charId, applied: mode === 'apply', repairs: repairs.slice(0, 32), n: repairs.length });
  return repairs;
}
