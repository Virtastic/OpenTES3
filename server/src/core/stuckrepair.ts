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
// "report" (log only) or "off". One log line per repaired login, players.stuck_repair, by character id. What is certainly lost and
// cannot be known from the record is not guessed: players.stuck_unproved names it at each login (finding 2547).
import { DeathScenes } from './deathscene';
import { bookSettled, bookTaken } from './bookgone';
import { repairBases, type PlayerDoc } from '../persist/playerstore';
import { RESPAWN_DEAD_HOURS } from '../phase/respawndead';
import { putDocGlobal } from './quests';
import { layer, put, without } from '../phase/layers';
import { giveName, listMore } from './owedgives';

export type StuckRepairMode = 'off' | 'report' | 'apply';
export interface StuckRepair { finding: number; what: string }

export interface StuckRepairTables {
  stageAsked(questId: string, idx: number): readonly string[] | undefined;
  stageTopics(questId: string, idx: number): readonly string[] | undefined;
  phaseRefId(cellKey: string, refKey: string): string | undefined;
  phaseRefsOf(id: string): readonly { cellKey: string; refKey: string; home?: string }[];
  killedOnce: ReadonlySet<string>;
  respawnQuestActors: ReadonlySet<string>;
  /** Where the one object with this page script stands (ContentTable.clientLocalPlace). */
  scriptPlace?(script: string): { cellKey: string; refKey: string } | undefined;
  /** Finding 2125: how many of these records that a script placed for them live in the world (CellStore.standingFor). */
  standing?(records: readonly string[]): number;
  /** Finding 2747, [rules] oldStepThings: the lines that write a step (ContentTable stageWriters), and whether one of these things lies in a
   *  container's copy of this character (CellStore.keptBy). Absent = off. */
  stepThings?: { writers(questId: string, idx: number): readonly string[] | undefined; keptBy(ids: readonly string[]): boolean };
}

/** Finding 2747: BEFORE 4 DECEMBER A FRIEND WAS CREDITED A STEP WITHOUT THE THING ITS LINE HANDS OVER (finding 095). At these steps of the three
 *  main quests the giver does not say the line again and what comes next asks for the thing. `steps`: any of them hands it over. `below`: the next
 *  step (none: the quest has no such step, `later` says it). `or`: what stands for it: another form of the thing, or what it was made into.
 *  `taken`: the lines that take it, by their number: whoever heard one has handed it in. `later`: where the story has gone on without it. */
export interface StepThing { quest: string; steps: readonly number[]; below?: number; item: string; or?: readonly string[]; taken?: readonly string[]; later?: Readonly<Record<string, number>> }
const [PLAIN_BLADE, FLAMING_BLADE] = ['nerevarblade_01', 'nerevarblade_01_flame'];
const FORGED = '223891965526824559'; // the smith takes the three pieces of the blade
export const STEP_THINGS: readonly StepThing[] = [
  { quest: 'a1_2_antabolisinformant', steps: [15], below: 20, item: 'bk_a1_2_antabolistocosades', taken: ['2012622432489029727'], later: { a1_4_muzgobinformant: 1, a1_v_vivecinformants: 1 } },
  { quest: 'a1_4_muzgobinformant', steps: [20], below: 25, item: 'bk_a1_4_sharnsnotes', taken: ['2581185871472231536', '297749082693230546'], later: { a1_v_vivecinformants: 1 } },
  { quest: 'a1_7huleeyainformant', steps: [50], below: 51, item: 'bk_a1_7_huleeyainformant', later: { a1_v_vivecinformants: 50 } },
  { quest: 'a2_3_corpruscure', steps: [40], below: 46, item: 'dwemer_boots of flying', taken: ['15308224362369325059'], later: { a2_4_milogone: 1 } }, // Fyr's potion
  { quest: 'a2_4_milogone', steps: [15], below: 20, item: 'key_ministry_ext', later: { a2_6_incarnate: 1 } },
  { quest: 'b3_zainabbride', steps: [40], below: 45, item: 'key_savilecagekey' },
  { quest: 'b8_meetvivec', steps: [30], below: 34, item: 'key_vivec_secret', later: { c3_destroydagoth: 20 } },
  { quest: 'b8_meetvivec', steps: [50], below: 56, item: 'wraithguard', or: ['wraithguard_jury_rig', 'misc_wraithguard_no_equip'], later: { c3_destroydagoth: 20, cx_backpath: 0 } },
  // One blade in five steps, each made of the one before: a later form stands for every earlier one. Not Karrod's piece (35): he says his line until he has
  // given it. Not the pieces at 60, nor the flame for whoever still carries the plain blade at 80: there something would have to be taken away as well (staff).
  { quest: 'tr_blade', steps: [20], below: 60, item: 'bladepiece_02', or: [PLAIN_BLADE, FLAMING_BLADE], taken: [FORGED] },
  { quest: 'tr_blade', steps: [45], below: 50, item: 'dwemer_shield_battle_unique', or: ['bladepiece_03', PLAIN_BLADE, FLAMING_BLADE], taken: ['1860927287954315624', FORGED] },
  { quest: 'tr_blade', steps: [50], below: 60, item: 'bladepiece_03', or: [PLAIN_BLADE, FLAMING_BLADE], taken: [FORGED] },
  { quest: 'tr_blade', steps: [65], below: 80, item: PLAIN_BLADE, or: [FLAMING_BLADE], taken: ['20800164032569316370'] },
  { quest: 'tr_blade', steps: [80], below: 100, item: FLAMING_BLADE, or: [PLAIN_BLADE] },
  { quest: 'tr_showpower', steps: [80], below: 90, item: 'misc_dwrv_weather' }, // the weather machine's script takes it and writes 90 in one
  { quest: 'bm_cariusgone', steps: [20, 25], item: 'misc_skull_skaal', taken: ['2053125750103547972'], later: { bm_stones: 1 } }, // 30 and 100 are before Tharsten takes it
];
const PAST_ACT_1 = ['a1_11_zainsubaniinformant', 'a2_1_meetsulmatuul', 'a2_2_6thhouse', 'a2_3_corpruscure', 'a2_4_milogone'];
/** What this character is owed. The proof: the step is in their journal's log, and none of the lines that write it is among the lines they have heard
 *  (`topicLog`, by the line's own number, since the first build). A log that is empty, full or of another kind proves nothing. */
function owedByStep(t: StuckRepairTables, doc: PlayerDoc): { item: string; quest: string; step: number; keys: string[] }[] {
  const heard = doc.topicLog ?? [], out: { item: string; quest: string; step: number; keys: string[] }[] = [];
  if (!t.stepThings || heard.length >= 2000 || !heard.some((e) => /^\d{6,}$/.test(e.i))) return out;
  let all: string | undefined;
  for (const s of STEP_THINGS) {
    const at = ci(doc.journal, s.quest) ?? -1, below = s.below ?? Infinity;
    const log = doc.journalLog?.filter((e) => e.q.toLowerCase() === s.quest) ?? [], step = s.steps.find((n) => log.some((e) => e.i === n));
    if (step === undefined || at < step || at >= below || log.some((e) => e.i >= below)) continue; // also: past it once, and the journal went back
    if (Object.entries(s.later ?? {}).some(([q, i]) => (ci(doc.journal, q) ?? -1) >= i) || (s.quest.startsWith('a1_') && PAST_ACT_1.some((q) => (ci(doc.journal, q) ?? 0) > 0))) continue;
    const by = s.steps.map((n) => t.stepThings!.writers(s.quest, n) ?? []), lines = by.flat(), keys = lines.map((w) => `${w}|${s.item}`);
    if (by.some((l) => l.length === 0) || !lines.every((w) => w.startsWith('info:'))) continue;
    if (heard.some((e) => s.taken?.includes(e.i) || lines.some((w) => w.endsWith(`:${e.i}`))) || keys.some((k) => doc.creditedItems?.includes(k))) continue;
    const ids = [s.item, ...(s.or ?? [])];
    all ??= JSON.stringify(doc).toLowerCase(); // pack, worn, on the way to them, a companion's pack
    if (ids.some((id) => all!.includes(`"${id}"`)) || t.stepThings.keptBy(ids)) continue;
    out.push({ item: s.item, quest: s.quest, step, keys });
  }
  return out;
}

