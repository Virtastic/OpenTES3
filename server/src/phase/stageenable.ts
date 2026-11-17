// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-676: AN ENABLE THE STAGE'S OWN RESULT SCRIPT MAKES IS THE SERVER'S TO WRITE.
//
// Caius's "Orders" runs `Journal "A2_2_6thHouse" 5 ; ... ; "dagoth gares"->enable`. The world's
// base holds Dagoth Gares disabled (vanilla Startup, run once for the world: OT3-541), so that
// enable must become the character's `enabled` fact. It used to depend on the client reporting
// it (ObjectEnabled, phase/capture.ts), and the client usually does not:
//   - World::enable records a script note only when the ref WAS disabled on that engine;
//   - an engine disables the Startup refs only in the session that plays chargen (Main starts
//     Startup at CharGenState 1). A returning character boots with CharGenState -1: Startup
//     never runs, a cell it has not loaded this session is at the content default, and the
//     dialogue's Enable changes nothing, so nothing is sent.
// The journal stage was stored, the enable was lost, and in the cave the cell state disabled
// him for that character as for everyone: the main quest stopped at A2_2 (s594).
//
// The scanner already lists what each stage's writer does (phase-ref-effects.json). An enable
// with an explicit target in the SAME BLOCK as the `Journal q i` (no `when` gate, not reached
// through a StartScript) happens whenever that stage is written this way
// (EffectTables.stageEnables). So:
//   reached()   when a human's journal write of (q, i) is accepted, each such enable is run
//               through the capture as that character's (worldstate.stageEnable): `enabled`
//               over a base that holds the ref disabled, a `disabled` fact cleared, nothing
//               when the ref stands anyway. The client's own report, when it does come, is the
//               same fact again.
//   joined()    the same for the stages the character's journal log already holds (characters
//               who took such orders before this fix), unless they hold any fact on the ref or
//               the tables list something that may have taken it away since (below).
// Only `enable`: a Disable always changes a ref that stands on the client, so it is reported.
//
// NOT COVERED, and why:
//   - a target with several placed refs (rat_telvanni_unique: 10) or none: which one is not
//     known; left to the client's report;
//   - enables inside a started script, or a global script's, or under a gate that reads more
//     than the journal (a day counter, a distance, a global): when they run is the script's
//     business. Their client report has the same blind spot until the client's cell state is
//     loaded (OT3-681 keeps that half open);
//
// OT3-681: AND A LOCAL SCRIPT'S ENABLE UNDER A JOURNAL-ONLY GATE. A script on an object
// ("if GetJournalIndex EB_Bone >= 60 : "dwarven ghost_jeanne_u"->Enable"), often run once
// (a doOnce local, StopScript after it). Its client is blind the same way: on a returning
// character's engine the ref stands at the content default until the cell loads, so the Enable
// changes nothing there and is never reported; a per-frame script heals on the next load, a
// one-shot one never does. Such an enable is the character's once its gate holds on their
// journal (EffectTables.gatedEnables: every condition a GetJournalIndex comparison, at least one a
// reached stage), because the script runs wherever its object's cell is loaded in their world:
//   gatedEnableRefs()     on each accepted journal write of a quest the gate names;
//   missedGatedEnables()  at join, as missedStageEnables (no fact of theirs on the ref, nothing
//                         listed that may have taken it away since).
// Same writer (worldstate.stageEnable): only over a base that holds the ref disabled, or their own
// `disabled` fact. Global scripts are left out (they run only once started).
//   - a stage two writers share where only one enables the ref (vanilla: HH_GuardMerchant 50,
//     also written by ringDrarelSummoning, which PlaceAtPCs its own Drarel): the ref is enabled
//     for both. The tables do not name a stage's writers.
import type { CellFacts } from './facts';
import type { EffectTables, JournalCond } from './effectcheck';

export interface StageRef { cellKey: string; refKey: string; target: string; stage: string }
type RefsById = (id: string) => readonly { cellKey: string; refKey: string; stages: readonly string[] }[];

/** The refs the writer of stage (quest, index) enables: for each listed record id, its ONE
 *  placed ref whose phase-refs row lists the stage. */
export function stageEnableRefs(tables: EffectTables | undefined, refsById: RefsById, questId: string, index: number): StageRef[] {
  const stage = `${questId.toLowerCase()}:${index}`;
  const out: StageRef[] = [];
  for (const target of tables?.stageEnables.get(stage) ?? []) {
    const refs = refsById(target).filter((r) => r.stages.includes(stage));
    if (refs.length === 1) out.push({ cellKey: refs[0]!.cellKey, refKey: refs[0]!.refKey, target, stage });
  }
  return out;
}

/** GetJournalIndex semantics: a quest the journal does not hold reads 0. */
export function journalHolds(when: readonly JournalCond[], journal: Record<string, number>): boolean {
  for (const c of when) {
    const v = journal[c.quest] ?? 0;
    const ok = c.cmp === 'ge' ? v >= c.value : c.cmp === 'gt' ? v > c.value : c.cmp === 'eq' ? v === c.value
      : c.cmp === 'lt' ? v < c.value : c.cmp === 'le' ? v <= c.value : v !== c.value;
    if (!ok) return false;
  }
  return true;
}

