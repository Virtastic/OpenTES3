// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-287 (S7): IS THIS CLIENT'S QUEST EFFECT ONE THE GAME DATA KNOWS?
//
// Quest scripts run on the owning client, so a client could claim any effect on a phase-relevant
// ref and have it written as its fact (phase/capture.ts). The quest scanner (tools/scan-quests.mjs)
// lists every effect a quest script can have, keyed by the stage it runs under
// (phase-ref-effects.json `stages["quest:idx"]`) or, when it is gated by quest globals the scanner
// cannot pin to a stage, in `unattributed`. A HUMAN's attributed effect of op O on a ref of
// record id T is:
//   staged     a stage listing (O, T) is one the character's journal has reached;
//   near       ...or is one step from (the journal is at the stage right before it, or the quest
//              has not started and it is the first stage): a dialogue result applies its effect
//              before the JournalEntry it writes reaches the server;
//   ungated    (O, T) is in `unattributed` (gated by globals the server cannot evaluate): accepted,
//              counted on its own;
//   unexpected nothing in the tables names (O, T) for this character.
// [sharing] questEffectCheck: off | observe (default: count + one log line, apply anyway) |
// enforce (refuse: no fact; the client is corrected back through the fact-delta path).
// questEffectAllow: record ids always accepted (mods the build-time scan never saw).
//
// FALSE POSITIVES ARE EXPECTED, which is why the default only observes:
//   - only GetJournalIndex gates attribute an effect to a stage; anything gated otherwise lands
//     in `unattributed` (accepted) or, if its gate is lost, under no stage at all;
//   - a StartScript closure loses the inner gates of the script it starts;
//   - 193 effect targets are unresolved (a variable or computed ref): those effects can never
//     match a target and read as unexpected;
//   - content the scan did not see (a mod added after the image build) is all unexpected,
//     until its ids go in questEffectAllow.
import { log } from '../log';
import { census, metrics } from '../metrics';
import type { CaptureEvent } from './capture';
import { journalHolds } from './stageenable';
import { isViewLine, type ViewLine } from '../core/factionviews';
import { isRoad, type Road } from '../core/roadgifts';

export type EffectCheckMode = 'off' | 'observe' | 'enforce';
export const EFFECT_CHECK_MODES: readonly EffectCheckMode[] = ['off', 'observe', 'enforce'];

/** `said`: finding 1646, the journal conditions of a dialogue line that is no stage of any quest. */
interface Listing { quest?: string; index?: number; said?: JournalCond[]; /** A move's place, where the line or script names it. */ to?: [number, number] }
export interface EffectTables {
  /** "op|target" -> where the tables list it (no quest = unattributed). */
  byOpTarget: Map<string, Listing[]>;
  /** quest -> its journal stage indices, ascending. */
  questStages: Map<string, number[]>;
  /** OT3-661: quest -> the indexes the content sets with no journal record (phase-quests.json
   *  `unlisted`). Real stages for realStage (helper gold), never in questStages: the 'adjacent'
   *  party-credit rule and judgeEffect read that list, and an extra stage there would stop credit. */
  unlistedStages: Map<string, Set<number>>;
  /** OT3-1463: quest -> "a:b" (both orders) for two stages written in different arms of one script
   *  if/else chain (phase-quests.json `alternatives`): one is never a step on the way to the other. */
  stageAlternatives: Map<string, Set<string>>;
  /** OT3-1063 (finding 085): "quest:index" -> the topics an AddTopic in the same block as the
   *  stage's `Journal` adds (phase-quests.json `topics`). Party credit hands them on with the stage. */
  stageTopics?: Map<string, string[]>;
  /** Finding 558: "quest:index" -> the places a ShowMap in that block marks (phase-quests.json `maps`). */
  stageMaps?: Map<string, string[]>;
  /** Finding 942: "quest:index" -> the topics its lines stand under, where only such lines write it
   *  (phase-quests.json `asked`): a character on the stage who knows none of them never heard it. */
  stageAsked?: Map<string, string[]>;
  /** OT3-1063 (finding 086): "quest:index" -> the faction standing the stage's writers always give
   *  with it (phase-quests.json `standing`: ModPCFacRep / PCRaiseRank beside the Journal). */
  stageStanding?: Map<string, StageStanding>;
  /** OT3-1063 (finding 087): "quest:index" -> the story globals every writer of the stage sets with
   *  it (phase-quests.json `globals`: a constant, or an increment of the global's own value). */
  stageGlobals?: Map<string, StageGlobals>;
  /** OT3-1063 (finding 095): "<quest>:<index>" -> the items (record id -> count) every writer of
   *  the stage hands the player with it (B8_MeetVivec 50's Wraithguard). Never gold. */
  stageItems?: Map<string, Record<string, number>>;
  /** Finding 1601: "<quest>:<index>" -> the items the stage takes away with whoever carries them, and a later line asks for
   *  (phase-quests.json `found`: the amulet on the healer's body, MS_WhiteGuar 70). Lowercased ids. */
  stageFound?: Map<string, string[]>;
  /** Finding 1620: "<quest>:<index>" -> what the stage's line takes for its reward, where that line stays open to whoever
   *  stands at the stage and still has theirs (phase-quests.json `handIn`: Tarer's book, MS_Apologies 10). */
  stageHandIn?: Map<string, Record<string, number>>;
  /** Finding 2685: quest -> the money one person has the player carry to another (phase-quests.json `carried`: Manwe's dues for
   *  Ranis Athrys, MG_PayDues). `give`: stage -> how much; `back`: the stages where it is taken -> whose death makes them free. */
  carriedGold?: Map<string, CarriedRow>;
  /** Finding 1800: "<quest>:<index>" -> whom the stage's lines ask to be dead, and how many, while a later line counts them
   *  again (phase-quests.json `fell`: Burub gra-Bamog, FG_AlofsFarm 50). Lowercased ids. */
  stageFell?: Map<string, Record<string, number>>;
  /** OT3-1063 (finding 109): "<quest>:<index>" -> the spells every writer of the stage adds to and
   *  removes from the player beside it (phase-quests.json `spells`: A2_3_CorprusCure 50 removes
   *  corprus and adds the immunities). Lowercased ids. */
  stageSpells?: Map<string, { add: string[]; remove: string[] }>;
  /** Finding 736: "quest:index" -> what every writer of the stage adds to the player's own numbers with it
   *  (phase-quests.json `raises`: 'reputation', 'attributes:<id>', 'skills:<id>'). */
  stageRaises?: Map<string, Record<string, number>>;
  /** Finding 2745: "quest:index" -> the lines that write the stage, where one changes what a faction thinks of another (phase-quests.json `views`). */
  stageViews?: Map<string, ViewLine[]>;
  /** Finding 2686: "quest:index" -> by how much whoever says every line of the stage likes the player more for it (phase-quests.json `likes`). */
  stageLikes?: Map<string, number>;
  /** Finding 2744: "quest:index" -> the lines that write the stage, where one gives more standing than another (phase-quests.json `thanks`). */
  stageThanks?: Map<string, Road[]>;
  /** Finding 1000: "quest:index" -> the sky the stage's writer gives a region with it (EndGame's Red Mountain). */
  stageSky?: Map<string, StageSky[]>;
  /** OT3-1063 (finding 096): "<quest>:<index>" -> the speaker's locals that gate the stage's item-giving
   *  writer (set by its result): party credit mirrors the writer's write of them onto the member. */
  stageLocals?: Map<string, string[]>;
  /** OT3-1063 (finding 097): "<quest>:<index>" -> the quest-driver global scripts every writer of the
   *  stage starts with it (MoonAndStar's All_Hortator at A2_6_Incarnate 50, the stronghold timers). */
  stageScripts?: Map<string, string[]>;
  /** OT3-1063 (finding 093): quest -> its finishing stages (phase-quests.json `branches`, the
   *  journal records flagged finished). A member who already finished a quest on one ending is never
   *  moved to another by party credit. */
  questFinishing?: Map<string, Set<number>>;
  /** OT3-1063 (finding 093): quest -> the finishing stages that are a CHOICE: two finishing stages
   *  set the same story global to different values (CO_Choice 40 sets ColonySide 1, Falco; 50 sets
   *  it 2, Carnius; CO_4 100/110's ColonyService). Each character makes that choice in their own
   *  dialogue; party credit never makes it for them. */
  choiceStages?: Map<string, Set<number>>;
  /** Finding 505/1180: quest -> its endings that hinge on a death a lower ending does not need (phase-quests.json `byDeath`). */
  deathEndings?: Map<string, Set<number>>;
  /** OT3-1063 (finding 108): stages only a sleeper's own dream writes (phase-quests.json `dreams`:
   *  A1_Dreams 1-15, A1_SleepersAwake 3, BM_WildHunt 20). Never party-credited. */
  dreamStages?: Map<string, Set<number>>;
  /** OT3-1063 (finding 110): stages written only while the writer is a vampire or werewolf (or cured):
   *  phase-quests.json `body` (BM_Lycanthropycure 20, MS_VampireCure 30/50, the werewolf dreams, the
   *  VA_* clan stages). Never party-credited. */
  bodyStages?: Map<string, Set<number>>;
  /** OT3-1063 (finding 111): stages whose every writer also moves the writer elsewhere (phase-quests.json
   *  `journey`: TR_SothaSil 20, TR_DBAttack 60, BM_WolfGiver 30, BM_WildHunt 15/100). Never party-credited. */
  journeyStages?: Map<string, Set<number>>;
  /** Finding 1851: stages where the writer alone went wrong (phase-quests.json `slips`: TT_SanctusShrine 70, DA_Azura 25).
   *  Never party-credited, but a later stage may pass over them. */
  slipStages?: Map<string, Set<number>>;
  /** Finding 1856: "quest:have" -> the later stages that belong to another road of the quest than the one a character at `have`
   *  is on (phase-quests.json `roads`: MS_Hannat 60, brought home, and 110, dead on the way). */
  roadStages?: Map<string, Set<number>>;
  /** Finding 2292: "quest:index" -> the sex every line that goes on from the stage asks for (phase-quests.json `onlyFor`:
   *  MV_VictimRomance 100, the woman Maurrie sends to Barnand Erelie). */
  sexStages?: Map<string, 'female' | 'male'>;
  /** OT3-1063 (finding 503): stages with a journal record that nothing in the game writes (phase-quests.json
   *  `unwritten`: IC5_CorkBulb 5, TT_Hassour 50). Never a step party credit can skip. */
  unwrittenStages?: Map<string, Set<number>>;
  /** OT3-1063 (finding 504): stages whose lines give different items or spells (phase-quests.json `pick`:
   *  IC29_Crusher 50, IC2_Muck 15). Never party-credited: the reward is the member's own to take. */
  pickStages?: Map<string, Set<number>>;
  /** Finding 468: "quest:index" -> the global script whose day counter alone writes the stage (phase-quests.json
   *  `clock`: Colony_update 20-70 by ColonyTimer). A member running it gets the stage from their own days. */
  clockStages?: Map<string, string>;
  /** Finding 473: quest -> the groups of finishing stages the different answers to one question lead to, nested questions
   *  included (phase-quests.json `endings`: MS_BattleBots1 60 the wager / 90 declined). */
  endingGroups?: Map<string, number[][]>;
  /** Finding 472: the records whose deaths a speaker's own script counts into a local its journal lines filter on
   *  (phase-quests.json `ownDeaths`: Ignatius's robots). A fight ordered on one is the orderer's alone. */
  ownDeaths?: Set<string>;
  /** OT3-1063 (finding 094): quest -> the groups of stages written by the different answers to one
   *  dialogue Choice (phase-quests.json `choices`: MV_InnocentAshlanders 30 agreed / 40 declined,
   *  80 refused / 85 accepted the hides). A finishing stage in a group is also in choiceStages. A
   *  member on one answer is never moved to another answer of the same group by party credit. */
  choiceGroups?: Map<string, number[][]>;
  /** OT3-1063 (finding 094): quest -> finishing stage -> the later finishing stages its own effects
   *  go on to (phase-quests.json `chains`: BM_WolfGiver 110 -> 120). Not two endings. */
  finishChains?: Map<string, Map<number, Set<number>>>;
  /** OT3-607: the scripts (lowercased ids) with an IMPLICIT enable/disable in the scan: they
   *  toggle the object they run on (`implicit: true`; the id is the executing script, from
   *  `site`, so a script started on an object counts as itself). */
  selfToggles: Set<string>;
  /** OT3-665: "script|target" (lowercased) for every EXPLICIT `"target"->Enable/Disable` a script
   *  makes (the id is the executing script, from `site`) on a target the scan placed: a phase
   *  ref, whose presence is each character's. A dialogue result is not listed (the peer talks to
   *  nobody), nor a target the scan could not resolve (its toggle stays the shared world's). */
  refToggles: Set<string>;
  /** OT3-794: the scripts (lowercased) whose IMPLICIT Disable runs on a fresh journal: every
   *  condition of its gate a GetJournalIndex `lt` (true at stage 0), resolved, not reached through a
   *  StartScript. Their object is hidden in a new game (skaalwere1Script: "if GetJournalIndex
   *  BM_SkaalAttack < 10: Disable"), so that is the world's base state of the object, not a
   *  character's fact: the peer keeps making that Disable (they are not selfGates) and the server
   *  files the peer's report as the base row (worldstate.ts), like the world's new-game scripts. */
  baseSelfDisablers: Set<string>;
  /** OT3-794: the record ids those Disables hide (lowercased): their base state is disabled even
   *  before the peer has reported it (worldstate.ts baseOnOf). */
  baseSelfDisabled: Set<string>;
  /** OT3-676: "quest:index" -> the record ids a result script enables IN THE SAME BLOCK as the
   *  `Journal quest index` that writes the stage (Caius's "Orders": Journal "A2_2_6thHouse" 5 ;
   *  "dagoth gares"->enable). Explicit target, no journal gate (`when`), not reached through a
   *  StartScript (`via`: that script runs later, under its own gates), resolved. Whoever's
   *  journal the stage is written to has had that enable: phase/stageenable.ts. */
  stageEnables: Map<string, string[]>;
  /** OT3-681: quest -> the enables a SCRIPT makes under a journal-only gate (`when`: every condition
   *  a GetJournalIndex comparison, at least one of them a reached stage: ge/gt/eq), keyed by every
   *  quest its gate names. Explicit or implicit target, resolved, not reached through a
   *  StartScript (`via`), not the player. `script` is the executing script (`site`): the caller
   *  keeps only local scripts (they run wherever their object's cell is loaded in the character's
   *  world; a global one runs only once started). phase/stageenable.ts gatedEnableRefs. */
  gatedEnables: Map<string, GatedEnable[]>;
  /** OT3-717: "quest:index" -> the sources that write the stage (scanner `writers`: `info:..` for
   *  a dialogue result, `script:<id>` for a script), and for each stageEnables target the sources
   *  that make that enable. Empty when the table predates `writers`: every listed enable is
   *  derived as before. phase/stageenable.ts stageEnableRefs. */
  stageWriters: Map<string, string[]>;
  stageEnableSources: Map<string, Map<string, Set<string>>>;
  /** Finding 1556: "quest:index" -> whom the dialogue line that writes the stage places elsewhere or takes away itself. */
  stageActs: Map<string, StageAct[]>;
}
/** `to`: PositionCell's or Position's own arguments (x, y, z, angle, cell name); AddItem's: item, count. `sources`: the lines that do exactly this. */
export interface StageAct { op: 'move' | 'disable' | 'additem'; target: string; to?: string[]; sources: Set<string> }

