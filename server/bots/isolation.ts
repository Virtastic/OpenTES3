// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278 (plan P16 + C4): THE ISOLATION SOAK. Bots at DIFFERENT stages of the same quests share
// cells and act; the run fails on any state crossing between characters.
//
// The design under test is ESO-style: one shared world, but every character has its own quest
// progress and its own version of the quest-relevant refs (phase/facts.ts: disabled, dead, lock,
// invDelta ... per character), while everyone still sees everyone. A load soak that only moves,
// chats and loots proves none of that. Here:
//
//   COHORTS. A small table of quests (synthetic built-in, or picked from the scanner's phase
//   tables, server/phase-tables/) names, per cell, phase-relevant refs and the stage whose quest
//   script changes each one (disable / kill / lock / unlock / additem). The n-th bot to start in a
//   cell is on quest floor(n / C) % Q of the quests with refs there, at cohort n % C (in a cell with
//   none: of all quests, by bot number), where cohort 0 has NOT started the quest and cohort k has
//   reached its k-th stage. So every cell holds characters who must see the ref, characters who
//   must not, and characters with their own lock level / item count on it.
//
//   ACTIONS (what a real client sends; PROTOCOL.md): JournalEntry for each stage it has reached
//   (plus one stale lower one), a story GlobalVarUpdate `<quest>_iso` = 10000+i (same NAME for
//   every bot on the quest, a value that names the writer), and the quest effects of its reached
//   stages on the refs of the cell it stands in: ObjectEnabled{enabled:false, script:'@dialogue:..'}
//   (disable), ScriptEffect kill / lock{level: 1+i%100} / unlock / additem{count: 1+i%50, once}.
//   Every effect is one the tables stage at or below the bot's journal, so the S7 check
//   (effectcheck.ts) judges it `staged` in observe AND enforce mode.
//
//   CHECKS, from each bot's own view and the server's admin surface:
//     live      every event the server sends the bot (its own ws listener): a JournalEntry or
//               story GlobalVarUpdate of an iso quest that is not its own, or an object event on
//               an iso ref that its own progress does not explain;
//     (start    before all that: one visitor per iso cell reads the base. With a sim peer it stays until the
//               peer has the cell and nothing there changes any more, see `settleMs`)
//     snapshot  ResyncRequest -> WorldCellState after each of its turns: every iso ref of the
//               cell must read as the base (what a fresh observer saw before anyone acted) unless
//               its own plan changes it, and then exactly as its plan says;
//     admin     GET /admin/api/facts?who=<bot> (the staff World facts listing, s220's route)
//               after the bots log out: every fact on an iso ref must be one its plan wrote, and
//               every one its plan wrote must be there (persistence, read off disk);
//     readback  every bot logs in again: JournalSync / GlobalVarSync / WorldCellState of each
//               cell it acted in must hold its own state and nothing of anyone else's;
//     metrics   (with a metrics token) omwmp_quest_effect_checks_total{result=unexpected_*}
//               must not move (a bot's staged effect judged unexpected means its journal was not
//               what it wrote); omwmp_phase_captures_total{result=captured} MUST move (or the
//               server never treated the iso refs as phase-relevant: wrong tables, and every
//               "crossover" below is the shared world working as designed); story drops and
//               capture conflicts are reported.
//   A crossover names the seer, the candidate causers (bots whose plan produces exactly what
//   was seen, same cell first), the key and the time. Party members share their anchor's world
//   by design (partyphase.ts): the soak never parties its bots, so that exception never arises.
//
// LIMITS (also in bots/README.md): kills here are QUEST-SCRIPT kills (ScriptEffect kill), not
// combat. A per-character death from a fight (OT3-270) or a private-fight fork (OT3-269) needs the
// sim peer to resolve the blow; a protocol bot's CombatHit on an actor is refused while a peer
// holds the cell (#362) and there is no peer at all in the standalone testhost. Peer-side checks
// (peer journal credit, omwmp_peer_story_dropped_total) only mean something with a peer attached.
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { unpackEnvelope, unpackEvent, MSG_EVENT } from '../src/proto/envelope';
import { lserDecode, lToJs } from '../src/proto/lser';
import { scanIndexMap } from '../src/core/content-table';
import type { ManifestEntry } from '../src/proto/session';
import { MANIFEST, TestClient } from '../test/helpers';

// ---------------------------------------------------------------- the table

export type IsoOp = 'disable' | 'enable' | 'kill' | 'lock' | 'unlock' | 'additem';
export const ISO_OPS: readonly IsoOp[] = ['disable', 'enable', 'kill', 'lock', 'unlock', 'additem'];
// TWO KEY SPACES (OT3-265/278). `scanKey` is the scanner's "c:<refnum>:<file>" (file 0 = the first
// file of phase-load-order.json, Morrowind.esm): what the table on disk says and the server re-keys
// by name into the world's content list (ContentTable.adoptContentList). `refKey` is that same ref
// in WIRE space, the contentFile index in the content list the world and the bots actually use
// (`IsoTable.content`): what the bots send and what every check compares. Never mixed: a table is
// built for one content list, and IsoSession refuses bots whose manifest is a different one.
export interface IsoRef { cellKey: string; scanKey: string; refKey: string; id: string; op: IsoOp; quest: string; stage: number;
  /** The stage's script hides AND shows it (the workers at Boethiah's shrine come and go): the one that changes something is played, read off the start (baseline). */
  both?: true }
export interface IsoQuest { id: string; stages: number[] }
export interface IsoTable {
  source: 'synthetic' | 'phase-tables';
  quests: IsoQuest[];
  refs: IsoRef[];
  /** The world's content list (names, contentFile order) the wire keys were derived for. */
  content: string[];
  /** phase-load-order.json: the scanner's file names (undefined = the dir had none). */
  scanOrder?: string[];
}

const SYNTH_SCAN_ORDER = ['Morrowind.esm'];
function needContent(content: readonly string[] | undefined, what: string): string[] {
  if (!content?.length) {
    throw new Error(`${what}: the world's content list is unknown, so scanner keys cannot be turned into wire keys. `
      + 'Pass the content list the bots present (soak.ts --content, the server log\'s content.authoritative line)');
  }
  return [...content];
}

const ISO_ITEM = 'gold_001';
const refnum = (refKey: string) => {
  const m = /^c:(\d+):(\d+)$/.exec(refKey);
  if (!m) throw new Error(`iso ref ${refKey} is not a content ref`);
  return { __refnum: { index: Number(m[1]), contentFile: Number(m[2]) } };
};

