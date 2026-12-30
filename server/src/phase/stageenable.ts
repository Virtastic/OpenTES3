// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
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
// OT3-2004 (finding 764): "journal-only" is the scanner's word now (`also` on the row): an Enable that
// also waits for an hour, a timer, a distance, a choice or an activation is not here, and a journal
// test left by an else or an earlier return is part of the gate.
// Same writer (worldstate.stageEnable): only over a base that holds the ref disabled, or their own
// `disabled` fact.
// OT3-717: AND A RUNNING GLOBAL SCRIPT'S. A global script runs only once started, but once it runs
// for the character (their doc's `scripts`: Jeanne's "change her luck" starts bonescript, the
// colony's hire-guards INFOs start colonyguards) its journal-gated enable is theirs the same way,
// wherever they are. The caller's `runs(script)` says which scripts run in the character's world:
// the local ones, plus their running global ones. Three moments: the journal write that opens the
// gate, the start of the script while the gate already holds (startedGatedEnables), and the join.
// Retail: 13 such listings, in 5 client-run global scripts.
// OT3-717: A STAGE TWO WRITERS SHARE. Vanilla's HH_GuardMerchant 50 is written by Ralen Tilvur's
// greeting, whose result enables Drarel Andus, and by ringDrarelSummoning, which PlaceAtPCs a
// Drarel of its own. The tables now name each stage's writers (scanner `writers`), so an enable
// is derived only for a write that came from a writer making it. The server cannot name the
// writer itself, only its kind: a write while the character talks (dialogue lock held, or let
// go a moment ago) is a dialogue result's, any other a script's. So for a live write of kind K,
// the enable is derived when every listed writer of kind K makes it. At join the kind is not
// known, so every listed writer must make it. A stage with no listed writer of that kind, or a
// table with no `writers`, derives it as before. Retail: one such stage enable
// (HH_GuardMerchant 50 / drarel andus).
import type { CellFacts } from './facts';
import { layer } from './layers';
import type { EffectTables, JournalCond, StageAct } from './effectcheck';

export interface StageRef { cellKey: string; refKey: string; target: string; stage: string; selfBase?: true;
  /** Finding 1414: the refs the same lines hide in its place. */
  hides?: { cellKey: string; refKey: string }[];
  staleOff?: true } // finding 2205 (GatedEnable)
const hiddenBeside = (g: { hides?: string[] }, refsById: RefsById): Pick<StageRef, 'hides'> => {
  const hides = (g.hides ?? []).map((t) => refsById(t)).filter((r) => r.length === 1).map(([r]) => ({ cellKey: r!.cellKey, refKey: r!.refKey }));
  return hides.length > 0 ? { hides } : {};
};
type RefsById = (id: string) => readonly { cellKey: string; refKey: string; stages: readonly string[]; home?: string }[];

/** OT3-717: how the server knows a journal write came: from a dialogue result or a script. */
export type WriterKind = 'dialogue' | 'script';
export const writerKindOf = (source: string): WriterKind => (source.startsWith('info:') ? 'dialogue' : 'script');

/** OT3-717: did the writer of this stage write make the enable of `target`? Every listed writer
 *  of kind `kind` (undefined: the kind is not known, every listed writer) must make it. True when
 *  none is listed (the old rule). */
export function writtenWithEnable(tables: EffectTables, stage: string, target: string, kind?: WriterKind): boolean {
  const writers = (tables.stageWriters?.get(stage) ?? []).filter((w) => kind === undefined || writerKindOf(w) === kind);
  if (writers.length === 0) return true;
  const makers = tables.stageEnableSources?.get(stage)?.get(target);
  return writers.every((w) => makers?.has(w) === true);
}

/** The refs the writer of stage (quest, index) enables: for each listed record id, its ONE
 *  placed ref whose phase-refs row lists the stage. `kind` (OT3-717): how this write came, when
 *  known; an enable only some writers of that kind make is left to the client's report. */