export type JournalCmp = 'ge' | 'gt' | 'eq' | 'lt' | 'le' | 'ne';
export interface JournalCond { quest: string; cmp: JournalCmp; value: number }
export interface GatedEnable { target: string; stage: string; script: string; when: JournalCond[];
  /** OT3-794: derived from a base self-disable (baseSelfDisablers): the script's own Enable of its
   *  object under the complement of the Disable's gate. The phase-refs row lists no stage for it
   *  (the scan gave the Enable none), so the one placed ref of the target is taken. */
  selfBase?: true;
  /** Finding 1414: what the same lines hide in its place (rigmorDoorScript: the old door of the hut), when that has no
   *  script of its own to do it. */
  hides?: string[];
  /** Finding 1001: hidden by their own script, shown again only by a dialogue line outside every stage. */
  shownByLine?: true;
  /** Finding 1648: the script shows the object it is on, so every placed copy of the record shows itself. */
  own?: true;
  /** Finding 2205: while the gate holds nothing hides the target, so a `disabled` fact is an old one: the join goes over it. */
  staleOff?: true }
const CMPS = new Set<JournalCmp>(['ge', 'gt', 'eq', 'lt', 'le', 'ne']);
/** OT3-794: a non-empty `when` of GetJournalIndex `lt` comparisons with positive values only: it
 *  holds on a fresh journal (every quest at 0). */
function freshJournalGate(when: unknown): boolean {
  if (!Array.isArray(when) || when.length === 0) return false;
  return (when as { quest?: unknown; cmp?: unknown; value?: unknown }[]).every((c) =>
    typeof c?.quest === 'string' && c.cmp === 'lt' && typeof c.value === 'number' && Number.isFinite(c.value) && c.value > 0);
}

/** A `when` list of GetJournalIndex comparisons only (lowercased quests), else undefined. */
const besideKey = (script: string, stage: string, when: JournalCond[]): string => `${script.toLowerCase()}|${stage}|${JSON.stringify(when)}`;
function journalGate(when: unknown): JournalCond[] | undefined {
  if (!Array.isArray(when) || when.length === 0) return undefined;
  const out: JournalCond[] = [];
  for (const c of when as { quest?: unknown; cmp?: unknown; value?: unknown }[]) {
    if (typeof c?.quest !== 'string' || typeof c.cmp !== 'string' || !CMPS.has(c.cmp as JournalCmp)
      || typeof c.value !== 'number' || !Number.isFinite(c.value)) return undefined;
    out.push({ quest: c.quest.toLowerCase(), cmp: c.cmp as JournalCmp, value: c.value });
  }
  return out.some((c) => c.cmp === 'ge' || c.cmp === 'gt' || c.cmp === 'eq') ? out : undefined;
}