/** Two quests x three stages; per cell and quest one ref per op, each changed by one stage, and one the stage hides and shows. */
export function syntheticIsoTable(cellKeys: readonly string[], content: readonly string[] | undefined, quests = 2): IsoTable {
  const names = needContent(content, 'synthetic iso table');
  const file = scanIndexMap(SYNTH_SCAN_ORDER, names).get(0);
  if (file === undefined) throw new Error(`synthetic iso table: the content list [${names.join(', ')}] has no Morrowind.esm, which its refs belong to`);
  const qs: IsoQuest[] = Array.from({ length: quests }, (_, q) => ({ id: `isoq_${String.fromCharCode(97 + q)}`, stages: [10, 20, 30] }));
  const opStage: [IsoOp, number, true?][] = [['disable', 10], ['additem', 10], ['lock', 20], ['kill', 30], ['unlock', 30], ['disable', 20, true]];
  const refs: IsoRef[] = [];
  cellKeys.forEach((cellKey, c) => qs.forEach((q, qi) => opStage.forEach(([op, stage, both], k) => {
    // Disjoint from soak.ts's synthetic refs (300, 1000+) and the chest/drop ops.
    const index = 60000 + c * 100 + qi * 10 + k;
    // unlock and lock on different refs: one ref holds one fact.
    refs.push({ cellKey, scanKey: `c:${index}:0`, refKey: `c:${index}:${file}`, id: `${q.id}_${both ? 'both' : op}_${c}`, op, quest: q.id, stage, ...(both ? { both } : {}) });
  })));
  return { source: 'synthetic', quests: qs, refs, content: names, scanOrder: SYNTH_SCAN_ORDER };
}

/** The scanner-shaped files a server loads from OMW_PHASE_TABLES (content-table.ts), in SCANNER
 *  key space, with the phase-load-order.json that lets the server re-key them by file name. */
export function writeIsoTableDir(dir: string, t: IsoTable): string {
  mkdirSync(dir, { recursive: true });
  const refs: Record<string, Record<string, { id: string; ops: string[]; stages: string[] }>> = {};
  const stages: Record<string, { op: string; target: string }[]> = {};
  const opsOf = (r: IsoRef): string[] => r.both ? ['disable', 'enable'] : [r.op];
  for (const r of t.refs) {
    (refs[r.cellKey] ??= {})[r.scanKey] = { id: r.id, ops: opsOf(r), stages: [`${r.quest}:${r.stage}`] };
    (stages[`${r.quest}:${r.stage}`] ??= []).push(...opsOf(r).map((op) => ({ op, target: r.id })));
  }
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify(refs));
  writeFileSync(join(dir, 'phase-ref-effects.json'), JSON.stringify({ stages, unattributed: [] }));
  if (t.scanOrder) writeFileSync(join(dir, 'phase-load-order.json'), JSON.stringify(t.scanOrder));
  writeFileSync(join(dir, 'phase-quests.json'), JSON.stringify(Object.fromEntries(t.quests.map((q) => [q.id, { stages: q.stages }]))));
  return dir;
}

/** Quests picked from the scanner's real tables: refs of `cellKeys` that ONE stage of ONE quest
 *  changes with one supported op, re-keyed into the world's content list (`content`, the names
 *  the bots present) the way the server does (ContentTable.adoptContentList). `want` = quest ids
 *  to use (default: the `maxQuests` with the most such refs in these cells). Null = no tables. */
export function isoTableFromPhaseDir(dir: string, cellKeys: readonly string[], content: readonly string[] | undefined,
  want: readonly string[] = [], maxQuests = 3): IsoTable | null {
  if (!existsSync(join(dir, 'phase-refs.json')) || !existsSync(join(dir, 'phase-ref-effects.json'))) return null;
  const names = needContent(content, `--iso-tables ${dir}`);
  const pr = JSON.parse(readFileSync(join(dir, 'phase-refs.json'), 'utf8')) as Record<string, Record<string, { id?: string; stages?: string[] }>>;
  const eff = JSON.parse(readFileSync(join(dir, 'phase-ref-effects.json'), 'utf8')) as { stages?: Record<string, { op?: string; target?: string }[]> };
  const order = existsSync(join(dir, 'phase-load-order.json'))
    ? JSON.parse(readFileSync(join(dir, 'phase-load-order.json'), 'utf8')) as string[] : undefined;
  const map = scanIndexMap(order, names);
  const opsAt = new Map<string, Set<string>>(); // "quest:i|target" -> ops
  for (const [stage, list] of Object.entries(eff.stages ?? {})) {
    for (const e of list ?? []) {
      if (typeof e.op !== 'string' || typeof e.target !== 'string') continue;
      const k = `${stage.toLowerCase()}|${e.target.toLowerCase()}`;
      let s = opsAt.get(k);
      if (!s) opsAt.set(k, (s = new Set()));
      s.add(e.op.toLowerCase() === 'delete' ? 'disable' : e.op.toLowerCase());
    }
  }
  // The tables spell an interior in small letters; the bots go to the cell by its real name, as a player does.
  const wanted = new Map(cellKeys.map((k) => [k.toLowerCase(), k]));
  const byQuest = new Map<string, IsoRef[]>();
  for (const [tableKey, refs] of Object.entries(pr)) {
    const cellKey = wanted.get(tableKey.toLowerCase());
    if (cellKey === undefined) continue;
    for (const [scanKey, row] of Object.entries(refs ?? {})) {
      const id = row.id?.toLowerCase();
      const m = /^c:(\d+):(\d+)$/.exec(scanKey);
      if (!id || !m || (row.stages ?? []).length !== 1) continue; // one ref, one stage: attributable
      const file = map.get(Number(m[2]));
      if (file === undefined) continue;
      const stage = row.stages![0]!.toLowerCase();
      const at = stage.lastIndexOf(':');
      const quest = stage.slice(0, at);
      const all = opsAt.get(`${stage}|${id}`) ?? new Set<string>();
      // What a stage only shows is left out (the werewolves of the Greathall would fight the bots).
      const ops = [...all].filter((o): o is IsoOp => o !== 'enable' && (ISO_OPS as readonly string[]).includes(o));
      if (ops.length !== 1) continue; // ambiguous which fact the stage leaves
      let a = byQuest.get(quest);
      if (!a) byQuest.set(quest, (a = []));
      a.push({ cellKey, scanKey, refKey: `c:${m[1]}:${file}`, id, op: ops[0]!, quest, stage: Number(stage.slice(at + 1)),
        ...(ops[0] === 'disable' && all.has('enable') ? { both: true as const } : {}) });
    }
  }
  const picked = want.length ? want.map((q) => q.toLowerCase()).filter((q) => byQuest.has(q))
    : [...byQuest.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).slice(0, maxQuests).map(([q]) => q);
  const meta = { content: names, ...(order ? { scanOrder: order } : {}) };
  if (!picked.length) return { source: 'phase-tables', quests: [], refs: [], ...meta };
  // Cohorts: the stages that change something in these cells (at most 4), so every cohort differs.
  const quests = picked.map((q) => ({ id: q, stages: [...new Set(byQuest.get(q)!.map((r) => r.stage))].sort((a, b) => a - b).slice(0, 4) }));
  const keep = (r: IsoRef) => quests.find((q) => q.id === r.quest)!.stages.includes(r.stage);
  return { source: 'phase-tables', quests, refs: picked.flatMap((q) => byQuest.get(q)!).filter(keep), ...meta };
}