/** Finding 1458: stage of BM_WildHunt -> the answer it stands for (hircine2Script's `aspect`) and who comes then. */
export const HIRCINE_ANSWER: Readonly<Record<number, readonly [number, string]>> = { 87: [1, 'bm_hircine_straspect'], 88: [2, 'bm_hircine_spdaspect'], 89: [3, 'bm_hircine_huntaspect'] };

/** Finding 2320: THE SCRIPT SAYS IT IS DONE, AND THE SERVER NEVER HEARD OF IT. Three scenes go on by themselves for some seconds and end by
 *  showing or taking away what the quest needs, once. On a page whose line is dead the script's number is kept for the next page (1162);
 *  what it showed is not. From `done` on the script does nothing more, so it is shown or taken away for the character here. */
const SCENES: readonly { script: string; local: string; done: number; show?: readonly string[]; hide?: readonly string[] }[] = [
  { script: 'hircine2script', local: 'speech', done: 16 }, // whom: by the answer they gave
  { script: 'puzzlecanal', local: 'state', done: 100, show: ['puzzle canal bridge a', 'puzzle canal bridge b'], hide: ['puzzle canal glow', 'puzzle canal force field', 'puzzle canal stairs'] },
  { script: 'forcefieldscript', local: 'goaway', done: 3, hide: ['bm_aesliipforcefield'] },
];
export interface OwedRef { cellKey: string; refKey: string; show: boolean; script: string }
export function owedByScenes(t: Pick<StuckRepairTables, 'phaseRefsOf' | 'scriptPlace'>, doc: Pick<PlayerDoc, 'journal' | 'memberVars' | 'facts'> | undefined): OwedRef[] {
  const out: OwedRef[] = [];
  if (doc?.memberVars === undefined) return out;
  for (const s of SCENES) {
    const at = t.scriptPlace?.(s.script);
    if (!at || (ci(doc.memberVars[at.cellKey]?.[at.refKey], s.local) ?? 0) < s.done) continue;
    const answer = s.script === 'hircine2script' ? HIRCINE_ANSWER[ci(doc.journal, 'bm_wildhunt') ?? -1]?.[1] : undefined;
    for (const [show, ids] of [[true, answer === undefined ? s.show ?? [] : [answer]], [false, s.hide ?? []]] as const) for (const id of ids) {
      const ref = t.phaseRefsOf(id)[0], fact = ref && doc.facts?.[ref.cellKey]?.[ref.refKey];
      if (ref && !layer(fact, 'dead') && !layer(fact, show ? 'enabled' : 'disabled')) out.push({ cellKey: ref.cellKey, refKey: ref.refKey, show, script: s.script });
    }
  }
  return out;
}

/** Finding 469: the scripts that give orders without naming the NPC, and the one speaker who starts each.
 *  Not MirisaTeleport: a dying monster starts it, and it has moved Mirisa before it needs a target. Karrod's own
 *  script can start KarrodMovement too (bribed); all it does without a name is stand somebody still. */
export const SCRIPT_SPEAKER: Readonly<Record<string, string>> = {
  karrodmovement: 'king hlaalu helseth', helsmovescript: 'king hlaalu helseth', ingmarteleport: 'ingmar',
  scrollsales: 'ten-tongues_weerhat', moveahnassi: 'ahnassi', movesarandas: 'ienas sarandas', teleporttanusea: 'tanusea veloth',
};

/** Finding 1477: whom KarrodMovement sends to the walls before the duel. */
export const COURT = ['tienius delitian', 'king hlaalu helseth', 'ivulen irano', 'evo othreloth', 'drusus gratus', 'diradeni farano'] as const;

/** Finding 2464: who followed the player, was sent on by his own script, and whose walk was thrown away: the local his script waits for the arrival
 *  with (`waits`), and the value at which it gives the order (`again`). `cells`: where he can have been let go, and where the walk is. The Great Hall's door
 *  opens into -20,26, 46 units from the cell of the pen: Rigmor stands in either. */
export const SENT_ON = [
  { npc: 'urvel dulni', quest: 'tr_shrinedead', stage: 50, cells: ['old mournhold: temple shrine'], local: 'approach', waits: [3, 4], again: 2 },
  { npc: 'rigmor halfhand', quest: 'bm_trial', stage: 105, cells: ['-20,26', '-20,25'], local: 'rigmormove', waits: [1], again: 0 },
] as const;

/** Finding 1478: the script of each of Ignatius's two robots, and the robot. */
export const BOTS = [['battlebot1script', 'centurion_sphere_bbot1'], ['battlebot2script', 'centurion_steam_bbot2']] as const;

/** Finding 640: slave -> the local on Savile Imayn that the same line sets to 1 with the sale. */
export const SLAVE_SALES: Readonly<Record<string, string>> = {
  'manilian scerius': 'manilianbought', 'jadier mannick': 'jadierbought', ciralinde: 'ciralindebought', menelras: 'menelrasbought',
  "s'bakha": 'sbakhabought', davina: 'davinabought',
};
export const UNDERGROUND = 'tel aruhn, underground';

/** Finding 2292: the quest, the stage Maurrie Aurmine writes for a woman, and the one she writes for a man. */
export const WOMANS_ERRAND = ['mv_victimromance', 100, 105] as const;

/** Finding 2545: who a line set on the player, once and for all (finding 1379: the line is barred by the stage it writes), and that stage. A
 *  character from before 1379 has no record of the fight and finds him calm. Only where no other line writes the stage, and whom
 *  the game files place: Tinti writes Hairan's 75 with no fight at all, and Lucan Ostorius is a script's. */
export const LINE_FIGHTS = [['carnius magius', 'co_13', 40], ['toralf', 'co_13a', 30], ['mastrius', 'va_vampcurse', 90]] as const;

/** Finding 465: the six Skaal rituals. Only its own stone writes a ritual's 100, and it adds one to `stones` beside it.
 *  Finding 2694: BM_Beasts also ends at 105 (the Good Beast is dead), where no stone answers. That counts as done here, on purpose: there is
 *  no saved game to load, and at five of six Bloodmoon's main quest would stand still. */
export const RITUALS = ['bm_water', 'bm_earth', 'bm_trees', 'bm_beasts', 'bm_sun', 'bm_wind'] as const;

/** Finding 2124: a stone writes its ritual's 10 with `doOnce` 1, and takes the finished errand from who has it. */
export const STONE_OF: Readonly<Record<string, string>> = { bm_water: 'stonewaterscript', bm_earth: 'stoneearthscript', bm_trees: 'stonetreesscript', bm_beasts: 'stonebeastsscript',
  bm_sun: 'stonesunscript', bm_wind: 'stonewindscript' };