/** OT3-2004 (finding 764): the journal conditions among what an Enable asks beside its `when`
 *  (scanner `also`), or undefined when it asks for more than the journal can answer: an hour, a
 *  timer, a distance, a global (a choice; the roll of Carnius's place comes a frame after the
 *  stage). `atStart`: a global whose start value passes is let through (a script's first run). */
function journalAlso(also: unknown, atStart = false): JournalCond[] | undefined {
  if (also === undefined) return [];
  if (!Array.isArray(also)) return undefined;
  const out: JournalCond[] = [];
  for (const c of also as { quest?: unknown; cmp?: unknown; value?: unknown; global?: unknown; start?: unknown }[]) {
    if (atStart && typeof c?.global === 'string' && c.start === true) continue;
    if (typeof c?.quest !== 'string' || !CMPS.has(c.cmp as JournalCmp) || typeof c.value !== 'number' || !Number.isFinite(c.value)) return undefined;
    out.push({ quest: c.quest.toLowerCase(), cmp: c.cmp as JournalCmp, value: c.value });
  }
  return out;
}

/** The scanner ops a capture kind may appear as. */
const KIND_OPS: Partial<Record<CaptureEvent['kind'], string[]>> = {
  disable: ['disable'], enable: ['enable'], setdelete: ['delete', 'disable'], kill: ['kill'], move: ['move'],
  lock: ['lock'], unlock: ['unlock'], additem: ['additem'], removeitem: ['removeitem'],
};