/** More quests for the bots whose cell has no quest refs: journal and story global only, at the first four stages of
 *  phase-quests.json. Most guild and house quests change nothing outdoors, so the tables alone never pick them. */
export function withJournalQuests(t: IsoTable, dir: string, ids: readonly string[]): IsoTable {
  if (!ids.length) return t;
  const all = new Map(Object.entries(JSON.parse(readFileSync(join(dir, 'phase-quests.json'), 'utf8')) as Record<string, { stages?: number[] }>).map(([q, v]) => [q.toLowerCase(), v.stages ?? []]));
  const more = ids.map((q) => q.toLowerCase()).filter((q) => !t.quests.some((have) => have.id === q)).map((id) => {
    const stages = [...new Set((all.get(id) ?? []).filter((s) => s > 0))].sort((a, b) => a - b).slice(0, 4);
    if (!stages.length) throw new Error(`--iso-journal: ${dir}/phase-quests.json has no quest ${id} with stages`);
    return { id, stages };
  });
  return { ...t, quests: [...t.quests, ...more] };
}

// ---------------------------------------------------------------- one bot's plan

export interface IsoPlan {
  index: number;
  quest: string;
  cohort: number; // 0 = not started
  stage: number; // 0 = not started
  journal: number[]; // stages it writes, ascending
  globalName: string;
  globalValue: number;
  lockLevel: number;
  itemCount: number;
}

const questsIn = (t: IsoTable, cellKey: string): IsoQuest[] => t.quests.filter((q) => t.refs.some((r) => r.quest === q.id && r.cellKey.toLowerCase() === cellKey.toLowerCase()));
/** The quests without a thing in any of the cells (withJournalQuests): journal and story global only. */
const paperQuests = (t: IsoTable): IsoQuest[] => t.quests.filter((q) => !t.refs.some((r) => r.quest === q.id));

/** Whether the next bot of a cell takes a quest without things: always where the cell has none itself, else every other one, once each
 *  stage of the cell's own quests has four bots. By the bot number alone six of 19 had no bot past the start among 100 (2026-12-24),
 *  and with everybody in Seyda Neen none had any. `own`, `paper`: the cell's bots so far. */
export function takesPaper(t: IsoTable, cellKey: string, own: number, paper: number): boolean {
  if (!paperQuests(t).length) return false;
  const here = questsIn(t, cellKey), enough = 4 * here.reduce((a, q) => a + q.stages.length + 1, 0);
  return !here.length || own - enough > paper;
}

/** Bot i's plan. `home`: the cell it starts in and how many bots started there before it. A bot whose
 *  cell has quest refs gets a quest it can act on there, and every such cell gets every cohort; by the
 *  bot number alone, 100 bots over towns and quest cells sent 12 effects between them. */
export function isoPlan(i: number, t: IsoTable, home?: { cellKey: string; nth: number }, paper?: number): IsoPlan {
  const here = home ? questsIn(t, home.cellKey) : [], onPaper = paper === undefined ? [] : paperQuests(t);
  const [quests, n] = here.length ? [here, home!.nth] : [t.quests, i];
  // The `paper`-th bot on a quest without things: every quest once at its last stage first, then once not started, then the stages between.
  const q = onPaper.length ? onPaper[paper! % onPaper.length]! : quests[Math.floor(n / (quests[0]!.stages.length + 1)) % quests.length]!;
  const cohorts = q.stages.length + 1;
  const cohort = onPaper.length ? (cohorts - 1 + Math.floor(paper! / onPaper.length)) % cohorts : n % cohorts;
  const journal = q.stages.slice(0, cohort);
  return {
    index: i, quest: q.id, cohort, stage: journal[journal.length - 1] ?? 0, journal,
    globalName: `${q.id}_iso`, globalValue: 10000 + i, lockLevel: 1 + (i % 100), itemCount: 1 + (i % 50),
  };
}

/** What a ref reads as in a viewer's WorldCellState: hidden, lying there dead, its lock, its item delta. */
export interface RefView { hidden: boolean; dead: boolean; lock: number | null; inv: number }
const viewKey = (v: RefView) => `${v.hidden ? 'hidden' : v.dead ? 'body' : 'shown'}/lock ${v.lock ?? '-'}/inv ${v.inv}`;

/** The view this plan leaves on `r`, given the base; undefined = its plan does not touch r. */
export function ownView(p: IsoPlan, r: IsoRef, base: RefView): RefView | undefined {
  if (r.quest !== p.quest || r.stage > p.stage) return undefined;
  switch (r.op) {
    case 'disable': return { ...base, hidden: true };
    case 'enable': return { ...base, hidden: false };
    case 'kill': return base.hidden ? base : { ...base, dead: true }; // finding 1490: a script's kill leaves the body
    case 'lock': return { ...base, lock: p.lockLevel };
    case 'unlock': return { ...base, lock: 0 };
    case 'additem': return { ...base, inv: base.inv + p.itemCount };
  }
}

/** The fact the staff listing must show for this plan on r (facts.ts shapes). `base` is what a
 *  fresh observer saw: disabling a ref the world already has disabled changes nothing, so the
 *  server records no fact for it (capture.ts nextFact: baseOn === on -> noop). Retail has such
 *  refs: DA_Boethiah's shrine scaffolds in -9,4 start disabled (OT3-306, the first iso24 run). */
export function ownFact(p: IsoPlan, r: IsoRef, base?: RefView): Record<string, unknown> | undefined {
  if (r.quest !== p.quest || r.stage > p.stage) return undefined;
  switch (r.op) {
    case 'disable': return base?.hidden ? undefined : { t: 'disabled' };
    case 'enable': return base?.hidden ? { t: 'enabled' } : undefined;
    case 'kill': return base?.hidden ? { t: 'dead' } : { t: 'dead', lies: {} };
    case 'lock': return { t: 'lock', level: p.lockLevel };
    case 'unlock': return { t: 'lock', level: 0 };
    case 'additem': return { t: 'invDelta', items: { [ISO_ITEM]: p.itemCount } };
  }
}

export function readView(body: Record<string, unknown>, refKey: string): RefView {
  const disabled = (body['disabled'] as string[] | undefined) ?? [];
  const lock = (body['locks'] as Record<string, { lockLevel?: number }> | undefined)?.[refKey];
  const inv = (body['invDeltas'] as Record<string, Record<string, number>> | undefined)?.[refKey]?.[ISO_ITEM]
    ?? ((body['containers'] as Record<string, { items?: { id?: string; count?: number }[] }> | undefined)?.[refKey]?.items ?? [])
      .filter((it) => String(it.id ?? '').toLowerCase() === ISO_ITEM).reduce((a, it) => a + (it.count ?? 0), 0);
  const deaths = (body['deaths'] as string[] | undefined) ?? [];
  return { hidden: disabled.includes(refKey), dead: deaths.includes(refKey), lock: lock === undefined ? null : (lock.lockLevel ?? 0), inv };
}