/** Finding 2125: the two hunts a werewolf ends by a count of the dead and a count of nobody standing. `placed`: who stands there from the start; `comes`: whom the script adds. */
export const WAVES = [
  { quest: 'bm_ceremony2', below: 50, dead: 'huntersdead', count: 'huntercount', need: 12, placed: ['skaal_hunter2'], comes: ['skaal_hunter'], cells: ['solstheim, tombs of skaalara'], counted: false },
  { quest: 'bm_bearhunt2', below: 30, dead: 'trackersdead', count: 'trackercount', need: 10, placed: ['skaal_tracker', 'skaal_tracker2', 'skaal_tracker3'], comes: ['skaal_tracker', 'skaal_tracker2', 'skaal_tracker3'], cells: ['-21,23', '-22,23'], counted: true },
] as const;
const ownOf = (t: StuckRepairTables, w: (typeof WAVES)[number]): { cellKey: string; refKey: string }[] => w.placed.flatMap((id) => t.phaseRefsOf(id)).filter((r) => (w.cells as readonly string[]).includes(r.cellKey));
/** Can the hunts of this character be judged with these tables? Without a hunt's place in them (a content list that lacks Bloodmoon) a later login has to. */
const huntsJudged = (t: StuckRepairTables, doc: PlayerDoc): boolean => WAVES.every((w) => (ci(doc.journal, w.quest) ?? 0) >= w.below
  || (ci(doc.globals, w.count) === undefined && (ci(doc.globals, w.dead) ?? 0) === 0) || ownOf(t, w).length > 0);

/** Finding 481: where Navil Ienith stands (Morrowind.esm). His script places Ranes beside whoever hits him. */
export const NAVIL = { cellKey: "dren plantation, dren's villa", index: 269206, x: 3807, y: 3409, z: 15448 } as const;

/** Findings 466, 467 and 1550: scripts that are certainly running while a quest stands where `at` says: the only lines that write
 *  those stages start them, and they stop (if ever) only by moving the quest on. A page closed within seconds of the line kept
 *  the stage and lost the script (1156); a friend credited with the stage was not given it (466). */
export interface Asked { global(name: string): number; stage(quest: string): number; heard(idx: number): boolean; takenTo(npc: string): string | undefined }
export const RUNS_WHILE: readonly { finding: number; script: string; quest: string; at(idx: number, ask: Asked): boolean }[] = [
  { finding: 466, script: 'colonytimer', quest: 'co_1', at: (i) => i === 50 || i === 310 },            // never stops
  { finding: 466, script: 'matchmakertimer', quest: 'ms_matchmaker', at: (i) => i === 90 || i === 100 || i === 110 }, // stops at 118
  { finding: 466, script: 'warlord_ascript', quest: 'ms_warlords_a', at: (i) => i === 30 },            // writes 35
  // KarrodFightStart leaves 0 on the script's first pass outside the throne room, and 70 needs it past 0.
  { finding: 467, script: 'karrodmovement', quest: 'tr_champion', at: (i, a) => i >= 20 && i < 70 && a.global('karrodfightstart') === 0 },
  // The strongholds: each builder writes the next stage and the next `stronghold` in one go, and stops by the latter.
  ...['h', 'r', 't'].flatMap((h) => ([['_start', 50, 0], ['1', 90, 1], ['2', 170, 3], ['3', 270, 5]] as const).map(([n, stage, built]) => (
    { finding: 1550, script: `strong_build${n}_${h}`, quest: `h${h}_stronghold`, at: (i: number, a: Asked) => i === stage && a.global('stronghold') <= built }))),
  { finding: 1550, script: 'colonyestatetimer', quest: 'co_estate', at: (i) => i === 40 },              // writes 50
  { finding: 1550, script: 'colonyservtimer', quest: 'co_4', at: (i) => i === 50 || i === 60 || i === 70 }, // writes 80 or 90
  { finding: 1550, script: 'colonyreporttimer', quest: 'co_9', at: (i) => i === 10 },                   // brings Carnius out, stops at 60 or 110
  { finding: 1550, script: 'colonyguards', quest: 'co_11', at: (i, a) => (i === 60 || i === 70) && a.global('colonystate') < 20 }, // waits for 20
  { finding: 1550, script: 'colonyassassin', quest: 'co_12', at: (i, a) => i === 10 && a.stage('co_12a') < 10 }, // writes 20; one script for the two sides
  { finding: 1550, script: 'colonyassassin', quest: 'co_12a', at: (i, a) => i === 10 && a.stage('co_12') < 10 }, // writes 20
  { finding: 1550, script: 'colonynordequip', quest: 'co_13a', at: (i) => i === 20 },                   // writes 25, never stops
  { finding: 1550, script: 'colonynordaxe', quest: 'co_8a', at: (i) => i === 10 },                      // writes 20
  { finding: 1550, script: 'fasteddieamulet', quest: 'ht_eddieamulet', at: (i) => i === 50 },           // writes 70
  { finding: 1550, script: 'fasteddiering', quest: 'ht_eddiering', at: (i) => i === 50 },               // writes 70
  { finding: 1550, script: 'gaenortimer', quest: 'ms_natural', at: (i) => i >= 10 && i < 25 },         // writes 25; at 15 and 20 he has fled from a blow (1494)
  { finding: 1550, script: 'drothpost', quest: 'ms_estatesale', at: (i) => i === 70 },                  // writes 80
  { finding: 1550, script: 'glathelscript', quest: 'eb_unrequited', at: (i) => i === 80 },              // never stops
  { finding: 1550, script: 'eraldilscript', quest: 'eb_unrequited', at: (i) => i === 95 },              // never stops
  { finding: 1550, script: 'bonescript', quest: 'eb_bone', at: (i, a) => i < 90 && i !== 50 && a.heard(20) }, // never stops
  { finding: 1550, script: 'sleepers', quest: 'a1_2_antabolisinformant', at: (_i, a) => a.heard(1) },   // never stops
  // It stops once it has moved her: she is still where stage 1 took her, so it has not.
  { finding: 1550, script: 'movemehra', quest: 'a2_4_milogone', at: (i, a) => i === 20 && a.takenTo('mehra milo') === 'ministry of truth, holding cells' },
];

/** Finding 2547: the number that the line of the stage writes beside its script (or beside the next one's cue), and that is waited for
 *  from then on. `is`: what the record proves it to be, undefined = it does not tell. `lost`: the values it has if the line's own never came. */