export function stageEnableRefs(tables: EffectTables | undefined, refsById: RefsById, questId: string, index: number,
  kind?: WriterKind): StageRef[] {
  const stage = `${questId.toLowerCase()}:${index}`;
  const out: StageRef[] = [];
  for (const target of tables?.stageEnables.get(stage) ?? []) {
    if (!writtenWithEnable(tables!, stage, target, kind)) continue;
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
 *  row lists the listing's stage, as stageEnableRefs. `journal`: lowercased quest -> index.
 *  `isLocal` (OT3-717: `runs`): the scripts that run in the character's world. */
export function gatedEnableRefs(tables: EffectTables | undefined, refsById: RefsById, isLocal: (script: string) => boolean,
  questId: string, journal: Record<string, number>): StageRef[] {
  const out: StageRef[] = [];
  const seen = new Set<string>();
  for (const g of tables?.gatedEnables.get(questId.toLowerCase()) ?? []) {
    if (!isLocal(g.script) || !journalHolds(g.when, journal)) continue;
    // Finding 1648: a script that shows the object it is on runs on every placed copy of it (the five liches of the Shrine of the
    // Dead, the plague rats), so each is the character's; what another script or a line shows is known only when there is one.
    const all = refsById(g.target).filter((r) => g.selfBase === true || r.stages.includes(g.stage)); // OT3-794
    const own = g.own === true || (g.selfBase === true && g.shownByLine !== true);
    const refs = own ? all.filter((r) => r.home === undefined) : all;
    if (refs.length !== 1 && !own) continue;
    for (const r of refs) {
      if (seen.has(r.refKey)) continue;
      seen.add(r.refKey);
      out.push({ cellKey: r.cellKey, refKey: r.refKey, target: g.target, stage: g.stage, ...(g.selfBase ? { selfBase: true as const } : {}), ...(g.staleOff ? { staleOff: true as const } : {}), ...hiddenBeside(g, refsById) });
    }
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
      const fact = doc.facts?.[r.cellKey]?.[r.refKey];
      if (fact !== undefined && !(r.staleOff && fact.t === 'disabled')) {
        // Finding 1414: shown before the server hid what it replaces: that is still owed.
        if (fact.t === 'enabled' && r.hides?.some((h) => doc.facts?.[h.cellKey]?.[h.refKey] === undefined)) out.push(r);
        continue;
      }
      const at = r.stage.lastIndexOf(':');
      // OT3-794: a base self-disable's Enable: the only Disable listed for it is the script's own,
      // under the gate this one is the complement of; a death or a later disable is a fact (above).
      if (r.selfBase !== true && takenAwaySince(tables, r.target, r.stage.slice(0, at), Number(r.stage.slice(at + 1)), journal)) continue;
      out.push(r);
    }
  }
  return out;
}

/** OT3-717: the character just started global scripts `started` (lowercased): the gated enables
 *  in them whose gate their journal already holds. */
export function startedGatedEnables(tables: EffectTables | undefined, refsById: RefsById, started: readonly string[],
  journal: Record<string, number>): StageRef[] {
  if (!tables || tables.gatedEnables.size === 0 || started.length === 0) return [];
  const want = new Set(started.map((x) => x.toLowerCase()));
  const out: StageRef[] = [];
  const seen = new Set<string>();
  for (const list of tables.gatedEnables.values()) {
    for (const g of list) {
      if (!want.has(g.script) || !journalHolds(g.when, journal)) continue;
      const refs = refsById(g.target).filter((r) => g.selfBase === true || r.stages.includes(g.stage)); // OT3-794
      if (refs.length !== 1 || seen.has(refs[0]!.refKey)) continue;
      seen.add(refs[0]!.refKey);
      out.push({ cellKey: refs[0]!.cellKey, refKey: refs[0]!.refKey, target: g.target, stage: g.stage, ...hiddenBeside(g, refsById) });
    }
  }
  return out;
}

export function lowerJournal(j: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [q, i] of Object.entries(j ?? {})) if (typeof i === 'number') out[q.toLowerCase()] = i;
  return out;
}