// ---------------------------------------------------------------- violations

export type IsoSource = 'live' | 'snapshot' | 'admin' | 'readback';
export interface IsoViolation {
  kind: 'crossover' | 'persistence';
  source: IsoSource;
  seer: string;
  seerPlan: string;
  key: string; // "journal <q>", "global <name>", "<cell>|<ref>"
  observed: string;
  expected: string;
  causers: string[]; // candidate bots whose plan produces exactly what was seen
  t: string; // ISO time
  ms: number; // since the session started
}

/** How one quest came through: what its own bots did, and what of it anybody else saw. A bot writes the stages up to its own, of the
 *  quest's first four at most: this is whose journal keeps what, not a quest played to its end. */
export interface IsoQuestCount { quest: string; bots: number; notStarted: number; played: number; atLast: number; readBack: number; crossovers: number }

export const questLine = (q: IsoQuestCount): string => `quest ${q.quest}: bots ${q.bots} (${q.notStarted} not started), wrote their stages ${q.played}, `
  + `up to the last stage tried ${q.atLast}, their stage read back after the new login ${q.readBack} of ${q.played}, crossovers ${q.crossovers}`;

export interface IsoReport {
  table: { source: IsoTable['source']; quests: { id: string; stages: number[] }[]; refs: number; cells: number };
  bots: number;
  cohorts: Record<string, number>; // "quest@stage" -> bots
  quests: IsoQuestCount[];
  /** `kinds`: how many effects of each kind the bots made. One at 0 was not looked at: its leak would not show. */
  actions: { turns: number; journal: number; globals: number; effects: number; kinds: Record<IsoOp, number> };
  checks: { liveEvents: number; snapshots: number; adminListings: number; readbacks: number; ownLag: number };
  crossovers: number;
  persistence: number;
  violations: IsoViolation[];
  metrics: { effectUnexpected: number | null; captured: number | null; captureConflicts: number | null; peerStoryDropped: number | null } ;
  failures: string[];
  limits: string[];
}

interface IsoBot {
  index: number;
  name: string;
  playerId?: number;
  plan: IsoPlan;
  client: TestClient;
  cellKey: () => string;
  actedIn: Set<string>;
  addedItem: Set<string>; // refs it sent its one additem to
  /** The stage its journal had after the new login; undefined = not read back, or not there. */
  journalAfter?: number;
  busy: boolean;
}

export interface IsoSessionOpts {
  /** Every quest of the table must have been played by a bot and read back, or the run fails. */
  everyQuest?: boolean;
  port: number;
  table: IsoTable;
  manifest?: ManifestEntry[];
  password?: string;
  /** With a sim peer: the first look of a cell counts once the peer has the cell and nothing on its iso refs has changed for
   *  this long. The peer sends what a new world's start scripts hide at 20 a second, 140 of them, so a look in the first seconds
   *  sees the rest still standing (2026-12-23: 2,856 false crossovers). Absent = one look, for a server without a peer. */
  settleMs?: number;
  /** The longest a cell may take for that (60 s); then the run fails with the cell's name. */
  settleMaxMs?: number;
  /** Bearer token of the server's [metrics]; absent = no metric checks. */
  metricsToken?: string;
  /** Admin API bearer token; 'auto' = create the first-run owner (a fresh standalone server). */
  adminToken?: string;
  log?: (line: string) => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const LIVE_OBJECT = new Set(['ObjectEnabled', 'ObjectLock', 'ObjectMove', 'ObjectDelete', 'ScriptEffect', 'ActorDeath', 'ActorRevive',
  'ContainerState', 'ContainerDelta']);

function refKeyOf(v: Record<string, unknown>): string | undefined {
  const r = ((v['ref'] as Record<string, unknown> | undefined)?.['__refnum'] ?? v['__refnum']) as { index?: number; contentFile?: number } | undefined;
  if (r && typeof r.index === 'number') return `c:${r.index}:${r.contentFile ?? 0}`;
  return typeof v['refKey'] === 'string' ? v['refKey'] : undefined;
}

export class IsoSession {
  readonly bots: IsoBot[] = [];
  readonly violations: IsoViolation[] = [];
  readonly failures: string[] = [];
  private base = new Map<string, RefView>(); // "cell|ref" -> view before anyone acted
  private refsIn = new Map<string, IsoRef[]>(); // lowercased cell -> refs
  private refAt = new Map<string, IsoRef>(); // "cell|ref"
  private isoQuests: Set<string>;
  private isoGlobals: Set<string>;
  private startedIn = new Map<string, { own: number; paper: number }>(); // lowercased cell -> bots that started there, on its own quests and on others
  private onPaper = 0;
  private t0 = Date.now();
  private seen = new Set<string>(); // dedupe identical violations
  private m0: Record<string, number> | null = null;
  kinds = Object.fromEntries(ISO_OPS.map((op) => [op, 0])) as Record<IsoOp, number>;
  stats = { turns: 0, journal: 0, globals: 0, effects: 0, liveEvents: 0, snapshots: 0, adminListings: 0, readbacks: 0, ownLag: 0 };

  constructor(private o: IsoSessionOpts) {
    // The bots' wire keys are only right for the content list the table was keyed for.
    const bots = (o.manifest ?? MANIFEST).map((m) => m.name);
    if (JSON.stringify(bots.map((n) => n.toLowerCase())) !== JSON.stringify(o.table.content.map((n) => n.toLowerCase()))) {
      throw new Error(`iso table keyed for content [${o.table.content.join(', ')}] but the bots present [${bots.join(', ')}]: `
        + 'build the table from the same list the bots send');
    }
    for (const r of o.table.refs) {
      const lc = r.cellKey.toLowerCase();
      let a = this.refsIn.get(lc);
      if (!a) this.refsIn.set(lc, (a = []));
      a.push(r);
      this.refAt.set(`${lc}|${r.refKey}`, r);
    }
    this.isoQuests = new Set(o.table.quests.map((q) => q.id));
    this.isoGlobals = new Set(o.table.quests.map((q) => `${q.id}_iso`));
  }

  private say(s: string): void { (this.o.log ?? console.log)(`[iso] ${s}`); }
  get cells(): string[] { return [...new Set(this.o.table.refs.map((r) => r.cellKey))]; }

  /** BASELINE: throwaway characters that never act, one in each iso cell, read it before anyone acts. */
  async baseline(): Promise<void> {
    const stamp = Date.now().toString(36);
    await Promise.all(this.cells.map((cellKey, k) => this.look(cellKey, `isobase${stamp}${k}`)));
    // What a stage both hides and shows: the bot does what changes something here, or it is not looked at at all.
    for (const r of this.o.table.refs) if (r.both && this.baseOf(r.cellKey, r.refKey).hidden) r.op = 'enable';
    if (this.o.metricsToken) this.m0 = await this.scrape().catch(() => null);
  }