export interface LineNumber { quest: string; global: string; at(idx: number, ask: Asked): boolean; is(idx: number, ask: Asked): number | undefined; lost(had: number): boolean }
const nought = (n: number): boolean => n === 0;
const guardsWait = (i: number, a: Asked): boolean => (i === 60 || i === 70) && a.global('colonystate') < 20;
export const LINE_NUMBERS: readonly LineNumber[] = [
  // Who has the service, the smith or the trader. For Falco's side his own line said it (30, 40), before Carnius's that starts the timer (50).
  { quest: 'co_4', global: 'colonyservice', at: (i) => i === 50 || i === 60 || i === 70, lost: nought,
    is: (i, a) => (i === 60 ? 1 : i === 70 ? 2 : a.heard(30) === a.heard(40) ? undefined : a.heard(30) ? 1 : 2) },
  // The colony goes on to 20 from 13 alone, and CO_12 with it. Every line of 60 and 70 sets it, whatever it was. From Colony_update 50 on it has been
  // past 13 and was lost later: not to be known.
  { quest: 'co_11', global: 'colonystate', at: guardsWait, is: (_i, a) => (a.stage('colony_update') < 50 ? 13 : undefined), lost: (n) => n < 13 },
  // Each guard's own line. One who was not asked is no loss.
  ...([['aferguard', 30], ['gratianguard', 40], ['garnasguard', 50]] as const).map(([global, said]): LineNumber => (
    { quest: 'co_11', global, at: (i, a) => guardsWait(i, a) && a.heard(said), is: () => 1, lost: nought })),
  // The suitor's: 3 when he was chosen, 4 with the evening's stage (5 or 6 by an answer that no journal keeps).
  ...([['matchmakefons', 90], ['matchmakesunel', 100], ['matchmakegoval', 110]] as const).map(([global, asked]): LineNumber => (
    { quest: 'ms_matchmaker', global, at: (i) => i === asked, is: () => 4, lost: (n) => n < 4 })),
];
/** ColonyServTimer looks at the number once, on its way to `enabled` 2, and at what it made of it (3, 4) once more, on its way to 3. */
const servicePassed = (service: number, enabled: number): boolean => enabled >= 3 || (enabled === 2 && service < 3);

/** Finding 1551: a quest of Hircine's dreams, the stage of the dream -> WereChangeScript's `dreamcount` once it is written. */
export const DREAMS = [['bm_ceremony2', 10, 1], ['bm_bearhunt2', 10, 2], ['bm_frostgiant2', 10, 3]] as const;
/** Finding 1494: the last dream carries the character to the Wild Hunt. At a count of 3 the next night carries them there again. */
export const LAST_DREAM = ['bm_wildhunt', 25, 4] as const;
const HUNT_BEGUN = 20; // BM_WildHunt: they stand in Mortrag Glacier

/** Finding 1553: enemies a quest counts through a global, so many of whom it waits for while it stands in [from, below). Each one's own
 *  script adds one as it falls. `stage`: that script writes it too, on the last death; without it somebody else reads the global.
 *  `at`: where they stand (their refs' indices, first to last), for those the scan does not list among the quests' refs. */
export interface CountedDead { global: string; need: number; quest: string; from: number; below: number; each: number; dead: readonly string[]; stage?: number; at?: { cellKey: string; first: number; last: number } }
const numbered = (id: string, tails: string): string[] => [...tails].map((n) => id + n);
export const SHARED_OUT: readonly CountedDead[] = [
  { global: 'trollsdead', need: 8, quest: 'bm_frostgiant1', from: 10, below: 80, each: 8, dead: ['bm_icetroll_fg_uni'] },
  { global: 'smugdead', need: 5, quest: 'bm_smugglers', from: 30, below: 97, each: 1, dead: ['mol gro-shat', 'mazorn gro-gar', 'mus roscius', 'sorian', 'gualtierus spurius'] },
  { global: 'riekkilled', need: 5, quest: 'bm_beasts', from: 10, below: 30, each: 1, dead: numbered('bm_riekling_be_unique', '12345') },
  { global: 'draugrkilled', need: 3, quest: 'co_3', from: 10, below: 60, each: 3, dead: ['draugr_co_3'] },
  { global: 'plaguestage', need: 7, quest: 'ms_crimsonplague', from: 30, below: 40, each: 5, dead: ['rat_plague_hall1', 'rat_plague_hall1a'] },
  { global: 'helsassdead', need: 3, quest: 'tr_assassins', from: 85, below: 90, each: 1, dead: numbered('hels_assassin', '123'), stage: 90 },
  { global: 'werewolfdead', need: 7, quest: 'bm_skaalattack', from: 10, below: 20, each: 1, dead: [...'abcdefg'].map((n) => `bm_werewolf_skaal1${n}3`), stage: 20 },
  { global: 'deaddaedra', need: 10, quest: 'bm_draugr', from: 70, below: 80, each: 10, dead: ['atronach_frost_bm'], stage: 80,
    at: { cellKey: "solstheim, aesliip's lair, caverns", first: 33133, last: 33142 } },
];
/** Finding 2742: the same trolls on the werewolf's way. They add one to both counts, and `krishCount` waits for a ninth, Krish himself. Both are put to
 *  eight: then his death counts as missing (respawndead.ts `krishNeeded`), he stands again, and the ninth is his. */
export const WOLFS_SIEGE: readonly CountedDead[] = ['trollsdead', 'krishcount'].map((global) =>
  ({ global, need: 8, quest: 'bm_frostgiant2', from: 10, below: 70, each: 8, dead: ['bm_icetroll_fg_uni'] }));

/** Finding 987: what Vampire_<Clan>_PC gives (each beside `set PCVampire to 1`) and Vampire_Cure_PC takes (beside -1). */
export const VAMPIRE_COMMON = ['vampire attributes', 'vampire skills', 'vampire immunities', 'vampire sun damage', 'vampire touch'] as const;
/** VampClan -> the clan's own ability. */
export const VAMPIRE_CLANS: Readonly<Record<number, string>> = { 1: 'vampire aundae specials', 2: 'vampire berne specials', 3: 'vampire quarra specials' };
/** The points each of them adds to the base numbers. The stored numbers hold the points of every ability in the stored
 *  book (identity.abilityRestoreShift relies on it), so a spell put in or taken out here takes its points along. */
export const VAMPIRE_POINTS: Readonly<Record<string, { attributes?: Record<string, number>; skills?: Record<string, number> }>> = {
  'vampire attributes': { attributes: { strength: 20, willpower: 20, speed: 20 } },
  'vampire skills': { skills: { sneak: 30, athletics: 30, acrobatics: 30, handtohand: 30, unarmored: 30, illusion: 30, mysticism: 30, destruction: 30 } },
  'vampire aundae specials': { attributes: { willpower: 20 }, skills: { mysticism: 20, destruction: 20, shortblade: 20 } },
  'vampire berne specials': { attributes: { agility: 20 }, skills: { sneak: 20, unarmored: 20, handtohand: 20 } },
  'vampire quarra specials': { attributes: { strength: 20 }, skills: { handtohand: 20, bluntweapon: 20, heavyarmor: 20 } },
};
/** What Divayth Fyr's line gives as it takes Corprus and writes A2_3_CorprusCure 50. */
export const CORPRUS_IMMUNITIES = ['common disease immunity', 'blight disease immunity', 'corprus immunity'] as const;

/** What the script that wrote this record's PCVampire gave or took and the book does not show; undefined = nothing. */
export function vampireBook(doc: PlayerDoc): { add: string[]; drop: string[] } | undefined {
  if (!doc.spells) return undefined;
  const book = new Set(doc.spells.map((s) => s.toLowerCase())), vampire = ci(doc.globals, 'pcvampire');
  if (vampire === -1) {
    // Only the cure sets -1, and nobody cured can be made a vampire again. The blood disease of a new bite stays.
    const drop = [...VAMPIRE_COMMON, ...Object.values(VAMPIRE_CLANS)].filter((s) => book.has(s));
    return drop.length > 0 ? { add: [], drop } : undefined;
  }
  const clan = vampire === 1 ? VAMPIRE_CLANS[ci(doc.globals, 'vampclan') ?? 0] : undefined;
  if (!clan) return undefined;
  // Touch alone says nothing: it is a spell, and its owner can delete it. An ability cannot be deleted.
  const gifts = [...VAMPIRE_COMMON, clan];
  if (gifts.some((s) => s !== 'vampire touch' && book.has(s))) return undefined;
  return { add: gifts.filter((s) => !book.has(s)), drop: [`vampire blood ${clan.split(' ')[1]}`] };
}