type Eff = { op?: unknown; target?: unknown; implicit?: unknown; site?: unknown; unresolved?: unknown; when?: unknown; also?: unknown; via?: unknown; character?: unknown; source?: unknown; cmd?: unknown; args?: unknown; said?: unknown; later?: unknown };
const none = (v: unknown): boolean => v === undefined || (Array.isArray(v) && v.length === 0);
const SITE_SCRIPT = /^script:(.+):\d+$/;
/** Finding 2685: a row of `carried`, checked. */
export interface CarriedRow { give: Record<number, number>; back: Record<number, string[]> }
function carriedRow(v: unknown): CarriedRow | undefined {
  const { give, back } = (v && typeof v === 'object' ? v : {}) as { give?: unknown; back?: unknown };
  const at = (o: unknown): [string, unknown][] => Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {}).filter(([i]) => /^\d+$/.test(i)).slice(0, 16);
  const out: CarriedRow = { give: {}, back: {} };
  for (const [i, n] of at(give)) if (typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 10_000) out.give[Number(i)] = n;
  for (const [i, who] of at(back)) out.back[Number(i)] = (Array.isArray(who) ? who : []).filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64).slice(0, 8).map((x) => x.toLowerCase());
  return Object.keys(out.give).length > 0 && Object.keys(out.back).length > 0 ? out : undefined;
}
export function buildEffectTables(effects: { stages?: Record<string, Eff[]>; unattributed?: Eff[]; writers?: Record<string, unknown> },
  quests?: Record<string, { stages?: unknown; unlisted?: unknown; alternatives?: unknown; topics?: unknown; maps?: unknown; asked?: unknown; carried?: unknown; standing?: unknown; thanks?: unknown; views?: unknown; globals?: unknown; branches?: unknown; choices?: unknown; chains?: unknown; items?: unknown; found?: unknown; handIn?: unknown; fell?: unknown; spells?: unknown; raises?: unknown; likes?: unknown; sky?: unknown; creditLocals?: unknown; scripts?: unknown; dreams?: unknown; body?: unknown; journey?: unknown; slips?: unknown; roads?: unknown; onlyFor?: unknown; pick?: unknown; byDeath?: unknown; unwritten?: unknown; clock?: unknown; ownDeaths?: unknown; endings?: unknown }>): EffectTables {
  const byOpTarget = new Map<string, Listing[]>();
  const stagesSeen = new Map<string, Set<number>>();
  const selfToggles = new Set<string>();
  const refToggles = new Set<string>();
  const baseSelfDisablers = new Set<string>();
  const baseSelfDisabled = new Set<string>();
  // OT3-794: per "script|target", the fresh-journal gate of a base self-disable, and the script's
  // own ungated Enable of the same target (it follows the gate's early return: skaalwere1Script).
  const selfDisableGate = new Map<string, JournalCond[]>();
  const selfEnable = new Set<string>();
  const selfDisableLater = new Map<string, JournalCond[]>(); // finding 1001: the same script's Disables past a later stage
  const lineEnabled = new Set<string>(); // finding 1001: records a dialogue line outside every stage enables
  const metAt = new Map<string, JournalCond>(); // finding 2587: a script shows its object at exactly this stage, and asks for more than the journal
  const stageEnables = new Map<string, string[]>();
  const stageEnableSources = new Map<string, Map<string, Set<string>>>();
  const stageWriters = new Map<string, string[]>();
  const stageActs = new Map<string, StageAct[]>();
  for (const [k, v] of Object.entries(effects.writers ?? {})) {
    if (!Array.isArray(v)) continue;
    const ws = v.filter((w): w is string => typeof w === 'string' && w.length > 0 && w.length <= 256).map((w) => w.toLowerCase());
    if (ws.length > 0) stageWriters.set(k.toLowerCase(), ws);
  }
  const unlistedStages = new Map<string, Set<number>>();
  const stageAlternatives = new Map<string, Set<string>>();
  const stageTopics = new Map<string, string[]>();
  const stageMaps = new Map<string, string[]>();
  const stageAsked = new Map<string, string[]>();
  const stageStanding = new Map<string, StageStanding>();
  const stageGlobals = new Map<string, StageGlobals>();
  const stageItems = new Map<string, Record<string, number>>();
  const stageFound = new Map<string, string[]>();
  const stageHandIn = new Map<string, Record<string, number>>();
  const stageFell = new Map<string, Record<string, number>>();
  const carriedGold = new Map<string, CarriedRow>();
  const stageSpells = new Map<string, { add: string[]; remove: string[] }>();
  const stageRaises = new Map<string, Record<string, number>>();
  const stageViews = new Map<string, ViewLine[]>();
  const stageLikes = new Map<string, number>();
  const stageThanks = new Map<string, Road[]>();
  const stageSky = new Map<string, StageSky[]>();
  const stageLocals = new Map<string, string[]>();
  const stageScripts = new Map<string, string[]>();
  const questFinishing = new Map<string, Set<number>>();
  const choiceStages = new Map<string, Set<number>>();
  const deathEndings = new Map<string, Set<number>>();
  const dreamStages = new Map<string, Set<number>>();
  const bodyStages = new Map<string, Set<number>>();
  const journeyStages = new Map<string, Set<number>>();
  const slipStages = new Map<string, Set<number>>();
  const roadStages = new Map<string, Set<number>>();
  const unwrittenStages = new Map<string, Set<number>>();
  const pickStages = new Map<string, Set<number>>();
  const sexStages = new Map<string, 'female' | 'male'>();
  const clockStages = new Map<string, string>();
  const ownDeaths = new Set<string>();
  const endingGroups = new Map<string, number[][]>();
  const choiceGroups = new Map<string, number[][]>();
  const finishChains = new Map<string, Map<number, Set<number>>>();
  const gatedEnables = new Map<string, GatedEnable[]>();
  const gatedSeen = new Set<string>();
  const hidBeside = new Map<string, Set<string>>(), ownToggled = new Set<string>(), selfShown = new Set<GatedEnable>(); // finding 1414
  const add = (e: Eff, l: Listing) => {
    if (typeof e?.op !== 'string' || typeof e.target !== 'string') return;
    const op = e.op.toLowerCase();
    if (op === 'enable' && l.quest !== undefined && l.index !== undefined && e.implicit !== true && e.character !== true
      && e.unresolved === undefined && none(e.when) && none(e.via)) {
      const sk = `${l.quest}:${l.index}`, id = e.target.toLowerCase();
      const a = stageEnables.get(sk);
      if (!a) stageEnables.set(sk, [id]); else if (!a.includes(id)) a.push(id);
      if (typeof e.source === 'string') {
        let bt = stageEnableSources.get(sk);
        if (!bt) stageEnableSources.set(sk, (bt = new Map()));
        let ss = bt.get(id);
        if (!ss) bt.set(id, (ss = new Set()));
        ss.add(e.source.toLowerCase());
      }
    }
    // An item only where the line names whom or what gets it: what the speaker takes from the player is no loss (finding 1558).
    if ((op === 'move' || op === 'disable' || (op === 'additem' && e.implicit !== true)) && l.quest !== undefined && l.index !== undefined && e.character !== true && e.unresolved === undefined
      && none(e.when) && none(e.via) && none(e.also) && typeof e.source === 'string' && e.source.startsWith('info:') && e.target.toLowerCase() !== 'player') {
      const to = op !== 'disable' && Array.isArray(e.args) ? e.args.map((x) => String(x).toLowerCase()) : undefined;
      if (op === 'disable' || (op === 'additem' && to?.[0] && Number.isInteger(Number(to[1])) && Number(to[1]) > 0) || (op === 'move' && to && (e.cmd === 'positioncell' || e.cmd === 'position') && to.length >= 4 && to.slice(0, 4).every((x) => Number.isFinite(Number(x))))) {
        const sk = `${l.quest}:${l.index}`, target = e.target.toLowerCase(), all = stageActs.get(sk) ?? [];
        const same = all.find((a) => a.op === op && a.target === target && a.to?.join('|') === to?.join('|'));
        if (same) same.sources.add(e.source.toLowerCase());
        else stageActs.set(sk, [...all, { op, target, ...(to ? { to } : {}), sources: new Set([e.source.toLowerCase()]) }]);
      }
    }
    if (e.implicit === true && (op === 'enable' || op === 'disable')) ownToggled.add(e.target.toLowerCase());
    if (op === 'disable' && l.quest !== undefined && l.index !== undefined && e.implicit !== true && e.character !== true && e.unresolved === undefined
      && none(e.via) && none(e.also) && typeof e.site === 'string' && SITE_SCRIPT.test(e.site) && journalGate(e.when)) {
      const k = besideKey(SITE_SCRIPT.exec(e.site)![1]!, `${l.quest}:${l.index}`, journalGate(e.when)!);
      hidBeside.set(k, (hidBeside.get(k) ?? new Set()).add(e.target.toLowerCase()));
    }
    if (op === 'enable' && l.quest !== undefined && l.index !== undefined && e.character !== true && e.unresolved === undefined
      && none(e.via) && typeof e.site === 'string') {
      const m = SITE_SCRIPT.exec(e.site);
      const own = m ? journalGate(e.when) : undefined;
      const also = own && journalAlso(e.also); // OT3-2004: only when the journal is all the script asks
      if (m && own?.length === 1 && own[0]!.cmp === 'eq' && !also && e.implicit === true) metAt.set(`${m[1]!.toLowerCase()}|${e.target.toLowerCase()}`, own[0]!);
      if (m && own && also) {
        const gate = [...own, ...also];
        const g: GatedEnable = { target: e.target.toLowerCase(), stage: `${l.quest}:${l.index}`, script: m[1]!.toLowerCase(), when: gate, ...(e.implicit === true ? { own: true as const } : {}) };
        const k = `${g.script}|${g.target}|${g.stage}|${JSON.stringify(gate)}`;
        if (!gatedSeen.has(k)) {
          gatedSeen.add(k);
          if (e.implicit === true) selfShown.add(g);
          for (const q of new Set(gate.map((c) => c.quest))) {
            const a = gatedEnables.get(q);
            if (!a) gatedEnables.set(q, [g]); else a.push(g);
          }
        }
      }
    }
    // Only with a target the scan placed in the world: those refs are in phase-refs.json, so the
    // server already treats their presence as per character. A script whose object the scan
    // could not find (`unresolved`) is left out: its toggle is still the shared world's.
    if (e.implicit === true && e.unresolved === undefined && (op === 'enable' || op === 'disable') && typeof e.site === 'string') {
      const m = SITE_SCRIPT.exec(e.site);
      if (m) selfToggles.add(m[1]!.toLowerCase());
    }
    // OT3-794: an implicit Disable whose gate holds on a fresh journal (every condition a journal `lt`).
    if (e.implicit === true && e.unresolved === undefined && op === 'disable' && none(e.via) && typeof e.site === 'string'
      && e.later !== true && freshJournalGate(e.when)) { // finding 1570 (`later`): a new game does not get there
      const m = SITE_SCRIPT.exec(e.site);
      if (m) {
        baseSelfDisablers.add(m[1]!.toLowerCase());
        baseSelfDisabled.add(e.target.toLowerCase());
        const k = `${m[1]!.toLowerCase()}|${e.target.toLowerCase()}`;
        if (!selfDisableGate.has(k)) selfDisableGate.set(k, (e.when as JournalCond[]).map((c) => ({ quest: c.quest.toLowerCase(), cmp: c.cmp, value: c.value })));
      }
    }
    if (e.implicit === true && e.unresolved === undefined && op === 'disable' && none(e.via) && typeof e.site === 'string' && Array.isArray(e.when)
      && e.when.length === 1 && (e.when as JournalCond[])[0]!.cmp === 'ge') {
      const m = SITE_SCRIPT.exec(e.site), c = (e.when as JournalCond[])[0]!;
      const k = m ? `${m[1]!.toLowerCase()}|${e.target.toLowerCase()}` : '';
      if (m) selfDisableLater.set(k, [...(selfDisableLater.get(k) ?? []), { quest: c.quest.toLowerCase(), cmp: 'lt', value: c.value }]);
    }
    if (l.quest === undefined && e.implicit !== true && e.unresolved === undefined && op === 'enable' && none(e.when) && none(e.via)
      && typeof e.source === 'string' && e.source.startsWith('info:')) lineEnabled.add(e.target.toLowerCase());
    if (e.implicit === true && e.unresolved === undefined && op === 'enable' && none(e.when) && none(e.via) && typeof e.site === 'string') {
      const m = SITE_SCRIPT.exec(e.site);
      if (m && journalAlso(e.also, true)) selfEnable.add(`${m[1]!.toLowerCase()}|${e.target.toLowerCase()}`); // OT3-2004: Gavis Velas waits for his brother's death
    }
    // OT3-665: the same for a script's explicit toggle of ANOTHER ref by name (a controller script
    // enabling its quest's NPC): keyed by the pair, so only that script's toggle of that record.
    if (e.implicit !== true && e.character !== true && e.unresolved === undefined && (op === 'enable' || op === 'disable')
      && typeof e.site === 'string') {
      const m = SITE_SCRIPT.exec(e.site);
      if (m) refToggles.add(`${m[1]!.toLowerCase()}|${e.target.toLowerCase()}`);
    }
    const k = `${op}|${e.target.toLowerCase()}`, to = op === 'move' && Array.isArray(e.args) && e.args.length >= 4 ? [Number(e.args[0]), Number(e.args[1])] as [number, number] : undefined;
    if (to && to.every(Number.isFinite)) l = { ...l, to };
    let a = byOpTarget.get(k);
    if (!a) byOpTarget.set(k, (a = []));
    a.push(l);
  };
  for (const [key, list] of Object.entries(effects.stages ?? {})) {
    const at = key.lastIndexOf(':');
    const quest = key.slice(0, at).toLowerCase();
    const index = Number(key.slice(at + 1));
    if (at <= 0 || !Number.isFinite(index)) continue;
    let s = stagesSeen.get(quest);
    if (!s) stagesSeen.set(quest, (s = new Set()));
    s.add(index);
    for (const e of Array.isArray(list) ? list : []) add(e, { quest, index });
  }
  for (const e of Array.isArray(effects.unattributed) ? effects.unattributed : []) {
    const said = e?.said === undefined ? undefined : journalAlso(e.said);
    add(e, said?.length ? { said } : {});
  }
  for (const g of selfShown) { // finding 1414: a script that finds its own object shown leaves both lines out
    const beside = [...(hidBeside.get(besideKey(g.script, g.stage, g.when)) ?? [])].filter((x) => x !== g.target && !ownToggled.has(x));
    if (beside.length > 0) g.hides = beside;
  }
  // OT3-794: THE OTHER HALF OF A BASE SELF-DISABLE. skaalwere1Script hides its wolf below
  // BM_SkaalAttack 10 and, past that, Enables it once (doOnce). A character who first loads the
  // village at stage 10 runs that Enable on a wolf its engine still shows (the content default),
  // so nothing is reported, and the base the server holds (disabled) hid the wolf from them for
  // good (s723 on cd895b59: "sv-a does not see bm_werewolf_skaal1a3"). The Enable is filed as a
  // gated enable under the complement of the Disable's gate (one `lt v` condition: `ge v`), so the
  // stage write (and a join past it) derives the character's `enabled` fact.
  // FINDING 1001: A PERSON ONLY A LINE BRINGS BACK. almaScript hides Almalexia below TR_MazedBand 90 and has no
  // Enable; Gavas Drin's "speak with her directly" has it, a line no stage writes with and that he says only below
  // 100. A friend credited with 90 and 100 never heard it and never could: hidden in their world for good. Vanilla
  // shows her at 90 to whoever first enters the chapel then (nothing had hidden her yet), so the gate alone gives her
  // here too, until her script's later Disable (TR_SothaSil 70).
  for (const [k, gate] of selfDisableGate) {
    const [script, target] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
    const byLine = !selfEnable.has(k) && lineEnabled.has(target);
    if ((!selfEnable.has(k) && !byLine) || gate.length !== 1) continue;
    const c = gate[0]!;
    const g: GatedEnable = { target, stage: `${c.quest}:${c.value}`, script, selfBase: true, ...(byLine ? { shownByLine: true as const } : {}),
      when: [{ quest: c.quest, cmp: 'ge', value: c.value }, ...(byLine ? selfDisableLater.get(k) ?? [] : [])] };
    const key = `${g.script}|${g.target}|${g.stage}|${JSON.stringify(g.when)}`;
    if (gatedSeen.has(key)) continue;
    gatedSeen.add(key);
    const a = gatedEnables.get(c.quest);
    if (!a) gatedEnables.set(c.quest, [g]); else a.push(g);
  }
  // FINDING 2587: SHOWN AT EXACTLY ONE STAGE, AND AT AN HOUR. Toralf and his five men hide below CO_13a 10 and show themselves at 10 between eight
  // and ten in the evening, never at 20. Whoever writes 20 has met them; a friend credited with it may not have, and they were hidden in that
  // world for good: nobody to arm, to question or to fight. At the stage itself the hour is still the script's (764). Past it they are the
  // character's, until the stage their own script writes (40, all six dead).
  for (const [k, at] of metAt) {
    const gate = selfDisableGate.get(k), [script, target] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
    if (gate?.length !== 1 || gate[0]!.quest !== at.quest || gate[0]!.value > at.value) continue;
    const own = [...stageWriters].filter(([s, by]) => s.startsWith(`${at.quest}:`) && by.includes(`script:${script}`)).map(([s]) => Number(s.slice(at.quest.length + 1)));
    const until = Math.min(...own.filter((i) => i > at.value));
    const g: GatedEnable = { target, stage: `${at.quest}:${at.value}`, script, selfBase: true,
      when: [{ quest: at.quest, cmp: 'gt', value: at.value }, ...(Number.isFinite(until) ? [{ quest: at.quest, cmp: 'lt' as const, value: until }] : [])] };
    gatedEnables.set(at.quest, [...(gatedEnables.get(at.quest) ?? []), g]);
  }
  // FINDING 2205: ALMALEXIA IN THE CLOCKWORK CITY SHOWS HERSELF ONLY TO WHO COMES WITHIN 240 UNITS BELOW TR_SothaSil 70, and 70 is written as
  // her speech ends. A friend who stood further off is credited with it, and their own Sotha_Alma returns at 70: she was hidden in their
  // world for good, her death was the leader's alone, and her body has the Mazed Band, the only way out. So 70 gives her, at the
  // next login too: from 70 on nothing hides her, so a `disabled` fact of theirs is from before (`staleOff`).
  const alma: GatedEnable = { target: 'almalexia_warrior', stage: 'tr_sothasil:70', script: 'sotha_alma', selfBase: true, staleOff: true,
    when: [{ quest: 'tr_sothasil', cmp: 'ge', value: 70 }, { quest: 'tr_sothasil', cmp: 'lt', value: 100 }] };
  gatedEnables.set('tr_sothasil', [...(gatedEnables.get('tr_sothasil') ?? []), alma]);
  for (const [q, row] of Object.entries(quests ?? {})) {
    if (Array.isArray(row?.unlisted)) {
      const u = new Set(row.unlisted.filter((i): i is number => typeof i === 'number' && Number.isFinite(i)));
      if (u.size > 0) unlistedStages.set(q.toLowerCase(), u);
    }
    if (Array.isArray(row?.alternatives)) {
      const alt = new Set<string>();
      for (const p of row.alternatives) {
        if (!Array.isArray(p) || p.length !== 2 || !p.every((i) => typeof i === 'number' && Number.isFinite(i))) continue;
        alt.add(`${p[0]}:${p[1]}`); alt.add(`${p[1]}:${p[0]}`);
      }
      if (alt.size > 0) stageAlternatives.set(q.toLowerCase(), alt);
    }
    if (row?.topics && typeof row.topics === 'object' && !Array.isArray(row.topics)) {
      for (const [i, list] of Object.entries(row.topics as Record<string, unknown>)) {
        if (!/^-?\d+$/.test(i) || !Array.isArray(list)) continue;
        const ts = list.filter((t): t is string => typeof t === 'string' && t.length > 0 && t.length <= 64).map((t) => t.toLowerCase());
        if (ts.length > 0) stageTopics.set(`${q.toLowerCase()}:${Number(i)}`, ts.slice(0, 64)); // finding 470: retail's longest is 39 (IC_Guide 2)
      }
    }
    if (row?.maps && typeof row.maps === 'object' && !Array.isArray(row.maps)) {
      for (const [i, list] of Object.entries(row.maps as Record<string, unknown>)) {
        if (!/^-?\d+$/.test(i) || !Array.isArray(list)) continue;
        const ns = list.filter((n): n is string => typeof n === 'string' && n.length > 0 && n.length <= 64).map((n) => n.toLowerCase());
        if (ns.length > 0) stageMaps.set(`${q.toLowerCase()}:${Number(i)}`, ns.slice(0, 64));
      }
    }
    if (row?.asked && typeof row.asked === 'object' && !Array.isArray(row.asked)) {
      for (const [i, list] of Object.entries(row.asked as Record<string, unknown>)) {
        if (!/^-?\d+$/.test(i) || !Array.isArray(list)) continue;
        const ts = list.filter((t): t is string => typeof t === 'string' && t.length > 0).map((t) => t.toLowerCase());
        if (ts.length > 0 && ts.length === list.length) stageAsked.set(`${q.toLowerCase()}:${Number(i)}`, ts);
      }
    }
    if (row?.standing && typeof row.standing === 'object' && !Array.isArray(row.standing)) {
      for (const [i, v] of Object.entries(row.standing as Record<string, unknown>)) {
        if (!/^-?\d+$/.test(i) || !v || typeof v !== 'object') continue;
        const o = v as { rep?: unknown; raise?: unknown; join?: unknown; pardon?: unknown };
        const rep: Record<string, number> = {};
        if (o.rep && typeof o.rep === 'object' && !Array.isArray(o.rep)) {
          for (const [f, n] of Object.entries(o.rep as Record<string, unknown>)) {
            if (f.length > 0 && f.length <= 64 && typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 100) rep[f.toLowerCase()] = n;
          }
        }
        const raise = Array.isArray(o.raise) ? o.raise.filter((f): f is string => typeof f === 'string' && f.length > 0 && f.length <= 64).map((f) => f.toLowerCase()).slice(0, 20) : []; // once per rank (finding 621)
        // OT3-1063 (finding 088): the factions the stage's writers always join (PCJoinFaction).
        const join = Array.isArray(o.join) ? o.join.filter((f): f is string => typeof f === 'string' && f.length > 0 && f.length <= 64).map((f) => f.toLowerCase()).slice(0, 4) : [];
        if (Object.keys(rep).length > 0 || raise.length > 0 || join.length > 0 || o.pardon === true) stageStanding.set(`${q.toLowerCase()}:${Number(i)}`, { rep, raise, ...(join.length > 0 ? { join } : {}), ...(o.pardon === true ? { pardon: true } : {}) });
      }
    }
    if (row?.globals && typeof row.globals === 'object' && !Array.isArray(row.globals)) {
      const nums = (o: unknown): Record<string, number> => {
        const out: Record<string, number> = {};
        if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
        for (const [g, n] of Object.entries(o as Record<string, unknown>).slice(0, 8)) {
          if (g.length > 0 && g.length <= 64 && typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= 100_000) out[g.toLowerCase()] = n;
        }
        return out;
      };
      for (const [i, v] of Object.entries(row.globals as Record<string, unknown>)) {
        if (!/^-?\d+$/.test(i) || !v || typeof v !== 'object') continue;
        const set = nums((v as { set?: unknown }).set), add = nums((v as { add?: unknown }).add), need = nums((v as { need?: unknown }).need);
        const needs = Object.keys(need).length > 0;
        const side = Object.fromEntries(Object.entries(((v as { side?: unknown }).side ?? {}) as Record<string, unknown>).slice(0, 8)
          .map(([g, may]) => [g.toLowerCase(), Array.isArray(may) ? may.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : []] as const).filter(([, may]) => may.length > 0));
        const sided = Object.keys(side).length > 0;
        if (needs || sided || Object.keys(set).length > 0 || Object.keys(add).length > 0) stageGlobals.set(`${q.toLowerCase()}:${Number(i)}`, { set, add, ...(needs ? { need } : {}), ...(sided ? { side } : {}) });
      }
    }
    if (row?.items && typeof row.items === 'object' && !Array.isArray(row.items)) {
      for (const [i, v] of Object.entries(row.items as Record<string, unknown>)) {
        if (!/^-?\d+$/.test(i) || !v || typeof v !== 'object' || Array.isArray(v)) continue;
        const out: Record<string, number> = {};
        for (const [id, n] of Object.entries(v as Record<string, unknown>).slice(0, 16)) {
          if (id.length > 0 && id.length <= 64 && id.toLowerCase() !== 'gold_001' && typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 100) out[id.toLowerCase()] = n;
        }
        if (Object.keys(out).length > 0) stageItems.set(`${q.toLowerCase()}:${Number(i)}`, out);
      }
    }
    if (row?.handIn && typeof row.handIn === 'object' && !Array.isArray(row.handIn)) { // finding 1620
      for (const [i, v] of Object.entries(row.handIn as Record<string, unknown>)) {
        const items = Object.entries(v && typeof v === 'object' ? v as Record<string, unknown> : {}).slice(0, 8)
          .filter((e): e is [string, number] => e[0].length > 0 && e[0].length <= 64 && typeof e[1] === 'number' && Number.isInteger(e[1]) && e[1] > 0 && e[1] <= 100);
        if (/^-?\d+$/.test(i) && items.length > 0) stageHandIn.set(`${q.toLowerCase()}:${Number(i)}`, Object.fromEntries(items.map(([id, n]) => [id.toLowerCase(), n])));
      }
    }
    const carried = carriedRow(row?.carried); // finding 2685
    if (carried) carriedGold.set(q.toLowerCase(), carried);
    if (row?.found && typeof row.found === 'object' && !Array.isArray(row.found)) { // finding 1601
      for (const [i, v] of Object.entries(row.found as Record<string, unknown>)) {
        const ids = (Array.isArray(v) ? v : []).filter((n): n is string => typeof n === 'string' && n.length > 0 && n.length <= 64).slice(0, 8).map((n) => n.toLowerCase());
        if (/^-?\d+$/.test(i) && ids.length > 0) stageFound.set(`${q.toLowerCase()}:${Number(i)}`, ids);
      }
    }
    if (row?.fell && typeof row.fell === 'object' && !Array.isArray(row.fell)) { // finding 1800
      for (const [i, v] of Object.entries(row.fell as Record<string, unknown>)) {
        const out = Object.fromEntries(Object.entries((v ?? {}) as Record<string, unknown>).slice(0, 8)
          .filter((e): e is [string, number] => e[0].length > 0 && e[0].length <= 64 && Number.isInteger(e[1]) && Number(e[1]) > 0 && Number(e[1]) <= 100).map(([who, n]) => [who.toLowerCase(), n]));
        if (/^-?\d+$/.test(i) && Object.keys(out).length > 0) stageFell.set(`${q.toLowerCase()}:${Number(i)}`, out);
      }
    }
    if (row?.spells && typeof row.spells === 'object' && !Array.isArray(row.spells)) { // OT3-1063 (finding 109)
      const ids = (v: unknown): string[] => (Array.isArray(v) ? v : []).filter((n): n is string => typeof n === 'string' && n.length > 0 && n.length <= 64).slice(0, 8).map((n) => n.toLowerCase());
      for (const [i, v] of Object.entries(row.spells as Record<string, unknown>)) {
        if (!/^-?\d+$/.test(i) || !v || typeof v !== 'object' || Array.isArray(v)) continue;
        const add = ids((v as { add?: unknown }).add), remove = ids((v as { remove?: unknown }).remove);
        if (add.length > 0 || remove.length > 0) stageSpells.set(`${q.toLowerCase()}:${Number(i)}`, { add, remove });
      }
    }
    if (row?.raises && typeof row.raises === 'object' && !Array.isArray(row.raises)) { // finding 736
      for (const [i, v] of Object.entries(row.raises as Record<string, unknown>)) {
        if (!/^-?\d+$/.test(i) || !v || typeof v !== 'object' || Array.isArray(v)) continue;
        const out: Record<string, number> = {};
        for (const [k, n] of Object.entries(v as Record<string, unknown>).slice(0, 8)) {
          if (/^(reputation|(attributes|skills):[a-z]{1,32})$/.test(k) && typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 20) out[k] = n;
        }
        if (Object.keys(out).length > 0) stageRaises.set(`${q.toLowerCase()}:${Number(i)}`, out);
      }
    }
    if (row?.views && typeof row.views === 'object' && !Array.isArray(row.views)) { // finding 2745
      for (const [i, v] of Object.entries(row.views as Record<string, unknown>)) {
        if (/^-?\d+$/.test(i) && Array.isArray(v) && v.length > 0 && v.length <= 64 && v.every(isViewLine)) stageViews.set(`${q.toLowerCase()}:${Number(i)}`, v);
      }
    }
    if (row?.likes && typeof row.likes === 'object' && !Array.isArray(row.likes)) { // finding 2686
      for (const [i, n] of Object.entries(row.likes as Record<string, unknown>)) {
        if (/^-?\d+$/.test(i) && typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 100) stageLikes.set(`${q.toLowerCase()}:${Number(i)}`, n);
      }
    }
    if (row?.thanks && typeof row.thanks === 'object' && !Array.isArray(row.thanks)) { // finding 2744
      for (const [i, v] of Object.entries(row.thanks as Record<string, unknown>)) {
        if (/^-?\d+$/.test(i) && Array.isArray(v) && v.length > 0 && v.every(isRoad)) stageThanks.set(`${q.toLowerCase()}:${Number(i)}`, v.slice(0, 64));
      }
    }
    if (row?.sky && typeof row.sky === 'object' && !Array.isArray(row.sky)) { // finding 1000
      const pct = (n: unknown): boolean => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 100;
      for (const [i, v] of Object.entries(row.sky as Record<string, unknown>)) {
        if (!/^-?\d+$/.test(i) || !Array.isArray(v)) continue;
        const out: StageSky[] = [];
        for (const r of v.slice(0, 4) as Array<{ region?: unknown; chances?: unknown; current?: unknown } | null>) {
          if (typeof r?.region !== 'string' || r.region.length === 0 || r.region.length > 64) continue;
          const chances = Array.isArray(r.chances) && r.chances.length > 0 && r.chances.length <= 10 && r.chances.every(pct) ? r.chances as number[] : undefined;
          const current = pct(r.current) && (r.current as number) < 10 ? r.current as number : undefined;
          if (chances || current !== undefined) out.push({ region: r.region.toLowerCase(), ...(chances ? { chances } : {}), ...(current !== undefined ? { current } : {}) });
        }
        if (out.length > 0) stageSky.set(`${q.toLowerCase()}:${Number(i)}`, out);
      }
    }
    if (row?.creditLocals && typeof row.creditLocals === 'object' && !Array.isArray(row.creditLocals)) {
      for (const [i, v] of Object.entries(row.creditLocals as Record<string, unknown>)) {
        if (!/^-?\d+$/.test(i) || !Array.isArray(v)) continue;
        const names = v.filter((n): n is string => typeof n === 'string' && n.length > 0 && n.length <= 64).slice(0, 8).map((n) => n.toLowerCase());
        if (names.length > 0) stageLocals.set(`${q.toLowerCase()}:${Number(i)}`, names);
      }
    }
    if (row?.scripts && typeof row.scripts === 'object' && !Array.isArray(row.scripts)) {
      for (const [i, v] of Object.entries(row.scripts as Record<string, unknown>)) {
        if (!/^-?\d+$/.test(i) || !Array.isArray(v)) continue;
        const ids = v.filter((n): n is string => typeof n === 'string' && /^[a-z0-9_]{1,32}$/i.test(n)).slice(0, 8).map((n) => n.toLowerCase());
        if (ids.length > 0) stageScripts.set(`${q.toLowerCase()}:${Number(i)}`, ids);
      }
    }
    if (Array.isArray(row?.branches)) {
      // OT3-1063 (finding 093): the finishing stages, and which of them are a choice.
      const fin = new Set((row.branches as unknown[]).filter((i): i is number => typeof i === 'number' && Number.isFinite(i)));
      if (fin.size > 0) {
        const ql = q.toLowerCase();
        questFinishing.set(ql, fin);
        const valuesOf = new Map<string, Map<number, number[]>>();
        for (const i of fin) {
          for (const [g, v] of Object.entries(stageGlobals.get(`${ql}:${i}`)?.set ?? {})) {
            let m = valuesOf.get(g);
            if (!m) valuesOf.set(g, (m = new Map()));
            const at = m.get(v);
            if (at) at.push(i); else m.set(v, [i]);
          }
        }
        const choice = new Set<number>();
        for (const m of valuesOf.values()) if (m.size > 1) for (const list of m.values()) for (const i of list) choice.add(i);
        // OT3-1063 (finding 505): so is one that hinges on a death a lower ending does not need (TT_CuringTouch 200):
        // the one who died is the writer's own copy, and the member's may be alive.
        if (Array.isArray(row.byDeath)) for (const i of row.byDeath as unknown[]) if (typeof i === 'number' && fin.has(i)) {
          choice.add(i);
          (deathEndings.get(ql) ?? deathEndings.set(ql, new Set()).get(ql)!).add(i);
        }
        // OT3-1063 (finding 094): an ending written by one answer of a dialogue Choice is a choice too.
        if (Array.isArray(row.choices)) {
          const groups: number[][] = [];
          for (const g of row.choices as unknown[]) {
            if (!Array.isArray(g)) continue;
            const idx = g.filter((i): i is number => typeof i === 'number' && Number.isFinite(i));
            if (idx.length < 2) continue;
            groups.push(idx);
            for (const i of idx) if (fin.has(i)) choice.add(i);
          }
          if (groups.length > 0) choiceGroups.set(ql, groups);
        }
        if (row.chains && typeof row.chains === 'object') {
          const m = new Map<number, Set<number>>();
          for (const [a, list] of Object.entries(row.chains as Record<string, unknown>)) {
            if (!/^-?\d+$/.test(a) || !Array.isArray(list)) continue;
            const next = new Set(list.filter((i): i is number => typeof i === 'number' && Number.isFinite(i)));
            if (next.size > 0) m.set(Number(a), next);
          }
          if (m.size > 0) finishChains.set(ql, m);
        }
        if (choice.size > 0) choiceStages.set(ql, choice);
      }
    }
    // Choice groups with no finishing stage (a quest with no QSTF record still has its picks).
    if (Array.isArray(row?.choices) && !choiceGroups.has(q.toLowerCase())) {
      const groups = (row.choices as unknown[]).filter(Array.isArray).map((g) => (g as unknown[]).filter((i): i is number => typeof i === 'number' && Number.isFinite(i))).filter((g) => g.length >= 2);
      if (groups.length > 0) choiceGroups.set(q.toLowerCase(), groups);
    }
    if (Array.isArray(row?.dreams)) { // OT3-1063 (finding 108)
      const d = new Set((row.dreams as unknown[]).filter((i): i is number => typeof i === 'number' && Number.isFinite(i)));
      if (d.size > 0) dreamStages.set(q.toLowerCase(), d);
    }
    if (Array.isArray(row?.body)) { // OT3-1063 (finding 110)
      const d = new Set((row.body as unknown[]).filter((i): i is number => typeof i === 'number' && Number.isFinite(i)));
      if (d.size > 0) bodyStages.set(q.toLowerCase(), d);
    }
    if (row?.clock && typeof row.clock === 'object' && !Array.isArray(row.clock)) { // finding 468
      for (const [i, id] of Object.entries(row.clock as Record<string, unknown>)) {
        if (/^-?\d+$/.test(i) && typeof id === 'string' && /^([a-z0-9_]{1,32}|\*)$/i.test(id)) clockStages.set(`${q.toLowerCase()}:${Number(i)}`, id.toLowerCase());
      }
    }
    if (Array.isArray(row?.endings)) { // finding 473
      const groups = (row.endings as unknown[]).filter(Array.isArray).map((g) => (g as unknown[]).filter((i): i is number => typeof i === 'number' && Number.isFinite(i))).filter((g) => g.length >= 2);
      if (groups.length > 0) endingGroups.set(q.toLowerCase(), groups);
    }
    if (Array.isArray(row?.ownDeaths)) for (const r of row.ownDeaths) if (typeof r === 'string' && r.length > 0 && r.length <= 64) ownDeaths.add(r.toLowerCase()); // finding 472
    if (Array.isArray(row?.journey)) { // OT3-1063 (finding 111)
      const d = new Set((row.journey as unknown[]).filter((i): i is number => typeof i === 'number' && Number.isFinite(i)));
      if (d.size > 0) journeyStages.set(q.toLowerCase(), d);
    }
    if (Array.isArray(row?.slips)) { // finding 1851
      const d = new Set((row.slips as unknown[]).filter((i): i is number => typeof i === 'number' && Number.isFinite(i)));
      if (d.size > 0) slipStages.set(q.toLowerCase(), d);
    }
    if (row?.roads && typeof row.roads === 'object' && !Array.isArray(row.roads)) { // finding 1856
      for (const [i, v] of Object.entries(row.roads as Record<string, unknown>)) {
        const d = new Set((Array.isArray(v) ? v as unknown[] : []).filter((x): x is number => typeof x === 'number' && Number.isFinite(x)));
        if (/^\d+$/.test(i) && d.size > 0) roadStages.set(`${q.toLowerCase()}:${Number(i)}`, d);
      }
    }
    if (row?.onlyFor && typeof row.onlyFor === 'object' && !Array.isArray(row.onlyFor)) { // finding 2292
      for (const [i, v] of Object.entries(row.onlyFor as Record<string, unknown>)) {
        if (/^\d+$/.test(i) && (v === 'female' || v === 'male')) sexStages.set(`${q.toLowerCase()}:${Number(i)}`, v);
      }
    }
    if (Array.isArray(row?.unwritten)) { // OT3-1063 (finding 503)
      const d = new Set((row.unwritten as unknown[]).filter((i): i is number => typeof i === 'number' && Number.isFinite(i)));
      if (d.size > 0) unwrittenStages.set(q.toLowerCase(), d);
    }
    if (Array.isArray(row?.pick)) { // OT3-1063 (finding 504)
      const d = new Set((row.pick as unknown[]).filter((i): i is number => typeof i === 'number' && Number.isFinite(i)));
      if (d.size > 0) pickStages.set(q.toLowerCase(), d);
    }
    if (!Array.isArray(row?.stages)) continue;
    let s = stagesSeen.get(q.toLowerCase());
    if (!s) stagesSeen.set(q.toLowerCase(), (s = new Set()));
    for (const i of row.stages) if (typeof i === 'number' && Number.isFinite(i)) s.add(i);
  }
  const questStages = new Map([...stagesSeen].map(([q, s]) => [q, [...s].sort((a, b) => a - b)]));
  return { byOpTarget, questStages, unlistedStages, stageAlternatives, stageTopics, stageAsked, stageMaps, stageStanding, stageGlobals, stageItems, stageFound, stageHandIn, carriedGold, stageFell, stageSpells, stageRaises, stageThanks, stageLikes, stageViews, stageSky, stageLocals, stageScripts, questFinishing, choiceStages, deathEndings, dreamStages, bodyStages, journeyStages, slipStages, roadStages, sexStages, unwrittenStages, pickStages, clockStages, ownDeaths, endingGroups, choiceGroups, finishChains, selfToggles, refToggles, baseSelfDisablers, baseSelfDisabled, stageEnables, gatedEnables, stageWriters, stageEnableSources, stageActs };
}