  private async look(cellKey: string, name: string): Promise<void> {
    const refs = this.refsIn.get(cellKey.toLowerCase()) ?? [], from = Date.now(), settle = this.o.settleMs ?? 0, most = this.o.settleMaxMs ?? 60_000;
    const c = await TestClient.connect(this.o.port);
    try {
      c.simulatesActors = false;
      await c.joinAsNew(name, this.o.password ?? 'hunter22', this.o.manifest);
      const here = (v: unknown) => (v as { cellKey?: string }).cellKey === cellKey;
      const read = async (): Promise<Map<string, string>> => {
        const body = (await c.waitEvent('WorldCellState', here, 15_000)).value as Record<string, unknown>;
        return new Map(refs.map((r) => {
          const v = readView(body, r.refKey);
          this.base.set(`${cellKey.toLowerCase()}|${r.refKey}`, v);
          return [r.refKey, viewKey(v)];
        }));
      };
      const at = /^(-?\d+),(-?\d+)$/.exec(cellKey);
      c.sendCellChange(cellKey, at ? (Number(at[1]) + 0.5) * 8192 : 0, at ? (Number(at[2]) + 0.5) * 8192 : 0, 0);
      let was = await read(), held = false, last = Date.now(), changed: string[] = [];
      while (settle > 0 && !(held && Date.now() - last >= settle)) {
        if (Date.now() - from > most) {
          this.failures.push(`the start of ${cellKey} is not known after ${Math.round(most / 1000)} s: ${held ? `still changing (${changed.slice(0, 5).join(', ')})` : 'no sim peer took the cell'}; what the bots saw there is judged against a start that may be wrong`);
          break;
        }
        await sleep(Math.min(500, settle));
        if (!held && c.inbox.events.some((e) => e.name === 'ActorAuthorityInfo' && here(e.value) && (e.value as { holderId?: number }).holderId !== undefined)) { held = true; last = Date.now(); }
        c.sendEvent('ResyncRequest', { cellKey });
        const now = await read(), diff = [...now].filter(([k, v]) => was.get(k) !== v).map(([k]) => k);
        if (diff.length) { changed = diff; last = Date.now(); }
        was = now;
      }
      const off = refs.filter((r) => this.baseOf(cellKey, r.refKey).hidden).length;
      this.say(`start of ${cellKey}: ${refs.length} refs, ${off} hidden, after ${((Date.now() - from) / 1000).toFixed(1)} s`);
    } finally { c.close(); }
  }

  add(index: number, name: string, client: TestClient, cellKey: () => string, playerId?: number): IsoBot {
    const cell = cellKey();
    const n = this.startedIn.get(cell.toLowerCase()) ?? { own: 0, paper: 0 };
    this.startedIn.set(cell.toLowerCase(), n);
    const paper = takesPaper(this.o.table, cell, n.own, n.paper);
    const plan = isoPlan(index, this.o.table, { cellKey: cell, nth: n.own }, paper ? this.onPaper : undefined);
    if (paper) { n.paper++; this.onPaper++; } else n.own++;
    const b: IsoBot = { index, name, playerId, plan, client, cellKey, actedIn: new Set(), addedItem: new Set(), busy: false };
    this.bots[index] = b;
    this.listen(b, client);
    return b;
  }

  private planText(p: IsoPlan): string { return p.cohort === 0 ? `${p.quest} not started` : `${p.quest}@${p.stage}`; }
  private baseOf(cellKey: string, refKey: string): RefView {
    return this.base.get(`${cellKey.toLowerCase()}|${refKey}`) ?? { hidden: false, dead: false, lock: null, inv: 0 };
  }

  private flag(v: Omit<IsoViolation, 't' | 'ms' | 'seerPlan'>, b: IsoBot): void {
    const id = `${v.kind}|${v.source}|${v.seer}|${v.key}|${v.observed}`;
    if (this.seen.has(id)) return;
    this.seen.add(id);
    const full: IsoViolation = { ...v, seerPlan: this.planText(b.plan), t: new Date().toISOString(), ms: Date.now() - this.t0 };
    this.violations.push(full);
    this.say(`${v.kind.toUpperCase()} [${v.source}] ${v.seer} (${full.seerPlan}) saw ${v.key} = ${v.observed}; expected ${v.expected}; `
      + `caused by ${v.causers.length ? v.causers.join(',') : '?'} at +${full.ms}ms`);
  }

  /** Who could have caused `view` on r: bots whose plan leaves exactly that, same cell first. */
  private causersOfView(seer: IsoBot, r: IsoRef, view: RefView): string[] {
    const base = this.baseOf(r.cellKey, r.refKey);
    const out = this.bots.filter((o) => o && o !== seer).filter((o) => {
      const v = ownView(o.plan, r, base);
      return v !== undefined && viewKey(v) === viewKey(view);
    });
    out.sort((a, z) => Number(z.actedIn.has(r.cellKey)) - Number(a.actedIn.has(r.cellKey)));
    return out.slice(0, 8).map((o) => o.name);
  }

  // ------------------------------------------------------------ the bot's own wire

  private listen(b: IsoBot, client: TestClient): void {
    const ws: WebSocket = client.ws;
    ws.on('message', (data: Buffer, isBinary: boolean) => {
      if (!isBinary || data.length < 6) return;
      let name: string; let value: Record<string, unknown>;
      try {
        const env = unpackEnvelope(data);
        if (env.type !== MSG_EVENT) return;
        const ev = unpackEvent(env.payload);
        name = ev.name;
        value = (lToJs(lserDecode(ev.body)) ?? {}) as Record<string, unknown>;
      } catch { return; }
      this.onEvent(b, name, value, 'live');
    });
  }