/** Puts spells in the book and takes others out, with the vampire abilities' points. */
export function editBook(doc: PlayerDoc, add: readonly string[], drop: readonly string[]): void {
  const out = new Set(drop), src: Record<string, 'c' | 'p'> = { ...doc.spellSrc };
  doc.spells = (doc.spells ?? []).filter((s) => !out.has(s.toLowerCase()));
  for (const k of Object.keys(src)) if (out.has(k.toLowerCase())) delete src[k];
  for (const id of add) { doc.spells.push(id); src[id] = 'c'; }
  doc.spellSrc = src;
  bookSettled(doc, add);
  bookTaken(doc, drop); // finding 1383
  if (doc.stats) movePoints(doc.stats, add, drop);
}

/** The vampire abilities' points onto (or off) base numbers. */
export function movePoints(stats: { attributes?: Record<string, number>; skills?: Record<string, number> }, add: readonly string[], drop: readonly string[]): void {
  for (const [ids, sign] of [[add, 1], [drop, -1]] as const) for (const id of ids) for (const field of ['attributes', 'skills'] as const) {
    const stored = stats[field];
    for (const [stat, n] of Object.entries(VAMPIRE_POINTS[id]?.[field] ?? {})) {
      if (typeof stored?.[stat] === 'number') stored[stat] = Math.max(0, stored[stat] + sign * n);
    }
  }
}

/** A map's value under a key of any case (names come as the engine spells them). */
export function ci<T>(map: Record<string, T> | undefined, name: string): T | undefined {
  if (!map) return undefined;
  if (name in map) return map[name];
  for (const k of Object.keys(map)) if (k.toLowerCase() === name) return map[k];
  return undefined;
}

const asker = (t: StuckRepairTables, doc: PlayerDoc) => (quest: string): Asked => {
  const stage = (q: string): number => ci(doc.journal, q) ?? -1;
  return {
    global: (g) => ci(doc.globals, g) ?? 0,
    heard: (idx) => stage(quest) === idx || doc.journalLog?.some((e) => e.i === idx && e.q.toLowerCase() === quest) === true,
    stage,
    takenTo: (npc) => { // the cell a quest took them to, for this character
      const refs = new Set(t.phaseRefsOf(npc).map((r) => r.refKey));
      const facts = Object.values(doc.facts ?? {}).flatMap((f) => Object.entries(f).filter(([r]) => refs.has(r)).map(([, x]) => x));
      return facts.length === 1 && facts[0]!.t === 'moved' ? facts[0]!.cell.toLowerCase() : undefined;
    },
  };
};

/** Finding 2547: scripts that wait for a number this record has lost and does not tell. Nothing is written for these: staff ask the player. */
export function unproved(t: StuckRepairTables, doc: PlayerDoc): string[] {
  const ask = asker(t, doc), out: string[] = [];
  for (const n of LINE_NUMBERS) {
    const a = ask(n.quest), at = a.stage(n.quest);
    if (n.at(at, a) && n.lost(a.global(n.global)) && n.is(at, a) === undefined) out.push(`${n.quest} ${at}: ${n.global}`);
  }
  // Where Aldam Berendus was told to stay is a number of his own; the timer makes 31 to 36 of it.
  // Nobody else has a number of that name, and it is kept under the cell he stood in when it was said (at the site, outdoors).
  const a = ask('co_estate');
  if (a.stage('co_estate') === 40 && a.global('colonystate') < 31
    && !Object.values(doc.memberVars ?? {}).some((refs) => Object.values(refs).some((v) => [1, 2, 3].includes(ci(v, 'factorestate') ?? 0)))) out.push('co_estate 40: factorestate');
  return out;
}