/** Finding 1000: one region's sky a stage gives: ModRegion's chances and ChangeWeather's weather, region lowercase. */
export interface StageSky { region: string; chances?: number[]; current?: number }

/** OT3-1063 (finding 086): faction id (lowercase) -> reputation added; factions raised one rank. */
/** `pardon` (finding 2374): whoever writes the stage has the price on their head taken off. */
export interface StageStanding { rep: Record<string, number>; raise: string[]; join?: string[]; pardon?: boolean }
/** `need` (finding 1271): what every line that writes the stage asks for, and no stage hands on.
 *  `side` (finding 1272): the story's side the stage belongs to, as the values of the global that keeps it. */
export interface StageGlobals { set: Record<string, number>; add: Record<string, number>; need?: Record<string, number>; side?: Record<string, number[]> }

export type EffectVerdict = 'staged' | 'near' | 'ungated' | 'unexpected';

/** Pure: what the tables say about (kind, target) for a character with this journal. */
export function judgeEffect(t: EffectTables, kind: CaptureEvent['kind'], target: string,
  journal: Record<string, number> | undefined): EffectVerdict {
  const j = new Map(Object.entries(journal ?? {}).map(([q, i]) => [q.toLowerCase(), i]));
  let best: EffectVerdict = 'unexpected';
  for (const op of KIND_OPS[kind] ?? []) {
    for (const l of t.byOpTarget.get(`${op}|${target.toLowerCase()}`) ?? []) {
      if (l.quest === undefined) { if (best === 'unexpected') best = 'ungated'; continue; }
      const have = j.get(l.quest);
      if (have !== undefined && have >= l.index!) return 'staged';
      const stages = t.questStages.get(l.quest) ?? [];
      const prev = stages.filter((s) => s < l.index!).pop();
      if (prev === undefined || (have !== undefined && have >= prev)) best = 'near';
    }
  }
  return best;
}