  /** Exposed for tests; `source` live = pushed by the server mid-run. */
  onEvent(b: IsoBot, name: string, value: Record<string, unknown>, source: IsoSource): void {
    const p = b.plan;
    if (name === 'JournalEntry') {
      const q = String(value['questId'] ?? '').toLowerCase();
      if (!this.isoQuests.has(q)) return;
      this.stats.liveEvents++;
      const idx = Number(value['index']);
      if (q === p.quest && p.journal.includes(idx)) return;
      this.flag({ kind: 'crossover', source, seer: b.name, key: `journal ${q}`, observed: String(idx),
        expected: q === p.quest ? `one of [${p.journal.join(',')}]` : 'nothing (not its quest)',
        causers: this.bots.filter((o) => o && o !== b && o.plan.quest === q && o.plan.journal.includes(idx)).slice(0, 8).map((o) => o.name) }, b);
    } else if (name === 'GlobalVarUpdate') {
      const n = String(value['name'] ?? '').toLowerCase();
      if (!this.isoGlobals.has(n)) return;
      this.stats.liveEvents++;
      const val = Number(value['value']);
      if (n === p.globalName && val === p.globalValue) return;
      this.flag({ kind: 'crossover', source, seer: b.name, key: `global ${n}`, observed: String(val),
        expected: n === p.globalName && p.cohort > 0 ? String(p.globalValue) : 'nothing',
        causers: this.bots.filter((o) => o && o.plan.globalName === n && o.plan.globalValue === val).map((o) => o.name) }, b);
    } else if (name === 'WorldCellState' || name === 'CellSnapshotReplace') {
      const cellKey = String(value['cellKey'] ?? '');
      if (!this.refsIn.has(cellKey.toLowerCase())) return;
      this.checkCell(b, cellKey, value, 'snapshot', false);
    } else if (LIVE_OBJECT.has(name)) {
      const refKey = refKeyOf(value);
      const cellKey = String(value['cellKey'] ?? b.cellKey());
      const r = refKey && this.refAt.get(`${cellKey.toLowerCase()}|${refKey}`);
      if (!r) return;
      this.stats.liveEvents++;
      const mine = ownView(p, r, this.baseOf(cellKey, r.refKey));
      // A fact delta for its own fact (a correction after a refused capture, a staff clear) is
      // its own world; anything else on an iso ref is somebody else's quest reaching it.
      const consistent = mine !== undefined && (
        (name === 'ObjectEnabled' && value['enabled'] === !mine.hidden)
        || (name === 'ObjectMove' && r.op === 'enable') // its own copy of a person, who walks
        || (name === 'ObjectLock' && Number(value['lockLevel'] ?? 0) === (mine.lock ?? 0))
        || (name === 'ScriptEffect' && String(value['kind']) === r.op));
      if (consistent) return;
      // byId (the relay names who reported it) goes first when it is one of the bots.
      const byId = typeof value['byId'] === 'number' ? value['byId'] : undefined;
      const others = this.bots.filter((o) => o && o !== b && (o.playerId === byId || ownView(o.plan, r, this.baseOf(cellKey, r.refKey)) !== undefined))
        .sort((a, z) => Number(z.playerId === byId) - Number(a.playerId === byId));
      this.flag({ kind: 'crossover', source, seer: b.name, key: `${cellKey}|${r.refKey}`,
        observed: `${name} ${JSON.stringify(value).slice(0, 160)}`,
        expected: mine ? `its own ${r.op} (${viewKey(mine)})` : `no event (its plan does not reach ${r.quest}:${r.stage})`,
        causers: others.slice(0, 8).map((o) => o.name) }, b);
    }
  }

  /** Compares a cell body with this bot's plan. `strict`: its own state must be there too. */
  private checkCell(b: IsoBot, cellKey: string, body: Record<string, unknown>, source: IsoSource, strict: boolean): void {
    this.stats.snapshots++;
    for (const r of this.refsIn.get(cellKey.toLowerCase()) ?? []) {
      const base = this.baseOf(cellKey, r.refKey);
      const got = readView(body, r.refKey);
      // Facts are per cell: where it never acted its world is the base.
      const mine = b.actedIn.has(cellKey) ? ownView(b.plan, r, base) : undefined;
      // additem: the delta exists only once its one additem was sent.
      const want = mine && r.op === 'additem' && !b.addedItem.has(`${cellKey.toLowerCase()}|${r.refKey}`) ? base : mine;
      if (want && viewKey(got) === viewKey(want)) continue;
      if (!want && viewKey(got) === viewKey(base)) continue;
      if (want && viewKey(got) === viewKey(base)) {
        // Its own change is missing: a persistence miss at read-back. Live, its write may still be
        // in flight behind the resync, so it is only counted (ownLag).
        if (!strict) { this.stats.ownLag++; continue; }
        {
          this.flag({ kind: 'persistence', source, seer: b.name, key: `${cellKey}|${r.refKey}`, observed: viewKey(got),
            expected: `${viewKey(want)} (its ${r.op} at ${r.quest}:${r.stage})`, causers: [] }, b);
        }
        continue;
      }
      this.flag({ kind: 'crossover', source, seer: b.name, key: `${cellKey}|${r.refKey}`, observed: viewKey(got),
        expected: want ? `${viewKey(want)} (its own ${r.op})` : `${viewKey(base)} (base: its plan does not reach ${r.quest}:${r.stage})`,
        causers: this.causersOfView(b, r, got) }, b);
    }
  }

  // ------------------------------------------------------------ acting

  /** One conversation's worth of writes for this bot in the cell it stands in, then a resync. */
  async turn(index: number): Promise<void> {
    const b = this.bots[index];
    if (!b || b.busy || b.client.isClosed) return;
    b.busy = true;
    try {
      const p = b.plan;
      const c = b.client;
      const cellKey = b.cellKey();
      this.stats.turns++;
      if (p.cohort > 0) {
        for (const s of p.journal) c.sendEvent('JournalEntry', { questId: p.quest, index: s });
        c.sendEvent('JournalEntry', { questId: p.quest, index: p.journal[0]! }); // stale: changes nothing
        this.stats.journal += p.journal.length + 1;
        c.sendEvent('GlobalVarUpdate', { name: p.globalName, value: p.globalValue });
        this.stats.globals++;
        for (const r of this.refsIn.get(cellKey.toLowerCase()) ?? []) {
          if (r.quest !== p.quest || r.stage > p.stage) continue;
          const ref = refnum(r.refKey);
          const script = `@dialogue:${r.id}`;
          if (r.op === 'disable' || r.op === 'enable') c.sendEvent('ObjectEnabled', { ref, cellKey, enabled: r.op === 'enable', script });
          else if (r.op === 'kill') c.sendEvent('ScriptEffect', { ref, cellKey, kind: 'kill', args: {}, script });
          else if (r.op === 'lock') c.sendEvent('ScriptEffect', { ref, cellKey, kind: 'lock', args: { level: p.lockLevel }, script });
          else if (r.op === 'unlock') c.sendEvent('ScriptEffect', { ref, cellKey, kind: 'unlock', args: { level: 0 }, script });
          else {
            const k = `${cellKey.toLowerCase()}|${r.refKey}`;
            if (b.addedItem.has(k)) continue; // invDelta accumulates: once per character
            c.sendEvent('ScriptEffect', { ref, cellKey, kind: 'additem', args: { item: ISO_ITEM, count: p.itemCount }, script });
            b.addedItem.add(k);
          }
          this.stats.effects++;
          // Hiding what the world does not show anyway changes nothing: whoever else saw it would not be seen.
          const base = this.baseOf(cellKey, r.refKey);
          if (viewKey(ownView(p, r, base)!) !== viewKey(base)) this.kinds[r.op]++;
        }
        b.actedIn.add(cellKey);
      }
      await sleep(400);
      c.sendEvent('ResyncRequest', { cellKey });
      await c.waitEvent('WorldCellState', (v) => (v as { cellKey?: string }).cellKey === cellKey, 10_000).catch(() => undefined);
    } finally {
      b.busy = false;
    }
  }

  // ------------------------------------------------------------ the end of the run