/** Repairs `doc` in place and says what it did ([] = nothing to repair). `nowH` = the world's absolute game hours. */
export function repairStuck(t: StuckRepairTables, doc: PlayerDoc, nowH: number): StuckRepair[] {
  const out: StuckRepair[] = [];
  const stage = (q: string): number => ci(doc.journal, q) ?? -1;
  const killed = (id: string): number => ci(doc.kills, id) ?? 0;

  const ask = asker(t, doc);
  // Finding 2545. He is alive for them: his own death writes the next stage or is on their count.
  for (const [who, quest, at] of LINE_FIGHTS) {
    if (stage(quest) !== at || killed(who) > 0) continue;
    const ref = t.phaseRefsOf(who).find((r) => r.home === undefined);
    if (!ref || doc.calledOut?.[ref.refKey] !== undefined || Object.values(doc.facts ?? {}).some((f) => layer(f[ref.refKey], 'dead'))) continue;
    (doc.calledOut ??= {})[ref.refKey] = { cell: ref.cellKey, script: `@dialogue:${who}`, stages: { [quest]: at } };
    out.push({ finding: 2545, what: `${who} fights on at ${quest} ${at}` });
  }
  for (const r of RUNS_WHILE) {
    if (doc.scripts?.some((s) => s.toLowerCase() === r.script) || !r.at(stage(r.quest), ask(r.quest))) continue;
    (doc.scripts ??= []).push(r.script);
    const npc = SCRIPT_SPEAKER[r.script];
    if (npc) (doc.scriptTargets ??= {})[r.script] = npc;
    out.push({ finding: r.finding, what: `started ${r.script}` });
  }
  for (const n of LINE_NUMBERS) {
    const a = ask(n.quest), at = stage(n.quest), had = a.global(n.global);
    const is = n.at(at, a) && n.lost(had) ? n.is(at, a) : undefined;
    if (is === undefined) continue;
    putDocGlobal((doc.globals ??= {}), n.global, is);
    out.push({ finding: 2547, what: `${n.global} ${had} -> ${is} at ${n.quest} ${at}` });
  }
  for (const o of owedByStep(t, doc)) {
    (doc.inventory ??= []).push({ id: o.item, n: 1 });
    doc.gives = listMore(doc.gives, [{ k: giveName(), id: o.item, n: 1 }]); // a page that comes back with its own pack adds it (finding 1381)
    doc.creditedItems = [...(doc.creditedItems ?? []), ...o.keys]; // party credit's own note (096): never a second one, from here or from a friend
    out.push({ finding: 2747, what: `${o.item} of ${o.quest} ${o.step}` });
  }
  const service = ask('co_4').global('colonyservice');
  if ([50, 60, 70].includes(stage('co_4')) && service >= 1 && service <= 4 && servicePassed(service, ci(ci(doc.scriptVars, 'colonyservtimer'), 'enabled') ?? 0)) {
    for (const s of Object.keys(doc.scriptVars!)) if (s.toLowerCase() === 'colonyservtimer') delete doc.scriptVars![s];
    out.push({ finding: 2547, what: 'colonyservtimer begins anew' });
  }

  // Finding 1551: WereChangeScript plays Hircine's dreams. It is started in the frame that makes a werewolf and never stops;
  // it alone writes the 10 of these three quests, each beside the count it goes on from (986: the stage came, the count did not).
  if (ci(doc.globals, 'pcwerewolf') === 1) {
    if (!doc.scripts?.some((s) => s.toLowerCase() === 'werechangescript')) {
      (doc.scripts ??= []).push('werechangescript');
      out.push({ finding: 1551, what: 'started werechangescript' });
    }
    const vars = ci(doc.scriptVars, 'werechangescript'), had = ci(vars, 'dreamcount') ?? 0;
    let dreams = Math.max(0, ...DREAMS.filter(([q, i]) => stage(q) >= i).map(([, , n]) => n));
    // Only this script writes its 25. Who came there by the Skaal's way (20) and has lost count is not sent there either.
    const [hunt, gone, last] = LAST_DREAM;
    if (ask(hunt).heard(gone) || (had < dreams && stage(hunt) >= HUNT_BEGUN)) dreams = last;
    if (had < dreams) {
      const mine = vars ?? ((doc.scriptVars ??= {})['werechangescript'] = { firstdream: 1 });
      mine[Object.keys(mine).find((k) => k.toLowerCase() === 'dreamcount') ?? 'dreamcount'] = dreams;
      out.push({ finding: 1551, what: `dreamcount ${had} -> ${dreams}` });
    }
  }

  for (const s of doc.scripts ?? []) {
    const npc = SCRIPT_SPEAKER[s.toLowerCase()];
    if (!npc || ci(doc.scriptTargets, s.toLowerCase()) !== undefined) continue;
    (doc.scriptTargets ??= {})[s] = npc;
    out.push({ finding: 469, what: `${s} runs on ${npc}` });
  }

  // Finding 1477: KarrodMovement has sent six of the court to the walls (`moveOnce` 1) and waits for them, and no walk of theirs is on
  // record (1476): a restart took it. At 0 it sends them again; who had arrived is not counted twice.
  const court = ci(doc.scriptVars, 'karrodmovement'), six = COURT.map((id) => t.phaseRefsOf(id)); // somebody the tables do not know: no repair
  if (court && stage('tr_champion') >= 20 && stage('tr_champion') < 80 && ci(doc.globals, 'karrodfightstart') === 3
    && ci(court, 'moveonce') === 1 && (ci(court, 'movecounter') ?? 0) < 6 && six.every((r) => r.length > 0) && !six.flat().some((r) => doc.walkOrders?.[r.refKey])) {
    court[Object.keys(court).find((k) => k.toLowerCase() === 'moveonce')!] = 0;
    out.push({ finding: 1477, what: 'the court takes its places again' });
  }

  // Finding 2464: his script waits for the end of a walk that is on no record (1476), and he stands where he was let go: it was lost with the
  // following it ended. One step back the script gives the order again. Whoever follows once more, or is dead for them, is left alone.
  for (const w of SENT_ON) {
    if (stage(w.quest) !== w.stage) continue;
    for (const { cellKey, refKey } of t.phaseRefsOf(w.npc)) {
      const fact = doc.facts?.[cellKey]?.[refKey], cell = layer(fact, 'moved')?.cell;
      const vars = cell === undefined ? undefined : doc.memberVars?.[cell]?.[refKey], at = ci(vars, w.local); // they go where he goes (quests.ts moveCharMemberVars)
      if (!vars || at === undefined || !(w.waits as readonly number[]).includes(at) || !(w.cells as readonly string[]).includes(cell!.toLowerCase()) || layer(fact, 'dead')
        || doc.walkOrders?.[refKey] || doc.escortWaits?.[refKey]) continue;
      vars[Object.keys(vars).find((k) => k.toLowerCase() === w.local)!] = w.again;
      out.push({ finding: 2464, what: `${w.npc} is sent on again` });
    }
  }

  // At 6 a stone writes BM_Stones 80 and sets -1: a count below the rituals done never gets there.
  const done = RITUALS.filter((q) => stage(q) >= 100).length, stones = ci(doc.globals, 'stones') ?? 0;
  if (stage('bm_stones') < 80 && stones >= 0 && stones < done) {
    putDocGlobal((doc.globals ??= {}), 'stones', done);
    out.push({ finding: 465, what: `stones ${stones} -> ${done}` });
  }

  // All are dead by this character's own record, and the count is short (1552). Where the dead one's script writes the stage nobody is left
  // to read the full count: it is put one short, and the last death is played to them once more where it was (1430). The script decides.
  for (const c of [...SHARED_OUT, ...WOLFS_SIEGE]) {
    const had = ci(doc.globals, c.global) ?? 0, dead = c.dead.reduce((n, id) => n + Math.min(c.each, killed(id)), 0);
    if (stage(c.quest) < c.from || stage(c.quest) >= c.below || dead < c.need) continue;
    if (doc.deathScenes?.some((s) => s.fx && !s.done && c.dead.includes(s.rec))) continue; // finding 1554: that death is still to be read, and adds its own
    if (c.stage === undefined) {
      if (had >= c.need) continue;
      putDocGlobal((doc.globals ??= {}), c.global, c.need);
      out.push({ finding: 1553, what: `${c.global} ${had} -> ${c.need}` });
      continue;
    }
    const at = c.at, stand = at === undefined ? c.dead.flatMap((id) => t.phaseRefsOf(id).map((r) => ({ ...r, id })))
      : Object.keys(doc.facts?.[at.cellKey] ?? {}).filter((r) => { const n = Number(/^c:(\d+):/.exec(r)?.[1]); return n >= at.first && n <= at.last; }).map((refKey) => ({ cellKey: at.cellKey, refKey, id: c.dead[0]! }));
    const lie = stand.filter((r) => doc.facts?.[r.cellKey]?.[r.refKey]?.t === 'dead'), last = lie.at(-1);
    if (!last || lie.length < c.need || doc.deathScenes?.some((s) => s.to?.[0] === c.quest)) continue;
    putDocGlobal((doc.globals ??= {}), c.global, c.need - 1);
    doc.deathScenes = [...(doc.deathScenes ?? []).filter((s) => s.cell !== last.cellKey || s.ref !== last.refKey), { cell: last.cellKey, ref: last.refKey, rec: last.id, to: [c.quest, c.stage] }];
    out.push({ finding: 1553, what: `${c.global} ${had} -> ${c.need - 1}, and the death of ${last.id} is played again` });
  }

  // Finding 2742: all nine are counted, and nothing says so. A troll's script writes the 70, in a frame that finds the count at nine exactly: a page
  // that closed in that moment has only the hidden bodies' scripts for it, and a count past nine (a troll counted twice) nobody at all.
  const counted = ci(doc.globals, 'krishcount') ?? 0, siege = 'bm_frostgiant2';
  if (counted >= 9 && stage(siege) > 10 && stage(siege) < 70) {
    const at = stage(siege), heard = doc.journalLog?.filter((e) => e.i === at && e.q.toLowerCase() === siege).at(-1);
    for (const q of Object.keys(doc.journal!)) if (q.toLowerCase() === siege) doc.journal![q] = 70;
    if (heard) doc.journalLog!.push({ ...heard, i: 70 });
    out.push({ finding: 2742, what: `${siege} ${at} -> 70: ${counted} dead are counted` });
  }

  const savile = t.phaseRefsOf('savile imayn')[0];
  const sales = savile && doc.memberVars?.[savile.cellKey]?.[savile.refKey];
  if (sales) for (const [slave, bought] of Object.entries(SLAVE_SALES)) {
    if (ci(sales, bought) !== 1) continue;
    const rows = t.phaseRefsOf(slave), below = rows.find((r) => r.cellKey === UNDERGROUND);
    // Nothing sets the status back to 0: 2 is bought, 3 is freed. Gone or dead in this character's world: too late.
    if (!below || rows.some((r) => ['dead', 'disabled'].includes(doc.facts?.[r.cellKey]?.[r.refKey]?.t ?? ''))) continue;
    // Finding 1922: in any cell: the locals of an actor go with it, and most are freed far from the pit.
    if (rows.some((r) => Object.values(doc.memberVars ?? {}).some((c) => (ci(c[r.refKey], 'slavestatus') ?? 0) !== 0))) continue;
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
  // Finding 1432: both are dead and the writ stands where the first death put it (75, 85): the second script never read its own.
  if ([75, 85].includes(stage('mt_writnavil')) && killed('navil ienith') > 0 && killed('ranes ienith') > 0 && !ci(doc.owedSpawns, 'ranes ienith')
    && !doc.deathScenes?.some((s) => s.rec === 'navil ienith' && !s.done)) {
    const ref = DeathScenes.spawnRef('ranes ienith');
    (doc.owedSpawns ??= {})['ranes ienith'] = { cellKey: NAVIL.cellKey, x: NAVIL.x, y: NAVIL.y, z: NAVIL.z };
    doc.deathScenes = [...(doc.deathScenes ?? []).filter((s) => s.ref !== ref), { cell: NAVIL.cellKey, ref, rec: 'ranes ienith', had: { mt_writnavil: stage('mt_writnavil') } }];
    out.push({ finding: 1432, what: 'the death of ranes ienith was never read' });
  }

  // Findings 1457 to 1459: with script classes off nobody kept what these three scripts remember, and none finds its way back
  // from an empty memory at these stages.
  const memory = (script: string): { get(name: string): number; set(vals: Record<string, number>): void; cell: string; ref: string } | undefined => {
    const at = t.scriptPlace?.(script);
    return at && { cell: at.cellKey, ref: at.refKey, get: (name) => ci(doc.memberVars?.[at.cellKey]?.[at.refKey], name) ?? 0, set: (vals) => {
      const own = ((doc.memberVars ??= {})[at.cellKey] ??= {})[at.refKey] ??= {};
      for (const [n, v] of Object.entries(vals)) own[Object.keys(own).find((k) => k.toLowerCase() === n) ?? n] = v;
    } };
  };
  // Finding 1478: the bet is placed, the robots were set on each other (`fight`), none has fallen, and no such fight is on record: it was
  // lost, and nobody gets to them. At 0 their scripts begin it again: the fight that was paid for.
  if (stage('ms_battlebots1') >= 20 && stage('ms_battlebots1') < 60 && BOTS.every(([, id]) => killed(id) === 0)) {
    const host = memory('ignatiusscript'), bots = BOTS.map(([script]) => memory(script));
    if (host && host.get('fightstart') === 1 && host.get('botdead') === 0 && bots.some((b) => b !== undefined && b.get('fight') !== 0)
      && bots.every((b) => b !== undefined && !doc.calledOut?.[b.ref] && !layer(doc.facts?.[b.cell]?.[b.ref], 'dead'))) {
      for (const b of bots) b!.set({ fight: 0 });
      out.push({ finding: 1478, what: 'the robots fight again' });
    }
  }
  // Finding 1850: Mehrunes Dagon's statue writes 10 as it opens its question, 20 and 25 with the answer, and says nothing to who
  // stands at 10. No page is left at 10 but with the question open. Back to before it: state 10 is the question without the speech.
  if (stage('da_mehrunes') === 10) {
    for (const q of Object.keys(doc.journal!)) if (q.toLowerCase() === 'da_mehrunes') delete doc.journal![q];
    if (doc.journalLog) doc.journalLog = doc.journalLog.filter((e) => e.q.toLowerCase() !== 'da_mehrunes');
    const statue = memory('daedramehrunes');
    if (statue && statue.get('state') > 10) statue.set({ state: 10 });
    out.push({ finding: 1850, what: 'mehrunes dagon asks again' });
  }
  // He hides himself, and only his `enabled` can begin the walk. It begins again when they come near, as at stage 10.
  const taren = stage('ms_adulterer') === 20 && killed('taren andoren') === 0 ? memory('tarenscript') : undefined;
  if (taren && taren.get('enabled') === 0 && doc.facts?.[taren.cell]?.[taren.ref]?.t !== 'dead') {
    taren.set({ doonce: 1, enabled: 1, walkstate: 0 });
    const facts = (doc.facts ??= {})[taren.cell] ??= {};
    facts[taren.ref] = put(without(facts[taren.ref], 'disabled'), { t: 'enabled' });
    out.push({ finding: 1457, what: 'taren andoren walks again' });
  }
  // 85 is written as he begins his question, 87 to 89 with the answer. 10 asks it, 15 brings the aspect.
  const hunt = stage('bm_wildhunt'), answer = HIRCINE_ANSWER[hunt];
  const hircine = hunt === 85 || answer ? memory('hircine2script') : undefined;
  if (hircine && hircine.get('speech') < 10) {
    const come = answer && t.phaseRefsOf(answer[1])[0], fact = come && doc.facts?.[come.cellKey]?.[come.refKey];
    if (!answer) { hircine.set({ speech: 10 }); out.push({ finding: 1458, what: 'hircine asks again' }); }
    else if (fact?.t !== 'dead' && !layer(fact, 'enabled')) { hircine.set({ speech: 15, aspect: answer[0] }); out.push({ finding: 1458, what: `${answer[1]} comes` }); }
  }
  // Finding 2540: the maze's first scene. wildhuntStartScript tells Hircine to speak and remembers it (`waking` 8, until 85) in one run; his own memory
  // was filed some seconds later, or by nobody (1391). With the one and without the other he stands there silent for good: his 30 comes from nowhere else.
  const sentIn = [20, 25].includes(hunt) && ci(ci(doc.scriptVars, 'wildhuntstartscript'), 'waking') === 8 ? memory('hircine1script') : undefined;
  if (sentIn && sentIn.get('speech') === 0 && !['dead', 'disabled'].includes(doc.facts?.[sentIn.cell]?.[sentIn.ref]?.t ?? '')) {
    sentIn.set({ speech: 1 });
    out.push({ finding: 2540, what: 'hircine speaks' });
  }
  // Finding 1618: Malacath's statue writes 10 as it sets its own `state`, and pays the Helm to nobody without it.
  const malacath = stage('da_malacath') >= 10 && stage('da_malacath') < 70 ? memory('daedramalacath') : undefined;
  if (malacath && malacath.get('state') !== 10) {
    malacath.set({ state: 10 });
    out.push({ finding: 1618, what: 'malacath remembers' });
  }
  // Finding 2125: every hunter a script had placed was taken away when the live build closed, and it kept none while their player was away: the
  // count is who really stands: who the place has of its own, and whom a server that was killed left there. The stage is written by one of them: with enough dead and nobody standing, one more has to come.
  if (doc.huntsSeen === undefined) for (const w of WAVES) {
    const at = stage(w.quest);
    if (at >= w.below) continue;
    const refs = ownOf(t, w);
    if (refs.length === 0) continue; // a place the tables do not know: no repair
    const fell = refs.filter((r) => doc.facts?.[r.cellKey]?.[r.refKey]?.t === 'dead').length;
    const count = ci(doc.globals, w.count), dead = ci(doc.globals, w.dead) ?? 0;
    if (count === undefined && dead === 0) continue; // it has not begun
    const left = at < 10 ? 0 : (w.counted ? refs.length - fell : 0) + (t.standing?.(w.comes) ?? 0); // the one read of the world: only for who is in the hunt
    const dead2 = at < 10 ? Math.min(dead, fell) : left === 0 ? Math.min(dead, w.need - 1) : dead, count2 = left;
    if ((count ?? 0) === count2 && dead === dead2) continue;
    const globals = (doc.globals ??= {});
    if (at < 10) { // nothing of the hunt is their own yet: what a friend's had counted for them (637). No count at all, or 1459 takes it for begun.
      for (const k of Object.keys(globals)) if (k.toLowerCase() === w.count) delete globals[k];
    } else putDocGlobal(globals, w.count, count2);
    putDocGlobal(globals, w.dead, dead2);
    out.push({ finding: 2125, what: `${w.count} ${count ?? 0} -> ${count2}, ${w.dead} ${dead} -> ${dead2}` });
  }
  // Finding 2126: the Ristaag. The marker's script leads all of it by its `state`, and an empty memory begins with the walk of three who are dead by now.
  // OT3-3506: or its state is of a scene the journal has left behind. The script goes on at 45 and at 60 exactly, and a friend's step can carry the journal past
  // them. Alone each stage is written in the scene of its state or after it: 30 from state 20 on, 50 from 50 on, 70 at 90. So a state below that is a friend's
  // doing, or a page died after its journal was filed and before its state was (the locals follow some seconds later): then this is where they
  // were. `statereset` is the state while the hunters wait for the player. From 60 on the third walk ends by itself.
  const ristaag = stage('bm_bearhunt1'), hunt1 = ristaag >= 30 && ristaag < 80 ? memory('trackerscript') : undefined;
  const scene = hunt1 && (hunt1.get('state') === -1 ? hunt1.get('statereset') : hunt1.get('state'));
  if (hunt1 && scene !== undefined && (hunt1.get('state') === 0 || (scene < (ristaag >= 70 ? 60 : ristaag >= 50 ? 50 : 20) && stage('bm_bearhunt2') < 10))) {
    const state = ristaag >= 70 ? 90 : ristaag >= 60 ? 60 : ristaag >= 50 ? 50 : 20;
    hunt1.set({ state, moving: 0, statereset: 0, movingreset: 0, paused: 0, sattirdone: 1, greriddone: state >= 50 ? 1 : 0, rolfdone: 0, ...(state === 60 ? { wolfcount: 128 } : {}) });
    putDocGlobal((doc.globals ??= {}), 'trackerpause', 0);
    if (state === 60) putDocGlobal(doc.globals, 'werebdead', 0);
    out.push({ finding: 2126, what: `the ristaag goes on at ${state}${scene > 0 ? `, was at ${scene}` : ''}` });
  }
  // Finding 2124: a friend was given the beginning of a ritual, and not that their stone had spoken.
  for (const [quest, script] of Object.entries(STONE_OF)) {
    const stone = stage(quest) >= 10 && stage(quest) < 100 ? memory(script) : undefined;
    if (!stone || stone.get('doonce') !== 0) continue;
    stone.set({ doonce: 1 });
    out.push({ finding: 2124, what: `the stone of ${quest} remembers` });
  }
  // Finding 2210: a friend was given "you spoke the truth", and their own door to Hrothmund's Barrow did not know it.
  const wolf = stage('bm_airship_a') === 20 ? memory('wolfdoorscript') : undefined;
  if (wolf && wolf.get('controlvar') !== 2) {
    wolf.set({ controlvar: 2 });
    out.push({ finding: 2210, what: 'the wolf door knows the answer' });
  }
  // Only this script gives the count its first 3. (Below 0: a friend's hunt before their own, finding 637; theirs has not begun.)
  const hunted = ci(doc.globals, 'trackercount');
  const trackers = stage('bm_bearhunt2') >= 10 && stage('bm_bearhunt2') < 30 && hunted !== undefined && hunted >= 0 ? memory('weretrackerscript') : undefined;
  if (trackers && trackers.get('doonce') === 0) {
    trackers.set({ doonce: 1 });
    out.push({ finding: 1459, what: `the trackers are counted already: ${hunted}` });
  }

  // Finding 987: the stage and PCVampire were stored, the spells of the same script were not.
  const book = new Set((doc.spells ?? []).map((s) => s.toLowerCase())), vampire = ci(doc.globals, 'pcvampire') ?? 0;
  const change = vampireBook(doc);
  if (change) {
    editBook(doc, change.add, change.drop);
    if (vampire === -1) delete doc.appearance?.vampireSpell;
    repairBases(doc);
    out.push({ finding: 987, what: vampire === -1 ? `cured: ${change.drop.length} vampire spells taken` : `a vampire again: ${change.add.at(-1)}` });
  }
  if (stage('a2_3_corpruscure') >= 50 && book.has('corprus')) {
    editBook(doc, CORPRUS_IMMUNITIES.filter((s) => !book.has(s)), ['corprus']);
    // doc.corprus stays: the page gives back its harm and keeps its share (identity.lua corprusEnded, finding 1782)
    out.push({ finding: 987, what: 'cured: corprus taken' });
  }

  // Finding 2292: Maurrie's line that writes 100 is said to a woman only, and so is Barnand Erelie's answer to it. A man has the 100 from
  // a friend's credit; Maurrie takes his note at 60 only. The 105 is what she would have written for him: Emusette Bracques thanks him.
  const [errand, hers, his] = WOMANS_ERRAND;
  if (doc.appearance?.isMale === true && stage(errand) === hers) {
    for (const q of Object.keys(doc.journal!)) if (q.toLowerCase() === errand) doc.journal![q] = his;
    const heard = doc.journalLog?.find((e) => e.i === hers && e.q.toLowerCase() === errand);
    if (heard) doc.journalLog!.push({ ...heard, i: his });
    const known = new Set((doc.topics ?? []).map((x) => x.toLowerCase())), add = (t.stageTopics(errand, his) ?? []).filter((x) => !known.has(x));
    if (add.length > 0) (doc.topics ??= []).push(...add);
    out.push({ finding: 2292, what: `${errand} ${hers} -> ${his}` });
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
  write: (fn: (d: PlayerDoc) => void, soon?: boolean) => void, logFn: (event: string, fields: Record<string, unknown>) => void): StuckRepair[] {
  if (mode === 'off') return [];
  let repairs: StuckRepair[];
  const seen = new Map<readonly string[], number>(); // the world is read once, for the copy and for the write
  if (t.standing) t = { ...t, standing: ((read) => (records) => seen.get(records) ?? (seen.set(records, read(records)), seen.get(records)!))(t.standing.bind(t)) };
  let open: string[];
  try { repairs = repairStuck(t, structuredClone(doc), nowH); open = unproved(t, doc); } catch (err) {
    logFn('players.stuck_repair_failed', { charId, error: (err as Error).message }); // a repair must never cost the login
    return [];
  }
  const first = doc.huntsSeen === undefined && huntsJudged(t, doc);
  if (open.length > 0) logFn('players.stuck_unproved', { charId, open });
  if (mode === 'apply' && (first || repairs.length > 0)) write((d) => { repairStuck(t, d, nowH); if (first) d.huntsSeen = true; }, repairs.length === 0);
  if (repairs.length === 0) return repairs;
  logFn('players.stuck_repair', { charId, applied: mode === 'apply', repairs: repairs.slice(0, 32), n: repairs.length });
  return repairs;
}