/** Findings 1182, 1183: does an effect of `causer`'s quest belong to a party member's own story too? Asked per quest, of the step
 *  the causer is at or about to take (a line may move somebody before it writes its stage):
 *  - the causer's last step with this effect is the member's as well: level with it, and no further on than the causer. Who
 *    is further on has it behind them, and what came later in their own story (she is back, he was sent on) stands;
 *  - the step is still to be written: a member who stands just before it, unless it is one that party credit leaves to each
 *    character (an answer, a dream, a journey). Once it is written credit has spoken: who is still behind takes it later.
 *  Finding 1646: a line that stands somebody up and writes no stage (Athyn Sarethi's assassins) is a member's too when their own
 *  journal, with the quest begun, has it said as well. What such a line takes away is not shared: they may have to speak to them.
 *  Finding 2310: two quests may move one person, each somewhere else (Raven Rock's smith: into his shop, into the mine). A move to a
 *  place the tables know (`to`) is the business of the quests that move them there; to any other place, of all of them, as before.
 *  OT3-3430: `held`: a step party credit keeps back from this member ([rules] partyHoldSteps). Adusamsi goes with the line that writes it, and
 *  the page may say that first: the friend would be sent for somebody who is gone. */
export function sharedEffect(t: EffectTables, kind: CaptureEvent['kind'], target: string, member: Record<string, number> | undefined, causer: Record<string, number> | undefined, to?: { x?: number; y?: number },
  held?: (quest: string, stage: number) => boolean): boolean {
  const lower = (r: Record<string, number> | undefined) => new Map(Object.entries(r ?? {}).map(([q, i]) => [q.toLowerCase(), i]));
  const m = lower(member), c = lower(causer);
  for (const op of KIND_OPS[kind] ?? []) {
    const byQuest = new Map<string, number[]>();
    const all = t.byOpTarget.get(`${op}|${target.toLowerCase()}`) ?? [], there = all.filter((l) => l.to && Math.abs(l.to[0] - (to?.x ?? NaN)) < 1 && Math.abs(l.to[1] - (to?.y ?? NaN)) < 1);
    for (const l of there.length > 0 ? there : all) {
      if (l.said && op === 'enable' && l.said.some((s) => m.has(s.quest)) && journalHolds(l.said, Object.fromEntries(m))) return true;
      if (l.quest !== undefined) byQuest.set(l.quest, [...(byQuest.get(l.quest) ?? []), l.index!]);
    }
    for (const [q, at] of byQuest) {
      const have = m.get(q), his = c.get(q) ?? 0;
      if (have === undefined) continue; // OT3-1479: a quest they never started
      const last = Math.max(...at.filter((i) => i <= his)); // -Infinity: none yet
      if (last >= 0 && have >= last && have <= his) return true;
      for (const i of at) {
        const prev = (t.questStages.get(q) ?? []).filter((s) => s < i).pop();
        if (i > his && have < i && (prev === undefined || (have >= prev && his >= prev))
          && ![t.choiceStages, t.dreamStages, t.bodyStages, t.journeyStages, t.slipStages, t.pickStages].some((own) => own?.get(q)?.has(i)) && held?.(q, i) !== true) return true;
      }
    }
  }
  return false;
}