/** OT3-681: the refs a LOCAL script's journal-gated enable stands up for this journal, among the
 *  listings whose gate names `questId` (just written). One placed ref per target whose phase-refs
 *  row lists the listing's stage, as stageEnableRefs. `journal`: lowercased quest -> index. */
export function gatedEnableRefs(tables: EffectTables | undefined, refsById: RefsById, isLocal: (script: string) => boolean,
  questId: string, journal: Record<string, number>): StageRef[] {
  const out: StageRef[] = [];
  const seen = new Set<string>();
  for (const g of tables?.gatedEnables.get(questId.toLowerCase()) ?? []) {
    if (!isLocal(g.script) || !journalHolds(g.when, journal)) continue;
    const refs = refsById(g.target).filter((r) => r.stages.includes(g.stage));
    if (refs.length !== 1 || seen.has(refs[0]!.refKey)) continue;
    seen.add(refs[0]!.refKey);
    out.push({ cellKey: refs[0]!.cellKey, refKey: refs[0]!.refKey, target: g.target, stage: g.stage });
  }
  return out;
}

/** OT3-681 join: the gated enables whose gate this character's journal holds now and their facts
 *  do not show (nothing listed may have taken the ref away since the listing's stage). */
export function missedGatedEnables(tables: EffectTables | undefined, refsById: RefsById, isLocal: (script: string) => boolean,
  doc: { journal?: Record<string, number>; facts?: Record<string, CellFacts> } | undefined): StageRef[] {
  if (!tables || tables.gatedEnables.size === 0 || !doc?.journal) return [];
  const journal = lowerJournal(doc.journal);
  const out: StageRef[] = [];
  const seen = new Set<string>();
  for (const quest of Object.keys(journal)) {
    for (const r of gatedEnableRefs(tables, refsById, isLocal, quest, journal)) {
      if (seen.has(r.refKey)) continue;
      seen.add(r.refKey);
      if (doc.facts?.[r.cellKey]?.[r.refKey] !== undefined) continue;
      const at = r.stage.lastIndexOf(':');
      if (takenAwaySince(tables, r.target, r.stage.slice(0, at), Number(r.stage.slice(at + 1)), journal)) continue;
      out.push(r);
    }
  }
  return out;
}

export function lowerJournal(j: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [q, i] of Object.entries(j ?? {})) if (typeof i === 'number') out[q.toLowerCase()] = i;
  return out;
}

const TAKES_AWAY = ['disable', 'delete', 'kill'];

/** May something the tables list have disabled, deleted or killed `target` after stage
 *  (quest, index), for a character with this journal? A listing with no stage (gated by
 *  globals) cannot be judged: yes. A staged one: yes when the journal is at or past it and it
 *  is not a stage of the same quest at or before `index`. */
export function takenAwaySince(tables: EffectTables, target: string, quest: string, index: number, journal: Record<string, number>): boolean {
  for (const op of TAKES_AWAY) {
    for (const l of tables.byOpTarget.get(`${op}|${target}`) ?? []) {
      if (l.quest === undefined || l.index === undefined) return true;
      if (l.quest === quest && l.index <= index) continue;
      if ((journal[l.quest] ?? -1) >= l.index) return true;
    }
  }
  return false;
}

/** Join: the stage enables this character's journal log already holds and their facts do not
 *  show. Pure; the caller runs each through the same writer as a live stage. */
export function missedStageEnables(tables: EffectTables | undefined, refsById: RefsById,
  doc: { journal?: Record<string, number>; journalLog?: readonly { q: string; i: number }[]; facts?: Record<string, CellFacts> } | undefined): StageRef[] {
  if (!tables || tables.stageEnables.size === 0 || !doc?.journal) return [];
  const journal: Record<string, number> = {};
  for (const [q, i] of Object.entries(doc.journal)) if (typeof i === 'number') journal[q.toLowerCase()] = i;
  const reached = new Set<string>(Object.entries(journal).map(([q, i]) => `${q}:${i}`));
  for (const e of doc.journalLog ?? []) reached.add(`${String(e.q).toLowerCase()}:${e.i}`);
  const out: StageRef[] = [];
  for (const stage of tables.stageEnables.keys()) {
    if (!reached.has(stage)) continue;
    const at = stage.lastIndexOf(':');
    const quest = stage.slice(0, at), index = Number(stage.slice(at + 1));
    for (const r of stageEnableRefs(tables, refsById, quest, index)) {
      if (doc.facts?.[r.cellKey]?.[r.refKey] !== undefined) continue; // their world already has a say on it
      if (takenAwaySince(tables, r.target, quest, index, journal)) continue;
      out.push(r);
    }
  }
  return out;
}