const TAKES_AWAY = ['disable', 'delete', 'kill'], CHANGES = [...TAKES_AWAY, 'enable', 'move', 'resurrect'];

/** May something the tables list have disabled, deleted or killed `target` after stage
 *  (quest, index), for a character with this journal? A listing with no stage (gated by
 *  globals) cannot be judged: yes. A staged one: yes when the journal is at or past it and it
 *  is not a stage of the same quest at or before `index`. */
export function takenAwaySince(tables: EffectTables, target: string, quest: string, index: number, journal: Record<string, number>, ops = TAKES_AWAY): boolean {
  for (const op of ops) {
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
    for (const r of stageEnableRefs(tables, refsById, quest, index)) { // the writer's kind is not known here
      if (doc.facts?.[r.cellKey]?.[r.refKey] !== undefined) continue; // their world already has a say on it
      if (takenAwaySince(tables, r.target, quest, index, journal)) continue;
      out.push(r);
    }
  }
  return out;
}

// Finding 1556: AND WHERE THE LINE PUTS SOMEBODY, OR THAT IT TAKES THEM AWAY. Caius's "Orders" runs `Journal "A2_4_MiloGone" 1 ; ... ;
// "Mehra Milo"->PositionCell ... "Ministry of Truth, Holding Cells"`. The page keeps a stage it could not send for the next page
// (outbox.lua), and nothing else the line did to somebody: with the stage alone she stood in the Library and the prison was
// empty. The tables name both, so the server does it:
//   stageActRefs()     for a stage an earlier page left behind (`stored`): that page's own report cannot come any more;
//   missedStageActs()  at the join, for whoever has the stage and no fact at all on the ref: the page went between the two reports.
// Only what every listed writer of the stage does in the same words, to somebody with one place in the world, with no condition
// and not through a started script (those are kept: finding 1156).
// The join judges characters of any age, so it leaves out more: a move only while its stage is the quest's last (a script puts
// Korst Wind-Eye back in the village later), and nobody who sells or trains: they stood there all along, and may be in the middle of something with
// the player (Odral Helvi and Ranis Athrys give errands too).
// Finding 1558: what a line puts into a chest or somebody's pack (the errand's own object: Anareren's tanto) only with the closed page's
// step: at a login nobody can tell a thing that never came from one that was taken since.
export const SERVES: ReadonlySet<string> = new Set(['adusamsi assurnarairan', 'odral helvi', 'ranis athrys', 'sovor trandel', 'tarvyn faren']);
export interface StageActRef { cellKey: string; refKey: string; target: string; stage: string; op: StageAct['op'];
  /** `rotZ` in radians. */
  to?: { x: number; y: number; z: number; rotZ: number; destCellKey: string } | { item: string; count: number } }
export function stageActRefs(tables: EffectTables | undefined, refsById: RefsById, questId: string, index: number): StageActRef[] {
  const stage = `${questId.toLowerCase()}:${index}`, acts = tables?.stageActs.get(stage) ?? [], writers = tables?.stageWriters.get(stage) ?? [];
  const out: StageActRef[] = [];
  if (writers.length === 0) return out;
  for (const a of acts) {
    if (!writers.every((w) => a.sources.has(w)) || tables!.stageEnables.get(stage)?.includes(a.target) === true
      || acts.some((b) => b !== a && b.target === a.target && b.op !== 'additem' && a.op !== 'additem')) continue;
    const rows = refsById(a.target), homes = rows.filter((r) => r.home === undefined && r.stages.includes(stage));
    if (homes.length !== 1) continue;
    const at = { cellKey: homes[0]!.cellKey, refKey: homes[0]!.refKey, target: a.target, stage, op: a.op };
    if (a.op === 'disable') { out.push(at); continue; }
    if (a.op === 'additem') { out.push({ ...at, to: { item: a.to![0]!, count: Number(a.to![1]) } }); continue; } // finding 1558
    const [x, y, z, angle] = a.to!.slice(0, 4).map(Number) as [number, number, number, number], name = a.to![4];
    const grid = `${Math.floor(x / 8192)},${Math.floor(y / 8192)}`;
    const dest = rows.find((r) => r.cellKey.toLowerCase() === name) ?? rows.find((r) => r.cellKey === grid);
    // The angle of anybody but the player is in minutes of arc (transformationextensions.cpp OpPositionCell).
    if (dest) out.push({ ...at, to: { x, y, z, rotZ: (angle / 60) * (Math.PI / 180), destCellKey: dest.cellKey } });
  }
  return out;
}