/** Finding 1184: has this character's own quest come to the walk with `target` (at a stage that has them follow, or just before
 *  it: the order may land before its stage)? undefined = no stage the tables know has them follow. */
export function atWalk(t: EffectTables, target: string, journal: Record<string, number> | undefined): boolean | undefined {
  const j = new Map(Object.entries(journal ?? {}).map(([q, i]) => [q.toLowerCase(), i]));
  let known: boolean | undefined;
  for (const op of ['aifollow', 'aiescort']) {
    for (const l of t.byOpTarget.get(`${op}|${target.toLowerCase()}`) ?? []) {
      if (l.quest === undefined) continue;
      const have = j.get(l.quest);
      if (have !== undefined && have >= ((t.questStages.get(l.quest) ?? []).filter((s) => s < l.index!).pop() ?? 0)) return true;
      known = false;
    }
  }
  return known;
}

/** Finding 1600: the quests that have `target` follow or be escorted and go on after that. undefined = the tables know none
 *  (Sinnammu Mirpal: her walk is the last stage of one quest, her arrival a stage of another). */
export function walkQuests(t: EffectTables, target: string): Set<string> | undefined {
  const out = new Set<string>();
  for (const op of ['aifollow', 'aiescort']) for (const l of t.byOpTarget.get(`${op}|${target.toLowerCase()}`) ?? []) {
    if (l.quest !== undefined && (t.questStages.get(l.quest) ?? []).some((i) => i > l.index!)) out.add(l.quest);
  }
  return out.size > 0 ? out : undefined;
}