  private async scrape(): Promise<Record<string, number>> {
    const r = await fetch(`http://127.0.0.1:${this.o.port}/metrics`, { headers: { authorization: `Bearer ${this.o.metricsToken}` } });
    if (!r.ok) throw new Error(`/metrics ${r.status}`);
    const out: Record<string, number> = { unexpected: 0, captured: 0, conflict: 0, storyDropped: 0 };
    for (const l of (await r.text()).split('\n')) {
      const m = /^([a-zA-Z_:][\w:]*)(\{[^}]*\})?\s+(\S+)/.exec(l);
      if (!m) continue;
      const v = Number(m[3]);
      const labels = m[2] ?? '';
      if (m[1] === 'omwmp_quest_effect_checks_total' && /result="unexpected_/.test(labels)) out['unexpected']! += v;
      else if (m[1] === 'omwmp_phase_captures_total' && /result="captured"/.test(labels)) out['captured']! += v;
      else if (m[1] === 'omwmp_phase_captures_total' && /result="conflict"/.test(labels)) out['conflict']! += v;
      else if (m[1] === 'omwmp_peer_story_dropped_total') out['storyDropped']! += v;
    }
    return out;
  }

  private async ownerToken(): Promise<string | undefined> {
    if (this.o.adminToken !== 'auto') return this.o.adminToken;
    const r = await fetch(`http://127.0.0.1:${this.o.port}/admin/api/setup/owner`, { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: `iso-owner-${Date.now()}@example.com`, password: 'a-long-enough-passphrase' }) });
    if (r.status !== 200) { this.failures.push(`--isolation: could not create the admin owner (${r.status}); pass --admin-token`); return undefined; }
    return ((await r.json()) as { token: string }).token;
  }

  /** Logs every bot out, reads the staff facts listing, logs each back in and reads its state. */
  async finish(width = 8): Promise<IsoReport> {
    const bots = this.bots.filter(Boolean);
    await sleep(800);
    for (const b of bots) if (!b.client.isClosed) b.client.close();
    await Promise.all(bots.map((b) => b.client.closed.catch(() => undefined)));
    await sleep(800);
    const token = this.o.adminToken ? await this.ownerToken() : undefined;
    for (let s = 0; s < bots.length; s += width) {
      await Promise.all(bots.slice(s, s + width).map(async (b) => {
        if (token) await this.adminCheck(b, token).catch((e: unknown) => this.failures.push(`admin facts of ${b.name}: ${String(e)}`));
        await this.readback(b).catch((e: unknown) => this.failures.push(`read-back of ${b.name} failed: ${String(e)}`));
      }));
    }
    const m1 = this.m0 ? await this.scrape().catch(() => null) : null;
    const d = (k: string) => (m1 && this.m0 ? m1[k]! - this.m0[k]! : null);
    const metrics = { effectUnexpected: d('unexpected'), captured: d('captured'), captureConflicts: d('conflict'), peerStoryDropped: d('storyDropped') };
    if (metrics.effectUnexpected) this.failures.push(`S7: ${metrics.effectUnexpected} of the bots' staged effects were judged unexpected (omwmp_quest_effect_checks_total): the server's journal for a character was not what it wrote`);
    if (metrics.captured === 0 && this.stats.effects > 0) this.failures.push('no quest effect was captured as a fact (omwmp_phase_captures_total{result="captured"} did not move): the server does not have the iso table, so the refs are shared world -- point OMW_PHASE_TABLES / --iso-tables at the same tables');
    if (this.stats.effects === 0) this.failures.push('--isolation: no bot sent a quest effect (no cohort > 0, or no iso refs in the cells the bots stood in)');
    const cohorts: Record<string, number> = {};
    for (const b of this.bots) if (b) cohorts[this.planText(b.plan)] = (cohorts[this.planText(b.plan)] ?? 0) + 1;
    const crossovers = this.violations.filter((v) => v.kind === 'crossover').length;
    const quests = this.o.table.quests.map((q): IsoQuestCount => {
      const own = bots.filter((b) => b.plan.quest === q.id), played = own.filter((b) => b.plan.cohort > 0 && b.actedIn.size > 0);
      const keys = new Set([`journal ${q.id}`, `global ${q.id}_iso`, ...this.o.table.refs.filter((r) => r.quest === q.id).map((r) => `${r.cellKey}|${r.refKey}`)].map((k) => k.toLowerCase()));
      return { quest: q.id, bots: own.length, notStarted: own.filter((b) => b.plan.cohort === 0).length, played: played.length,
        atLast: played.filter((b) => b.plan.stage === q.stages[q.stages.length - 1]).length, readBack: played.filter((b) => b.journalAfter === b.plan.stage).length,
        crossovers: this.violations.filter((v) => v.kind === 'crossover' && keys.has(v.key.toLowerCase())).length };
    });
    if (this.o.everyQuest) for (const q of quests) if (q.readBack === 0) this.failures.push(`--isolation: quest ${q.quest} was not looked at: ${q.played ? 'no bot had its stage after the new login' : 'no bot played it'}`);
    const persistence = this.violations.length - crossovers;
    const idle = ISO_OPS.filter((op) => this.kinds[op] === 0);
    const limits = [
      ...(idle.length ? [`no bot made an effect of the kind ${idle.join(', ')} that changes anything: the quests' refs in these cells have none, so a leak of that kind would not show in this run`] : []),
      'kills are quest-script kills (ScriptEffect kill); combat deaths (OT3-270) and private-fight forks (OT3-269) need the sim peer to resolve blows and are not exercised',
      ...(this.o.metricsToken ? [] : ['no --metrics-token: S7 unexpected-effect, capture and peer story-drop counters not read']),
      ...(token ? [] : ['no admin token: the staff facts listing (GET /admin/api/facts) not read']),
      'quest.peer_journal_unattributed is a log line, not a metric: read it in the server log',
    ];
    const t = this.o.table;
    return {
      table: { source: t.source, quests: t.quests, refs: t.refs.length, cells: this.cells.length },
      bots: this.bots.filter(Boolean).length, cohorts, quests,
      actions: { turns: this.stats.turns, journal: this.stats.journal, globals: this.stats.globals, effects: this.stats.effects, kinds: { ...this.kinds } },
      checks: { liveEvents: this.stats.liveEvents, snapshots: this.stats.snapshots, adminListings: this.stats.adminListings, readbacks: this.stats.readbacks, ownLag: this.stats.ownLag },
      crossovers, persistence, violations: this.violations, metrics, failures: this.failures, limits,
    };
  }

  private async adminCheck(b: IsoBot, token: string): Promise<void> {
    const r = await fetch(`http://127.0.0.1:${this.o.port}/admin/api/facts?who=${encodeURIComponent(b.name)}`, { headers: { authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const l = await r.json() as { error?: string; cells?: { cellKey: string; facts: { refKey: string; fact: Record<string, unknown> }[] }[] };
    if (l.error) throw new Error(l.error);
    this.stats.adminListings++;
    const have = new Map<string, Record<string, unknown>>();
    for (const c of l.cells ?? []) for (const f of c.facts ?? []) have.set(`${c.cellKey.toLowerCase()}|${f.refKey}`, f.fact);
    for (const r0 of this.o.table.refs) {
      const k = `${r0.cellKey.toLowerCase()}|${r0.refKey}`;
      const got = have.get(k);
      const acted = b.actedIn.has(r0.cellKey) && (r0.op !== 'additem' || b.addedItem.has(k));
      const base = this.baseOf(r0.cellKey, r0.refKey);
      const want = acted ? ownFact(b.plan, r0, base) : undefined;
      const g = JSON.stringify(got ?? null);
      if (g === JSON.stringify(want ?? null)) continue;
      if (want && !got) {
        this.flag({ kind: 'persistence', source: 'admin', seer: b.name, key: `${r0.cellKey}|${r0.refKey}`, observed: 'no fact',
          expected: JSON.stringify(want), causers: [] }, b);
        continue;
      }
      const causers = this.bots.filter((o) => o && o !== b && JSON.stringify(ownFact(o.plan, r0, base) ?? null) === g).slice(0, 8).map((o) => o.name);
      this.flag({ kind: 'crossover', source: 'admin', seer: b.name, key: `${r0.cellKey}|${r0.refKey}`, observed: g,
        expected: want ? JSON.stringify(want) : 'no fact', causers }, b);
    }
  }

  private async readback(b: IsoBot): Promise<void> {
    const c = await TestClient.connect(this.o.port);
    try {
      c.simulatesActors = false;
      // Fresh listener: what the server sends the returning character counts like live traffic.
      const rb: IsoBot = { ...b, client: c };
      c.hello(this.o.manifest);
      await c.waitJson('SessionHelloOk');
      c.login(b.name, this.o.password ?? 'hunter22');
      await c.waitJson('SessionWelcome', 15_000);
      c.sendJson({ t: 'SessionReady' });
      const js = await c.waitEvent('JournalSync', () => true, 10_000);
      const gs = await c.waitEvent('GlobalVarSync', () => true, 3_000).catch(() => undefined);
      this.stats.readbacks++;
      const p = b.plan;
      const journal = Object.fromEntries(Object.entries((js.value as { quests?: Record<string, number> }).quests ?? {}).map(([q, v]) => [q.toLowerCase(), v]));
      b.journalAfter = journal[p.quest];
      for (const q of this.isoQuests) {
        const v = journal[q];
        const want = q === p.quest && p.cohort > 0 && b.actedIn.size > 0 ? p.stage : undefined;
        if (v === want) continue;
        if (want !== undefined && v === undefined) {
          this.flag({ kind: 'persistence', source: 'readback', seer: b.name, key: `journal ${q}`, observed: 'missing', expected: String(want), causers: [] }, rb);
        } else if (q === p.quest && want !== undefined && v !== undefined && v < want) {
          this.flag({ kind: 'persistence', source: 'readback', seer: b.name, key: `journal ${q}`, observed: String(v), expected: String(want), causers: [] }, rb);
        } else {
          this.flag({ kind: 'crossover', source: 'readback', seer: b.name, key: `journal ${q}`, observed: String(v), expected: want === undefined ? 'nothing' : String(want),
            causers: this.bots.filter((o) => o && o !== b && o.plan.quest === q && o.plan.stage === v).slice(0, 8).map((o) => o.name) }, rb);
        }
      }
      const globals = Object.fromEntries(Object.entries((gs?.value as { globals?: Record<string, number> } | undefined)?.globals ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
      for (const n of this.isoGlobals) {
        const v = globals[n];
        const want = n === p.globalName && p.cohort > 0 && b.actedIn.size > 0 ? p.globalValue : undefined;
        if (v === want) continue;
        if (want !== undefined && v === undefined) {
          this.flag({ kind: 'persistence', source: 'readback', seer: b.name, key: `global ${n}`, observed: 'missing', expected: String(want), causers: [] }, rb);
        } else {
          this.flag({ kind: 'crossover', source: 'readback', seer: b.name, key: `global ${n}`, observed: String(v), expected: want === undefined ? 'nothing' : String(want),
            causers: this.bots.filter((o) => o && o.plan.globalName === n && o.plan.globalValue === v).map((o) => o.name) }, rb);
        }
      }
      // Every iso cell, not just the ones it acted in: a cohort-0 bot must see the base everywhere.
      for (const cellKey of this.cells) {
        c.sendCellChange(cellKey, 0, 0, 0);
        const ws = await c.waitEvent('WorldCellState', (v) => (v as { cellKey?: string }).cellKey === cellKey, 10_000);
        this.checkCell(rb, cellKey, ws.value as Record<string, unknown>, 'readback', true);
      }
    } finally { c.close(); }
  }
}

/** One line per violation, enough to debug: who saw what, who could have caused it, when. */
export function formatViolation(v: IsoViolation): string {
  return `${v.kind.toUpperCase()} [${v.source}] seer=${v.seer} (${v.seerPlan}) key=${v.key} observed=${v.observed} expected=${v.expected} `
    + `causers=${v.causers.length ? v.causers.join(',') : '?'} t=${v.t} (+${v.ms}ms)`;
}

// ---------------------------------------------------------------- a self-contained run

export interface IsoRunOpts extends IsoSessionOpts {
  bots: number;
  durationMs: number;
  prefix: string;
  /** The cell bot i stands in (default: the table's cells round-robin). */
  cellOf?: (i: number) => string;
  /** Called after every round (tests inject crossovers here). */
  afterRound?: (round: number, s: IsoSession) => Promise<void> | void;
  minRounds?: number;
}

/** A tiny isolation soak with no movement load: what the unit test runs in-process. soak.ts
 *  --isolation drives the same IsoSession inside its full traffic loop instead. */
export async function runIsoSoak(o: IsoRunOpts): Promise<IsoReport> {
  const s = new IsoSession(o);
  await s.baseline();
  const cells = s.cells;
  const cellOf = o.cellOf ?? ((i: number) => cells[i % cells.length]!);
  for (let i = 0; i < o.bots; i++) {
    const c = await TestClient.connect(o.port);
    c.simulatesActors = false;
    const { playerId } = await c.joinAsNew(`${o.prefix}${i}`, o.password ?? 'hunter22', o.manifest);
    const cellKey = cellOf(i);
    s.add(i, `${o.prefix}${i}`, c, () => cellKey, playerId);
    c.sendCellChange(cellKey, 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey?: string }).cellKey === cellKey, 15_000);
  }
  const stop = Date.now() + o.durationMs;
  let round = 0;
  while (Date.now() < stop || round < (o.minRounds ?? 2)) {
    await Promise.all(s.bots.map((b) => s.turn(b.index)));
    round++;
    await o.afterRound?.(round, s);
  }
  return s.finish();
}