export function missedStageActs(tables: EffectTables | undefined, refsById: RefsById,
  doc: { journal?: Record<string, number>; journalLog?: readonly { q: string; i: number }[]; facts?: Record<string, CellFacts> } | undefined): StageActRef[] {
  if (!tables || tables.stageActs.size === 0 || !doc?.journal) return [];
  const journal = lowerJournal(doc.journal);
  const reached = new Set([...Object.entries(journal).map(([q, i]) => `${q}:${i}`), ...(doc.journalLog ?? []).map((e) => `${String(e.q).toLowerCase()}:${e.i}`)]);
  return [...reached].filter((s) => tables.stageActs.has(s)).flatMap((stage) => {
    const at = stage.lastIndexOf(':'), quest = stage.slice(0, at), index = Number(stage.slice(at + 1));
    return stageActRefs(tables, refsById, quest, index).filter((r) => (r.op === 'move' ? journal[quest] === index : r.op === 'disable' && !SERVES.has(r.target))
      && doc.facts?.[r.cellKey]?.[r.refKey] === undefined
      && !takenAwaySince(tables, r.target, quest, index, journal, CHANGES));
  });
}

// Finding 2469: AND A FIGHT THAT IS OVER BY THE STAGE, WITH SOMEBODY IT MISSED STILL STANDING. A death is a friend's only in their
// sight; a stage reaches further (whoever is near as it is written, or whose page closed beside the leader). The seven
// werewolves of the attack on the Skaal village are shown from BM_SkaalAttack 10 on and nothing takes them away: in the original nobody has 20
// while one of them lives. So whoever holds 20 holds the seven dead. Only these seven: the pair in the Greathall is another fight.
export const OVER_AT: readonly { quest: string; from: number; dead: readonly string[] }[] = [
  { quest: 'bm_skaalattack', from: 20, dead: [...'abcdefg'].map((n) => `bm_werewolf_skaal1${n}3`) },
];
/** Those of them who are not dead for this character. A fight of theirs with one that is still going on ends by itself: not taken from them. */
export function standingPastEnd(refsById: RefsById, doc: { journal?: Record<string, number>; facts?: Record<string, CellFacts> } | undefined, questId?: string): StageRef[] {
  const out: StageRef[] = [];
  if (!doc?.journal || (questId !== undefined && !OVER_AT.some((o) => o.quest === questId.toLowerCase()))) return out;
  const journal = lowerJournal(doc.journal);
  for (const o of OVER_AT) {
    if ((questId !== undefined && o.quest !== questId.toLowerCase()) || (journal[o.quest] ?? 0) < o.from) continue;
    for (const target of o.dead) for (const r of refsById(target)) {
      const f = doc.facts?.[r.cellKey]?.[r.refKey];
      if (r.home === undefined && f?.t !== 'dead' && !layer(f, 'forked')) out.push({ cellKey: r.cellKey, refKey: r.refKey, target, stage: `${o.quest}:${o.from}` });
    }
  }
  return out;
}