export interface EffectCheckDeps {
  mode: EffectCheckMode;
  /** Record ids always accepted (lowercased here). */
  allow: string[];
  tables: () => EffectTables | undefined;
  refId: (cellKey: string, refKey: string) => string | undefined;
  journal: (charId: string) => Record<string, number> | undefined;
  /** OT3-3430: is this step kept back from the character (quests.ts heldFor)? */
  held?: (charId: string, quest: string, stage: number) => boolean;
  /** Finding 2460: does this global script run for the character (their doc's `scripts`)? */
  runs?: (charId: string, script: string) => boolean;
}

export class EffectCheck {
  private allow: Set<string>;
  constructor(private deps: EffectCheckDeps) {
    this.allow = new Set(deps.allow.map((s) => s.toLowerCase()));
  }

  /** OT3-273: does an effect `causer`'s quest had belong to `charId`'s story too (sharedEffect)? Party sharing writes
   *  it to another member only when this holds. No tables, no target, or a gate the tables cannot
   *  pin to a stage: false (causer only).
   *  OT3-1479: an effect gated on a quest's first stage is shared only with a member whose
   *  journal holds that quest (party credit gave them the stage, or they had it): one who never
   *  started it got the Note to Amaya enabled in their own world by A's "orders" (A2_4 1), so
   *  finding 067's borrowed-use rule saw both worlds agree and B's read wrote A2_4 10. */
  applies(ev: CaptureEvent, charId: string, causer: string): boolean {
    const t = this.deps.tables();
    const target = this.deps.refId(ev.cellKey, ev.refKey)?.toLowerCase();
    if (!t || target === undefined || !KIND_OPS[ev.kind]) return false;
    // Finding 2460: a death that a day timer brings (clockStages) is each one's own while their character runs that timer: the friend
    // beside them rested, they did not, and the one who dies has errands for them until their own day is over. By the script, not by
    // the stage: the tables file the death under the line that starts the timer as well (MS_Warlords_a 30), which both have. Who a
    // timer only moves is shared: a friend who follows them sees their world, and would look for those in vain.
    const timer = ev.kind === 'kill' ? ev.script?.toLowerCase() : undefined;
    if (timer !== undefined && [...(t.clockStages?.values() ?? [])].includes(timer) && this.deps.runs?.(charId, timer) === true) return false;
    return sharedEffect(t, ev.kind, target, this.deps.journal(charId), this.deps.journal(causer), ev.kind === 'move' ? ev.args : undefined,
      (q, i) => this.deps.held?.(charId, q, i) === true);
  }

  /** Finding 1184: atWalk for the NPC at (`cellKey`, `refKey`). */
  atWalk(cellKey: string, refKey: string, charId: string): boolean | undefined {
    const t = this.deps.tables(), target = this.deps.refId(cellKey, refKey);
    return t && target !== undefined ? atWalk(t, target, this.deps.journal(charId)) : undefined;
  }

  /** Finding 1928: does their journal stand at the very stage whose line has this NPC follow? */
  orderedHere(cellKey: string, refKey: string, charId: string): boolean {
    const t = this.deps.tables(), target = this.deps.refId(cellKey, refKey)?.toLowerCase();
    const j = new Map(Object.entries(this.deps.journal(charId) ?? {}).map(([q, i]) => [q.toLowerCase(), i]));
    return t !== undefined && target !== undefined && ['aifollow', 'aiescort'].some((op) =>
      (t.byOpTarget.get(`${op}|${target}`) ?? []).some((l) => l.quest !== undefined && j.get(l.quest) === l.index));
  }

  /** Finding 1600: has the walk's own quest gone further for `a`, while `b` still has it open? One that also names the NPC but has
   *  nobody follow it says nothing about the walk (`named`: used where the tables know no walk), nor does an ending of another kind. */
  aheadOnWalk(cellKey: string, refKey: string, a: string, b: string, named: readonly string[]): boolean {
    const t = this.deps.tables(), target = this.deps.refId(cellKey, refKey);
    const low = (c: string): Map<string, number> => new Map(Object.entries(this.deps.journal(c) ?? {}).map(([q, i]) => [q.toLowerCase(), i]));
    const x = low(a), y = low(b);
    return [...((t && target !== undefined ? walkQuests(t, target) : undefined) ?? named)].some((q) => {
      const have = y.get(q);
      return have !== undefined && (x.get(q) ?? -1) > have && t?.questFinishing?.get(q)?.has(have) !== true;
    });
  }

  /** ok = write the fact; refuse = enforce mode and the tables do not know this effect. */
  check(ev: CaptureEvent, charId: string): 'ok' | 'refuse' {
    if (this.deps.mode === 'off' || ev.system || !KIND_OPS[ev.kind]) return 'ok';
    const count = (result: string) => metrics.questEffectChecks.inc({ kind: ev.kind, result });
    const t = this.deps.tables();
    const target = this.deps.refId(ev.cellKey, ev.refKey)?.toLowerCase();
    if (!t || t.byOpTarget.size === 0 || target === undefined) { count('no_table'); return 'ok'; }
    if (this.allow.has(target)) { count('override'); return 'ok'; }
    const v = judgeEffect(t, ev.kind, target, this.deps.journal(charId));
    if (v !== 'unexpected') { count(v); return 'ok'; }
    const refuse = this.deps.mode === 'enforce';
    count(refuse ? 'unexpected_refused' : 'unexpected_observed');
    census('effect_unexpected', { script: ev.script, cell: ev.cellKey, record: target }); // OT3-440
    log('warn', 'phase.effect_unexpected', {
      charId, kind: ev.kind, target, cellKey: ev.cellKey, refKey: ev.refKey, script: ev.script ?? null, mode: this.deps.mode,
    });
    return refuse ? 'refuse' : 'ok';
  }
}
