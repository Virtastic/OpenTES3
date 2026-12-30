// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M2 player-state event family (PROTOCOL.md §M2): validate, store into the PlayerStore
// canonical doc, and relay per-message policy (appearance/equipment -> ALL in-world with
// id, sender included, mirroring PlayerCellChange; dynamic stats -> VISIBLE only;
// attributes/skills/level/spellbook/inventory -> store only; death -> plugin hooks).

import { fallIsFree } from './groundgone';
import { msSince } from './clock';
import { msg, type Msg, type MsgCode } from '../l10n';
import { CombatLinger } from './combatlinger';
import { tbl, finite, type LValue, type LTable, type JsLike } from '../proto/lser';
import type { Player, Roster } from './players';
import { GOLD_PEAK_MS, INPUT_DRIVING_MS, noteCame } from './players';
import { noteUnpaidFee, packGoldFell, unpaidFee } from './feepair';
import type { PlayerStore, PlayerAppearanceDoc, PlayerDoc, DynamicStatDoc, ItemStateDoc, WornNth, WornRoll } from '../persist/playerstore';
import { WEREWOLF_HEALTH_MULT, settledBar, settledBars } from '../persist/playerstore';
import { cellsVisible } from './movement';
import { objRefToJs, parseObjRef } from '../proto/ref';
import { log } from '../log';
import { creationWhisper, sanitizeChatText } from './chat';
import { isPlaceholderCharacterName } from './accounts';
import { fanOut } from '../proto/fanout';
import { metrics } from '../metrics';
import { countInventory, spendPursePaid, noteBrewFell, spendBrewFell, spendPickup } from './economy';
import { itemSources, CREDIT_BACK_MS, isConjuredBound } from './itemsource';
import { ofGive, owedArrived, owedBehind, owedBeside, settleOwedGives } from './owedgives';
import { crossing, noteRose } from './stageraises'; // finding 736
import { settleStandings } from './standinggifts'; // finding 1385
import { pickedUpAt, savedTakes, takeArrived, takesBehind, takesDeclared } from './opentakes'; // OT3-1063 finding 915
import { pickedSoulBack, pickedSoulsAway, pickedSoulsTold, takePickedSoul } from './pickedsouls';
import { parkLeftStates, parkedStates, spendParked } from './leftstates';
import { alignToRecord, CHARGE_DRIFT, CHARGE_LAG, judgeStaleStates, pageHas, soulStaysInPack, STALE_RECHARGE_PER_S, REAL_S_PER_REST_HOUR, type StaleJudgeResult, type StaleCauses } from './stalestates';
import { takesInFlight, noteDeclaredAhead, noteOtherGain, reportOfTake, noteReportedEarly, noteLoneReport, noteToldGain, ledgerOfTakes, notePaidAhead } from './takesinflight';
import { gainReported, putRight, leavingBack, leavingTold } from './refusalheard';
import { checkRecordStates, creditStates } from './containerstates';
import { departures, type RedeclareBasis } from './departures';
import { fortifiedBy } from './brewlimit';
import { TokenBucket } from '../net/ratelimit';
import { markServerInv } from '../net/outbox';
import type { MagickaRaise } from './content-table';
import { bookSettled, bookTaken } from './bookgone'; // finding 1383
import { editBook, movePoints, vampireBook } from './stuckrepair';
import { cureCheck, EFFECT, type Eff } from './curecheck';
import { barsNews, besides } from './farbars';
import { blessings } from './blessings';
import { statRaises } from './statraises';
import { dialogueSales } from './dialoguesales';
import { castCheck } from './castcheck';
import { progressCheck, INCREASES_PER_LEVEL, PROGRESS_STEP } from './progresscheck';
import { refusals } from './refusals';
import { triageLevel } from './triage';
import { MAX_STOLEN, noteUnstolen, parseStolen } from './stolen';
import { guardedTimeout } from './beat';

const MAX_RECORD_ID = 64;
// A DoS BOUND, NOT A GAMEPLAY BOUND -- and the difference is the whole point. This was 512
// distinct stacks, which a hoarder reaches in a long session, and going one over does not trim
// the excess: handleInventory returns false and the ENTIRE inventory stops persisting. The
// player then loses everything acquired since, on every relog, and the only trace is a generic
// state.invalid_body that does not mention size. Morrowind has roughly two thousand item
// records in total, so 4096 is beyond any legitimate personal inventory while still bounding
// what one client can make the server hold.
const MAX_INVENTORY = 4096;
// GOLD IS A STACK. 10,000 was a shape bound and it refused the ENTIRE inventory declaration
// -- permanently, since the same count came back every tick -- the moment a player carried
// 10,001 gold (Creeper alone pays 5,000 a day). Everything else stays under it; gold gets
// a bound that a mortal cannot reach.
const MAX_COUNT = 10000;
const MAX_GOLD = 100_000_000;
const GOLD = 'gold_001';
const MAX_SPELLS = 1024;
// Backlog 340: `own` (#233) makes a record's condition the client's wholesale, so it is honoured
// only for the four kinds that genuinely wear on the client alone. The server has no record
// store (esm.ts reads headers only), so the kind is the client's `t` tag -- a lie there costs a
// wear-proof lockpick, not a wear-proof daedric katana.
const OWN_WEAR_TYPES = new Set(['Lockpick', 'Probe', 'Repair', 'Light']);
const MAX_STAT_ENTRIES = 64;
const MAX_STAT_KEY = 32;
// #369: a player's BASE attribute or skill reaches 100 by play (level-ups, training and use stop
// there). Fortify Skill/Attribute spells, items and werewolf form are MODIFIERS (actorutil.cpp
// setModifier) and never travel here: snapProgression sends `.base` only, so an honest Fortify
// Acrobatics item is never measured against this. An ABILITY's fortify (a birthsign's, The
// Lover's +25 Agility) is on the BASE (spelleffects.cpp Flag_AffectsBaseValues) and does travel;
// a death takes it off until the respawn, so the client does not declare while dead (finding 063). OT3-589: a base DOES pass 100 through the
// content's own scripts -- Morrowind.esm rewards Player->ModMercantile +1/+2/+3 and
// Player->ModStrength +2, and a player already at 100 keeps them -- so the bound is 100 plus
// that headroom. The raise budget (STAT_BUCKET_*) is what paces a climb to it.
// The example suite's player template ships Acrobatics 125 (every ?nomw harness bot): that key
// is out of bound, and since OT3-589 ONLY that key is (see parseNumberMap); refusing the whole map
// left every harness bot's 26 other skills unsaved. Damage keys ("<id>_damage") share the map.
const MAX_STAT_VALUE = 110;
// OT3-1063 finding 360: ...but a STORED character's base passes 110 by retail means: vampirism
// puts +30 on eight skills and +20 on three attributes (Sneak 90 -> 120), the Bittercup +20 on the
// top attribute (100 -> 120), a birthsign ability +25 (The Lover's Agility), the scripts' Mod* +3.
// Clamped to 110, the next login restored 110 and the cure took 20/30 off a value that had
// already lost them. A budgeted map (a stored character; the raise budget and the stat_raise
// judge pace every climb) takes up to 100 + 25 + 20 + 20 + 3 + headroom; a first declaration
// (chargen, the harness template's Acrobatics 125) keeps MAX_STAT_VALUE.
const MAX_STORED_STAT_VALUE = 200;
// OT3-589: an over-bound key is logged once per player, key and value, not on every 1 s diff.
const statRefusalSeen = new WeakMap<Player, Set<string>>();
const LEVEL_STEP_MS = 10_000;
// #369: how much reputation may RISE per window (a few points per quest). Attributes and
// skills use the refilling bucket below (STAT_BUCKET_CAP).
const REP_RAISE_PER_WINDOW = 10;
// OT3-278 (false-positives F3): INVENTORY GAINS SPEND A REFILLING BUDGET PER KEY. The old caps
// (gold +20k per declaration, +40k per minute, a stack +9000, 250 new ids, any stack over 10,000)
// refused the WHOLE snapshot, the stored copy stayed behind, every later snapshot carried the same
// gap and was refused again: inventory saving froze until relog lost everything, and two of the
// rules quarantined the account. Now: a gain the server itself saw arrive (itemSources.serverCredit:
// a container / corpse take, a placed-object pickup, a trade, a staff give, a reward, a merchant
// paying out) is taken as is; what is left spends from its key's bucket; only the surplus beyond
// the bucket is HELD (that key keeps its stored count plus the grant, the rest of the snapshot
// lands) and is paid out as the bucket refills (settleHeldInventory). Nothing is left diverged for
// good. Honest cases checked (inventory-budget.test.ts): withdrawing 50k from one's own chest, a
// dropped purse picked back up, five 10k merchant sales in a minute, a quest's 25k reward, 1,000
// arrows bought, a 300-item collector's chest emptied, a trade. A declared million from nowhere
// lands at most INV_BUDGET.gold.cap at once and then .perS -- counted, logged and flagged for staff.
const INV_BUDGET = {
  // Never stricter than the rules it replaces (+20k per declaration, +40k per minute, a stack +9000,
  // 250 new ids): a burst up to the old per-minute total, refilling at the same rate.
  gold: { cap: 40_000, perS: 40_000 / 60 },   // a merchant purse is <= 10k; four a minute is a fast seller
  item: { cap: 9_000, perS: 9_000 / 60 },     // one stack's unexplained rise: 1,000 arrows bought fits
  breadth: { cap: 250, perS: 250 / 60 },      // NEW ids with no server-seen source
} as const;
// A declaration this far beyond its bucket is staff-flagged (evidence, auto-expiring; refusals.ts).
const INV_FLAG_FACTOR = 5;
// Non-gold shape bound for one declared stack (the engine has no cap; containers keep MAX_COUNT).
const MAX_DECLARED_STACK = 1_000_000;
const MAX_EQUIPMENT_SLOT = 20;

export interface StateCtx {
  /** OT3-319: kill-reached effects from bystanders (core/killeffects.ts); items are only counted. */
  killEffects?: import('./killeffects').KillEffects;
  /** OT3-105: the player took damage (the peer's hp report fell): ends their busy flag. */
  onDamaged?(player: Player): void;
  // OT3-278: bodies left in the world by a combat logout (combatlinger.ts).
  combatLinger?: CombatLinger;
  /** The region peer that simulates this cell (server.ts; one region = THE world peer). */
  peerFor(cellKey?: string): Player | undefined;
  /** OT3-501: every peer that keeps a live body of a player standing in this cell, the owner
   *  first (near a region or cluster border more than one does). Absent = [peerFor(cellKey)]. */
  peersNear?(cellKey?: string): Player[];
  /** Is this player one of the region peers? Only a region peer may report avatars. */
  isPeer(p: Player): boolean;
  worldPeer(): Player | undefined; // the default region's peer: the one simulator answers rule
  roster: Roster;
  store: PlayerStore;
  onPlayerDeath(player: Player): void;
  // Chargen is the only place a character is really named, and the name arrives here in the
  // appearance. Without this the slot keeps its placeholder forever and the character screen
  // shows "Adventurer" next to a character the player named something else.
  onCharacterNamed?(player: Player, name: string): void;
  // OT3-32: why a chargen name may not be shown on the public world (null = fine). Absent = no rules.
  characterNameRefusal?(player: Player, name: string): Msg | null;
  // Anti-cheat telemetry, same contract movement uses: the client authors its own character,
  // so this is the SIGNAL moderation acts on, never a rejection.
  noteAnomaly?(accountKey: string, kind: string): void;
  /** OT3-1063 finding 222: the pack's gold moved while talking (a trainer, a spell, a repair, a
   *  barter): the conversation is going on (quests.touchTalk on the last-talked NPC). */
  touchTalk?(refKey: string, playerId: number): void;
  /** Finding 1960: a declaration has shown this much less gold in the pack, which held `was` (worldstate.ts packGoldFell). */
  goldFell?(charId: string, n: number, was: number): void;
  /** Finding 1389: a line of whoever they are talking to gave them this; or these left their pack while they talked. */
  lineGave?(player: Player, id: string): void;
  leftInTalk?(player: Player, ids: readonly string[]): void;
  /** Finding 884: the pack this player declared is in the record (quests.packDeclared). */
  packDeclared?(player: Player): void;
  // #359: a custom record's body (m7 RecordStore), so an active-effect add can be budgeted by
  // the magnitude it actually carries. Absent = every effect is priced at the nominal value.
  recordOf?(id: string): { data: unknown; byAccount?: string; kind?: string } | undefined;
  // P4: the content's item records (ContentTable.isKnownItem). Absent = every id passes.
  isKnownItem?(id: string): boolean;
  // OT3-9: the content's spell records (ContentTable.isKnownSpell). Absent = every id passes.
  isKnownSpell?(id: string): boolean;
  /** OT3-278 (wire F5): race / class ids the content defines; undefined answer = no table. */
  knownRace?(id: string): boolean | undefined;
  knownClass?(id: string): boolean | undefined;
  // OT3-322: the SPEL record's type (ContentTable.spellType). Absent/undefined = unknown.
  spellType?(id: string): number | undefined;
  /** Finding 989: the largest magnitude of a content spell's effects (ContentTable.spellBounds). Absent = unknown. */
  spellMag?(id: string): number | undefined;
  // OT3-322 (M1): an item's true maximum condition (h) and enchantment charge (ch) from the
  // content table (ContentTable.itemMax). Absent/undefined = the sanity bound only.
  itemMax?(id: string): { h?: number; ch?: number } | undefined;
  // OT3-1063 (finding 156): an item record's base value (world.itemValue). Absent = unknown.
  itemValue?(id: string): number | undefined;
  // OT3-1063 (finding 157): a content item's magic effects (an ingredient's). Absent = unknown.
  itemEffects?(id: string): readonly unknown[] | undefined;
  // OT3-973: an item's client-only-wear kind (ContentTable.ownKind). Absent or 'unchecked' = the
  // client's `own` tag is taken as claimed.
  ownKind?(id: string): string | undefined | 'unchecked';
  // OT3-322 (M2): Downed.respawnOwed. Absent = no downed rules.
  respawnOwed?(player: Player): boolean;
  /** Finding 916: the ranges (by effect index) of a player-made item's constant enchantment. Absent = not known here. */
  constantRanges?(id: string): readonly (readonly [number, number])[] | undefined;
  /** Finding 1870: what an item or a running effect's record adds to the magicka maximum. Absent = not known here. */
  magickaRaise?(id: string): MagickaRaise | undefined;
  /** Finding 2600: DeathWait.noteHealth: the health about to be written into the record. */
  noteHealth?(doc: PlayerDoc, hp: number): void;
  // Finding 722: DeathWait.adoptResumed.
  adoptResumedDeath?(player: Player): boolean;
  // OT3-9: the most base attributes/skills chargen can give this pick (ContentTable). Absent or
  // undefined = unchecked.
  chargenCeiling?(appearance: PlayerAppearanceDoc): { attributes: Record<string, number>; skills: Record<string, number> } | undefined;
  // OT3-654: [limits] chargenCeilingCheck. Absent = 'enforce' (unit ctxs that give a ceiling).
  chargenCeilingCheck?(): 'observe' | 'enforce';
  // #393: limits.harness -- the scenarios declare +100 skills and level steps of 4. The rate
  // windows are skipped; the caps (100, 255, the jump limit) stand.
  harness?: boolean;
  // [limits] clientAuthority (the WoW model): the avatar is placed on the owner's poses and never
  // falls itself, so the owner's engine reports its fall damage (hp.fall) and it is taken here.
  clientAuthority?: boolean;
  // Who simulates a cell (core/authority.ts). Absent = every report is taken (unit ctxs).
  holderOf?(cellKey: string): number | undefined;
  /** Finding 2290: one player's blow struck another: each is shown the other in any crowd. */
  fought?(a: Player, b: Player): void;
}

function recordId(v: LValue | undefined): string | undefined {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_RECORD_ID ? v : undefined;
}

// OT3-59: a player's look is for the people who can SEE them (and the sim peer, which models
// every avatar). Everyone else learns it on entering view (sendLooks, from the cell change).
// OT3-509: from the interest index (the viewers and the peers), not a walk of the whole roster.
function relayToViewers(roster: Roster, of: Player, name: string, body: JsLike): void {
  fanOut(body, (b) => { // OT3-452: one encoding for every viewer
    let self = false;
    roster.viewersAndPeers(of.cellKey, (p) => { if (p.id === of.id) self = true; p.peer.sendEvent(name, b); });
    if (!self && of.inWorld) of.peer.sendEvent(name, b);
  });
}

/** Hand `to` the stored appearance + equipment of `of` (the two coming into view of each other). */
export function sendLooks(store: PlayerStore, to: Player, of: Player): void {
  const doc = store.getCached(of.charId);
  if (doc?.appearance) to.peer.sendEvent('PlayerAppearance', { id: of.id, ...doc.appearance });
  const eq = (of.inWorld && of.equipRelayed) || doc?.equipment; // OT3-629: a live conjured blade too
  if (eq) {
    const rolls = of.inWorld && of.equipRelayed ? of.rollsRelayed : doc?.wornRolls; // finding 916
    const nth = of.inWorld && of.equipRelayed ? of.nthRelayed : doc?.wornNth; // finding 1523
    to.peer.sendEvent('PlayerEquipment', { id: of.id, slots: equipmentToL(eq), ...(rolls ? { rolls } : {}), ...(nth ? { nth } : {}) });
  }
  // OT3-1063 (finding 013): ...AND WHAT THEY ARE UNDER. An active-spell op goes only to those in
  // view of its owner (OT3-509), so a friend who drank Invisibility, cast Light or Levitate, or
  // raised a Shield in another cell walked into view solid, dark, falling under their streamed
  // pose and unsheathed, for as long as the effect lasted. Whoever comes into view of a player
  // (a join, either one's cell change) is handed what that player is under, as a resync: the
  // copy applies it without the landing burst (global.lua MP_AvatarActiveSpells). The peer gets
  // its own from each owner's resyncActive.
  // Finding 2288: ...AND THAT THEY ARE UNDER NOTHING ANY MORE. What ended while they were apart was told to nobody
  // here, and a set sent only when it held something left the copy as it was last seen: a friend whose Invisibility
  // a door had ended stayed unseen on this screen. Who never had an effect this session has no map: nothing to take back.
  if (to.system !== true && of.system !== true && of.actives) { // OT3-569: at most MAX_LIVE_ACTIVES
    to.peer.sendEvent('AvatarActiveSpells', { id: of.id, add: [...of.actives.values()], remove: [], resync: true });
  }
}

/** Finding 2289: the bars of `of` as they are now, BEFORE `to` is told where they stand. A client builds the copy with
 *  the bars it heard last: of a friend it had seen die, that was 0, so they fell down dead at every return and stood up
 *  with the simulator's next report, up to 3 s later. A 0 is told only of somebody who is dead now. */
export function sendBars(store: PlayerStore, to: Player, of: Player): void {
  if (to.system === true || of.system === true) return; // the peer owns them
  const stats = store.getCached(of.charId)?.stats, d = stats?.dynamic;
  if (!d || (d.hp.c <= 0 && of.avatarDead !== true)) return;
  to.peer.sendEvent('PlayerStatsDynamic', { id: of.id, hp: d.hp, mp: d.mp, ft: d.ft, speed: stats?.attributes?.speed });
}

// ------------------------------------------------------- per-message handlers

// A custom class's content, bounded: five major and five minor skill ids, two attribute ids,
// a specialization word, a name. Anything else and the spec is simply not stored (the
// class id still is), which is the pre-existing behaviour.
function classSpecOf(v: LValue | undefined): PlayerAppearanceDoc['classSpec'] | undefined {
  const t = tbl(v);
  if (!t) return undefined;
  const ids = (x: LValue | undefined, n: number): string[] | undefined => {
    const l = tbl(x);
    if (!l || l.size !== n) return undefined;
    const out: string[] = [];
    for (let i = 1; i <= n; i++) { const id = recordId(l.get(i)); if (!id) return undefined; out.push(id); }
    return out;
  };
  // Finding 322: the name and description are the player's own text and reach every other
  // player (PlayerAppearance, inspect): the chat text rule, the name one line, the description
  // keeping its line breaks (as a letter's body, mail.ts).
  const rawName = t.get('name'), rawDesc = t.get('description'), spec = t.get('specialization');
  const name = typeof rawName === 'string' ? sanitizeChatText(rawName).trim() : rawName;
  const desc = typeof rawDesc === 'string'
    ? rawDesc.slice(0, 4096).split(/\r\n|[\r\n\u2028\u2029]/).map((l) => sanitizeChatText(l).trim()).join('\n').trim() : rawDesc;
  const attributes = ids(t.get('attributes'), 2), majorSkills = ids(t.get('majorSkills'), 5), minorSkills = ids(t.get('minorSkills'), 5);
  if (typeof name !== 'string' || name.length === 0 || name.length > 64) return undefined;
  if (typeof spec !== 'string' || !['combat', 'magic', 'stealth'].includes(spec)) return undefined;
  if (!attributes || !majorSkills || !minorSkills) return undefined;
  return { name, description: typeof desc === 'string' ? desc.slice(0, 1024) : '', specialization: spec, attributes, majorSkills, minorSkills };
}

// OT3-278 (wire F5): WHO YOU ARE IS DECIDED ONCE. While the character is in creation the look is
// the player's to choose (from the content's races and classes). After ChargenComplete, race,
// sex, birthsign, class (and a custom class's spec), head and hair are the stored ones: vanilla
// has no path that changes them later (the vampire face is the engine's own swap, not a new head
// id), so a different value is a modified client and is replaced by the stored one (counted). The
// two states the game does change later ride their own causes: `vampireSpell` must be a spell
// in the character's stored spellbook (the disease's progression adds it there), and a change of
// `isWerewolf` (Bloodmoon's nightly transformation is a client script with no server-side
// trace) is counted and logged, not refused.
// OT3-570: and the name. Vanilla has no rename after creation, and a name change makes every
// viewer (and the peer) rebuild the puppet, plus a scan of every account's characters: two
// alternating names at the message rate tore down the avatar for everyone in sight.
const FROZEN_KEYS = ['race', 'isMale', 'birthsign', 'class', 'classSpec', 'head', 'hair', 'name'] as const;
// OT3-988: THE NAME THE SERVER KEEPS IS THE NAME THE ENGINE SHOWS. A name the server swaps (the
// chargen template's placeholder "player", OT3-809; a refused one, OT3-32) or puts back (OT3-570)
// was stored and relayed, but the client's own engine never heard of it: its NPC record kept the
// old name for the rest of the session, identity.lua's snapAppearance read it back, and the next
// look the game changed (a werewolf's moonrise, the vampire face) re-sent it, which the freeze
// below logged as a tamper (state.appearance_frozen fields "name") -- and the stats window and the
// save screen showed the old name until a relog. SelfName tells the client which name was kept
// and which one it replaced; the client applies it only while its engine still holds `was`, so a
// name the player typed after that look is never overwritten by a late answer.
function tellSelfName(player: Player, name: string, was: string): void {
  if (player.system || player.bot || !name || name === was) return;
  player.peer.sendEvent('SelfName', { name, was });
}

function freezeAppearance(ctx: StateCtx, player: Player, a: PlayerAppearanceDoc): boolean {
  const doc = ctx.store.getCached(player.charId);
  const stored = doc?.appearance;
  if (player.inChargen === true || !stored) {
    if (ctx.knownRace?.(a.race) === false || (ctx.knownClass?.(a.class) === false && !a.classSpec)) {
      metrics.wireChecks.inc({ check: 'appearance', result: 'refused' });
      log('warn', 'state.appearance_unknown_content', { from: player.name, race: a.race, class: a.class });
      return no('unknown_content');
    }
  } else {
    const changed: string[] = [];
    const sent = { name: a.name };
    // OT3-1063 (finding 024): A CUSTOM CLASS IS ITS CONTENT, NOT ITS ID. Its id is a record the
    // engine minted (Generated:0x<n>), and every restore rebuilds it from classSpec under a new
    // mint (identity.lua -> mp.applyChargen), so the id differs on each relog while the class does
    // not. Compared by id, every join of a custom-class character was a tamper (live on 3c: each
    // of one player's joins). The same spec under another minted id is the same class: the stored
    // id is kept, quietly.
    const mintedClass = (v: unknown): boolean => typeof v === 'string' && v.startsWith('Generated:');
    const sameCustomClass = stored.classSpec !== undefined && mintedClass(a.class) && mintedClass(stored.class)
      && JSON.stringify(a.classSpec ?? null) === JSON.stringify(stored.classSpec);
    if (sameCustomClass) a.class = stored.class;
    for (const k of FROZEN_KEYS) {
      if (JSON.stringify(a[k] ?? null) !== JSON.stringify(stored[k] ?? null)) {
        changed.push(k);
        if (stored[k] === undefined) delete (a as unknown as Record<string, unknown>)[k];
        else (a as unknown as Record<string, unknown>)[k] = stored[k];
      }
    }
    if (changed.length > 0) {
      metrics.wireChecks.inc({ check: 'appearance', result: 'refused' });
      log('warn', 'state.appearance_frozen', { from: player.name, fields: changed.join(','), note: 'race/sex/birthsign/class/head/hair/name are fixed after character creation' });
      // OT3-988: the client is put back to the stored name too (SelfName below), so a client
      // whose engine kept another name stops re-sending it with every later look.
      if (changed.includes('name') && typeof stored.name === 'string' && stored.name) tellSelfName(player, stored.name, sent.name);
    }
    if ((a.isWerewolf === true) !== (stored.isWerewolf === true)) {
      metrics.wireChecks.inc({ check: 'appearance', result: 'observed' });
      log('info', 'state.werewolf_form', { from: player.name, isWerewolf: a.isWerewolf === true });
      // OT3-328: the change of form clears attribute damage (the engine's setWerewolf, on the
      // avatar too): a cure cause, for a character the game made a lycanthrope.
      if (doc && canTurnWolf(doc)) cureCheck.noteCause(player, 'transform');
    }
  }
  if (a.vampireSpell !== undefined && !(doc?.spells ?? []).includes(a.vampireSpell)) {
    // Kept on the player: the spellbook that holds it may land a moment later (handleSpellbook).
    player.vampireClaim = a.vampireSpell;
    delete a.vampireSpell;
    metrics.wireChecks.inc({ check: 'appearance', result: 'refused' });
    log('info', 'state.vampire_spell_not_known', { from: player.name });
  } else player.vampireClaim = undefined;
  return true;
}

function handleAppearance(ctx: StateCtx, player: Player, body: LTable): boolean {
  const appearance: PlayerAppearanceDoc = {
    race: recordId(body.get('race')) ?? '',
    head: recordId(body.get('head')) ?? '',
    hair: recordId(body.get('hair')) ?? '',
    class: recordId(body.get('class')) ?? '',
    name: recordId(body.get('name')) ?? '',
    isMale: body.get('isMale') === true,
    // OPTIONAL like hair, and for a stronger reason: a character legitimately may have no
    // birthsign, and requiring one would reject that character's appearance entirely — which
    // withholds playerRecord on every join and costs them their inventory and position.
    ...(recordId(body.get('birthsign')) ? { birthsign: recordId(body.get('birthsign'))! } : {}),
    ...(body.get('isWerewolf') === true ? { isWerewolf: true } : {}),
    ...(recordId(body.get('vampireSpell')) ? { vampireSpell: recordId(body.get('vampireSpell'))! } : {}),
    ...(classSpecOf(body.get('classSpec')) ? { classSpec: classSpecOf(body.get('classSpec'))! } : {}),
  };
  // hair is OPTIONAL: bald/hairless heads are legal in the game data, and demanding it would
  // permanently reject those characters' appearance. The rest identify the character and are
  // required. Name the offending field when rejecting — a silent drop here is expensive:
  // doc.appearance stays unset, which withholds playerRecord on every join (connection.ts),
  // so inventory and position are never restored and the live client overwrites the doc.
  // A boot path that sent name="" cost a player their quest items exactly this way.
  const missing = (['race', 'head', 'class', 'name'] as const).filter((k) => !appearance[k]);
  if (missing.length > 0) {
    log('warn', 'state.appearance_incomplete', { from: player.name, missing: missing.join(',') });
    return no('incomplete');
  }
  if (!player.system && !player.bot && !freezeAppearance(ctx, player, appearance)) return false;
  // OT3-32: chargen cannot be stalled from here, so a refused name is swapped for the session
  // name (a placeholder or the vetted handle) and the player is told why. Bots and the peer skip it.
  const storedName = ctx.store.getCached(player.charId)?.appearance?.name;
  const refused = player.system || player.bot || (player.inChargen !== true && appearance.name === storedName) ? null // OT3-570: vetted once
    : ctx.characterNameRefusal?.(player, appearance.name) ?? null;
  if (refused !== null && isPlaceholderCharacterName(appearance.name)) {
    // OT3-809: the chargen template carries the engine's own "player" before the player types a
    // name. It is not a name they chose, so it is swapped quietly: no refusal, no whisper.
    log('debug', 'state.character_name_placeholder', { from: player.name, name: appearance.name });
    tellSelfName(player, player.name, appearance.name); // OT3-988
    appearance.name = player.name;
  } else if (refused !== null && appearance.name === player.name) {
    // OT3-988 (s405, gate g40a on f04bb9d2): the session name the swap put in, echoed back. The
    // handle need not be a valid character name ("bob42": digits), and since SelfName puts it on
    // the engine, every later look in creation carries it -- refusing it whispered "your name was
    // refused" for a name nobody typed, before Jiub's window and after every refused typed name.
    // It is the swap's own result, so it is taken as the swap would leave it: quietly.
    log('debug', 'state.character_name_session', { from: player.name });
  } else if (refused !== null) {
    log('info', 'state.character_name_refused', { from: player.name, name: appearance.name });
    tellSelfName(player, player.name, appearance.name); // OT3-988
    appearance.name = player.name;
    creationWhisper(player, msg('srv.name.refused_in_world', { why: refused, name: player.name }));
  }
  // OT3-1063 (finding 590): A NEW NIGHT STARTS WITH NO KILLS, as the engine's own count does at
  // every change into the wolf (NpcStats::setWerewolf). The highest count ever kept went back with
  // each bar report, and WereChangeScript reads any count as fed: one kill ended the hunger for good.
  // A relog as a wolf is the same night (the stored look is a wolf's already), so its count stays.
  const nightfall = appearance.isWerewolf === true && ctx.store.getCached(player.charId)?.appearance?.isWerewolf !== true;
  if (nightfall) player.wolfTurnedAt = Date.now();
  ctx.store.update(player.charId, (doc) => {
    if (doc.appearance === undefined) doc.huntsSeen = true; // a new character: nothing of theirs is from before (finding 2125)
    doc.appearance = appearance;
    if (!appearance.isWerewolf) delete doc.wolfEnded; // finding 2501
    if (nightfall && doc.stats) delete doc.stats.werewolfKills;
  });
  ctx.onCharacterNamed?.(player, appearance.name);
  relayToViewers(ctx.roster, player, 'PlayerAppearance', { id: player.id, ...appearance });
  return true;
}

function parseEquipment(body: LTable): Record<number, string> | undefined {
  const slots = tbl(body.get('slots'));
  if (!slots || slots.size > MAX_EQUIPMENT_SLOT + 1) return undefined;
  const out: Record<number, string> = {};
  for (const [k, v] of slots) {
    const id = recordId(v);
    if (typeof k !== 'number' || !Number.isInteger(k) || k < 0 || k > MAX_EQUIPMENT_SLOT || !id) return undefined;
    out[k] = id;
  }
  return out;
}

// Finding 916: ONE ROLL PER WEARING. A constant effect of a range (Fortify Strength 1 to 25) is rolled by the owner's
// engine when the item is put on, and the sim peer's body rolled its own. The owner's rolls travel with the worn
// items: { s: slot, e: effect index, m: size }. One outside its enchantment's range is left out (the body then rolls
// by itself); a content item's range is not known here, and the sim peer's own record bounds that one.
const MAX_WORN_ROLLS = 64;
function parseWornRolls(ctx: StateCtx, slots: Record<number, string>, v: LValue | undefined): WornRoll[] {
  const out: WornRoll[] = [];
  for (const r of tbl(v)?.values() ?? []) {
    if (out.length >= MAX_WORN_ROLLS) break;
    const t = tbl(r), s = finite(t?.get('s')), e = finite(t?.get('e')), m = finite(t?.get('m'));
    if (s === undefined || e === undefined || m === undefined || !Number.isInteger(e) || e < 0 || e > 7 || !Number.isInteger(m) || m < 0 || m > 1_000) continue;
    const id = slots[s];
    if (id === undefined || out.some((o) => o.s === s && o.e === e)) continue;
    const ranges = ctx.constantRanges?.(id);
    const range = ranges?.[e];
    if (ranges && !(range && m >= range[0] && m <= range[1])) {
      metrics.wireChecks.inc({ check: 'worn_roll', result: 'refused' });
      continue;
    }
    out.push({ s, e, m });
  }
  return out;
}

// Finding 1523: WHICH OF TWO OF ONE KIND. A slot names a record; a pack with a good sword and a broken one of it needs
// more: { s: slot, k: the worn one is the k-th best of them }. The sim peer's body picks by it. It chooses among the
// player's own things and nothing else, so its shape is all there is to check.
function parseWornNth(slots: Record<number, string>, v: LValue | undefined): WornNth[] {
  const out: WornNth[] = [];
  for (const r of tbl(v)?.values() ?? []) {
    if (out.length >= MAX_WORN_ROLLS) break;
    const t = tbl(r), s = finite(t?.get('s')), k = finite(t?.get('k'));
    if (s === undefined || k === undefined || !Number.isInteger(k) || k < 1 || k > MAX_COUNT) continue;
    if (slots[s] === undefined || out.some((o) => o.s === s)) continue;
    out.push({ s, k });
  }
  return out;
}

// OT3-278 (wire F4): YOU WEAR WHAT YOU HOLD. An equipped id must be in the server's copy of the
// pack: the last inventory snapshot, an acquisition credited since (PlayerItemAcquired), or an
// item that left it in the last few seconds (equip-then-drop). The snapshot runs every 2 s and an
// honest client equips what it just looted or bought before the next one -- and at login the
// boot outfit is worn before the first snapshot -- so a slot that fails is not refused at once:
// it is re-checked after EQUIP_RECHECK_MS and at every accepted snapshot, and only then left out
// of what is stored and relayed. Once the item does turn up the full set goes out, so a slow
// snapshot costs a viewer a moment of a missing glove, never the avatar its weapon for good.
// A character that has never declared an inventory is not checked (nothing to check against).
const EQUIP_RECHECK_MS = 3_000;
const RECENTLY_HELD_MS = 10_000;
function heldIds(ctx: StateCtx, player: Player): Set<string> | undefined {
  const inv = ctx.store.getCached(player.charId)?.inventory;
  if (inv === undefined) return undefined;
  const held = new Set(inv.map((i) => i.id.toLowerCase()));
  for (const id of player.pendingAcquired?.keys() ?? []) held.add(id.toLowerCase());
  const now = Date.now();
  for (const [id, at] of player.recentlyUsed ?? []) if (now - at <= RECENTLY_HELD_MS) held.add(id.toLowerCase());
  return held;
}
function applyEquipment(ctx: StateCtx, player: Player, final: boolean): void {
  const claim = player.equipClaim;
  if (!claim) return;
  // OT3-1518 (finding 079): CHARGEN WEARS ITS BOOT OUTFIT BEFORE IT DECLARES A PACK. The client
  // holds every PlayerInventory until chargen completes (identity.lua baselineReady) while the
  // equipment goes out at once; a stored pack -- a reload mid-chargen, a server-written take --
  // then lacked the starting clothes and dagger, and the slots were stripped and logged
  // (live: state.equipment_not_held on new characters). Until this session's first declaration
  // a chargen claim is worn as claimed, then judged again by that declaration (deferred below).
  const chargenUnjudged = !player.invDeclared && (player.inChargen === true || player.chargenDoneAt !== undefined);
  const held = player.system || player.bot || chargenUnjudged ? undefined : heldIds(ctx, player);
  claim.deferred = chargenUnjudged || undefined;
  const kept: Record<number, string> = {};
  const missing: string[] = [];
  // OT3-629: a conjured bound item is worn and relayed but never checked against the pack (the
  // client keeps it out: it is the effect's, not a possession) and never stored -- a relog must not
  // restore a slot for a blade the effect has taken back. Until s454 it passed only while the
  // acquisition credit lasted (to the next 2 s snapshot); the next claim relayed the set without
  // it, viewers saw an empty hand, and the peer's avatar shed the blade it was fighting with.
  const stored: Record<number, string> = {};
  // OT3-1597 (finding 133): THE ITEM A BOUND ONE PUSHED ASIDE STAYS THE SLOT'S. The engine keeps it
  // in Player::mPreviousItems (a save game carried it) and puts it back on when the effect ends; the
  // record had no copy, so a relog while a Bound Dagger or Bound Boots was out came back with the
  // real weapon or boots taken off for good (the slot was simply left out). The stored item of a
  // slot a conjured one now fills is kept while the pack still holds it: the restore wears it, and a
  // bound effect restored with the actives conjures over it and gives it back at its end, as vanilla.
  const before = ctx.store.getCached(player.charId)?.equipment;
  for (const [k, id] of Object.entries(claim.slots)) {
    if (isConjuredBound(id)) {
      kept[Number(k)] = id;
      const prev = before?.[Number(k)];
      if (typeof prev === 'string' && !isConjuredBound(prev) && (!held || held.has(prev.toLowerCase()))) stored[Number(k)] = prev;
      continue;
    }
    if (held && !held.has(id.toLowerCase())) missing.push(id); else kept[Number(k)] = stored[Number(k)] = id;
  }
  if (missing.length > 0 && !final) {
    if (!claim.timer) {
      claim.timer = guardedTimeout('equip_recheck', () => { claim.timer = undefined; if (player.equipClaim === claim) applyEquipment(ctx, player, true); }, EQUIP_RECHECK_MS);
      claim.timer.unref?.();
    }
    // Wear what it does hold now; the rest follows when the pack shows it.
  } else if (missing.length > 0 && !claim.logged) {
    claim.logged = true;
    metrics.wireChecks.inc({ check: 'equipment', result: 'refused' });
    log('warn', 'state.equipment_not_held', { from: player.name, items: missing.join(','), note: 'left out of the stored and relayed set until the inventory holds it' });
  }
  const stripped = missing.length;
  if (stripped === 0 && claim.timer) { clearTimeout(claim.timer); claim.timer = undefined; }
  claim.stripped = stripped;
  const rollsIn = (worn: Record<number, string>): WornRoll[] | undefined => { // finding 916
    const list = claim.rolls?.filter((r) => worn[r.s] !== undefined && worn[r.s] === claim.slots[r.s]);
    return list?.length ? list : undefined;
  };
  const nthIn = (worn: Record<number, string>): WornNth[] | undefined => { // finding 1523
    const list = claim.nth?.filter((r) => worn[r.s] !== undefined && worn[r.s] === claim.slots[r.s]);
    return list?.length ? list : undefined;
  };
  const storedRolls = rollsIn(stored), storedNth = nthIn(stored);
  ctx.store.update(player.charId, (doc) => {
    doc.equipment = stored;
    if (storedRolls) doc.wornRolls = storedRolls; else delete doc.wornRolls;
    if (storedNth) doc.wornNth = storedNth; else delete doc.wornNth;
  }, 'debounced');
  player.equipRelayed = kept;
  player.rollsRelayed = rollsIn(kept);
  player.nthRelayed = nthIn(kept);
  cureCheck.noteEquipped(player, Object.values(kept)); // OT3-946: a worn constant Restore is a cure cause
  relayToViewers(ctx.roster, player, 'PlayerEquipment', { id: player.id, slots: equipmentToL(kept), ...(player.rollsRelayed ? { rolls: player.rollsRelayed } : {}), ...(player.nthRelayed ? { nth: player.nthRelayed } : {}) });
}

function handleEquipment(ctx: StateCtx, player: Player, body: LTable): boolean {
  const slots = parseEquipment(body);
  if (!slots) return false;
  if (player.equipClaim?.timer) clearTimeout(player.equipClaim.timer);
  player.equipClaim = { slots, rolls: parseWornRolls(ctx, slots, body.get('rolls')), nth: parseWornNth(slots, body.get('nth')), stripped: 0 };
  applyEquipment(ctx, player, false);
  return true;
}

// Slot keys must go over the wire as Lua NUMBER keys, not strings.
function equipmentToL(slots: Record<number, string>): LTable {
  const t: LTable = new Map();
  for (const [k, v] of Object.entries(slots)) t.set(Number(k), v);
  return t;
}

function parseDynamicStat(v: LValue | undefined): DynamicStatDoc | undefined {
  const t = tbl(v);
  const c = t ? finite(t.get('c')) : undefined;
  const b = t ? finite(t.get('b')) : undefined;
  if (c === undefined || b === undefined) return undefined;
  const e = finite(t!.get('e')); // finding 1126: what a running Fortify (+) or Drain (-) holds of `c`
  return e !== undefined && e !== 0 && Math.abs(e) <= PEER_MAX_CEILING ? { c, b, e } : { c, b };
}

/** Finding 1870: the most that the content's running effects and the constant enchantments in the pack add to the magicka
 *  maximum. In the pack, not worn: the page says the maximum up to half a second before it says what is worn. Two of a
 *  kind at most (rings). */
function magickaRaises(ctx: StateCtx, player: Player): { int: number; mult: number } {
  const out = { int: 0, mult: 0 };
  if (!ctx.magickaRaise) return out;
  const add = (id: string, n: number, worn: boolean): void => {
    const r = ctx.magickaRaise!(id);
    if (r && r.worn === worn) { out.int += r.int * n; out.mult += r.mult * n; }
  };
  for (const a of player.actives?.values() ?? []) add(a.id, 1, false);
  const held = new Map((ctx.store.getCached(player.charId)?.inventory ?? []).map((i) => [i.id, i.n]));
  for (const [id, n] of player.pendingAcquired ?? []) held.set(id, (held.get(id) ?? 0) + n);
  for (const [id, n] of held) if (n > 0) add(id, Math.min(n, 2), true);
  return out;
}

// Finding 2601: WHAT THE PAGE DID TO ITS BARS ON A LINE THAT WAS ALREADY DEAD. A claim has no answer, so nobody knew which were
// heard: the potion was drunk and its health lost. The page numbers its changes; the record keeps the newest number together
// with the bars (one row: after a crash both are equally old) and goes out with the welcome. What stands above it was never heard: the
// page adds it up and says it once, through the outbox (PlayerBarsOwed): the changes only, never a bar.
function handleBarClaim(ctx: StateCtx, player: Player, body: LTable): boolean {
  const n = finite(body.get('n'));
  if (n !== undefined && Number.isSafeInteger(n) && n > (ctx.store.getCached(player.charId)?.barClaims?.heard ?? 0)) {
    ctx.store.update(player.charId, (doc) => { doc.barClaims = { heard: n, life: doc.barClaims?.life ?? 0 }; }, 'sweep');
  }
  return handleStatsDynamic(ctx, player, body);
}

/** Stood up, by a respawn or a friend: the count that goes with it to the page. */
export function newLife(store: Pick<PlayerStore, 'getCached' | 'update'>, charId: string): number {
  const life = (store.getCached(charId)?.barClaims?.life ?? 0) + 1;
  store.update(charId, (doc) => { doc.barClaims = { heard: doc.barClaims?.heard ?? 0, life }; }, 'soon');
  return life;
}

const BARS_OWED_MS = 60_000;
function handleBarsOwed(ctx: StateCtx, player: Player, body: LTable): boolean {
  const life = finite(body.get('life'));
  if (life === undefined) return false;
  // The hours of a refused rest healed nobody (handleStatsDynamic): its request is said again just before this.
  const refused = player.restRefusedAt !== undefined && Date.now() - player.restRefusedAt <= REST_REFUSED_MS;
  const gain = (k: string): number => (refused ? 0 : Math.max(0, finite(body.get(k)) ?? 0));
  const had = player.barsOwed?.life === life ? player.barsOwed : undefined;
  player.barsOwed = { at: Date.now(), life, hp: gain('hp') + (had?.hp ?? 0), mp: (finite(body.get('mp')) ?? 0) + (had?.mp ?? 0), ft: gain('ft') + (had?.ft ?? 0) };
  settleBarsOwed(ctx, player);
  return true;
}

/** Judged as any claim (maximum, budget, the grace of a respawn), on the bars the simulator last reported for this session's body:
 *  what an enemy took meanwhile stays taken. Before that report a change would be lost on the way or be in the record only. */
function settleBarsOwed(ctx: StateCtx, player: Player): void {
  const o = player.barsOwed;
  if (!o) return;
  const doc = ctx.store.getCached(player.charId), d = doc?.stats?.dynamic;
  if (Date.now() - o.at > BARS_OWED_MS || o.life !== (doc?.barClaims?.life ?? 0) || !d?.hp || d.hp.c <= 0 || player.avatarDead === true) {
    player.barsOwed = undefined; // another life's, or nobody to give it to
    log('info', 'state.bars_owed_dropped', { id: player.id });
    return;
  }
  if (player.barsReseed || player.peerStatsAt === undefined || Date.now() - player.peerStatsAt > PEER_STATS_FRESH_MS) return;
  player.barsOwed = undefined;
  const claim: LTable = new Map();
  for (const k of ['hp', 'mp', 'ft'] as const) {
    const have = d[k];
    if (!have || o[k] === 0) continue;
    const bar: LTable = new Map();
    bar.set('c', have.c); bar.set('b', have.b); bar.set('d', o[k]);
    claim.set(k, bar);
  }
  if (claim.size === 0) return;
  handleStatsDynamic(ctx, player, claim);
  log('info', 'state.bars_owed', { id: player.id, hp: Math.round(o.hp), mp: Math.round(o.mp), ft: Math.round(o.ft) });
}

function handleStatsDynamic(ctx: StateCtx, player: Player, body: LTable): boolean {
  const hp = parseDynamicStat(body.get('hp'));
  const mp = parseDynamicStat(body.get('mp'));
  const ft = parseDynamicStat(body.get('ft'));
  if (!hp && !mp && !ft) return false;
  // Phase 4A: while the PEER is reporting this player's avatar bars, the client's own
  // assertion is ignored -- one writer, same shape as the movement freshness gate. The
  // client's claim resumes ruling the moment peer reports stop (peer down, input tier
  // inactive for this player), so degraded mode needs no switchover signal here either.
  // OT3-766 follow-up (s446 on 468af73c, peer bars 35/640 after a full fill): WHILE THE BODY IS
  // BEING RESEEDED the peer rules nothing (its reports are held until the body says the record),
  // yet the client's own clock still says the peer rules, so its claims are partial -- and the
  // client-authoritative path below drops a partial claim quietly. The heal that filled the bar
  // in that window was lost, the body confirmed the record's OLD current, and the player stood at
  // 35 of 640. A claim in the hold is judged as one under the peer (same bounds), lands in the
  // record, and the body is reseeded with the record it changed (handleAvatarStatsBatch waits
  // for that one).
  const reseeding = player.barsReseed !== undefined;
  if (reseeding || (player.peerStatsAt !== undefined && Date.now() - player.peerStatsAt <= PEER_STATS_FRESH_MS)) {
    // A CLAIM NAMES ONLY WHAT THE CLIENT CHANGED. identity.lua sends just the bars it has a
    // local heal or spend for while the peer rules; a bar it merely echoes from the peer's
    // last report is omitted. Echoed, a report already overtaken by damage on the peer
    // re-raised the health (the bite undone) and re-filled the magicka (the cast free)
    // -- s113 measured the spend land at 12/50 and bounce back to 50/50 three seconds later.
    // CLIENT MAY HEAL, PEER MAY HURT. Potions, resting and self-cast healing all happen on
    // the client's engine (the avatar drinks nothing until the intent tier lands), so a
    // client assertion that RAISES a bar is a restoration and must reach the avatar -- or
    // every potion did nothing, overwritten by the un-restored avatar three seconds later.
    // A LOWER value is ignored: damage is peer-authored. Raises are capped at base. This is
    // the pre-input-tier trust boundary for healing, no wider; the intent tier narrows it.
    const cur = ctx.store.getCached(player.charId)?.stats?.dynamic;
    // A LEVEL-UP RAISES THE MAXIMUM, AND ONLY THE CLIENT LEVELS UP. The base of a bar is a
    // client-authored fact (level, endurance, intelligence -- all of them travel as client
    // diffs already), and while the peer ruled the bars it was thrown away with the rest of
    // the claim: a player who levelled mid-session kept the old maximum on the avatar, the
    // body that actually fights, until they relogged. Accepted within a plausible step; a
    // jump beyond it is the modified-client shape and is refused, loudly.
    // A level in Morrowind adds a few points, a few dozen at most; the budget is that many
    // points per stat per window, so ramping the maximum 50 points a tick to
    // 2000 and "healing" to it is refused at the second step.
    const MAX_BASE = 2000, MAX_BASE_STEP = 60, BASE_STEP_WINDOW_MS = 10_000;
    // MAGICKA IS INTELLIGENCE TIMES A MULTIPLIER, and the multiplier jumps: a Breton Atronach is
    // 3.5x, a High Elf Atronach 4.5x, and the client reports the bare 1x for a moment after a
    // cell change, before the race and birthsign abilities are back on. Both edges were refused
    // as implausible (prod 2026-10-20: 50 -> 175 refused, then 175 -> 50 twice), and
    // the avatar -- the body that casts -- kept the wrong maximum. Anything up to 5x intelligence
    // is a real character; the step rule still guards the range above it.
    const intel = ctx.store.getCached(player.charId)?.stats?.attributes?.intelligence;
    const MP_MULT_MAX = 5;
    const attrs = ctx.store.getCached(player.charId)?.stats?.attributes;
    const fatigueCeiling = ['strength', 'willpower', 'agility', 'endurance']
      .reduce((sum, a) => sum + (typeof attrs?.[a] === 'number' ? attrs[a] : 0), 0);
    // OT3-797 (s724 rerun: "base_step hp 1030 -> 515" on the second change): WereChangeScript takes
    // "werewolf blood" OUT of the spellbook on the first transformation, so the disease alone named
    // a lycanthrope for one night only. The character's own werewolf global (PCWerewolf = 1, kept on
    // the character: quests.ts CHARACTER_GLOBALS) says it from then on.
    // Finding 595: and the Ring of Hircine, for a lycanthrope (PCWerewolf -2 while it works) or anyone else.
    const lycanDoc = ctx.store.getCached(player.charId);
    const lycanthrope = canTurnWolf(lycanDoc);
    const intelSapped = (): boolean => {
      const dmg = attrs?.['intelligence_damage'];
      if (typeof intel === 'number' && typeof dmg === 'number' && dmg >= intel) return true;
      for (const a of player.actives?.values() ?? []) {
        const fx = cureCheck.effectsOf?.(a.id);
        if (fx && a.effects?.some((i) => { const e = fx[i]; return e !== undefined && SAP_ATTRIBUTE_EFFECTS.has(e[0]) && e[1] === INTELLIGENCE; })) return true;
      }
      return false;
    };
    const newBase = (k: 'hp' | 'mp' | 'ft', v: DynamicStatDoc): number | undefined => {
      const have = cur?.[k]; if (have === undefined) return undefined;
      if (Math.abs(v.b - have.b) < 0.5) return undefined;
      const nowMs = Date.now();
      const steps = (player.baseStepAt ??= {});
      // Finding 1124: the budget is the POINTS moved in the window, not one step whatever its size: two
      // level-ups seconds apart are honest (finding 039), and the second one's 4 health was refused.
      const step = Math.abs(v.b - have.b), last = steps[k];
      const moved = last !== undefined && nowMs - last.at < BASE_STEP_WINDOW_MS ? last : { at: nowMs, sum: 0 };
      const racialMagicka = k === 'mp' && typeof intel === 'number' && v.b >= 1 && v.b <= Math.min(MAX_BASE, intel * MP_MULT_MAX);
      if (racialMagicka) return v.b;
      // OT3-2158 (finding 1120): and the MODIFIED Intelligence: a brewed Fortify Intelligence of
      // hundreds (an alchemy loop) raises the maximum past five times the stored one. The records of
      // the running potions say how much; without one this is the step rule's, as before.
      if (k === 'mp' && typeof intel === 'number' && v.b >= 1) {
        // Finding 1870: and the gear's: a Fortify Intelligence ring on a High Elf Atronach (4.5 times), the Mantle
        // of Woe (5 times on top). The simulator's own body still says the maximum a moment later.
        const gear = magickaRaises(ctx, player);
        const fortified = fortifiedBy(player, ctx.recordOf, 'fortifyattribute', 'intelligence') + gear.int;
        if ((fortified > 0 || gear.mult > 0) && v.b <= (intel + fortified) * (MP_MULT_MAX + gear.mult)) return v.b;
      }
      // OT3-733 (s431 step 4): FATIGUE IS STRENGTH + WILLPOWER + AGILITY + ENDURANCE, each MODIFIED
      // (creaturestats.cpp setAttribute), so a Damage Strength lowers the base at once and every
      // Restore potion raises it 10 a drink. A 50-point drain was refused as one implausible step
      // and each potion after it fell inside the 10 s window: five honest potions, four refusals.
      // Anything from 0 up to the four stored BASE attributes is a real character; above it (a
      // Fortify) the step rule still applies.
      if (k === 'ft' && v.b >= 0 && v.b <= fatigueCeiling) return v.b;
      // OT3-737: ...and ABOVE it is a Fortify (Wraithguard, the Heart's blades, a potion) or a
      // cheat, never a level-up: the owner's engine derives it from its own view of the effects,
      // the avatar from its mirrored copy, so the two disagree for as long as the effect lasts.
      // s446 (1d545cd5): the owner's 152, 112, 105, 145 against a record of 51 were refused as
      // implausible steps on every claim, a warn line, a Refused and an anomaly each. Ignored,
      // quietly: the avatar's report keeps the doc, the claim's `c`/`d` still apply, and nothing
      // a client says can raise its fatigue maximum past its attributes.
      if (k === 'ft') return undefined;
      // OT3-772 (s724 on 468af73c): THE WEREWOLF'S HEALTH. Bloodmoon's transformation multiplies the
      // maximum by fWereWolfHealth (2.0) and turning back divides it (actorutil.cpp
      // applyWerewolfStats / restoreWerewolfStats): a lycanthrope's honest night change was refused
      // as an implausible step both ways ("refused base_step"). Explained only by the disease that
      // causes it in the stored spellbook ("werewolf blood"), and only the exact doubling or
      // halving: a forged jump of the same size by anyone else is still the step rule's.
      if (k === 'hp' && lycanthrope && (Math.abs(v.b - have.b * WEREWOLF_HEALTH) <= 1 || Math.abs(v.b * WEREWOLF_HEALTH - have.b) <= 1)) {
        log('info', 'state.werewolf_health', { from: player.name, before: Math.round(have.b), after: Math.round(v.b) });
        return v.b;
      }
      // OT3-797 (s724 on a8e57a07): AND ITS MAGICKA. A werewolf's Intelligence is 0, so the engine
      // recomputes the magicka maximum to 0 on the change (actorutil.cpp applyWerewolfStats ->
      // recalculateMagicka): "base_step mp 50 -> 0" was refused on every night. A lycanthrope's
      // maximum of 0 is accepted; turning back is the racial-magicka rule above (up to 5x the
      // stored Intelligence).
      if (k === 'mp' && lycanthrope && Math.abs(v.b) < 0.5) {
        log('info', 'state.werewolf_magicka', { from: player.name, before: Math.round(have.b) });
        return 0;
      }
      // OT3-1063 finding 401 (live 2026-12-13: "base_step mp 20 -> 0" four times, 11 s apart):
      // AND AN INTELLIGENCE TAKEN TO 0. Magicka is Intelligence times the multiplier, so a Drain
      // Intelligence (Skooma on a low-Intelligence character) or a Damage Intelligence that takes it
      // all makes the owner's maximum 0. Accepted with the evidence the server holds: the stored
      // intelligence_damage covering the stored Intelligence, or an active Drain/Damage/Absorb
      // Attribute effect. Lowering one's own maximum buys nothing; the way back is the racial rule.
      if (k === 'mp' && Math.abs(v.b) < 0.5 && intelSapped()) {
        log('info', 'state.magicka_sapped', { from: player.name, before: Math.round(have.b) });
        return 0;
      }
      // OT3-835 (s660 on cac7cf57): THE WRAITHGUARD'S SHOCK. ouch_wraithguard, the item script of
      // wraithguard_jury_rig, runs `player->ModHealth -200 - Random 25` on the first equip, and
      // that lands on the BASE (client 330 -> 128): refused as an implausible step on every claim,
      // for as long as the client lived, while the avatar kept 330. One DROP of 195..230 is accepted
      // while the character wears the jury rig (its equipped set, or the item's own global), once per
      // session; any other drop, a raise, or a second one is still the step rule's.
      if (k === 'hp' && player.wraithShockAt === undefined) {
        if (isWraithShock(player, lycanDoc, have.b, v.b)) {
          player.wraithShockAt = nowMs;
          if (player.charId) ctx.store.update(player.charId, markWraithShock);
          log('info', 'state.wraithguard_shock', { from: player.name, before: Math.round(have.b), after: Math.round(v.b) });
          return v.b;
        }
      }
      // OT3-1090 (live 2026-12-01: "base_step hp 35 -> 40" half a second after
      // ChargenComplete): CREATION SETS THE HEALTH MAXIMUM SEVERAL TIMES IN A FEW SECONDS -- the
      // race, the class, the sign and its abilities each change Strength or Endurance, and the
      // engine derives the maximum from them -- so the second change fell inside the step window
      // and an honest new character was flagged (refused under enforce). While creation runs and
      // for CHARGEN_SETTLE_MS after its edge, a maximum up to what creation can make (half of the
      // ceiling's Strength plus Endurance, OpenMW's level-1 health) is the character's.
      if (k === 'hp' && creationHealth(ctx, player, nowMs, v.b)) {
        steps[k] = { at: moved.at, sum: moved.sum + step };
        return v.b;
      }
      if (v.b < 1 || v.b > MAX_BASE || moved.sum + step > MAX_BASE_STEP) {
        noteGain(ctx, player, 'base_step', { stat: k, from: have.b, to: v.b });
        return undefined;
      }
      steps[k] = { at: moved.at, sum: moved.sum + step };
      return v.b;
    };
    // A REST THAT WAS REFUSED HEALED NOBODY. The guest's engine restored their body for the
    // hours the wait dialog asked for; the server refused the hours (timeSkip=owner). The
    // raise that follows is those hours' healing, in zero world time: dropped for a few
    // seconds after the refusal. A potion in that window is lost too; a small price.
    const restRefused = player.restRefusedAt !== undefined && Date.now() - player.restRefusedAt <= REST_REFUSED_MS;
    // THE GAIN, NOT THE BAR (backlog 461/460). `c` is the client's ARITHMETIC: the peer's last
    // report plus what it healed since -- and that report is stale the moment a raise lands,
    // because the avatar's next report takes a round trip to come back. Every claim in that
    // window computed `old report + small delta`, which was BELOW the doc the raise had just
    // written, so it was ignored here as an echo -- and the client had already zeroed the
    // delta it was built from. A 10x5 restore landed +6..+10 of its 50 (s165 #107/#111/#114).
    // identity.lua now sends the gain itself as `d`; applied on top of what the doc holds,
    // it is right whatever the client thinks the bar is. `c` stays the fallback for a client
    // that predates `d`. Same trust boundary: gains only for hp/ft, capped at the base, and
    // the restore budget below still bounds the rate.
    const gainOf = (k: 'hp' | 'mp' | 'ft'): number | undefined => finite(tbl(body.get(k))?.get('d'));
    // OT3-175 follow-up (s631 on d28601ee, both tries): THE RESPAWN'S BARS ARE THE SERVER'S. A
    // weakened respawn put the body at 17/35 (AvatarResurrect), and 0.45 s later it read 34: the
    // client's per-frame tracker still held the corpse's 0, measured the respawn's own refill as a
    // +17 heal and claimed it (`d`), and raise() added it to the half and sent AvatarRestore g=+17.
    // (A first death hid it: 35 + 35 is capped at the base.) For RESPAWN_CLAIM_GRACE_MS after a
    // respawn a claim's gains and spends are not taken -- the bars travel on AvatarResurrect,
    // never as a client heal; a base change still lands.
    const respawnGrace = player.respawnAt !== undefined && Date.now() - player.respawnAt < RESPAWN_CLAIM_GRACE_MS;
    const baseOnly = (k: 'hp' | 'mp' | 'ft', v: DynamicStatDoc) => {
      const have = cur?.[k]; if (have === undefined) return undefined;
      const b = newBase(k, v) ?? have.b;
      return b !== have.b ? { c: Math.min(have.c, b), b } : undefined;
    };
    // OT3-1063 (finding 245): A FORTIFIED BAR'S CEILING. A Fortify Health/Magicka/Fatigue (the
    // player's own, or a friend's put on the avatar by the peer) lifts the bar above its base; the
    // peer reports that modified maximum as `m` (avatars.lua avatarStatsTick). Capped at the base,
    // a cast from a fortified pool came out as no change at all (free) and a potion under the
    // fortified maximum stopped at the base. The ceiling is the PEER's word, never the client's.
    // Finding 2930: a change said as `d` is one the page measured, in tenths, and it says it once: half a point of a slow
    // healing (one or two a second) is no rounding. The half point stays for a bar without `d`, which is whole numbers.
    const leastOf = (d: number | undefined): number => (d !== undefined ? 0.04 : 0.5);
    const capOf = (k: 'hp' | 'mp' | 'ft', b: number): number => {
      const m = player.peerMax?.[k];
      return m !== undefined && m > b && Math.abs(b - (cur?.[k]?.b ?? b)) < 0.5 ? m : b;
    };
    const raise = (k: 'hp' | 'mp' | 'ft', v: DynamicStatDoc) => {
      if (respawnGrace) return baseOnly(k, v);
      // `have.b` (or a plausibly stepped new base), NEVER `v.b` outright: `v` is the client's
      // own untrusted body, so capping against its claimed base let a modified client assert
      // `{c: 99999, b: 99999}` and be stored at ten times its real maximum -- then forwarded
      // to the avatar as a restore.
      const have = cur?.[k]; if (have === undefined) return undefined;
      // A CORPSE IS NOT HEALED. The peer says this body is dead; a raise claimed now (a regen
      // tick, a restore racing the death) was added to the corpse's 0, the doc went above 0, and
      // the one PlayerDeath the client sends was then refused as unconfirmed -- dead for good
      // (s22 #172, backlog 520). The respawn clears avatarDead (server.ts) and the refill flows.
      // ...a corpse the DOC agrees is dead: avatarDead alone can be stale (a death report while
      // not driving sets it, and the living reports after it are gated), and it then refused
      // every heal of a living player (#175 s112).
      // OT3-322 (M2): ...nor one the downed rules still owe a respawn: avatarDead is per-session
      // (undefined after a rejoin), so a player who bled out offline came back and healed off 0.
      if (k === 'hp' && have.c <= 0 && (player.avatarDead === true || ctx.respawnOwed?.(player) === true)) return undefined;
      if (restRefused) {
        // Only the RAISE is the refused rest's healing; a base step in the window is a
        // level-up, and dropping it lost the health gain for the session (backlog 256).
        const b = newBase(k, v);
        if (b !== undefined && b !== have.b) return { c: Math.min(have.c, b), b };
        return undefined;
      }
      const b = newBase(k, v) ?? have.b;
      const d = gainOf(k);
      const top = capOf(k, b);
      const want = Math.min(d !== undefined ? have.c + Math.max(0, d) : v.c, top);
      if (want > have.c + leastOf(d) || b !== have.b) return { c: Math.max(want, Math.min(have.c, top)), b };
      return undefined;
    };
    // MAGICKA IS THE CLIENT'S IN BOTH DIRECTIONS. The avatar never casts (avatar.lua maps the
    // spell stance to Nothing; the owner's client casts and forwards the hit), so nothing on
    // the peer ever SPENDS magicka -- and under raise-only the cost of every spell was a
    // "lower" claim thrown away, then overwritten by the avatar's full bar on its next
    // report: casting was free. A spend is accepted like a restore, clamped to [0, base].
    // A LOSS THE WORLD DEALT (Damage/Absorb Magicka on the avatar) is not undone by it: the
    // peer's report writes the doc and the owner's bar (SelfStats), and a claim carrying its
    // change as `d` lands on top of that (avatarstats.test.ts). Only a client too old to send
    // `d` re-raises it with an absolute `c`.
    const spend = (v: DynamicStatDoc) => {
      if (respawnGrace) return baseOnly('mp', v); // the halved magicka is no cast
      const have = cur?.mp; if (have === undefined) return undefined;
      const b = newBase('mp', v) ?? have.b;
      const d = gainOf('mp'); // the net local change: a cast's cost and a restore alike
      // OT3-322: a spend is a cast: its effects are those of the spells pressed cast on just before
      // (CombatCast); none pressed = a spend that cures nothing (a table that knows effects).
      if (d !== undefined && d < -0.5) noteMagickaSpend(player);
      const want = Math.max(0, Math.min(d !== undefined ? have.c + d : v.c, capOf('mp', b)));
      return (Math.abs(want - have.c) > leastOf(d) || b !== have.b) ? { c: want, b } : undefined;
    };
    const r = { hp: hp && raise('hp', hp), mp: mp && spend(mp), ft: ft && raise('ft', ft) };
    // A FALL THE OWNER'S ENGINE MEASURED (identity.lua fallWatch). Under the WoW model the avatar
    // never falls by itself, so without this a long fall cost nothing. A LOSS only, capped at
    // the bar: the one thing a modified client can do with it is hurt itself.
    const fell = ctx.clientAuthority ? tbl(body.get('hp')) : undefined;
    // Finding 2381: the floor went with somebody else's world: that fall is nobody's fault and costs nothing.
    const free = (finite(fell?.get('fall')) !== undefined || fell?.get('kd') === true) && fallIsFree(player);
    const fallLoss = free ? undefined : finite(fell?.get('fall'));
    // ...and the fall knocked the owner down: lay the avatar down too (a fact about the owner's
    // own body, harmless to forge). Its own event: it may come with no bar change at all.
    if (!free && fell?.get('kd') === true && player.avatarDead !== true) {
      ctx.peerFor(player.cellKey)?.peer.sendEvent('AvatarRestore', { id: player.id, kd: true });
    }
    if (fallLoss !== undefined && fallLoss > 0 && cur?.hp && !(player.avatarDead === true && cur.hp.c <= 0)) {
      const base = r.hp ?? { c: cur.hp.c, b: cur.hp.b };
      r.hp = { c: Math.max(0, base.c - Math.min(fallLoss, base.b)), b: base.b };
    }
    // OT3-622: A CLIENT SCRIPT HURT ITS OWN PLAYER (Player->ModCurrentHealth -X: Keening or
    // Sunder wielded without Wraithguard, a scripted trap, a curse). The owner's engine withholds
    // the drop while the peer rules the body (statsextensions.cpp, the fall's gate) and claims it
    // as hp.script / ft.script; taken off the avatar here, so the peer's bars carry it and a
    // lethal one kills the body that fights (the death then comes back as any other). A LOSS
    // only, capped at the bar: a modified client can hurt nobody but itself with it. Not gated
    // on clientAuthority: under either model the avatar never runs the owner's scripts.
    // Magicka needs nothing: a scripted drain is a local spend and rides `d` (spend above).
    for (const k of ['hp', 'ft'] as const) {
      const loss = finite(tbl(body.get(k))?.get('script'));
      const have = cur?.[k];
      if (loss === undefined || !(loss > 0) || !have) continue;
      if (k === 'hp' && player.avatarDead === true && have.c <= 0) continue; // a corpse loses nothing
      const base = r[k] ?? { c: have.c, b: have.b };
      r[k] = { c: Math.max(0, base.c - Math.min(loss, base.b)), b: base.b };
    }
    if (!r.hp && !r.mp && !r.ft) return true; // nothing restored: consumed, not applied
    // Budget the HEALTH restoration (the one that decides whether you die) and the MAGICKA
    // one (the one that decides whether casting costs anything): a spend is accepted like a
    // restore, so without this a modified client refilled magicka at will (backlog 253).
    for (const k of ['hp', 'mp'] as const) {
      const gained = r[k] ? r[k].c - (cur?.[k]?.c ?? r[k].c) : 0;
      if (gained <= 0) continue;
      const nowMs = Date.now();
      if (player.restoreWindowAt === undefined || nowMs - player.restoreWindowAt > RESTORE_WINDOW_MS) {
        player.restoreWindowAt = nowMs;
        player.restoreInWindow = 0;
        player.restoreMpInWindow = 0;
      }
      const field = k === 'hp' ? 'restoreInWindow' : 'restoreMpInWindow';
      // OT3-1063 finding 418 (live 2026-12-17, twice at the Balmora Temple altar): counted from the
      // maximum this claim is allowed, not only the one before it. A cured Intelligence takes the
      // maximum from 60 back to 260 and the bar with it: 4 x 60 refused the whole claim, new
      // maximum included, so the altar did nothing for the avatar. newBase and the peer's `m`
      // bound that maximum (capOf), never the client's word alone.
      const most = Math.max(cur?.[k]?.b ?? 100, r[k] ? capOf(k, r[k].b) : 0);
      const budget = most * RESTORE_BUDGET_MULT;
      if ((player[field] ?? 0) + gained > budget) {
        noteGain(ctx, player, k === 'hp' ? 'restore_budget' : 'restore_budget_mp', {
          gained: Math.round(gained), inWindow: Math.round(player[field] ?? 0), budget });
        r[k] = undefined; // that bar is not applied: the peer's stands
        continue;
      }
      player[field] = (player[field] ?? 0) + gained;
    }
    if (!r.hp && !r.mp && !r.ft) return true; // consumed, not applied
    // Measured BEFORE the write: `cur` is the live doc the update below changes.
    // OT3-1028 (s724 on 88b3e8a1): A LOWERED MAXIMUM IS NO LOSS TO ADD. The change is measured
    // from the doc's bar CAPPED AT THE NEW BASE: the avatar caps its own bar when the base lands
    // (avatar.lua mpAvatarStats), so a `g` that also carried the cut took it twice. The werewolf's
    // morning claim (b 2060 -> 1030 against a doc of 2060/2060) went out as g = -1030, the body
    // already stood at 1030 (its own maximum written a moment before), and A died alone in an
    // empty house. A real loss (a spend, a script's or a fall's) still rides `g` in full.
    const changeOf = (k: 'hp' | 'mp' | 'ft') => {
      const v = r[k]; if (!v) return undefined;
      const had = cur?.[k]?.c ?? v.c;
      return v.c - Math.min(had, capOf(k, v.b));
    };
    const gains = { hp: changeOf('hp'), mp: changeOf('mp'), ft: changeOf('ft') };
    ctx.store.update(player.charId, (doc) => {
      const d = doc.stats?.dynamic; if (!d) return;
      // The effect's points stay in the bar whatever else is spent or healed (finding 1126).
      for (const k of ['hp', 'mp', 'ft'] as const) { const v = r[k]; if (v) d[k] = d[k]?.e ? { ...v, e: d[k].e } : v; }
    }, 'sweep');
    const worldPeer = ctx.peerFor(player.cellKey);
    // THE CHANGE RIDES ALONG AS `g`, and the avatar ADDS it. An absolute `c` raced the peer's
    // report already in flight: that report (taken before this restore landed) overwrote the
    // doc, the next claim's gain was added to the stale value, and a gain was lost per overlap
    // -- a 50-point heal reached the avatar as +42 (s165 #158). `c` stays for the doc's sake.
    const withG = (k: 'hp' | 'mp' | 'ft') => {
      const v = r[k]; if (!v) return {};
      return { [k]: { ...v, g: gains[k] } };
    };
    if (reseeding) {
      const doc = ctx.store.getCached(player.charId);
      const seeded = doc?.stats?.dynamic?.hp;
      if (worldPeer && doc && seeded) {
        worldPeer.peer.sendEvent('AvatarState', { ...(avatarStateBody(player.id, doc, player.bounty, JOIN_SEED, player) as Record<string, JsLike>), handover: true });
        player.barsReseed = { at: Date.now(), hp: settledBar('hp', seeded).c, b: seeded.b };
      }
      return true;
    }
    if (worldPeer) worldPeer.peer.sendEvent('AvatarRestore', { id: player.id, ...withG('hp'), ...withG('mp'), ...withG('ft') });
    return true;
  }
  // DEATH IS A FLUSH POINT. Everything else here rides the sweep, but hp reaching 0 must hit
  // the disk immediately: the client sends the death edge instantly, and a player who dies
  // and closes the tab in the same second would otherwise rejoin alive — a progress bug and
  // an exploit at once. Being alive is still cheap (sweep), so this costs a write per death,
  // not per tick.
  // OT3-627: A SPEND IS A SPEND WHOEVER RULES THE BARS. castCheck only heard of magicka spent
  // inside the peer branch above, so every cast whose claim landed here read as unpaid
  // (combat.cast_implausible kind=unpaid): a cast in a cell the peer does not hold, and the
  // claim right after a Recall/Intervention into one. identity.lua still sends the partial
  // `{mp: {c, b, d}}` there for up to 5 s (its peer clock has not run out) and that claim is
  // dropped by the full-triple rule just below, spend and all. Noted before that rule; `d`
  // when the client sent it, else the drop against the stored bar (an older client).
  {
    const mpBody = tbl(body.get('mp'));
    const dm = mpBody ? finite(mpBody.get('d')) : undefined;
    const had = ctx.store.getCached(player.charId)?.stats?.dynamic?.mp;
    if (mp && (dm !== undefined ? dm < -0.5 : had !== undefined && mp.c < had.c - 0.5)) noteMagickaSpend(player);
  }
  // Client-authoritative (nobody simulating this player): the full triple is the contract.
  // OT3-685: A PARTIAL CLAIM HERE IS THE CLIENT'S PEER CLOCK, NOT A BAD BODY. identity.lua sends
  // only the bars it changed while ITS clock says the peer rules (5 s past the last SelfStats),
  // and the server drops its own mark sooner: at every respawn (server.ts PlayerResurrect, so the
  // restored bars rule), and when the player's cell is not the peer's (holderOf above). A claim
  // in that gap (the resurrect's refill, a Recall's spend) was refused as 'shape': a warn line,
  // a StateRefused and a counted refusal for nothing the client did wrong. Dropped quietly; the
  // client's full snapshot follows once its clock runs out. A body with no bar at all is still
  // malformed (above).
  if (!hp || !mp || !ft) {
    log('debug', 'state.dynamic_partial_dropped', { from: player.name, hp: !!hp, mp: !!mp, ft: !!ft });
    return true;
  }
  // OT3-322 (M2): a respawn owed is collected before this body may report itself alive.
  const stored = ctx.store.getCached(player.charId)?.stats?.dynamic?.hp;
  if (hp.c > 0 && stored !== undefined && stored.c <= 0 && ctx.respawnOwed?.(player) === true) {
    log('info', 'state.heal_refused_respawn_owed', { player: player.name });
    return true;
  }
  const died = hp.c <= 0;
  ctx.store.update(player.charId, (doc) => {
    if (isWraithShock(player, doc, doc.stats?.dynamic?.hp?.b, hp.b)) markWraithShock(doc); // before the bars below
    if (!died) ctx.noteHealth?.(doc, hp.c); // finding 2600: up again; a death of the page's own it says itself
    doc.stats = { ...doc.stats, dynamic: { hp, mp, ft } };
  }, died ? 'now' : 'sweep');
  const msg = { id: player.id, hp, mp, ft, speed: baseSpeed(ctx, player) };
  // OT3-509: the 1 Hz bar report reaches the 3x3 from the interest index, not a roster walk.
  if (player.cellKey !== undefined) { const ck = player.cellKey; fanOut(msg, (m) => ctx.roster.interest.near(ck, (p) => p.peer.sendEvent('PlayerStatsDynamic', m))); }
  player.farBars = undefined; // finding 1023: the peer's next report is news to everybody
  return true;
}

// The owner's base Speed rides the bars to observers (backlog 134): attributes otherwise go
// to the store only, and a puppet running at its template's Speed lags a fast player and
// teleports. Read from the doc the client's PlayerAttributes already validated into.
function baseSpeed(ctx: StateCtx, player: Player): number | undefined {
  return ctx.store.getCached(player.charId)?.stats?.attributes?.speed;
}

// Flat string->finite-number map (attributes, skills). A MALFORMED body (too many keys, a bad
// key, a non-number, a negative) is refused whole. A key over MAX_STAT_VALUE never drops the
// rest of the map (OT3-589): with `clampOver` (the character has a stored, budgeted map) it is
// clamped to the bound; without (first declaration, chargen, harness) it is not taken from the
// client at all -- it keeps `keep[k]` (what the record held) or is left out. That is still the
// #369/#422 rule for the template (its 125 is never stored over a real character), but per key.
function parseNumberMap(body: LTable, player: Player, name: string, clampOver = false,
  keep?: Record<string, number>): Record<string, number> | undefined {
  const refuse = (why: string, key?: unknown, value?: unknown) => {
    log('warn', 'state.stat_refused', { from: player.name, name, why, key: String(key ?? ''), value: String(value ?? '') });
    return undefined;
  };
  if (body.size > MAX_STAT_ENTRIES) return refuse('too_many', body.size);
  const out: Record<string, number> = Object.create(null); // OT3-322 (L7): client keys
  for (const [k, v] of body) {
    const n = finite(v);
    if (typeof k !== 'string' || k.length === 0 || k.length > MAX_STAT_KEY || n === undefined) return refuse('shape', k, v);
    if (n < 0) return refuse('negative', k, v);
    const bound = clampOver ? MAX_STORED_STAT_VALUE : MAX_STAT_VALUE;
    if (n > bound) {
      let seen = statRefusalSeen.get(player);
      if (!seen) statRefusalSeen.set(player, seen = new Set());
      const sig = `${name}:${k}=${n}`;
      if (!seen.has(sig) && seen.size < MAX_STAT_ENTRIES * 2) {
        seen.add(sig);
        log('warn', clampOver ? 'state.stat_clamped' : 'state.stat_refused',
          { from: player.name, name, why: 'over_bound', key: k, value: String(n), bound });
      }
      if (clampOver) out[k] = bound;
      else if (keep?.[k] !== undefined) out[k] = keep[k];
      continue;
    }
    out[k] = n;
  }
  // Nothing the client sent was taken: not an (empty) map to store over the record.
  if (body.size > 0 && Object.keys(out).length === 0) return refuse('over_bound', 'all');
  return { ...out };
}

// #369: a key may rise by at most `limit` per LEVEL_STEP_MS window, ACCUMULATED across
// declarations (two +1 skill gains in ten seconds are ordinary play; +5 per tick is not). A
// lower value never counts. Returns false when this raise would exceed the budget.
/** What raiseWithin would still take for `key` in the current window. */
function raiseRoom(player: Player, key: string, limit: number): number {
  const cur = player.raiseBudget?.[key];
  const sum = cur && Date.now() - cur.at < LEVEL_STEP_MS ? cur.sum : 0;
  return Math.max(0, limit - sum);
}

/** OT3-1063 (finding 043): pay out the reputation handleLevel held back, as the window refills.
 *  The client declares it again only when something else in PlayerLevel changes, so the server
 *  converges on its own: on every later state event of this player and at the logout flush. */
export function settleHeldReputation(ctx: StateCtx, player: Player): boolean {
  const want = player.repHeld;
  if (want === undefined) return false;
  const stored = ctx.store.getCached(player.charId)?.stats?.reputation;
  if (stored === undefined || want <= stored) { delete player.repHeld; return false; }
  const grant = Math.min(want - stored, raiseRoom(player, 'reputation', REP_RAISE_PER_WINDOW));
  if (grant <= 0) return false;
  raiseWithin(player, 'reputation', grant, REP_RAISE_PER_WINDOW);
  if (stored + grant >= want) delete player.repHeld;
  ctx.store.update(player.charId, (doc) => (doc.stats = { ...doc.stats, reputation: stored + grant }));
  return true;
}

function raiseWithin(player: Player, key: string, delta: number, limit: number): boolean {
  if (delta <= 0) return true;
  const nowMs = Date.now();
  const b = (player.raiseBudget ??= {});
  const cur = b[key];
  const sum = cur && nowMs - cur.at < LEVEL_STEP_MS ? cur.sum : 0;
  if (sum + delta > limit) return false;
  b[key] = { at: cur && sum > 0 ? cur.at : nowMs, sum: sum + delta };
  return true;
}

// OT3-322: what a cure that waited for its cause does once judged. Accept: the record's damage
// falls to `to` (never raises it: damage taken since stands) and the peer cures the body by the
// difference. Refuse: the client is put back to what the record holds.
function attrCureLater(ctx: StateCtx, player: Player, key: string, to: number): { accept(): void; refuse(): void } {
  const attr = key.slice(0, -'_damage'.length);
  const current = () => ctx.store.getCached(player.charId)?.stats?.attributes?.[key] ?? 0;
  return {
    accept() {
      const cur = current();
      if (!(to < cur - 0.01)) return;
      ctx.store.update(player.charId, (doc) => {
        doc.stats = { ...doc.stats, attributes: { ...(doc.stats?.attributes ?? {}), [key]: to } };
      });
      ctx.peerFor(player.cellKey)?.peer.sendEvent('AvatarRestore', { id: player.id, ad: { [attr]: { to, by: cur - to } } });
    },
    refuse() { player.peer.sendEvent('SelfAttrDamage', { damage: { [attr]: current() } }); },
  };
}
// OT3-322: how long a pressed cast (CombatCast) names the spell a magicka spend paid for.
const CAST_EFFECT_MS = 3_000;
// OT3-322: a spend is a cast: its effects are those of the spells pressed cast on just before
// (CombatCast); none pressed = a spend that cures nothing (a table that knows effects). And the
// cast it pays for is not unpaid (castcheck.ts). Both bar paths call it (OT3-627).
function noteMagickaSpend(player: Player): void {
  const now = Date.now();
  const pressed = [...(player.casts ?? [])].filter(([, at]) => now - at <= CAST_EFFECT_MS).map(([id]) => id);
  cureCheck.noteCause(player, 'cast', cureCheck.effectsOf ? cureCheck.effectsOfIds(pressed) : undefined);
  castCheck.noteSpend(player);
}

// OT3-278 (progression audit F1/F9): A STAT RISES FROM A BUCKET THAT REFILLS, PER KEY. The old
// rule (+5 per key per 10 s, else refuse the WHOLE map) ratcheted: the stored copy kept the old
// value, the client re-sends only on change, so every later declaration was further away and
// refused again -- six quick training sessions, a burst of low-Alchemy potions or a level-up next
// to a skill book lost every later skill gain until relog, and flagged the player. Now each key
// spends from its own bucket (STAT_BUCKET_CAP points, refilling at STAT_BUCKET_REFILL_PER_S), a
// raise beyond it is CLAMPED (the rest of the map lands), and the unpaid remainder is held as
// pending and settled as the bucket refills (settlePendingStats: every later state event and
// the logout flush). Honest sources checked: a trainer +1 per session (gold + 2 game hours, at
// best ~1/s of clicking), a skill book +1 once, a level-up +5 to up to three attributes and +1
// luck, use-based gains (a level 5 skill rises every 2-3 uses at most), script rewards
// (ModPCSkill-style, single digits). A cheat's 5 -> 100 still takes 15 + 80 / 0.5 = ~175 s.
const STAT_BUCKET_CAP = 15;
const STAT_BUCKET_REFILL_PER_S = 0.5;
// One declaration (a ~1 s client diff) raising one key further than this over the last one the
// client DECLARED is counted as implausible (metric + log) -- a signal, never the refusal.
const STAT_IMPLAUSIBLE_STEP = 15;

// OT3-322 (review 2026-11-13): A PER-KEY BUCKET MAP IS BOUNDED WITHOUT EVER RESETTING. The
// inventory map used to be wiped past 2,048 keys ("a reset only ever grants more"): declaring
// 2,049 held ids at +1 then gold last refilled the gold bucket on every snapshot (~40k gold a
// second), and the stat map took any key and never shrank (memory). Past `max` keys, entries
// that have refilled (a full bucket is the same as none) are dropped, at most once a second;
// still full, a NEW key gets nothing (its raise is held like any over-budget one).
type BucketMap = Record<string, { tokens: number; at: number }>;
const bucketSizes = new WeakMap<BucketMap, number>();
const bucketPrunedAt = new WeakMap<BucketMap, number>();
function bucketSize(b: BucketMap): number {
  let n = bucketSizes.get(b);
  if (n === undefined) { n = Object.keys(b).length; bucketSizes.set(b, n); }
  return n;
}
function bucketPut(b: BucketMap, key: string, v: { tokens: number; at: number }): void {
  if (!(key in b)) bucketSizes.set(b, bucketSize(b) + 1);
  b[key] = v;
}
function bucketDrop(b: BucketMap, key: string): void {
  if (!(key in b)) return;
  bucketSizes.set(b, bucketSize(b) - 1);
  delete b[key];
}
/** True when `key` has (or may take) a slot in `b`. */
export function bucketRoom(b: BucketMap, key: string, max: number, nowMs: number,
  full: (key: string, e: { tokens: number; at: number }) => boolean): boolean {
  if (key in b || bucketSize(b) < max) return true;
  if (nowMs - (bucketPrunedAt.get(b) ?? -Infinity) >= 1_000) {
    bucketPrunedAt.set(b, nowMs);
    for (const [k, e] of Object.entries(b)) if (full(k, e)) bucketDrop(b, k);
  }
  return bucketSize(b) < max;
}
const MAX_STAT_BUCKETS = 256; // 2 maps x (8 attributes + 27 skills) is ~70
const MAX_INV_BUCKETS = 2048;

function bucketTokens(player: Player, key: string, nowMs: number): number {
  const b = (player.statBucket ??= {});
  const cur = b[key];
  if (!cur) return STAT_BUCKET_CAP;
  return Math.min(STAT_BUCKET_CAP, cur.tokens + (msSince(cur.at, nowMs) / 1000) * STAT_BUCKET_REFILL_PER_S);
}

// Grants up to `want` whole points from the key's bucket; returns what was granted.
function spendBucket(player: Player, key: string, want: number, nowMs: number): number {
  if (want <= 0) return 0;
  const b = (player.statBucket ??= {});
  if (!bucketRoom(b, key, MAX_STAT_BUCKETS, nowMs, (_k, e) =>
    e.tokens + ((nowMs - e.at) / 1000) * STAT_BUCKET_REFILL_PER_S >= STAT_BUCKET_CAP)) return 0;
  const have = bucketTokens(player, key, nowMs);
  const grant = Math.min(want, Math.floor(have));
  bucketPut(b, key, { tokens: have - grant, at: nowMs });
  return grant;
}

// FINDING 191: A LEARNED ABILITY IS A CAUSE FOR A BIG RAISE. The engine applies an ability's
// Fortify Attribute / Fortify Skill to the BASE (finding 063), so learning one is a one-step raise
// past STAT_IMPLAUSIBLE_STEP: vampirism's onset (Vampire_<clan>_PC, a global script three game days
// after the disease, no dialogue, quest or activation) declared +20 Strength/Willpower/Speed and +30
// on eight skills, eleven stat_raise anomalies on an honest account. The attributes reach the server
// a frame BEFORE the spellbook (mpSpellbookOut goes through global), so a big raise is held for
// ABILITY_RAISE_MS: a fresh ability (SPEL type 1) whose effects fortify that stat clears it, and
// whatever is still held after the window is noted as before. An ability learned first explains a
// raise that lands within the window. Skills: the content table keeps the effect's attribute byte
// only, so any Fortify Skill ability explains a skill raise (the ability itself is a content id the
// spellbook checks bound).
export const ABILITY_RAISE_MS = 10_000;
const FORTIFY_ATTRIBUTE = 79;
const FORTIFY_SKILL = 83;
const ATTRIBUTE_INDEX = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'];

function abilityFortifies(ctx: StateCtx, id: string): string[] {
  if (ctx.spellType?.(id) !== 1) return [];
  const out: string[] = [];
  for (const [e, a] of cureCheck.effectsOf?.(id) ?? []) {
    if (e === FORTIFY_ATTRIBUTE && ATTRIBUTE_INDEX[a] !== undefined) out.push(`attributes:${ATTRIBUTE_INDEX[a]}`);
    else if (e === FORTIFY_SKILL) out.push('skills:*');
  }
  return out;
}

function abilityExplains(player: Player, field: 'attributes' | 'skills', key: string, nowMs: number): boolean {
  const at = player.abilityFortAt;
  if (!at) return false;
  const t = field === 'skills' ? at['skills:*'] : at[`attributes:${key}`];
  return t !== undefined && nowMs - t <= ABILITY_RAISE_MS;
}

function holdStatRaise(ctx: StateCtx, player: Player, field: 'attributes' | 'skills', key: string, from: number, to: number, nowMs: number): void {
  if (abilityExplains(player, field, key, nowMs)) { metrics.implausibleGains.inc({ kind: 'stat_raise_ability' }); return; }
  const held = (player.statRaiseHeld ??= []);
  if (held.length >= 32) { noteGain(ctx, player, 'stat_raise', { field, key, from, to }); return; }
  held.push({ field, key, from, to, at: nowMs });
}

/** Notes the held big raises no ability explained within the window (all of them when `all`). */
export function judgeHeldStatRaises(ctx: StateCtx, player: Player, all = false, nowMs = Date.now()): void {
  const held = player.statRaiseHeld;
  if (!held) return;
  const keep = [];
  for (const h of held) {
    if (abilityExplains(player, h.field, h.key, nowMs)) { metrics.implausibleGains.inc({ kind: 'stat_raise_ability' }); continue; }
    if (!all && nowMs - h.at <= ABILITY_RAISE_MS) { keep.push(h); continue; }
    noteGain(ctx, player, 'stat_raise', { field: h.field, key: h.key, from: h.from, to: h.to });
  }
  if (keep.length > 0) player.statRaiseHeld = keep;
  else delete player.statRaiseHeld;
}

function noteAbilitiesLearned(ctx: StateCtx, player: Player, ids: readonly string[], nowMs: number): void {
  let learned = false;
  for (const id of ids) {
    const stats = new Set(abilityFortifies(ctx, id));
    const seen = (player.abilitiesPaid ??= new Set()), low = id.toLowerCase();
    const points = stats.size === 0 || seen.has(low) ? 0 : ctx.spellMag?.(id) ?? 0;
    if (points > 0) seen.add(low);
    for (const k of stats) {
      learned = true;
      (player.abilityFortAt ??= {})[k] = nowMs;
      if (points > 0) (player.abilityPoints ??= {})[k] = (player.abilityPoints[k] ?? 0) + points;
      if (k.startsWith('attributes:')) progressCheck.explainAttr(player, k.slice('attributes:'.length));
    }
  }
  if (player.abilityFortAt) judgeHeldStatRaises(ctx, player, false, nowMs);
  if (learned && player.statPending) settlePendingStats(ctx, player); // the numbers came a frame earlier
}

/** FINDING 989: AN ABILITY'S POINTS ARE NOT A CLIMB. The book holds the ability at once, so the record's numbers must
 *  hold its points at once too: the next login takes them off the stored numbers and lets the ability bring them again
 *  (identity.abilityRestoreShift). Paced like a gain, a vampire who left within a minute of the change lost up to 35
 *  points of a skill for good. Returns how many of `want` a fresh ability pays for: never more than its magnitude,
 *  each ability once a session. The rest is the bucket's. */
function abilityGrant(player: Player, field: 'attributes' | 'skills', key: string, want: number, nowMs: number): number {
  if (want <= 0 || !abilityExplains(player, field, key, nowMs)) return 0;
  const k = `${field}:${key}`, used = (player.abilityPointsUsed ??= {});
  const grant = Math.max(0, Math.min(want, (player.abilityPoints?.[field === 'skills' ? 'skills:*' : k] ?? 0) - (used[k] ?? 0)));
  if (grant > 0) used[k] = (used[k] ?? 0) + grant;
  return grant;
}

function handleNumberMap(ctx: StateCtx, player: Player, body: LTable, field: 'attributes' | 'skills'): boolean {
  // The first declaration (no baseline) is accepted as chargen's.
  const had = ctx.store.getCached(player.charId)?.stats?.[field];
  // ...and chargen keeps being chargen after that first declaration: a page reloaded mid-
  // creation reopens the baseline on the race step, and the class pick in the census office
  // (+10 favoured attributes, +15..25 major skills) is a raise no window allows. Refused, it
  // never landed: two characters on prod kept race-only stats and lost the class on the next login.
  const budgeted = !!had && !ctx.harness && player.inChargen !== true;
  const map = parseNumberMap(body, player, field, budgeted, had);
  if (!map) return false;
  for (const k of Object.keys(map)) if (!k.endsWith('_damage')) map[k] = crossing(player, `${field}:${k}`, map[k]!); // finding 736
  if (budgeted) {
    const nowMs = Date.now();
    const declared = (player.statDeclared ??= {})[field] ?? had;
    const pending: Record<string, number> = Object.create(null);
    for (const [k, v] of Object.entries(map)) {
      // #393: a key the previous declaration omitted is a raise FROM ZERO, not a free pass --
      // dropping Long Blade and re-adding it at 100 was measured against nothing.
      // A "<id>_damage" key is a DRAIN (Damage Attribute, a disease, ash chill): a bigger value
      // LOWERS the stat, so it is never a gain to budget (prod 2026-11-06). It is
      // still bounded by MAX_STAT_VALUE and non-negative in parseNumberMap.
      if (k.endsWith('_damage')) continue;
      const from = had![k] ?? 0;
      if (v - (declared[k] ?? 0) > STAT_IMPLAUSIBLE_STEP) {
        // Finding 191: a learned ability's points land on the base in one step (vampirism's
        // onset: +20 to three attributes, +30 to eight skills, from a timed global script with
        // no other cause). Judged once its spellbook add has had time to arrive.
        // Finding 192: an object whose script raises this stat by this much, just activated (the
        // Bittercup's +20), explains it once.
        if (statRaises.explains(player, field, k, v - (declared[k] ?? 0))) metrics.implausibleGains.inc({ kind: 'stat_raise_activate' });
        else holdStatRaise(ctx, player, field, k, declared[k] ?? 0, v, nowMs);
      }
      if (v <= from) continue;
      const own = abilityGrant(player, field, k, v - from, nowMs); // finding 989
      const grant = own + spendBucket(player, `${field}:${k}`, v - from - own, nowMs);
      if (grant < v - from) {
        map[k] = from + grant;
        pending[k] = v;
      }
    }
    player.statDeclared[field] = { ...map, ...pending };
    // OT3-384 (observe): what the server accepted feeds the progression plausibility check.
    progressCheck.seed(player, ctx.store.getCached(player.charId)?.stats?.levelProgress?.progress);
    let rose = 0;
    for (const [k, v] of Object.entries(map)) {
      if (k.endsWith('_damage') || v <= (had![k] ?? 0)) continue;
      if (field === 'skills') rose += Math.floor(v) - Math.floor(had![k] ?? 0);
      else if (abilityExplains(player, 'attributes', k, nowMs)) progressCheck.noteAttrRise(player, k, ['ability']);
      else progressCheck.noteAttrRise(player, k, cureCheck.causes(player));
    }
    if (field === 'skills') progressCheck.noteSkillRise(player, rose);
    const pend = (player.statPending ??= {});
    if (Object.keys(pending).length > 0) {
      pend[field] = pending;
      log('info', 'state.stat_deferred', { from: player.name, field, pending: JSON.stringify(pending) });
    } else {
      delete pend[field];
    }
  }
  // OT3-300: A CURE THAT IS NOT A RELAYED EFFECT. The avatar takes attribute damage from a body's
  // first doc only, so a restore the owner's engine did without a magic effect the relay carries
  // (a quest script's RestoreAttribute-style line, a temple / NPC service bought in dialogue, a
  // console command) never reached it: the body fought on drained. A FALL of `<attr>_damage`
  // against the record is said to the peer explicitly, as "reduce by at most `by`, never below
  // `to`": a relayed Restore that already healed the body is not counted twice, and damage the
  // body took since (not yet mirrored here) is not cured with it. Lowers only -- a rise is the
  // peer's Damage Attribute coming back through the owner -- and bounded by what the record held.
  // OT3-322 (H1): ...but only a cure the server saw a cause for (core/curecheck.ts). A refused
  // fall keeps the record's damage, and the client is put back to it (SelfAttrDamage) so its
  // sheet does not show a cure the world never had. A rise is recorded as that attribute being
  // hit: the combat window refuses a cure right after it.
  // A cure whose cause has not landed yet (enforce, or mid-fight) waits CURE_GRACE_MS with the
  // record unchanged; its cause applies it then (attrCureLater), or the sweep corrects it back.
  const cures: Record<string, { to: number; by: number }> = Object.create(null);
  const refused: Record<string, number> = Object.create(null);
  if (field === 'attributes' && had) {
    for (const [k, v] of Object.entries(map)) {
      if (!k.endsWith('_damage')) continue;
      const attr = k.slice(0, -'_damage'.length);
      const before = had[k] ?? 0;
      if (v > before + 0.01) cureCheck.noteAttrHit(player, attr);
      if (!(v < before - 0.01)) continue;
      const verdict = ctx.harness ? 'accept'
        : cureCheck.check(player, `attr:${attr}`, { what: 'attr', attr }, attrCureLater(ctx, player, k, v));
      if (verdict === 'accept') cures[attr] = { to: v, by: before - v };
      else { map[k] = before; if (verdict === 'refuse') refused[attr] = before; }
    }
  }
  // OT3-278 (F13): a RAISE is progress a world-process crash should not cost (the 45 s sweep
  // lost it); debounced, so a burst of gains is one write. Damage-only and unchanged maps sweep.
  const rose = !!had && Object.entries(map).some(([k, v]) => !k.endsWith('_damage') && v > (had[k] ?? 0));
  if (had) for (const [k, v] of Object.entries(map)) if (!k.endsWith('_damage')) noteRose(player, `${field}:${k}`, v - (had[k] ?? 0)); // finding 736
  ctx.store.update(player.charId, (doc) => {
    doc.stats = { ...doc.stats, [field]: map };
  }, rose ? 'debounced' : 'sweep');
  // OT3-654: the first declaration after creation ended in this session is creation's result.
  if (!had && player.chargenCeilingDue) clampToChargenCeiling(ctx, player, [field]);
  if (Object.keys(cures).length > 0) {
    ctx.peerFor(player.cellKey)?.peer.sendEvent('AvatarRestore', { id: player.id, ad: cures });
  }
  if (Object.keys(refused).length > 0) player.peer.sendEvent('SelfAttrDamage', { damage: refused });
  return true;
}

// OT3-278 (F1): pay out what a bucket held back, as it refills. The client declared these values
// and will not declare them again until something else changes, so the server converges on its
// own: on every later state event of this player and at the logout flush. Returns whether the
// doc changed (the caller pushes the avatar). A raise the client has since dropped below (a
// drain, a newer declaration) is no longer pending: handleNumberMap rewrote the pending set.
export function settlePendingStats(ctx: StateCtx, player: Player): boolean {
  const pend = player.statPending;
  if (!pend) return false;
  let changed = false;
  const nowMs = Date.now();
  for (const field of ['attributes', 'skills'] as const) {
    const want = pend[field];
    if (!want) continue;
    const stored = ctx.store.getCached(player.charId)?.stats?.[field];
    if (!stored) { delete pend[field]; continue; }
    const next = { ...stored };
    let left = false;
    for (const [k, v] of Object.entries(want)) {
      const from = next[k] ?? 0;
      if (v <= from) continue;
      const own = abilityGrant(player, field, k, v - from, nowMs); // finding 989
      const grant = own + spendBucket(player, `${field}:${k}`, v - from - own, nowMs);
      if (grant > 0) {
        next[k] = from + grant; changed = true;
        if (field === 'skills') progressCheck.noteSkillRise(player, Math.floor(from + grant) - Math.floor(from));
        else progressCheck.noteAttrRise(player, k, abilityExplains(player, field, k, nowMs) ? ['ability'] : cureCheck.causes(player));
      }
      if (from + grant < v) left = true;
    }
    if (changed) ctx.store.update(player.charId, (doc) => { doc.stats = { ...doc.stats, [field]: next }; }, 'debounced');
    if (!left) delete pend[field];
  }
  if (!pend.attributes && !pend.skills) delete player.statPending;
  return changed;
}

// OT3-9: CREATION IS OVER, so the stored stats must be ones creation can make. Clamped, not
// refused: the client already shows them, and a refused diff is never re-sent. Not checked
// mid-creation because the race and class can still change there. Returns what was cut.
// OT3-654: THE REAL CLIENT'S ORDER. The shipped client keeps attributes and skills silent until
// creation ends (identity.lua baselineReady opens on MP_ChargenDone) and sends ChargenComplete in
// that same tick, so at ChargenComplete nothing is stored and there is nothing to clamp; the first
// PlayerAttributes / PlayerSkills then came with no baseline and were taken whole (only the 110
// bound held). So a field not yet stored at that edge is DUE: this is asked again when its first
// declaration lands (handleNumberMap), for this session only. A returning character has stored
// stats and never comes here; a character whose stats predate the edge is checked at the edge.
// [limits] chargenCeilingCheck: observe counts and logs the excess and keeps it (OT3-421: a check
// is enforced only after a playtest shows no false refusals); enforce clamps.
export function clampToChargenCeiling(ctx: StateCtx, player: Player,
  fields: readonly ('attributes' | 'skills')[] = ['attributes', 'skills']): string[] {
  const doc = ctx.store.getCached(player.charId);
  if (doc?.stats?.attributes && doc?.stats?.skills) delete player.chargenCeilingDue;
  else player.chargenCeilingDue = true;
  const ceil = doc?.appearance ? ctx.chargenCeiling?.(doc.appearance) : undefined;
  if (!ceil || ctx.harness || player.system) return [];
  const cut: string[] = [];
  const clamp = (field: 'attributes' | 'skills') => {
    const m = doc?.stats?.[field];
    if (!m || !fields.includes(field)) return undefined;
    const out = { ...m };
    for (const [k, max] of Object.entries(ceil[field])) {
      if ((out[k] ?? 0) > max) { cut.push(`${field}:${k}=${out[k]}>${max}`); out[k] = max; }
    }
    return out;
  };
  const attributes = clamp('attributes'), skills = clamp('skills');
  if (cut.length === 0) return cut;
  const mode = ctx.chargenCeilingCheck?.() ?? 'enforce';
  noteGain(ctx, player, 'chargen_over', { cut, mode });
  if (mode === 'observe') return cut;
  ctx.store.update(player.charId, (d) => {
    d.stats = { ...d.stats, ...(attributes ? { attributes } : {}), ...(skills ? { skills } : {}) };
  });
  return cut;
}

/** OT3-1090: how long after creation's edge the health maximum may still settle. */
export const CHARGEN_SETTLE_MS = 30_000;
/** OT3-1090: a health maximum creation itself can make, while it runs or just after: at least 1,
 *  at most half the chargen ceiling's Strength plus Endurance (OpenMW sets a level-1 character's
 *  health to (Strength + Endurance) / 2). No ceiling known (no content table): not creation's. */
export function creationHealth(ctx: StateCtx, player: Player, nowMs: number, hp: number): boolean {
  const settling = player.inChargen === true
    || (player.chargenDoneAt !== undefined && nowMs - player.chargenDoneAt <= CHARGEN_SETTLE_MS);
  if (!settling || !(hp >= 1)) return false;
  const doc = ctx.store.getCached(player.charId);
  const ceil = doc?.appearance ? ctx.chargenCeiling?.(doc.appearance) : undefined;
  const str = ceil?.attributes?.strength, end = ceil?.attributes?.endurance;
  if (typeof str !== 'number' || typeof end !== 'number') return false;
  return hp <= Math.ceil((str + end) / 2);
}

// The Mark spot (backlog 155): a cell id and three finite numbers, plus the facing (finding 091:
// without it Recall after a relog faced north). An older client sends no rz: none is stored.
function handleMark(ctx: StateCtx, player: Player, body: LTable): boolean {
  const cell = recordId(body.get('cell'));
  const x = finite(body.get('x')), y = finite(body.get('y')), z = finite(body.get('z'));
  if (!cell || x === undefined || y === undefined || z === undefined) return false;
  const r = finite(body.get('rz'));
  const rz = r !== undefined && Math.abs(r) <= 8 ? r : undefined; // radians; anything else is junk
  ctx.store.update(player.charId, (doc) => (doc.mark = rz === undefined ? { cell, x, y, z } : { cell, x, y, z, rz }));
  return true;
}

// Backlog 230: the NPCs this character has spoken to (TalkedToPc), as content refs; the
// welcome record hands them back (connection.ts) and the client re-flags each NPC it meets.
const MAX_TALKED_TO = 4096; // finding 1958: 3,441 people are placed
function handleTalkedTo(ctx: StateCtx, player: Player, body: LTable): boolean {
  const list = body.get('list');
  if (!(list instanceof Map) || list.size === 0 || list.size > 64) return false;
  const keys: string[] = [];
  for (const [, v] of list) {
    const ref = v instanceof Map ? parseObjRef(v) : null;
    if (!ref || ref.kind !== 'ref') return false;
    keys.push(ref.key);
  }
  ctx.store.update(player.charId, (doc) => {
    const set = new Set(doc.talkedTo ?? []);
    for (const k of keys) if (doc.unheard?.[k] === undefined) set.add(k); // finding 2272
    doc.talkedTo = [...set].slice(-MAX_TALKED_TO);
  });
  return true;
}

// OT3-16: the skill books this character has read, so a relog does not teach them again.
const MAX_USED_BOOKS = 2048;
function handleBooksRead(ctx: StateCtx, player: Player, body: LTable): boolean {
  const list = body.get('list');
  if (!(list instanceof Map) || list.size === 0 || list.size > 512) return false;
  const ids: string[] = [];
  for (const [, v] of list) {
    const id = recordId(v);
    if (!id) return false;
    ids.push(id);
  }
  ctx.store.update(player.charId, (doc) => {
    const set = new Set(doc.usedBooks ?? []);
    for (const id of ids) set.add(id);
    doc.usedBooks = [...set].slice(-MAX_USED_BOOKS);
  });
  return true;
}

// OT3-1596 (finding 132): the used greater powers, a whole snapshot on change (mp.usedPowers):
// {list={{id=recordId, at=absolute game hours}, ...}}. An empty list clears the set. Only the
// owner's engine reads it back; the checks are bounds only (a forged entry can only block the
// sender's own power).
export const MAX_USED_POWERS = 64;
const MAX_POWER_HOURS = 24 * 366 * 1000;
function handlePowers(ctx: StateCtx, player: Player, body: LTable): boolean {
  const list = body.get('list');
  const t = list === undefined ? new Map() : tbl(list);
  if (!t || t.size > MAX_USED_POWERS) return false;
  const out: Record<string, number> = {};
  for (const [, v] of t) {
    const e = tbl(v);
    const id = e ? recordId(e.get('id')) : undefined;
    const at = e ? finite(e.get('at')) : undefined;
    if (!id || at === undefined || at < 0 || at > MAX_POWER_HOURS) return false;
    out[id] = at;
  }
  ctx.store.update(player.charId, (doc) => {
    if (Object.keys(out).length > 0) doc.powers = out; else delete doc.powers;
  });
  return true;
}

// OT3-1598 (finding 134): the Corprus worsenings, a snapshot on change (mp.corprusState):
// {w=count, next=absolute game hours}, or {} when no Corprus disease runs (clears). Only the owner's
// engine reads it back; bounds only (a forged count can only change the sender's own disease).
// Finding 1782: k = worsenings of a disease that ended, whose Strength and Endurance stay; with w and next, or alone.
export const MAX_CORPRUS_WORSENINGS = 10000;
function handleCorprus(ctx: StateCtx, player: Player, body: LTable): boolean {
  const wRaw = body.get('w');
  const nRaw = body.get('next');
  const count = (v: number | undefined): v is number => v !== undefined && Number.isInteger(v) && v >= 0 && v <= MAX_CORPRUS_WORSENINGS;
  const k = body.get('k') === undefined ? 0 : finite(body.get('k'));
  if (!count(k)) return false;
  const kept = k > 0 ? { k } : {};
  if (wRaw === undefined && nRaw === undefined) {
    ctx.store.update(player.charId, (doc) => { if (k > 0) doc.corprus = kept; else delete doc.corprus; });
    return true;
  }
  const w = finite(wRaw);
  const next = finite(nRaw);
  if (!count(w) || next === undefined || next < 0 || next > MAX_POWER_HOURS) return false;
  ctx.store.update(player.charId, (doc) => { doc.corprus = { w, next, ...kept }; });
  return true;
}

// OT3-505: the character's stolen-items registry, a whole snapshot on change (stolen.ts).
function handleStolen(ctx: StateCtx, player: Player, body: LTable): boolean {
  const list = parseStolen(body.get('list'));
  if (!list) return false;
  ctx.store.update(player.charId, (doc) => {
    noteUnstolen((player.unstolenAt ??= new Map()), doc.stolen, list); // OT3-574
    if (Math.max(list.length, doc.stolen?.length ?? 0) >= MAX_STOLEN) player.stolenFullAt = Date.now(); // finding 1957
    if (list.length) doc.stolen = list; else delete doc.stolen;
  });
  return true;
}

// OT3-469: the quick keys (nine, mp.getQuickKeys) and the custom map notes (mp.getMapNotes), whole
// snapshots on change. A save game carried both and MP uses none. Stored for the owner alone and
// handed back in the join record; nothing else reads them, so the checks are bounds only.
export const MAX_MAP_NOTES = 768; // finding 1959: it was 256
// Finding 628: 1024 a note, and all of them together what 256 notes of the old 256 were plus 32 KB: the
// list is one message (maxMsgBytes 256 KB). identity.lua (NOTE) cuts to the same limits, in bytes.
const MAX_NOTE_LEN = 1024;
const MAX_NOTES_TEXT = 256 * 256 + 32_768;
const MAX_NOTE_CELL = 128;
function handleQuickKeys(ctx: StateCtx, player: Player, body: LTable): boolean {
  const list = body.get('list');
  if (!(list instanceof Map) || list.size > 9) return false;
  const keys: NonNullable<PlayerDoc['quickKeys']> = [];
  for (let i = 1; i <= 9; i++) {
    if (!list.has(i)) { keys.push({ type: 3 }); continue; }
    const e = tbl(list.get(i));
    const type = e ? finite(e.get('type')) : undefined;
    if (type === 0 || type === 1 || type === 2) {
      const id = recordId(e?.get('id'));
      if (!id) return false;
      keys.push({ type, id });
    } else if (type === 3 || type === 4) keys.push({ type: 3 });
    else return false;
  }
  ctx.store.update(player.charId, (doc) => {
    if (keys.some((k) => k.type !== 3)) doc.quickKeys = keys; else delete doc.quickKeys;
  });
  return true;
}
function handleMapNotes(ctx: StateCtx, player: Player, body: LTable): boolean {
  const list = body.get('list');
  if (!(list instanceof Map) || list.size > MAX_MAP_NOTES) return false;
  const notes: NonNullable<PlayerDoc['mapNotes']> = [];
  let text = 0;
  for (const [, v] of list) {
    const e = tbl(v);
    const cell = e?.get('cell'), note = e?.get('note') ?? '';
    const x = e ? finite(e.get('x')) : undefined, y = e ? finite(e.get('y')) : undefined;
    if (typeof cell !== 'string' || cell.length === 0 || cell.length > MAX_NOTE_CELL
      || typeof note !== 'string' || note.length > MAX_NOTE_LEN || (text += note.length) > MAX_NOTES_TEXT || x === undefined || y === undefined) return false;
    notes.push({ cell, x, y, note });
  }
  ctx.store.update(player.charId, (doc) => {
    if (notes.length) doc.mapNotes = notes; else delete doc.mapNotes;
  });
  return true;
}

function handleLevel(ctx: StateCtx, player: Player, body: LTable): boolean {
  const level = finite(body.get('level'));
  if (level === undefined || !Number.isInteger(level) || level < 1 || level > 255) return false;
  // Reputation rides along (backlog 223): a uint8 in the engine, 0..255 or refused.
  const repRaw = body.get('reputation');
  let reputation = repRaw === undefined ? undefined : finite(repRaw);
  if (repRaw !== undefined && (reputation === undefined || !Number.isInteger(reputation) || reputation < 0 || reputation > 255)) return false;
  if (reputation !== undefined) reputation = crossing(player, 'reputation', reputation); // finding 736
  // A level moves by ONE at a time in Morrowind. Several at once is not a fast player, it is
  // a declaration — same absurd-only bar as the movement envelope, same non-rejecting answer.
  const hadStats = ctx.store.getCached(player.charId)?.stats;
  const had = hadStats?.level;
  // ...and by one per window. +1 was the legitimate step, and sixty of them a second reached
  // 255 in four seconds; a level-up takes minutes of play.
  const nowMs = Date.now();
  if (had !== undefined && level > had) {
    if (!ctx.harness && player.levelStepAt !== undefined && nowMs - player.levelStepAt < LEVEL_STEP_MS
      && !earnedQuickStep(hadStats?.levelProgress?.progress, level - had, parseLevelProgress(body)?.progress)) {
      noteGain(ctx, player, 'level_rate', { from: had, to: level });
      noteRefusedStep(player, had, level);
      return no('level_rate');
    }
    // #369: stamped only for an ACCEPTED step -- a refused jump used to start the window too,
    // so the honest +1 that followed it was refused as a rate trip.
    if (level - had < LEVEL_JUMP_LIMIT) {
      player.levelStepAt = nowMs; cureCheck.noteCause(player, 'level');
      progressCheck.seed(player, hadStats?.levelProgress?.progress);
      progressCheck.noteLevelUp(player, had, level, nowMs, parseLevelProgress(body)?.progress);
    }
  }
  // OT3-1063 (finding 361): a claim one above a step the server itself refused for its rate is
  // the client that kept that level (nothing corrects it) levelling again, not a jump. One level
  // lands (this window's step), the rest is refused as level_rate and the client says it again.
  if (had !== undefined && level - had >= LEVEL_JUMP_LIMIT && player.levelRefused !== undefined
    && player.levelRefused > had && level <= player.levelRefused + 1) {
    noteGain(ctx, player, 'level_rate', { from: had, to: level });
    noteRefusedStep(player, had, level);
    player.levelStepAt = nowMs; cureCheck.noteCause(player, 'level');
    progressCheck.seed(player, hadStats?.levelProgress?.progress);
    progressCheck.noteLevelUp(player, had, had + 1, nowMs,
      (parseLevelProgress(body)?.progress ?? 0) + (level - had - 1) * INCREASES_PER_LEVEL); // the levels still to land are paid
    ctx.store.update(player.charId, (doc) => (doc.stats = { ...doc.stats, level: had + 1 }), 'now');
    return no('level_rate');
  }
  if (player.levelRefused !== undefined && (had === undefined || level >= player.levelRefused)) delete player.levelRefused;
  if (had !== undefined && level - had >= LEVEL_JUMP_LIMIT) {
    // REFUSED, not merely counted. A level moves by one at a time in Morrowind: there is no
    // legitimate path that produces a jump this size, so unlike the inventory bar below there
    // is no false positive to trade against. Dropping the message leaves the server's own
    // level standing, and the client's next declaration is measured against that.
    noteGain(ctx, player, 'level_jump', { from: had, to: level });
    return no('level_jump');
  }
  // #369: reputation rides the same window budget as a stat (judged after the level, so a refused
  // step spends none of it).
  // OT3-1063 (finding 043): A SURPLUS HOLDS BACK THE REPUTATION ALONE. A raise past the window
  // refused the whole declaration: the level, the count of skill increases and each skill's
  // progress went with it. Two quest rewards in one conversation (the game is paused, so the
  // client declares their sum once) or the Heart's +10 beside another reward is a rise of more
  // than 10 in one message, and since the stored reputation never moved every later PlayerLevel
  // carried the same surplus and was refused too: no level-up, no skill-increase count saved
  // until relog, which then reset all of it (and the +5s, saved apart, stayed: finding 039's
  // ruin). Now what the window allows lands, the rest waits in repHeld and is paid out as the
  // window refills (settleHeldReputation), and the rest of the message is judged on its own.
  let repStored = reputation;
  if (reputation !== undefined && hadStats?.reputation !== undefined && !ctx.harness) {
    const rise = reputation - hadStats.reputation;
    if (!raiseWithin(player, 'reputation', rise, REP_RAISE_PER_WINDOW)) {
      noteGain(ctx, player, 'reputation_raise', { from: hadStats.reputation, to: reputation });
      const grant = raiseRoom(player, 'reputation', REP_RAISE_PER_WINDOW);
      raiseWithin(player, 'reputation', grant, REP_RAISE_PER_WINDOW);
      repStored = hadStats.reputation + grant;
      player.repHeld = reputation;
    } else delete player.repHeld;
  }
  // LEVEL PROGRESS rides along (the same way reputation does): NpcStats-only in the engine, so
  // nothing carried it, and every relog reset the count of skill increases toward the next
  // level to 0 while the raised skills stayed. A player who plays in short sessions could
  // build skills for days and never reach the 10 increases in one sitting -- they could not
  // level up. Optional and lenient: a malformed extra is dropped, never a reason to refuse the
  // level itself, and an old client that sends none leaves the stored copy untouched.
  const levelProgress = parseLevelProgress(body);
  const skillProgress = parseSkillProgress(body); // OT3-278 (state F2)
  if (levelProgress && hadStats?.levelProgress && had === level) progressCheck.noteProgress(player, levelProgress.progress - hadStats.levelProgress.progress);
  // Level-up is a specced flush point. A declaration that only moved the progress counter is
  // not: it happens on every skill gain, and the sweep (or the disconnect) persists it.
  if (repStored !== undefined && hadStats?.reputation !== undefined) noteRose(player, 'reputation', repStored - hadStats.reputation); // finding 736
  const progressOnly = had === level && (repStored === undefined || repStored === hadStats?.reputation);
  ctx.store.update(player.charId, (doc) => (doc.stats = {
    ...doc.stats, level,
    ...(repStored !== undefined ? { reputation: repStored } : {}),
    ...(levelProgress ? { levelProgress } : {}),
    ...(skillProgress ? { skillProgress } : {}),
  }), progressOnly ? 'sweep' : 'now');
  return true;
}

/** OT3-1063 (finding 361): remember a level-up refused for its rate. Only a claim one above the
 *  stored level (or one above the last refused claim) counts, so the allowance grows one level per
 *  refused honest step and never by a declared jump; each level still lands one window apart. */
function noteRefusedStep(player: Player, had: number, level: number): void {
  const top = player.levelRefused !== undefined && player.levelRefused > had ? player.levelRefused : had;
  if (level === top + 1) player.levelRefused = level;
}

/** OT3-1063 (finding 039): a level-up inside LEVEL_STEP_MS of the last one is honest when the
 *  stored count of skill increases already held another one. Morrowind takes iLevelUpTotal (10)
 *  off the count per level-up and opens the dialog again on the next sleep, so a player who
 *  trained or played long without resting levels twice in a few seconds (OK, T, Rest, OK). The
 *  timer alone refused that second step; the client's three retries fell inside the window too, so
 *  a relog before the next skill rise lost the level while the +5s were kept (and the next sleep
 *  granted them again), and a third level-up declared two above the stored level: level_jump, which
 *  quarantines the account (OT3-497). A quick step is taken only one level at a time, from a stored
 *  count of at least 10, and when the declaration's own count shows the 10 spent (no more than
 *  PROGRESS_STEP left over from rises in between). The count is the client's, as before: this lets
 *  nobody level faster than the increases they declared earned. */
function earnedQuickStep(storedProgress: number | undefined, step: number, declaredProgress: number | undefined): boolean {
  if (step !== 1 || storedProgress === undefined || declaredProgress === undefined) return false;
  return storedProgress >= INCREASES_PER_LEVEL && declaredProgress <= storedProgress - INCREASES_PER_LEVEL + PROGRESS_STEP;
}

// Skill increases counted toward the next level-up: `progress` (the 10 that opens the dialog),
// the per-attribute counts that set the dialog's x1..x5 attribute multipliers, and the
// per-specialization counts. Counts, not stats: bounded, whole, and not budgeted -- the worst a
// modified client gains is a level-up it could take anyway, still one step per window.
const MAX_LEVEL_PROGRESS = 10_000;
const LEVEL_ATTRIBUTES = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'];
const LEVEL_SPECIALIZATIONS = ['combat', 'magic', 'stealth'];
interface LevelProgressDoc {
  progress: number;
  attributes?: Record<string, number>;
  specializations?: Record<string, number>;
}
function parseLevelProgress(body: LTable): LevelProgressDoc | undefined {
  const count = (v: LValue | undefined): number | undefined => {
    const n = finite(v);
    return n !== undefined && Number.isInteger(n) && n >= 0 && n <= MAX_LEVEL_PROGRESS ? n : undefined;
  };
  const progress = count(body.get('progress'));
  if (progress === undefined) return undefined;
  const counts = (v: LValue | undefined, allowed: string[]): Record<string, number> | undefined => {
    const t = tbl(v);
    if (!t) return undefined;
    const out: Record<string, number> = {};
    for (const id of allowed) {
      const n = count(t.get(id));
      if (n !== undefined) out[id] = n;
    }
    return Object.keys(out).length > 0 ? out : undefined;
  };
  const attributes = counts(body.get('attributeIncreases'), LEVEL_ATTRIBUTES);
  const specializations = counts(body.get('specializationIncreases'), LEVEL_SPECIALIZATIONS);
  return { progress, ...(attributes ? { attributes } : {}), ...(specializations ? { specializations } : {}) };
}

// OT3-278 (state F2): each skill's progress toward its next point, a fraction in [0, 1). Lenient
// like the counters: a bad entry is dropped, never a reason to refuse the level. Plausibility is
// the range alone -- a full bar is one use from a point the skill budget still meters.
const MAX_SKILL_PROGRESS_KEYS = 64;
function parseSkillProgress(body: LTable): Record<string, number> | undefined {
  const t = tbl(body.get('skillProgress'));
  if (!t || t.size > MAX_SKILL_PROGRESS_KEYS) return undefined;
  const out: Record<string, number> = Object.create(null);
  for (const [k, v] of t) {
    const n = finite(v);
    if (typeof k !== 'string' || k.length === 0 || k.length > MAX_STAT_KEY || n === undefined || n < 0 || n >= 1) continue;
    out[k] = n;
  }
  return { ...out };
}

function parseIdList(v: LValue | undefined): string[] | undefined {
  const t = tbl(v);
  if (!t) return v === undefined ? [] : undefined; // omitted list = empty (nil-field convention)
  const out: string[] = [];
  for (const [, item] of t) {
    const id = recordId(item);
    if (!id) return undefined;
    out.push(id);
  }
  return out;
}

function handleSpellbook(ctx: StateCtx, player: Player, body: LTable): boolean {
  const add = parseIdList(body.get('add'));
  const remove = parseIdList(body.get('remove'));
  if (add === undefined || remove === undefined) return false;
  // #362: the book is client-authored and knowsSource reads it, so it is where a forged
  // source enters. What the server CAN check: a custom record belongs to the account that
  // minted it (nobody teaches a spellmaker spell to a friend) -- another account's is refused
  // and noted. A retail id cannot be checked without game data (no ESM spell set server-side)
  // and is accepted; peer grants (SelfSpells) land in the doc directly and re-add as a no-op.
  for (const id of add) {
    const rec = ctx.recordOf?.(id);
    if (rec && rec.byAccount !== undefined && rec.byAccount !== player.accountKey) {
      noteGain(ctx, player, 'spellbook_foreign_record', { id });
      return no('foreign_record');
    }
    // OT3-9: a retail id no loaded content defines is invented (the content table has every
    // SPEL record). A custom record is the RecordStore's, checked above.
    if (!rec && ctx.isKnownSpell && !ctx.isKnownSpell(id)) {
      noteGain(ctx, player, 'spellbook_unknown_spell', { id });
      return no('unknown_record');
    }
  }
  // OT3-616: a spell a dead NPC's OnDeath script gives the player (Dagoth Gares: corprus) that a
  // bystander's own engine added and declares here. Observe: counted and stored. Enforce: not
  // stored, and taken off the client's book again (SelfSpells remove), so the disease's effects
  // and its dialogue filters (PCCorprus) do not stay on that engine until a relog.
  const refused: string[] = [];
  // OT3-383 (observe): a retail spell the book did not hold, with no server-seen way of learning it.
  {
    const held = new Set(ctx.store.getCached(player.charId)?.spells ?? []);
    let fresh = add.filter((id) => !held.has(id) && !id.startsWith('$') && !id.startsWith('Generated:') && !ctx.recordOf?.(id));
    if (ctx.killEffects) {
      for (const id of fresh) if (!ctx.killEffects.allowSpell(player, id)) refused.push(id);
      if (refused.length > 0) fresh = fresh.filter((id) => !refused.includes(id));
    }
    if (fresh.length > 0) {
      noteAbilitiesLearned(ctx, player, fresh, Date.now()); // finding 191
      progressCheck.noteSpellAdd(player, fresh, cureCheck.causes(player),
        player.inChargen === true || ctx.store.getCached(player.charId)?.stats?.level === undefined);
    }
  }
  // OT3-300: A SPELL THE OWNER LOST IS CURED ON THE BODY TOO, explicitly. The avatar sheds only
  // what an earlier doc granted, so a disease the PEER gave the body (no doc granted it) and the
  // owner then cured without a relayed effect (a shrine, a temple's cure in dialogue, a script's
  // RemoveSpell) stayed on the body that fights.
  // OT3-322 (H2): ...but a bare declaration no longer strips what the client did not add itself
  // (spellRemovable). A refused removal stays in the record and on the avatar, and the client
  // gets the spell back (SelfSpells quiet).
  const had = ctx.store.getCached(player.charId);
  const recordHad = new Set(had?.spells ?? []);
  // OT3-322: a curable one (disease, blight) needs a cause that cures THAT (curecheck); one
  // whose cause has not landed yet stays in the record and on the avatar until it does
  // (spellCureLater), or is given back when the grace runs out.
  const keep: string[] = [];
  const held: string[] = [];
  const cured = remove.filter((id) => {
    if (!recordHad.has(id)) return false;
    const r = ctx.harness ? true : spellRemovable(ctx, player, id, had?.spellSrc?.[id], add);
    if (r === true) return true;
    if (r === 'curable') {
      const v = cureCheck.check(player, `spell:${id}`, { what: 'spell', id, t: ctx.spellType?.(id) }, spellCureLater(ctx, player, id));
      if (v === 'accept') return true;
      if (v === 'pending') { held.push(id); return false; }
    }
    keep.push(id);
    return false;
  });
  ctx.store.update(player.charId, (doc) => {
    const spells = new Set(doc.spells ?? []);
    const src: Record<string, 'c' | 'p'> = Object.assign(Object.create(null), doc.spellSrc ?? {});
    // A LOCAL dynamic id ("$dynamic3", "Generated:0x1") is one engine's private name for a
    // record still registering; it means nothing to the next engine and never belongs in
    // the doc. The client re-declares the spell under its net id a tick later (global.lua
    // mpSpellbookOut).
    for (const id of add) {
      if (id.startsWith('$') || id.startsWith('Generated:') || spells.has(id) || refused.includes(id)) continue;
      spells.add(id);
      src[id] = 'c';
    }
    for (const id of remove) if (!keep.includes(id) && !held.includes(id)) { spells.delete(id); delete src[id]; }
    doc.spells = [...spells].slice(0, MAX_SPELLS);
    const kept = new Set(doc.spells);
    for (const id of Object.keys(src)) if (!kept.has(id)) delete src[id];
    doc.spellSrc = { ...src };
    bookSettled(doc, [...add, ...remove]);
    bookTaken(doc, refused);
  });
  // OT3-278 (wire F5): the vampire spell an appearance named before the book held it.
  const vamp = player.vampireClaim;
  if (vamp && (ctx.store.getCached(player.charId)?.spells ?? []).includes(vamp)) {
    player.vampireClaim = undefined;
    let app: PlayerAppearanceDoc | undefined;
    ctx.store.update(player.charId, (doc) => { if (doc.appearance) { doc.appearance.vampireSpell = vamp; app = doc.appearance; } });
    if (app) relayToViewers(ctx.roster, player, 'PlayerAppearance', { id: player.id, ...app });
  }
  if (keep.length > 0) player.peer.sendEvent('SelfSpells', { add: keep, quiet: true });
  if (refused.length > 0) player.peer.sendEvent('SelfSpells', { remove: refused, quiet: true }); // OT3-616
  if (cured.length > 0) sendSpellCure(ctx, player, cured);
  return true;
}
/** FINDING 1261: A TRANSFORMATION IS STORED IN ONE STEP. Vampire_<Clan>_PC and Vampire_Cure_PC write PCVampire in the frame
 *  they give or take the spells, but the page tells the spells and the numbers up to three frames later. Whoever was cut
 *  off in between was stored half changed. The record takes all of it with the global; the page's own report then changes
 *  nothing. Called after PCVampire or VampClan was stored (the caller leaves a login's replay to the login's repair). */
export function vampireChanged(ctx: StateCtx, player: Player): void {
  const doc = ctx.store.getCached(player.charId), change = doc && vampireBook(doc);
  if (!change) return;
  const held = change.drop.filter((id) => doc.spells!.some((s) => s.toLowerCase() === id));
  noteAbilitiesLearned(ctx, player, change.add, Date.now()); // numbers that cross this on the way are explained
  ctx.store.update(player.charId, (d) => { editBook(d, change.add, change.drop); }, 'now');
  for (const numbers of [player.statDeclared, player.statPending]) if (numbers) movePoints(numbers, change.add, change.drop);
  player.peer.sendEvent('SelfSpells', { add: change.add, remove: held, quiet: true });
  if (held.length > 0) sendSpellCure(ctx, player, held);
  log('info', 'state.vampire_changed', { charId: player.charId, added: change.add.length, removed: held.length });
}
function sendSpellCure(ctx: StateCtx, player: Player, cured: string[]): void {
  const now = Date.now();
  const at = (player.spellCuredAt ??= new Map());
  for (const id of cured) at.set(id, now);
  if (at.size > 256) for (const [k, t] of at) if (now - t > CURE_RACE_MS) at.delete(k);
  // Sent before the AvatarState the router sends after this handler, on the same channel.
  ctx.peerFor(player.cellKey)?.peer.sendEvent('AvatarRestore', { id: player.id, cure: cured });
}
// OT3-322: a disease removal that waited for its cause. Accept: out of the record and off the
// body. Refuse: the client gets it back (quiet). Either only while the record still holds it.
function spellCureLater(ctx: StateCtx, player: Player, id: string): { accept(): void; refuse(): void } {
  const holds = () => ctx.store.getCached(player.charId)?.spells?.includes(id) === true;
  return {
    accept() {
      if (!holds()) return;
      ctx.store.update(player.charId, (doc) => {
        doc.spells = (doc.spells ?? []).filter((s) => s !== id);
        if (doc.spellSrc) { const src = { ...doc.spellSrc }; delete src[id]; doc.spellSrc = src; }
      });
      sendSpellCure(ctx, player, [id]);
    },
    refuse() { if (holds()) player.peer.sendEvent('SelfSpells', { add: [id], quiet: true }); },
  };
}
// A peer report of a spell the owner cured this recently was taken before the cure reached the
// body (OT3-300): it is not a new catch, and taking it gave the disease straight back.
export const CURE_RACE_MS = 5_000;

// OT3-322 (H2): what a bare PlayerSpellbook removal may take out of the record. SPDT types
// (gen-content-table.mjs): 0 spell, 1 ability, 2 blight, 3 disease, 4 curse, 5 power.
// PROTECTED (abilities, curses, vampirism and lycanthropy once broken out, corprus): never by a bare declaration,
// whoever added it -- only right after a journal write (the vampire/werewolf/corprus cures are
// quest dialogue results that write the journal in the same exchange; curecheck 'quest').
// OT3-328: ...or the retail transformation scripts, which write no journal (transformationRemoval).
// Unknown type (no table, or a table without types): the id denylist below decides.
// CURABLE (common disease, blight): what the client added itself, or with a cure cause
// (curecheck.spell: observe lets an unmatched one through, enforce refuses it).
// Anything else (an ordinary spell or power): the client's own book to manage.
const PROTECTED_SPELL_ID = /^(vampire|werewolf|lycanthrop)|corprus|^bm_(wolf|were)/i;
const BLOOD_DISEASE = /^(vampire blood .+|werewolf blood)$/i; // without the table's types
const SPELL_ABILITY = 1, SPELL_BLIGHT = 2, SPELL_DISEASE = 3, SPELL_CURSE = 4;
export function spellRemovable(ctx: StateCtx, player: Player, id: string, src: 'c' | 'p' | undefined,
  adding: readonly string[] = []): boolean | 'curable' {
  const t = ctx.spellType?.(id);
  // Finding 1783: a vampire's or a werewolf's BLOOD is a common disease until it breaks out, and a Cure Common Disease ends
  // it, as in the game. Protected by its name, it was handed back whatever had cured it: only the change itself took it.
  const blood = t !== undefined ? t === SPELL_DISEASE : BLOOD_DISEASE.test(id);
  if (blood && transformationRemoval(ctx.store?.getCached(player.charId), id, src, adding)) return true;
  const isProtected = t === SPELL_ABILITY || t === SPELL_CURSE || (!blood && PROTECTED_SPELL_ID.test(id));
  if (isProtected) {
    // OT3-1509 (finding 075): CHARACTER CREATION SWAPS ABILITIES. A race or birthsign changed
    // (the review dialog in the Census and Excise Office, or going back a step) takes the old
    // one's abilities out of the book (MWMechanics::CharacterCreation); any race and sign is
    // the player's to pick there, so the removal stands. Refused, the record kept the old sign's
    // ability next to the new one's (live: "elfborn ability" with a later sign), for good.
    // Never the transformations: chargen gives none of them.
    if (player.inChargen === true && !PROTECTED_SPELL_ID.test(id)) return true;
    if (cureCheck.causes(player).includes('quest')) return true;
    if (transformationRemoval(ctx.store?.getCached(player.charId), id, src, adding)) return true;
    // A curse (SPDT 4) that is not vampirism/lycanthropy/corprus also goes with a Remove Curse
    // effect the server saw (a potion, scroll, spell or shrine whose effects the table knows).
    if (t === SPELL_CURSE && !PROTECTED_SPELL_ID.test(id) && cureCheck.hasEffect(player, EFFECT.RemoveCurse)) return true;
    cureCheck.protectedSpell(player, id);
    return false;
  }
  if (src === 'c') return true;
  const curable = t !== undefined ? t === SPELL_DISEASE || t === SPELL_BLIGHT : src === 'p';
  if (!curable) return true;
  return 'curable';
}

// OT3-328: THE TRANSFORMATIONS TAKE PROTECTED SPELLS OUT WITH NO JOURNAL WRITE. Each is the
// game's own script on the owner's engine (retail Morrowind/Bloodmoon), and each leaves a trace
// the server already holds, so these removals go through (they were refused in every mode, and
// the client was handed the spell back):
//   "vampire blood <clan>" (the disease)  Vampire_<Clan>_PC removes it and, in the same frame,
//       adds "Vampire Attributes" and sets PCVampire 1: the same declaration adds it, the book
//       holds it, or the character's PCVampire is 1.
//   "werewolf blood" (the disease)  WereChangeScript's first change (5 s after WereCheckScript
//       set PCWerewolf 1): the character's PCWerewolf is 1.
//   "werewolf vision" / "werewolf regeneration" / "werewolf resists"  added at each nightfall and
//       removed at each dawn by WereChangeScript / WereChange2Script / HircineRingScript: the
//       client added them itself (`c`), or the character is a lycanthrope. Removing a werewolf
//       form's own gifts helps nobody, so this is no cure a cheat can buy.
// Finding 987: ...and a cure told LATE. The page closed in the second after it: the journal and PCVampire were heard
// then, the spells come from the next page's storage, past the journal's window. Handed back, the character was
// cured on paper and a vampire (or a corprus carrier) for good. The cure on the character's record is the cause:
//   "vampire ..." spells: PCVampire -1 (Vampire_Cure_PC sets it as it takes them; no way back to vampirism).
//   "corprus": A2_3_CorprusCure 50 (Fyr's potion; its result gives the immunity too).
const VAMPIRE_BLOOD = /^vampire blood /;
const VAMPIRE_SPELL = /^vampire (attributes|skills|immunities|sun damage|touch|(aundae|berne|quarra) specials)$/;
const VAMPIRE_ATTRIBUTES = 'vampire attributes';
const WEREWOLF_FORM = new Set(['werewolf vision', 'werewolf regeneration', 'werewolf resists']);
function transformationRemoval(doc: PlayerDoc | undefined, id: string, src: 'c' | 'p' | undefined, adding: readonly string[]): boolean {
  const lc = id.toLowerCase();
  if (VAMPIRE_BLOOD.test(lc)) {
    const has = (list: readonly string[] | undefined) => (list ?? []).some((sp) => String(sp).toLowerCase() === VAMPIRE_ATTRIBUTES);
    return has(adding) || has(doc?.spells) || charGlobal(doc, 'pcvampire') === 1;
  }
  if (VAMPIRE_SPELL.test(lc)) return charGlobal(doc, 'pcvampire') === -1;
  if (lc === 'corprus') return charStage(doc, 'a2_3_corpruscure') >= 50;
  if (lc === LYCANTHROPY) return charGlobal(doc, 'pcwerewolf') === 1;
  if (WEREWOLF_FORM.has(lc)) return src === 'c' || isLycanthrope(doc);
  return false;
}

// Deliberately absurd-only thresholds, exactly like the movement envelope: Morrowind has
// legitimate bulk (a merchant's stock bought out, 400 arrows, a hoard moved in one go), and a
// false positive on a real player is worse than a cheat that has to stay under the bar.
// Containers ARE server-transactional (worldstate.containerOp conserves take/put), but
// PlayerInventory bypasses them entirely and overwrites the doc, so this is the only place a
// declared hoard is visible at all.
// ponytail: heuristic, not a ledger. A real ledger needs purchase/barter to be server-side
// first, otherwise every shopping trip is a false positive.
// These now REJECT rather than count, so they are set where a false positive is implausible
// rather than where a cheat is obvious — a refused declaration costs a real player their
// inventory sync, which is worse than a cheat that has to stay under the bar. Barter is
// client-side, so a merchant bought out in one go is the shape most likely to trip the breadth
// rule; both were raised when they stopped being advisory. metrics.implausibleGains still
// records every trip, so what real players actually hit is measurable before tightening.
// A single stack is already hard-capped at MAX_COUNT (10000) by the shape check above, so this
// rule only catches a near-max jump appearing in one step; the breadth rule below is the one
// doing real work. Kept under MAX_COUNT deliberately — a threshold above it can never fire.
// OT3-278: one declaration gaining this much of one id with no server-seen source is COUNTED as
// implausible (metric + log) -- a signal; what is stored is decided by INV_BUDGET above.
const IMPLAUSIBLE_STACK = 9000;
const IMPLAUSIBLE_DISTINCT = 250;
// Morrowind levels one at a time (#369: exactly one -- a jump of two is a declaration).
const LEVEL_JUMP_LIMIT = 2;

// Kinds where the client already marked the claim as sent and stays diverged unless told.
const TELL_CLIENT = new Set(['active_spell_flood', 'active_spell_unknown', 'base_step']);
function noteGain(ctx: StateCtx, player: Player, kind: string, detail: Record<string, unknown>): void {
  metrics.implausibleGains.inc({ kind });
  // OT3-278 (false-positives F13): every check lands on the one refusal surface (counter, the
  // account's last-20 list on the roster / `/flags`, and a Refused to the client where it diverges).
  refusals.refuse(player, kind, 'implausible', { client: TELL_CLIENT.has(kind), detail });
  ctx.noteAnomaly?.(player.accountKey, kind);
  log('warn', 'state.implausible_gain', { kind, player: player.name, account: player.accountKey, ...detail });
}

function invRule(key: string): { cap: number; perS: number } {
  return key === 'gold' ? INV_BUDGET.gold : key === 'breadth' ? INV_BUDGET.breadth : INV_BUDGET.item;
}

function invKey(id: string): string { return id === GOLD ? 'gold' : `i:${id}`; }

/** Grants up to `want` from `key`'s refilling bucket; returns what was granted. */
function invSpend(player: Player, key: string, want: number, nowMs: number): number {
  if (want <= 0) return 0;
  const { cap, perS } = invRule(key);
  const b = (player.invBucket ??= {});
  const cur = b[key];
  // gold and breadth always keep their slot: they are the two the bound protects.
  if (!cur && key !== 'gold' && key !== 'breadth' && !bucketRoom(b, key, MAX_INV_BUCKETS, nowMs, (k, e) => {
    const r = invRule(k);
    return e.tokens + ((nowMs - e.at) / 1000) * r.perS >= r.cap;
  })) return 0;
  const have = cur ? Math.min(cap, cur.tokens + (msSince(cur.at, nowMs) / 1000) * perS) : cap;
  const grant = Math.min(want, Math.floor(have));
  if (have - grant >= cap) bucketDrop(b, key);
  else bucketPut(b, key, { tokens: have - grant, at: nowMs });
  return grant;
}

const HELD_TELL = msg('srv.inventory.held');

// Applies INV_BUDGET to one declaration: returns the snapshot to store (the surplus of each key
// beyond its budget taken off) and records what is held in player.invHeld.
function budgetInventory(ctx: StateCtx, player: Player, before: ReadonlyMap<string, number>,
  out: { id: string; n: number }[]): { id: string; n: number }[] {
  const declared = new Map<string, number>();
  for (const i of out) declared.set(i.id, (declared.get(i.id) ?? 0) + i.n);
  const nowMs = Date.now();
  const held = new Map<string, number>();
  const allow = new Map<string, number>();
  const evidence: Record<string, unknown>[] = [];
  let flag = false;
  let newHeld = 0;
  const redeclared: Record<string, unknown>[] = [];
  const deferredLog: { item: string; n: number }[] = []; // OT3-736
  const goldFell = (declared.get(GOLD) ?? 0) < (before.get(GOLD) ?? 0);
  // Finding 157: the ingredients this declaration shows leaving the pack (a brew's inputs).
  if (ctx.itemEffects) {
    const fell = new Map<string, number>();
    for (const [id, had] of before) {
      const left = had - (declared.get(id) ?? 0);
      if (left > 0 && id !== GOLD && (ctx.itemEffects(id)?.length ?? 0) > 0) fell.set(id, left);
    }
    noteBrewFell(player, fell, nowMs);
  }
  // Finding 193: an item a dialogue result buys for gold (the museum's artifacts) leaving the pack.
  if (dialogueSales.goldFor) {
    const fell = new Map<string, number>();
    for (const [id, had] of before) if (id !== GOLD && had > (declared.get(id) ?? 0)) fell.set(id, had - (declared.get(id) ?? 0));
    dialogueSales.noteFell(player, fell, nowMs);
  }
  for (const [id, n] of declared) {
    const had = before.get(id) ?? 0;
    const gain = n - had;
    if (gain <= 0) continue;
    let credit = itemSources.serverCredit(player, id, nowMs);
    let unexplained = gain - credit;
    if (unexplained <= 0) continue;
    // OT3-736: the part a container take still on its way may bring is DEFERRED: not judged, not
    // stored now. The take credits the doc itself when it lands (valueMoved); refused, it brings
    // nothing and the client puts the item back. A declaration that overtook its take (s431:
    // 25,000 gold out of the player's own chest) was counted as an implausible gain.
    const deferred = Math.min(unexplained, takesInFlight(player, id, nowMs));
    if (deferred > 0) {
      unexplained -= deferred;
      allow.set(id, n - deferred);
      deferredLog.push({ item: id, n: deferred });
      if (unexplained <= 0) continue;
    }
    // OT3-513: the part of this gain that left the pack by a trade give / drop / put and came
    // back by no server-seen way is a redeclare: counted always, refused in enforce (not paid,
    // not held for later). `want` is what the rest of the budget may ever pay up to.
    const basis: RedeclareBasis = itemSources.clientCredit(player, id, nowMs) ? 'client_credit'
      : id === GOLD ? (player.goldHint && nowMs - player.goldHint.at <= CREDIT_BACK_MS ? 'gold_hint' : 'none')
      : goldFell ? 'gold_fell' : 'none';
    const judged = { withheld: 0 };
    // Finding 156: the part a merchant's purse rise paid for is a purchase, not a redeclare (it is
    // still paid from the budget below: the purse explains the source, not the amount).
    const outN = id !== GOLD && goldFell ? departures.outstanding(player, id, nowMs) : 0;
    const bought = outN > 0 ? spendPursePaid(player, Math.min(unexplained, outN), ctx.itemValue?.(id), nowMs) : 0;
    // Finding 157: the part the client reported as a brew, paid by ingredients that left the pack.
    const outB = id !== GOLD && unexplained - bought > 0 ? departures.outstanding(player, id, nowMs) : 0;
    const brewed = outB > 0 && itemSources.clientCredit(player, id, nowMs, 'alchemy')
      ? spendBrewFell(player, id, Math.min(unexplained - bought, outB), nowMs) : 0;
    // Finding 2066: the part they picked up from the world, a thing the server gave them that once.
    const outP = id !== GOLD && unexplained - bought - brewed > 0 ? departures.outstanding(player, id, nowMs) : 0;
    const picked = outP > 0 ? spendPickup(player, id, Math.min(unexplained - bought - brewed, outP), ctx.itemValue?.(id), nowMs) : 0;
    const refused = departures.judge(player, id, unexplained - bought - brewed - picked, basis, nowMs, judged);
    const want = n - refused - deferred;
    if (refused > 0) {
      unexplained -= refused;
      allow.set(id, had + credit);
      // OT3-1523: a put/drop taken back whose take is still on the cell's lane is withheld, not
      // refused or flagged (departures.judge): its take credits the doc when it lands.
      if (judged.withheld > 0) deferredLog.push({ item: id, n: judged.withheld });
      if (refused > judged.withheld) redeclared.push({ item: id, from: had, declared: n, credit, refused: refused - judged.withheld, basis });
      if (unexplained <= 0) continue;
    }
    if (id === GOLD) {
      // Finding 193: the gold a dialogue result paid for an item that just left the pack.
      const sold = dialogueSales.spend(player, unexplained, nowMs);
      if (sold > 0) {
        unexplained -= sold;
        credit += sold;
        if (refused > 0) allow.set(id, had + credit);
        if (unexplained <= 0) continue;
      }
    }
    if (id === GOLD ? unexplained > 20_000 : unexplained >= IMPLAUSIBLE_STACK) {
      noteGain(ctx, player, id === GOLD ? 'inventory_gold' : 'inventory_stack', { item: id, from: had, to: n, credit });
    }
    if (had === 0 && invSpend(player, 'breadth', 1, nowMs) < 1) {
      allow.set(id, 0);
      held.set(id, want);
      newHeld++;
      continue;
    }
    const key = invKey(id);
    const grant = invSpend(player, key, unexplained, nowMs);
    if (grant < unexplained) {
      allow.set(id, had + credit + grant);
      held.set(id, want);
      evidence.push({ item: id, from: had, declared: n, credit, stored: had + credit + grant });
      if (unexplained > invRule(key).cap * INV_FLAG_FACTOR) flag = true;
    } else if (refused > 0) allow.set(id, had + credit + grant);
  }
  if (deferredLog.length > 0) log('info', 'state.inventory_take_deferred', { from: player.name, items: JSON.stringify(deferredLog.slice(0, 8)) });
  if (redeclared.length > 0) {
    refusals.refuse(player, 'inventory_redeclare', 'departed_item_declared_back', {
      flag: true, detail: { items: redeclared.slice(0, 8), ids: redeclared.length },
    });
    log('warn', 'state.inventory_redeclare_refused', { from: player.name, account: player.accountKey, items: JSON.stringify(redeclared.slice(0, 8)) });
  }
  if (newHeld > 0) {
    if (newHeld >= IMPLAUSIBLE_DISTINCT / 5) flag = true;
    evidence.push({ newIdsHeld: newHeld });
    if (newHeld + INV_BUDGET.breadth.cap >= IMPLAUSIBLE_DISTINCT) noteGain(ctx, player, 'inventory_breadth', { newItems: newHeld + INV_BUDGET.breadth.cap, total: out.length });
  }
  if (held.size === 0) delete player.invHeld;
  if (held.size === 0 && redeclared.length === 0 && deferredLog.length === 0) return out;
  if (held.size > 0) {
    // The newest snapshot is the truth about what the client has: the held set is replaced, never merged.
    player.invHeld = held;
    refusals.refuse(player, 'inventory_budget', 'gain_without_server_seen_source', {
      held: true, tell: HELD_TELL, flag, detail: { items: evidence.slice(0, 8), heldKeys: held.size },
    });
    log('info', 'state.inventory_held', { from: player.name, account: player.accountKey, held: held.size, flagged: flag, items: JSON.stringify(evidence.slice(0, 8)) });
  }
  // Cut each held id down to its allowance, keeping the entries' shape (stacks) from the front.
  const result: { id: string; n: number }[] = [];
  const left = new Map(allow);
  for (const i of out) {
    const a = left.get(i.id);
    if (a === undefined) { result.push(i); continue; }
    const take = Math.min(i.n, a);
    if (take > 0) result.push({ id: i.id, n: take });
    left.set(i.id, a - take);
  }
  return result;
}

// OT3-278 (F3): pay out what INV_BUDGET held back, as it refills. The client will not declare
// these counts again until something else changes, so the server converges on its own: on every
// later state event of this player and at the logout flush. Returns whether the doc changed.
export function settleHeldInventory(ctx: StateCtx, player: Player): boolean {
  const held = player.invHeld;
  if (!held || held.size === 0) { delete player.invHeld; return false; }
  const inv = ctx.store.getCached(player.charId)?.inventory;
  if (!inv) { delete player.invHeld; return false; }
  const nowMs = Date.now();
  const adds: { id: string; n: number }[] = [];
  for (const [id, want] of held) {
    let have = 0;
    for (const i of inv) if (i.id === id) have += i.n;
    if (want <= have) { held.delete(id); continue; }
    if (have === 0 && invSpend(player, 'breadth', 1, nowMs) < 1) continue;
    const grant = invSpend(player, invKey(id), want - have, nowMs);
    if (grant > 0) adds.push({ id, n: grant });
    if (have + grant >= want) held.delete(id);
  }
  if (held.size === 0) delete player.invHeld;
  if (adds.length === 0) return false;
  ctx.store.update(player.charId, (doc) => {
    const list = doc.inventory ?? [];
    for (const a of adds) {
      let last = -1;
      for (let k = 0; k < list.length; k++) if (list[k]!.id === a.id) last = k;
      if (last >= 0) list[last] = { ...list[last]!, n: list[last]!.n + a.n };
      else list.push({ id: a.id, n: a.n });
    }
    doc.inventory = list;
  });
  log('info', 'state.inventory_settled', { from: player.name, paid: JSON.stringify(adds), stillHeld: player.invHeld?.size ?? 0 });
  return true;
}

// OT3-591: THE DECLARATION CAN OVERTAKE THE DROP. A drop or a put takes the item out of the pack
// and the client says so twice: the drop itself (ObjectSpawnRequest / ContainerOpRequest, an
// outbox one-shot that the world then runs on a per-cell async lane) and the next 2 s
// PlayerInventory (a raw send, applied at once). When the declaration lands first, the doc no
// longer holds the item and the credit ledger is cleared, so the inventory oracle answered held 0
// and refuseUnownedDrops refused an honest drop as 'unowned' (s127, sweep on 34ad269c). What a
// declaration took off the pack is therefore remembered for LEFT_GRACE_MS: the oracle counts it
// and a drop or put debits it first (server.ts), so it funds at most one transfer and only one
// that lands within the window. A count that comes back in a later declaration is taken off it.
export const LEFT_GRACE_MS = 5_000;
const MAX_LEFT_IDS = MAX_INVENTORY; // finding 1957: an arrest or a full bag set down takes off as many kinds as a pack holds

function noteLeft(player: Player, before: ReadonlyMap<string, number>, out: readonly { id: string; n: number }[], nowMs: number,
  held: ReadonlyMap<string, number> = before, declared: ReadonlyMap<string, number> = new Map(), known: (id: string) => number = () => 0): void {
  const now = new Map<string, number>();
  for (const i of out) now.set(i.id, (now.get(i.id) ?? 0) + i.n);
  const left = player.invLeft;
  if (left) {
    for (const [id, e] of left) {
      const back = (now.get(id) ?? 0) - (before.get(id) ?? 0) - known(id); // finding 1559: a quest's ring is not the dropped one come back
      if (nowMs - e.at > LEFT_GRACE_MS) left.delete(id);
      else if (back > 0) { leavingBack(player, id, back); if (e.n > back) e.n -= back; else left.delete(id); }
    }
  }
  // OT3-666: `held` = the doc plus the credits this declaration clears (handleInventory).
  for (const [id, had] of held) {
    // Finding 1500: what the page still shows has not left, whether or not it was stored (a take on its way is stored by the
    // take itself, OT3-736). Counted as gone, it paid for the put or drop that followed, and the record kept it as well.
    const gone = had - Math.max(now.get(id) ?? 0, declared.get(id) ?? 0);
    if (gone <= 0) continue;
    leavingTold(player, id, gone); // finding 2168: a drop or put not decided yet took it
    const l = (player.invLeft ??= new Map());
    if (!l.has(id) && l.size >= MAX_LEFT_IDS) continue;
    const e = l.get(id);
    l.set(id, { n: (e?.n ?? 0) + gone, at: nowMs, packs: player.packsTold ?? 0 });
  }
  if (player.invLeft?.size === 0) delete player.invLeft;
}

/** OT3-591: how many of `id` a declaration took off `player`'s pack in the last LEFT_GRACE_MS. */
export function recentlyLeft(player: Player, id: string, nowMs = Date.now()): number {
  const e = player.invLeft?.get(id);
  if (!e) return 0;
  if (nowMs - e.at > LEFT_GRACE_MS) { player.invLeft!.delete(id); return 0; }
  return e.n;
}

/** OT3-591: spend up to `n` of what recentlyLeft counts; returns how many were spent. */
export function spendLeft(player: Player, id: string, n: number, nowMs = Date.now()): number {
  const have = recentlyLeft(player, id, nowMs);
  const use = Math.min(have, n);
  if (use <= 0) return 0;
  if (have > use) player.invLeft!.get(id)!.n = have - use; else player.invLeft!.delete(id);
  return use;
}

function handleInventory(ctx: StateCtx, player: Player, body: LTable): boolean {
  const items = tbl(body.get('items'));
  if (!items) return false;
  // OT3-177: accepted and not persisted while a trade's apply is in flight; the doc already
  // holds the post-trade inventory and this declaration may predate it.
  if (player.tradeHoldUntil !== undefined) {
    // Finding 1118: a pack that says every one of them is in it is no older than the doc: what was used up since then counts at
    // once, not 2.5 s later, when the page may be closed. Every answer came before it on the same line (appliesSent is empty).
    const whole = player.appliesCount !== undefined && !player.appliesSent?.length && finite(body.get('applies')) === player.appliesCount;
    if (!whole && Date.now() < player.tradeHoldUntil) return true;
    delete player.tradeHoldUntil;
  }
  if (items.size > MAX_INVENTORY) {
    // Say WHICH limit and by how much. Refusing the whole inventory is a silent, permanent
    // loss for that character, so it must never be indistinguishable from a malformed body.
    log('error', 'state.inventory_too_large', {
      from: player.name, size: items.size, cap: MAX_INVENTORY,
      note: 'inventory NOT persisted; this character loses items on relog until it shrinks',
    });
    return no('too_many_items');
  }
  // Compare against what this character last declared, before overwriting it. Summed per id:
  // one record may come as several stacks (#234).
  const prev = ctx.store.getCached(player.charId)?.inventory ?? [];
  const before = new Map<string, number>();
  for (const i of prev) before.set(i.id, (before.get(i.id) ?? 0) + i.n);
  let out: { id: string; n: number }[] = [];
  const malformed: string[] = [];
  for (const [, entry] of items) {
    const t = tbl(entry);
    const id = t ? recordId(t.get('id')) : undefined;
    const n = t ? finite(t.get('n')) : undefined;
    if (!id) return false; // not an inventory entry at all: a malformed body
    // OT3-278 (F3): a bad COUNT costs that entry, never the snapshot. The stored count of that
    // id stands (re-added below), so nothing the server held is lost by one odd stack.
    if (n === undefined || !Number.isInteger(n) || n < 1 || n > (id === GOLD ? MAX_GOLD : MAX_DECLARED_STACK)) {
      malformed.push(id);
      continue;
    }
    // OT3-629: a conjured bound item is the effect's, never a possession (identity.lua leaves it
    // out): dropped here too, so no client can store a permanent one.
    if (isConjuredBound(id)) continue;
    // Finding 913: an item under its page's private number names something else on the next page, and on
    // the sim peer. The client says it again under the server's id as soon as it has one.
    if (/^(\$|generated:)/i.test(id)) continue;
    // P4: an id no content file defines is an invented item. Drop that entry only: a stale
    // whitelist then costs one modded item, never the whole inventory sync.
    if (ctx.isKnownItem && !ctx.isKnownItem(id)) {
      noteGain(ctx, player, 'inventory_unknown_record', { item: id, n });
      continue;
    }
    out.push({ id, n });
  }
  for (const id of new Set(malformed)) {
    out = out.filter((i) => i.id !== id);
    const had = prev.filter((i) => i.id === id);
    out.push(...had.map((i) => ({ ...i })));
    refusals.refuse(player, 'inventory_shape', 'count_out_of_range', { detail: { item: id } });
  }
  // OT3-278: the newest SelfItemStates counter this client had applied when it took this
  // snapshot. Absent from an older client: its claims are taken as before.
  const seenRaw = finite(body.get('statesSeen'));
  const statesSeen = seenRaw !== undefined && Number.isInteger(seenRaw) && seenRaw >= 0 ? seenRaw : undefined;
  const right = putRight(player, statesSeen, before, out); // findings 2163, 2168: what was refused and not heard yet
  out = right.out;
  // OT3-666: WHAT THE PACK HELD since the last declaration: the doc plus every credit
  // (PlayerItemAcquired) this declaration is about to clear. An item acquired and used up, or
  // dropped, between two declarations was never in the doc: this declaration (the client sends
  // one after every credit now, identity.lua) is the only place the server sees it leave. It is
  // "just left" like any other: a source for the effect it gave (a looted potion drunk at once,
  // whose PlayerActiveSpells may land after this), a cure cause, and funds for the drop or put
  // this declaration may have overtaken (OT3-591). Never used to judge a GAIN: those stay
  // measured against the doc.
  const held = new Map(before);
  for (const [id, n] of player.pendingAcquired ?? []) held.set(id, (held.get(id) ?? 0) + n);
  // #359: ids leaving the inventory now, kept a moment for handleActiveSpells' source check.
  const nowIds = new Set(out.map((i) => i.id));
  if ((player.recentlyUsed?.size ?? 0) > 512) player.recentlyUsed!.clear(); // bounded; entries expire in 10 s anyway
  for (const id of held.keys()) if (!nowIds.has(id)) (player.recentlyUsed ??= new Map()).set(id, Date.now());
  // OT3-322: something was used up (a potion drunk, a scroll read): a cure cause for a moment,
  // carrying that item's effects (an id the table does not know: causes only).
  const nowN = new Map(out.map((i) => [i.id, i.n]));
  const usedUp = [...held].filter(([id, n]) => (nowN.get(id) ?? 0) < n).map(([id]) => id);
  if (usedUp.length > 0) cureCheck.noteCause(player, 'item', cureCheck.effectsOfIds(usedUp.slice(0, 16)));
  if (usedUp.length > 0 && !player.system && player.lastTalkKey !== undefined) ctx.leftInTalk?.(player, usedUp);
  const shown = new Map<string, number>();
  for (const i of out) shown.set(i.id, (shown.get(i.id) ?? 0) + i.n);
  out = budgetInventory(ctx, player, before, out); // OT3-278 (false-positives F3) replaces the whole-snapshot caps
  // Finding 1500: a take not decided yet has been told, and this pack does not show all of it: what is missing was dropped or used up
  // already. The take brings that much less when it lands, else the thing lies on the floor and is in the pack.
  for (const [id, credited] of player.pendingAcquired ?? []) {
    const stored = out.reduce((k, i) => k + (i.id === id ? i.n : 0), 0);
    const gone = Math.min(credited, ledgerOfTakes(player, id)) - ((shown.get(id) ?? 0) - stored); // the rest is deferred (OT3-736)
    if (gone > 0) notePaidAhead(player, id, gone);
  }
  { const at = Date.now(); noteDeclaredAhead(player, before, out, (id) => itemSources.serverCredit(player, id, at), at); } // OT3-886: a take landing after this is this gain
  // OT3-539: a server-seen fall of the pack's gold keeps what it held before (merchantGold:
  // a purchase's paid-in claim is bounded by gold the pack really had, even once the snapshot
  // showing the payment has landed ahead of the purse op).
  const goldBefore = before.get(GOLD) ?? 0;
  let goldAfter = 0;
  for (const i of out) if (i.id === GOLD) goldAfter += i.n;
  // OT3-1063 finding 222: a fee paid at a service window, or a sale's gold, is that conversation's activity.
  if (goldAfter !== goldBefore && !player.system && player.lastTalkKey !== undefined) ctx.touchTalk?.(player.lastTalkKey, player.id);
  player.packsTold = (player.packsTold ?? 0) + 1;
  player.goldTold = { by: goldAfter - goldBefore, at: Date.now() };
  if (goldAfter < goldBefore) {
    const now = Date.now();
    const recent = player.goldPeak && now - player.goldPeak.at <= GOLD_PEAK_MS ? player.goldPeak.n : 0;
    player.goldPeak = { n: Math.max(goldBefore, recent), at: now };
    packGoldFell(player, goldBefore - goldAfter, now); // OT3-668: pays a service fee the purse took
    ctx.goldFell?.(player.charId, goldBefore - goldAfter, goldBefore); // finding 1960
  }
  { const late = unpaidFee(player); if (late) noteUnpaidFee((a, k) => ctx.noteAnomaly?.(a, k), player, late); } // OT3-668
  // PER-ITEM STATE, carried alongside rather than folded into the counts. `out` keeps its exact
  // shape because the client's restore grants the SHORTFALL between it and countOf(); changing
  // how entries aggregate would make that subtraction duplicate or destroy real items. States
  // are keyed by record id, one entry per stack (#234), and are advisory: a bad state costs
  // fidelity, never an item. Bounded by the same entry cap so it cannot grow unchecked.
  if (body.get('isrc') === 1) player.itemSourceReports = true; // OT3-314: before observe, which may read it
  countInventory(player, before, out); // OT3-189
  itemSources.observe(player, before, out); // OT3-278: observe only, reads both maps
  const ownKinds = new Map<string, string>();
  const told = parseItemStatesL(tbl(body.get('itemStates')), ctx.itemMax, ownKinds, ctx.ownKind);
  player.statesDeclared = told; // finding 1700
  // Of a thing whose refusal is unheard the record's own stacks stand, wear, charge and soul: the page's are without what comes back.
  const states = right.ids.size === 0 ? told : Object.fromEntries([
    ...Object.entries(told).filter(([id]) => !right.ids.has(id.toLowerCase())),
    ...Object.entries(ctx.store.getCached(player.charId)?.itemStates ?? {}).filter(([id]) => right.ids.has(id.toLowerCase())).map(([id, b]) => [id, b.map((st) => ({ ...st }))] as const)]);
  observeItemRestore(player, ctx.store.getCached(player.charId)?.itemStates, states, before, out, Date.now(), statesSeen); // OT3-322 M1, OT3-328
  takesDeclared(player, out, !player.invDeclared); // finding 915
  player.invDeclared = true; // OT3-673: this session has declared its pack (handleItemAcquired)
  let soulKept = (_id: string, _soul: string): boolean => false;
  ctx.store.update(player.charId, (doc) => {
    const storedStates = doc.itemStates ?? {};
    doc.inventory = out;
    if (doc.openTakes || player.openTakes?.length) { const open = savedTakes(player); if (open) doc.openTakes = open; else delete doc.openTakes; } // finding 915
    delete doc.undoneTakes; // finding 1559: settled by this session's first declaration
    delete doc.invSrv; // OT3-278: the client has spoken since; nothing is the server's alone now
    if (right.ids.size > 0) markServerInv(doc, right.ids); // but for what it has not heard yet
    delete doc.gives; delete doc.raises; // finding 1381: it came back, and has them
    settleStandings(doc); // finding 1385
    // Phase 4D one-writer rule for item STATE: while the peer reports the avatar's wear /
    // charge / soul (it swings the weapon now -- 4C -- so it is where wear happens), the
    // client's own states are ignored; COUNTS above still land, those stay client/M3-owned.
    const peerStatesFresh = player.peerItemStatesAt !== undefined
      && Date.now() - player.peerItemStatesAt <= INPUT_DRIVING_MS;
    // OT3-991: a stack the count grew by that LEFT the pack lately (a declaration that left it
    // out, a drop, a put) is judged as the stack it left as, not as a new item: declared away and
    // back, a worn sword is not repaired (core/leftstates.ts). Gold leaving the pack in this
    // declaration is a barter buy's tell (the server does not see the sale): a new item then.
    const parkAt = Date.now();
    const parkedNow = new Map<string, ItemStateDoc[]>(), parkedBack = new Map<string, Set<number>>();
    const parkedOf = goldAfter < goldBefore ? undefined : (rid: string) => { const list = parkedStates(player.charId, rid, parkAt); parkedNow.set(rid, list); return list; };
    // OT3-3843: a soul on its way back is remembered twice at most, and spent once: as a note of the pickup, and with the states that left the pack.
    const soulOf = (rid: string, soul: string): boolean => {
      if (!takePickedSoul(player, rid, soul, parkAt, soulsOf(storedStates, rid.toLowerCase(), soul.toLowerCase()) > 0, parkedBack.get(rid))) return false;
      const list = parkedNow.get(rid), left = list && parkedStates(player.charId, rid, parkAt);
      list?.forEach((st, i) => { if (st.soul !== undefined && left![i]?.soul === undefined) delete st.soul; });
      return true;
    };
    const soulBack = (rid: string, st: ItemStateDoc): void => {
      pickedSoulBack(player, rid, { soul: st.soul });
      parkedBack.set(rid, (parkedBack.get(rid) ?? new Set()).add(parkedNow.get(rid)!.indexOf(st))); // (spendParked takes it off the list)
    };
    if (!peerStatesFresh) {
      // OT3-968: NOT WHOLESALE EITHER. With no fresh peer report (a lagging or restarting peer,
      // a cell transfer -- or a client withholding its input frames, which stops the reports)
      // the record still speaks per stack: a claim that makes an item worse stands, a raise
      // needs a cause the server saw, a soul a credit (core/stalestates.ts).
      const judged = judgeStaleStates({
        claim: states, record: storedStates, countNow: new Map(out.map((i) => [i.id, i.n])),
        causes: staleCauses(player, storedStates, states, ownKinds, before, out, goldAfter < goldBefore, ctx.itemMax),
        max: (rid) => ctx.itemMax?.(rid),
        pickedSoul: soulOf, soulBack,
        stalePeer: (rid, i) => stalePeerChange(player, rid, i, statesSeen),
        parked: parkedOf, countBefore: before,
      });
      noteStaleJudgement(ctx, player, judged, 'stale');
      parkJudged(player, judged, parkAt);
      if (Object.keys(judged.states).length > 0) doc.itemStates = judged.states;
      else delete doc.itemStates;
    } else {
      // PER FIELD, NOT WHOLESALE. Discarding the client's states entirely made three things
      // the client alone does vanish under the avatar's next report: a cast from an
      // enchanted item (its CHARGE dropped only on the client -- casting from items was
      // free), a repair (CONDITION rose only on the client -- hammers did nothing), and a
      // soul-gem recharge (charge rose). So spent charge is the client's, and so is a raise of
      // condition or charge -- but since OT3-973 only on a cause the server saw (a hammer's use,
      // a smith, a soul gem used, the natural recharge since the last declaration), the same
      // rule as the stale path: taken "in both directions", a client that kept driving refilled
      // and repaired for free. Wear stays the peer's, and so does the soul: the trap resolves
      // where the kill happens, in the avatar's gem (OT3-961: one picked up from the world is the
      // exception). A record tagged `own` (#233: lockpick/probe/repair uses, torch burn) wears
      // only on the client -- the avatar's copy is never used -- so its wear is the client's.
      // Stacks are paired with the record's by state (core/stalestates.ts pairStacks): a pack
      // that dropped the worse of two swords is not a repair of the better one. The peer's own
      // report is not judged: it merges as the engine's truth (handleAvatarItemStatesBatch).
      const judged = judgeStaleStates({
        claim: states, record: storedStates, countNow: new Map(out.map((i) => [i.id, i.n])),
        causes: staleCauses(player, storedStates, states, ownKinds, before, out, goldAfter < goldBefore, ctx.itemMax),
        max: (rid) => ctx.itemMax?.(rid),
        pickedSoul: soulOf, soulBack,
        // OT3-278: a snapshot taken before this client applied the peer's latest change to a
        // stack (wear, a drain) is not a claim about it: the record's stack stands.
        stalePeer: (rid, i) => stalePeerChange(player, rid, i, statesSeen),
        mode: 'fresh', sawPeer: statesSeen !== undefined,
        parked: parkedOf, countBefore: before,
      });
      noteStaleJudgement(ctx, player, judged, 'fresh');
      parkJudged(player, judged, parkAt);
      // OT3-1022: judged.states holds every record the pack still holds; a stored bucket of one it
      // no longer holds (count 0) was kept until the peer's next report, a state for an item the
      // record does not have (a filled soul on no gem, which a later credit of the id then lays
      // on). It went to the parked states above (judged.left), as on the stale path: gone here too.
      const holds = new Set(out.map((i) => i.id.toLowerCase()));
      const merged: Record<string, ItemStateDoc[]> = { ...judged.states };
      for (const [k, b] of Object.entries(storedStates)) if (!(k in merged) && holds.has(k.toLowerCase())) merged[k] = b;
      doc.itemStates = merged;
    }
    // OT3-1022: count = the states' units + the plain units (plus a take in flight's stack, whose
    // count OT3-736 deferred: the take brings it when it lands).
    // A new id the budget held back (invHeld) keeps its claimed stack the same way until it is paid.
    { const at = Date.now(); checkRecordStates(doc, 'declaration', player.name, { slack: (id) => takesInFlight(player, id, at) + (player.invHeld?.get(id) ?? 0) }); }
    stampItemStates(player, storedStates, doc.itemStates ?? {}, 'v', selfRecharge(player));
    const now = doc.itemStates ?? {};
    soulKept = (id, soul) => soulsOf(now, id, soul) > 0 && soulsOf(now, id, soul) >= soulsOf(storedStates, id, soul); // finding 2768
    markItemStates(player);
    // Phase 4D owner->avatar sync: the peer's copy must track what the player carries --
    // a weapon picked up mid-session has to be IN the avatar's hands for 4C to compute the
    // right damage. Same AvatarState the join sends; applyAvatarDoc reconciles shortfall,
    // surplus and states without duplicating what the body already holds.
    // Finding 2030: NOT WHEN IT ONLY REPEATS THE SIMULATOR. The wear and the charge its own body reported come back with the
    // page's next declaration, every two seconds of a fight; the pack is the one it was last sent and nothing in it is the page's.
    if (player.sheetStatesDue !== false || packLine(out) !== player.sheetPack || Date.now() - (player.sheetSentAt ?? 0) >= SHEET_AGAIN_MS) sendAvatarRefresh(ctx, player, doc);
  });
  const known = (id: string): number => Math.min(player.knownGains?.get(id) ?? 0, player.pendingAcquired?.get(id) ?? 0);
  noteLeft(player, before, out, Date.now(), held, shown, known); // OT3-591; OT3-666: credits that never reached a declaration too
  // The snapshot now accounts for everything credited since the last one, so the credit is
  // spent. Clearing here (rather than expiring on a timer) is what keeps the ledger from
  // double-counting: credit and snapshot are the same items seen twice.
  pickedSoulsTold(player, soulKept); // finding 2768
  player.pendingAcquired?.clear();
  player.knownGains?.clear(); // finding 1559
  player.serverCredited?.clear(); // OT3-278
  player.lineCredited?.clear(); // finding 2164
  player.takeReports?.clear(); // finding 1500
  player.loneReports?.clear();
  { const sum = new Map<string, number>(); for (const i of out) sum.set(i.id, (sum.get(i.id) ?? 0) + i.n); settleOwedGives(player, sum); } // OT3-1063 (finding 098)
  ctx.packDeclared?.(player); // finding 884
  // OT3-278 (wire F4): a slot left out for want of the item gets its answer now.
  if (player.equipClaim && (player.equipClaim.stripped > 0 || player.equipClaim.deferred)) applyEquipment(ctx, player, player.equipClaim.timer === undefined && !player.equipClaim.deferred);
  return true;
}

// A single acquisition, reported the moment it happens. Deliberately additive and unvalidated
// against any "could you have got this?" rule: it is not a claim of ownership, it is a claim of
// TIMING — "the snapshot you have is stale by this much". Over-reporting therefore buys a
// cheater nothing that declaring a fat PlayerInventory would not already buy them, and that path
// is guarded separately (IMPLAUSIBLE_STACK / IMPLAUSIBLE_DISTINCT above).
function handleItemAcquired(ctx: StateCtx, player: Player, body: LTable): boolean {
  const id = recordId(body.get('id'));
  let n = finite(body.get('n'));
  const cap = id === GOLD ? MAX_GOLD : MAX_COUNT;
  if (!id || n === undefined || !Number.isInteger(n) || n < 1 || n > cap) return false;
  // OT3-629: a conjured bound item is no acquisition. Credited, it was folded into the doc by a
  // logout before the next snapshot: a permanent Bound Dagger on relog.
  if (isConjuredBound(id)) return true;
  const line = body.get('script') === true; // finding 1500: what came another way than off the ground
  const ofTake = line ? 0 : reportOfTake(player, id, n);
  if (!line) {
    player.itemsReported = (player.itemsReported ?? 0) + 1; // finding 1899
    const k = id.toLowerCase(), got = player.lastBarter?.got; // finding 2517: on the ledger, not once more
    let left = n - ofTake;
    if (left > 0) noteCame(player, { id: k, n: left, at: Date.now(), told: true });
    for (const g of player.goldUntold?.goods ?? []) if (g.id === k) { const m = Math.min(g.n, left); g.n -= m; left -= m; }
    if (left > 0 && got?.has(k)) { got.set(k, got.get(k)! - left); player.lastBarter!.goods = true; } // finding 2981: something of that trade was heard
  }
  owedBeside(player, id, ofTake); // finding 1542
  const given = line ? 0 : ofGive(player, id, n - ofTake, pickedUpAt(player, id));
  // Finding 1559: of what this report puts on the ledger, what has a source the server knows: no dropped thing come back (noteLeft).
  const known = (from: number, of: number): void => {
    const add = Math.min(of, (player.pendingAcquired?.get(id) ?? 0) - from), m = (player.knownGains ??= new Map());
    if (add > 0 && (m.has(id) || m.size < MAX_INVENTORY)) m.set(id, (m.get(id) ?? 0) + add);
  };
  if (given > 0) {
    itemGiven(ctx, player, id, given, false);
    const was = player.pendingAcquired?.get(id) ?? 0;
    if (!creditReport(ctx, player, id, given, true, 0, false)) return false;
    known(was, given);
    if (given === n) return true;
    n -= given;
  }
  let ground = 0; // off the ground, a thing of the game's files
  const souls: string[] = [];
  if (line) { itemGiven(ctx, player, id, n, true); ctx.lineGave?.(player, id); }
  // Finding 1500: said again in a new session, of an id the server moved itself: the report of that move. The first declaration tells.
  else if (n > ofTake) ground = takeArrived(player, id, n, (!player.invDeclared && ctx.store.getCached(player.charId)?.invSrv?.includes(id.toLowerCase()))
    || takesInFlight(player, id) > 0 || (player.serverCredited?.get(id) ?? player.serverCredited?.get(id.toLowerCase()) ?? 0) + (player.lineCredited?.get(id.toLowerCase()) ?? 0) > 0, souls); // finding 915
  const led = player.pendingAcquired?.get(id) ?? 0;
  const ok = creditReport(ctx, player, id, n, line, ofTake);
  known(led, line ? n : ofTake + ground);
  if (ok) filledIn(ctx, player, id, souls, (player.pendingAcquired?.get(id) ?? 0) - led - ofTake);
  const coins = id === GOLD && !line ? (player.pendingAcquired?.get(id) ?? 0) - led - ofTake : 0;
  if (coins > 0) player.goldSaid = { n: (player.goldSaid?.n ?? 0) + coins, last: coins, at: Date.now(), packs: player.packsTold ?? 0 }; // finding 1899
  return ok;
}

/** How many of `id` in these states hold `soul`. */
function soulsOf(states: Record<string, ItemStateDoc[]>, id: string, soul: string): number {
  let n = 0;
  for (const [k, list] of Object.entries(states)) if (k.toLowerCase() === id) for (const s of list) if (s.soul?.toLowerCase() === soul) n += s.n ?? 1;
  return n;
}

/** Finding 2768: a filled gem of the game's files has been picked up, and the page says so by id and count. It goes into the record at once, filled,
 *  not onto the count that waits for the next pack: what became of it before that pack (a logout, a chest, a drop) went without its soul. */
function filledIn(ctx: StateCtx, player: Player, id: string, souls: readonly string[], room: number): void {
  if (souls.length === 0 || room <= 0 || !ctx.store.getCached(player.charId)?.inventory) return;
  const lay = souls.slice(0, room).filter((soul) => takePickedSoul(player, id, soul)).map((soul) => ({ n: 1, soul }));
  if (lay.length > 0) gainsIn(ctx.store, player, id, lay.length, lay);
}

/** Finding 2773: before a drop or put of `id` is judged by the stacks of the record: what of it waits for the next pack, and is known to be the
 *  character's, stands there as well, as new. Else the drop of the new one was taken for the worn one of the record, or the other way round.
 *  Not what a container's take was reported for before it was decided: the take brings that itself. */
export function gainsBefore(store: StateCtx['store'], player: Player, id: string): void {
  const states = store.getCached(player.charId)?.itemStates;
  const key = states && Object.keys(states).find((k) => k.toLowerCase() === id.toLowerCase());
  if (!key || states![key]!.length === 0) return;
  gainsIn(store, player, id, Math.min((player.pendingAcquired?.get(id) ?? 0) - ledgerOfTakes(player, id), player.otherGains?.get(id.toLowerCase()) ?? 0), []);
}

/** `n` of `id` go from the count that waits for the next pack into the record, in the states `lay` (none: as new). */
function gainsIn(store: StateCtx['store'], player: Player, id: string, n: number, lay: readonly ItemStateDoc[]): void {
  if (n <= 0) return;
  const led = player.pendingAcquired!, left = led.get(id)! - n;
  if (left > 0) led.set(id, left); else led.delete(id);
  noteOtherGain(player, id, -n);
  itemSources.applied(player, id, n); // the record holds it now: it explains no later gain
  store.update(player.charId, (doc) => {
    const inv = (doc.inventory ??= []), have = inv.find((i) => i.id.toLowerCase() === id.toLowerCase()), before = have?.n ?? 0;
    const map = (doc.itemStates ??= {}), key = Object.keys(map).find((k) => k.toLowerCase() === id.toLowerCase()) ?? id, had = map[key] ?? [];
    const plain = before - had.reduce((s, st) => s + (st.n ?? 1), 0); // units the record lists nothing of
    map[key] = lay.length > 0 ? creditStates(had, lay, before, n) : [...had.map((st) => ({ ...st })), { n: Math.max(0, plain) + n }];
    if (have) have.n += n; else inv.push({ id, n });
    stampItemStates(player, { [key]: had }, { [key]: map[key]! }, 'v'); // as a take out of a chest (server.ts valueMoved)
    checkRecordStates(doc, 'credit', player.name, { id });
    if (doc.openTakes) doc.openTakes = savedTakes(player); // its pickup is settled, in the same write
  });
}

/** Finding 1500: `n` of `id` in the pack came another way than off the ground: a quest's line, or the server's own give. */
function itemGiven(ctx: StateCtx, player: Player, id: string, n: number, line: boolean): void {
  takesBehind(player, id, n);
  owedBehind(player, id, n, line);
  if (player.openTakes?.length && ctx.store.getCached(player.charId)) ctx.store.update(player.charId, (doc) => { doc.openTakes = savedTakes(player); }, 'sweep'); // for a killed server
  noteOtherGain(player, id, n);
}

/** `line`: no pickup and no take; `spoken`: a quest line gave it, not the server. */
function creditReport(ctx: StateCtx, player: Player, id: string, n: number, line: boolean, ofTake: number, spoken = line): boolean {
  const cap = id === GOLD ? MAX_GOLD : MAX_COUNT;
  // OT3-278: what the server already credited into the doc is not credited twice.
  // (OT3-673: a trade's ids are the offer's, lowercase; a report may spell the record its own way.)
  // Finding 2164: a quest line's report is of what a line gave. Spent on a gift the page has not reported yet, the line's gold was gone.
  const credited = spoken || !((player.serverCredited?.get(id) ?? player.serverCredited?.get(id.toLowerCase()) ?? 0) > 0) ? player.lineCredited : player.serverCredited;
  const sid = credited?.has(id) ? id : id.toLowerCase();
  const pre = credited?.get(sid) ?? 0;
  if (pre > 0) {
    const use = Math.min(pre, n);
    if (pre > use) credited!.set(sid, pre - use); else credited!.delete(sid);
    if (n === use) return true;
    return creditReport(ctx, player, id, n - use, line, ofTake, spoken);
  }
  // OT3-673: THE SAME DOUBLE CREDIT ACROSS A SESSION BREAK. The note above lives in the session;
  // a report the dead connection swallowed is replayed from the client's outbox into the next
  // one (after a crash, into a process that never held the note). Until this session's first
  // accepted declaration, a report for an id the server changed itself since the last one
  // (doc.invSrv: a trade, a take, a put, written with that change) is not a credit: on a resume
  // the record's count wins for exactly those ids, both ways (PROTOCOL.md "Warm-resume
  // inventory"), and the client is setting its pack to it.
  // Finding 1384: except what a quest line gave (`script`). It is no copy of what the server moved, and what the record
  // counts of it already is absorbed above (creditListed).
  if (!player.invDeclared && !line && ctx.store.getCached(player.charId)?.invSrv?.includes(id.toLowerCase())) {
    noteReportedEarly(player, id, Math.min(n, ofTake), true); // finding 1500
    noteLoneReport(player, id, n - ofTake, true);
    log('info', 'state.acquired_replay_ignored', { player: player.name, item: id, n, note: 'the server changed this id itself (invSrv); its record stands until the first declaration' });
    return true;
  }
  if (!line) {
    const gain = gainReported(player, id, n); // findings 2163, 2168: no gain, a refused thing on its way out or back
    if (gain <= 0) return true;
    n = gain;
    noteReportedEarly(player, id, Math.min(n, ofTake), false); // finding 1500
    noteLoneReport(player, id, n - ofTake, false);
    noteToldGain(player, id, n - ofTake); // finding 2980
  }
  if (n > ofTake) owedArrived(player, id, n - ofTake, undefined, spoken); // finding 735; what came out of a container is no gift (1542)
  const led = (player.pendingAcquired ??= new Map<string, number>());
  // Bounded by the same breadth limit the snapshot uses, so a client cannot grow this map
  // without bound between snapshots.
  if (!led.has(id) && led.size >= MAX_INVENTORY) return no('too_many_items');
  led.set(id, Math.min(cap, (led.get(id) ?? 0) + n));
  return true;
}

// Phase 4A: the peer's avatar bar reports. System-only; each entry lands exactly like a
// client PlayerStatsDynamic (doc + relay + death flush) and additionally hands the OWNER
// their own bars as MP_SelfStats -- the client renders what the peer simulated.
const PEER_STATS_FRESH_MS = INPUT_DRIVING_MS; // one predicate everywhere (players.ts)
// Finding 590: how long after a change into the wolf the peer's kill count may still be last night's
// (the look travels to the peer and its next bar report back; normally well under a second).
const WOLF_TURN_GRACE_MS = 10_000;
// OT3-772: Bloodmoon's lycanthropy (the disease spell) and its GMST fWereWolfHealth.
const LYCANTHROPY = 'werewolf blood';
// Finding 401: Drain Attribute (17), Damage Attribute (22), Absorb Attribute (85) -- ESM magic effect
// indices -- on Intelligence (attribute index 1).
const SAP_ATTRIBUTE_EFFECTS = new Set([17, 22, 85]);
const INTELLIGENCE = 1;
const WEREWOLF_HEALTH = WEREWOLF_HEALTH_MULT; // OT3-899: one number with repairBases
// OT3-835: ouch_wraithguard's ModHealth is -200 - Random 25 (200..224); a little slack either side.
const WRAITH_SHOCK_MIN = 195, WRAITH_SHOCK_MAX = 230;
const JURY_RIG = 'wraithguard_jury_rig';
/** Is this fall of the health maximum the one that putting the jury rig on deals? */
function isWraithShock(player: Player, doc: PlayerDoc | undefined, from: number | undefined, to: number): boolean {
  if (from === undefined || to < 1 || from - to < WRAITH_SHOCK_MIN || from - to > WRAITH_SHOCK_MAX) return false;
  return Object.values(player.equipRelayed ?? doc?.equipment ?? {}).some((id) => String(id).toLowerCase() === JURY_RIG)
    || Object.entries(doc?.globals ?? {}).some(([g, gv]) => g.toLowerCase() === 'wraithguardequipped' && gv === 1);
}
/** Finding 2669: the loss goes on the record with the item's own mark, in one write. The page files an item's locals every 5 s: a character
 *  who came back from the seconds between had the loss and not the mark, and the gauntlet they wear took as much again. */
function markWraithShock(doc: PlayerDoc): void {
  const all = (doc.itemVars ??= {});
  all[JURY_RIG] = { ...all[JURY_RIG], doonce: 1 };
}
// ...and one place the harness widens it. A headless bot's frame IS its input cadence.
const HARNESS_DRIVING_MS = 60_000;
const drivingWindowMs = (ctx: StateCtx): number => (ctx.harness ? HARNESS_DRIVING_MS : INPUT_DRIVING_MS);
const REST_REFUSED_MS = 4_000; // the raise claim behind a refused rest lands within the 2 s diff + a slow box
const RESURRECT_GRACE_MS = 6_000;
const RESPAWN_CLAIM_GRACE_MS = 2_000; // OT3-175: a claim's gains right after a respawn are its refill
// Restoration budget: how much a client may heal ITSELF per window while the peer owns its
// bars. Generous for real play -- a Restore Health potion is ~20-100, resting is a full bar --
// and useless as a cheat, which needs sustained restoration at the incoming damage rate.
// Over budget is ignored AND counted as an anomaly, the same "signal, never an action" shape
// the movement envelope uses. The real fix is the discrete-intent tier: the avatar drinks the
// potion on the peer and this whole path goes away.
const RESTORE_WINDOW_MS = 10_000;
const RESTORE_BUDGET_MULT = 4; // x the player's max health per window: a level-2 chugging three cheap potions in a fight is inside it

// OT3-501: THE CHARACTER GOES TO EVERY BODY THAT ACTS FOR IT. A mid-session refresh (inventory,
// attributes, skills, level, spellbook) went to the peer of the player's cell only. Near a region
// or cluster border a second peer drives a body of the same player, and the player's blows on
// that peer's actors are rolled THERE, with that body's weapon and skills: the join-time ones (a
// sword picked up since was not in its hands). It is also the body that becomes canonical when
// the player steps across. Bases and counts only (MID_SESSION), so no body's own bars move.
export const SHEET_AGAIN_MS = 60_000; // finding 1879
const packLine = (inv: PlayerDoc['inventory']): string => (inv ?? []).map((i) => `${i.id}\t${i.n}`).join('\n');
export function sendAvatarRefresh(ctx: StateCtx, player: Player, doc: PlayerDoc | undefined = ctx.store.getCached(player.charId)): void {
  if (!doc) return;
  const owner = ctx.peerFor(player.cellKey);
  const peers = ctx.peersNear?.(player.cellKey) ?? (owner ? [owner] : []);
  if (peers.length === 0) return;
  const body = avatarStateBody(player.id, doc, player.bounty, MID_SESSION, player);
  for (const peer of peers) peer.peer.sendEvent('AvatarState', body);
}

// OT3-204: ONE AUTHOR PER AVATAR. Near a region border more than one peer drives an avatar of
// the same player (connection.ts peersNear); what happened to it counts only from the region
// peer that owns the player's cell. One region: that is every peer there is.
function avatarOwner(ctx: StateCtx, sender: Player, p: Player): boolean {
  return ctx.peerFor(p.cellKey) === sender;
}

// OT3-1063 (finding 245): the highest fortified maximum a peer report is believed for (a bound, not a rule).
const PEER_MAX_CEILING = 10_000;

export function handleAvatarStatsBatch(ctx: StateCtx, sender: Player, value: LValue | undefined): void {
  if (sender.system !== true || !ctx.isPeer(sender)) return; // forgery / second peer: only THE world peer reports avatars
  const body = tbl(value);
  const entries = body ? tbl(body.get('entries')) : undefined;
  if (!entries) return;
  const now = Date.now();
  for (const [, ev] of entries) {
    const e = tbl(ev);
    if (!e) continue;
    const id = finite(e.get('id'));
    const hp = parseDynamicStat(e.get('hp'));
    const mp = parseDynamicStat(e.get('mp'));
    const ft = parseDynamicStat(e.get('ft'));
    if (id === undefined || !hp || !mp || !ft) continue;
    const p = ctx.roster.get(id);
    if (!p) { ctx.combatLinger?.onStats(id, { hp, mp, ft }); continue; } // OT3-278: a lingering body
    if (p.system === true || !p.inWorld) continue;
    // Same rule as avatar poses: the peer's answer only rules a player who is actively
    // driving the input tier. An input-less client keeps asserting its own bars.
    // RESURRECT WINDOW. The avatar body is replaced on the peer after a respawn; until its
    // fresh bars arrive, a dead-avatar report (hp 0) would re-kill the player who just
    // came back -- measured as a death loop every 3 s. Ignore hp<=0 reports briefly.
    if (hp.c <= 0 && p.resurrectedAt !== undefined && now - p.resurrectedAt <= RESURRECT_GRACE_MS) continue;
    // The window CLOSES on the first living report: the fresh avatar body is up, so a later
    // death is a real one and must not be swallowed by a window that never expired.
    if (hp.c > 0) p.resurrectedAt = undefined;
    // Not driving -- except for a DEATH. A player alt-tabbed for an hour is not driving, but
    // the avatar is still standing in the world where an NPC can kill it; gating the report
    // meant the death was never recorded and the stale client's bars re-ruled on return,
    // a free resurrect. The avatar is the body in the world; if it died, the player died.
    // #393 seam: a harness client is not a player's machine. A streamed retail bot renders at
    // ~1 fps and its input frames come with it, so the gap between two of them reached 5.9 s
    // in s149 and 8.1 s in s143 (#106 `simpeer.avatar_stats_gated`) -- past the 5 s driving
    // window. Every bar the peer simulated was then dropped: the client's selfStats froze, the
    // drowning it was measuring never showed, and the base it claimed never reached the avatar
    // (handleStatsDynamic took the client-authoritative branch, which sends no AvatarRestore).
    // The window is a freshness RATE, like the ones the seam already relaxes; the authority
    // rule itself is untouched.
    if ((p.lastInputAt === undefined || now - p.lastInputAt > drivingWindowMs(ctx)) && hp.c > 0) {
      if (p.statsDropLogged !== true) {
        p.statsDropLogged = true;
        log('info', 'simpeer.avatar_stats_gated', {
          id: p.id, name: p.name,
          lastInputAgoMs: p.lastInputAt === undefined ? -1 : now - p.lastInputAt,
          note: 'peer bar report ignored: player not driving the input tier' });
      }
      continue;
    }
    // ONLY A SIMULATED AVATAR HAS BARS WORTH SENDING. A cell the peer does not hold (the
    // chargen rooms are never held, even after chargen; a cell between anchors; a peer that
    // just restarted) is simulated by the CLIENT: its NPCs hit the client's body, and the
    // peer's avatar there stands frozen at whatever bars it last had. Its report still went
    // out every 3 s and SelfStats put the owner back to full -- health, fatigue and the
    // stagger with it -- mid-fight (prod 1.7.12, the census office). Dropped, and the
    // freshness mark with it, so the client's own claims rule at once (handleStatsDynamic).
    // A death there is the same frozen body, so it is not taken either.
    if (ctx.holderOf && (p.cellKey === undefined || ctx.holderOf(p.cellKey) !== sender.id)) {
      p.peerStatsAt = undefined;
      p.barsClientRuled = true;
      continue;
    }
    // OT3-766: BACK UNDER THE PEER, THE FROZEN BODY IS NOT THE TRUTH. While the cell was the
    // client's, the client's bars ruled and went into the record; the peer's body stood at what it
    // last had. A NEW CHARACTER is the plain case (live, 1d545cd5): the body is seeded from the
    // record at join, the chargen rooms are never held, chargen raises the maxima (the body only
    // takes bases mid-session) and the client finishes at full; stepping out into Seyda Neen, the
    // body's first report -- the join-time current under the new maximum -- was taken as the
    // player's, and they started the game short of health and magicka. So the first report after
    // a client-ruled stretch reseeds the body from the record instead (a handover doc: its bars,
    // avatars.lua `reseed`), and reports are not taken until the body says the seeded health
    // (within a point) or 5 s have passed (a hit landing that soon is a report like any other).
    if (p.barsClientRuled === true && !p.barsReseed) {
      const doc = ctx.store.getCached(p.charId);
      const seeded = doc?.stats?.dynamic?.hp;
      if (doc && seeded && seeded.c > 0) {
        sender.peer.sendEvent('AvatarState', { ...(avatarStateBody(p.id, doc, p.bounty, JOIN_SEED, p) as Record<string, JsLike>), handover: true });
        p.barsReseed = { at: now, hp: settledBar('hp', seeded).c, b: seeded.b }; // without effects on both sides (1126)
        log('info', 'simpeer.avatar_bars_reseeded', { id: p.id, hp: Math.round(seeded.c), max: Math.round(seeded.b), body: `${Math.round(hp.c)}/${Math.round(hp.b)}` });
        continue;
      }
      p.barsClientRuled = false;
    }
    if (p.barsReseed) {
      const r = p.barsReseed;
      if (now - r.at < 5_000 && !(Math.abs(settledBar('hp', hp).c - r.hp) <= 1 && Math.abs(hp.b - r.b) <= 1)) continue;
      p.barsReseed = undefined;
      p.barsClientRuled = false;
    }
    p.statsDropLogged = false;
    p.peerStatsAt = now;
    p.peerBars = { at: now, hp, mp, ft }; // OT3-323: staff /inventory
    // OT3-1063 (finding 245): the modified maxima (a Fortify on the avatar), for the claim caps.
    const maxOf = (k: 'hp' | 'mp' | 'ft', bar: DynamicStatDoc): number | undefined => {
      const m = finite(tbl(e.get(k))?.get('m'));
      return m !== undefined && m > bar.b && m <= PEER_MAX_CEILING ? m : undefined;
    };
    p.peerMax = { hp: maxOf('hp', hp), mp: maxOf('mp', mp), ft: maxOf('ft', ft) };
    // 'now' on the dead TRANSITION only (backlog 346): a dead idle avatar reports hp 0 at
    // 1 Hz, and every report flushed sync SQLite.
    const died = hp.c <= 0;
    const transition = died && p.avatarDead !== true;
    p.avatarDead = died;
    const hpBefore = ctx.store.getCached(p.charId)?.stats?.dynamic?.hp?.c;
    if (hpBefore !== undefined && hp.c < hpBefore) { ctx.onDamaged?.(p); CombatLinger.noteHurt(p, now); }
    if (hpBefore !== undefined && hp.c < hpBefore) cureCheck.noteHit(p); // OT3-322: hurt on the peer (curecheck combat window)
    // #314: werewolf kills counted on the avatar. A count, never lowered by a report (a fresh
    // avatar body reports 0 until it restores), bounded like the other whole-number counts.
    const wkRaw = finite(e.get('wk'));
    let wk = wkRaw !== undefined && Number.isInteger(wkRaw) && wkRaw > 0 && wkRaw <= MAX_LEVEL_PROGRESS
      ? wkRaw : undefined;
    // Finding 590: until the avatar has changed too, its reports still carry last night's count.
    if (p.wolfTurnedAt !== undefined) {
      if (wk === undefined || now - p.wolfTurnedAt > WOLF_TURN_GRACE_MS) p.wolfTurnedAt = undefined;
      else wk = undefined;
    }
    ctx.store.update(p.charId, (doc) => {
      // Finding 2600: a fall counts only from a body seen alive since the last respawn. One the simulator builds after
      // the respawn, from the sheet of the join, comes out dead: that is the death already waited out (722).
      if (p.resurrectedAt === undefined) ctx.noteHealth?.(doc, hp.c);
      const keep = Math.max(wk ?? 0, doc.stats?.werewolfKills ?? 0);
      doc.stats = { ...doc.stats, dynamic: { hp, mp, ft }, ...(keep > 0 ? { werewolfKills: keep } : {}) };
    }, transition || (died && (hpBefore ?? 0) > 0) ? 'now' : 'sweep');
    // Finding 590: only to a wolf. A man's count is last night's, and the owner's engine begins the
    // next night at 0 before this server hears of the change.
    const wolfDoc = ctx.store.getCached(p.charId);
    const wkOut = wolfDoc?.appearance?.isWerewolf === true ? wolfDoc.stats?.werewolfKills : undefined;
    // OT3-1063 finding 382: the body's knockdown (`kdb`, not the paralysis `kd` also covers) goes to
    // the watchers too, or a friend floored by a blow stood upright on every other screen.
    // Backlog 312: the shield sound of a block made on the peer, played by the owner -- and finding 575:
    // by everyone near, on the blocker's copy, which raises its shield for it.
    const blkRaw = e.get('blk');
    const blk = typeof blkRaw === 'string' && /^(Light|Medium|Heavy) Armor Hit$/.test(blkRaw) ? { blk: blkRaw } : {};
    // Finding 2675: the line a blow made their body cry out, picked by the peer's engine: for the owner and for everyone near.
    const cryRaw = e.get('cry');
    const cry = typeof cryRaw === 'string' && cryRaw.length <= 128 && /^[^\x00-\x1f]+\.(mp3|wav)$/i.test(cryRaw) ? { cry: cryRaw } : {};
    const armRaw = e.get('arm'); // finding 2781: the armour the blow met, for the same ears
    const arm = typeof armRaw === 'string' && /^(Light|Medium|Heavy) Armor Hit$/.test(armRaw) ? { arm: armRaw } : {};
    const msg = { id: p.id, hp, mp, ft, speed: baseSpeed(ctx, p), ...(e.get('kdb') === true ? { kd: true } : {}), ...blk, ...cry, ...arm };
    // OT3-509: per player per peer report (N reports a second): the 3x3 from the interest index.
    // Finding 1023: the drift of fatigue and magicka goes to those beside them; the others are told once a second, and
    // at once of anything that shows. Somebody who has just come has heard nothing yet and is told everything.
    if (p.cellKey !== undefined) {
      const ck = p.cellKey, last = p.farBars?.cellKey === ck ? p.farBars : undefined, news = barsNews(last, now, msg);
      if (news) p.farBars = { ...news, cellKey: ck };
      fanOut(msg, (m) => ctx.roster.interest.near(ck, (other) => {
        if (other.id !== p.id && (news || !last || (other.cellStateBurstAt ?? 0) >= last.at || besides(p.pose, other.pose))) other.peer.sendEvent('PlayerStatsDynamic', m);
      }));
    }
    // BARE NAME: the engine prefixes MP_ on arrival (mwmp/netmanager.cpp), so sending
    // 'MP_SelfStats' made the client look for a handler named MP_MP_SelfStats and the bars
    // never reached a real player. The unit tests read raw wire names, so they passed.
    // Backlog 73: knocked down on the peer -> the owner holds still (player.lua MP_SelfStats).
    const rs = e.get('rs'); // finding 1373: a spell of theirs, or one cast at them, was fully resisted on the peer
    p.peer.sendEvent('SelfStats', { hp, mp, ft, kd: e.get('kd') === true,
      ...(wkOut !== undefined && wkOut > 0 ? { wk: wkOut } : {}),
      ...blk, ...cry, ...arm, ...(rs === 'self' || rs === 'target' || rs === 'both' ? { rs } : {}) });
    settleBarsOwed(ctx, p); // finding 2601
  }
}

// Backlog 307: the peer's avatar took a hit on its armour, or blocked. I.SkillProgression is a
// PLAYER script, so an NPC avatar's Armor/Unarmored/Block uses fell on the floor and a tank
// never progressed. The peer forwards ONLY that family (avatar.lua); the owner's client feeds
// it to its own I.SkillProgression (player.lua MP_SelfSkillUse). World peer only, and bounded
// per owner: a hit lands a few times a second at most, so 10/s is generous for play and
// useless as a trainer.
const SKILL_USE_SKILLS = new Set(['block', 'lightarmor', 'mediumarmor', 'heavyarmor', 'unarmored']);
// OT3-447 (combat #9): THE AVATAR'S HIT IS THE REAL ONE. The owner's local swing hits an AI-off
// puppet and is cancelled, so its skill use followed a cosmetic roll; the peer's avatar resolves
// the blow (npc.cpp / combat.cpp isPlayerOrAvatar) and forwards a successful hit (useType 0)
// for the weapon skills too. The owner's client counts only these (player.lua weaponUseGate).
const SKILL_USE_WEAPON = new Set(['shortblade', 'longblade', 'bluntweapon', 'axe', 'spear', 'marksman', 'handtohand']);
const SKILL_USE_WINDOW_MS = 1_000;
const SKILL_USE_PER_WINDOW = 10;
const skillUseWindow = new WeakMap<Player, { at: number; n: number }>();

export function handleAvatarSkillUse(ctx: StateCtx, sender: Player, value: LValue | undefined): void {
  if (sender.system !== true || !ctx.isPeer(sender)) return;
  const e = tbl(value);
  if (!e) return;
  const id = finite(e.get('id'));
  const skill = e.get('skill');
  const useType = finite(e.get('useType'));
  if (id === undefined || typeof skill !== 'string') return;
  if (useType === undefined || !Number.isInteger(useType) || useType < 0 || useType > 3) return;
  // OT3-1063 finding 412: and a Cast-on-Strike weapon's Enchant use (3): the avatar's landed blow
  // casts the enchantment (spellcasting.cpp), the owner's strike on a puppet counts nothing.
  if (!SKILL_USE_SKILLS.has(skill) && !(SKILL_USE_WEAPON.has(skill) && useType === 0)
    && !(skill === 'enchant' && useType === 3)) return;
  const p = ctx.roster.get(id);
  if (!p || p.system === true || !p.inWorld || !avatarOwner(ctx, sender, p)) return;
  const now = Date.now();
  const w = skillUseWindow.get(p);
  if (!w || now - w.at >= SKILL_USE_WINDOW_MS) skillUseWindow.set(p, { at: now, n: 1 });
  else if (++w.n > SKILL_USE_PER_WINDOW) return;
  p.peer.sendEvent('SelfSkillUse', { skill, useType });
}

// OT3-1093: THE PEER'S ROLL IS THE ONE THE OWNER SEES. Every player melee swing or arrow at a
// peer-held actor used to be rolled twice: the owner's engine against its puppet (cosmetic, and
// with hit prediction on it played a connect) and the avatar on the peer (the one that lands).
// The peer now says how its roll went for each of an avatar's blows that met a body
// (companion.lua -> global.lua AvatarBlow {id, ok, and whom: ref, net or pid}); the owner's client plays vanilla's miss cue
// on a miss (SelfBlow {ok}). World peer only, the avatar's own owner only, bounded like the
// skill uses: a blow a second or two is play, 10/s is the ceiling.
const BLOW_WINDOW_MS = 1_000;
const BLOWS_PER_WINDOW = 10;
const blowWindow = new WeakMap<Player, { at: number; n: number }>();

export function handleAvatarBlow(ctx: StateCtx, sender: Player, value: LValue | undefined): void {
  if (sender.system !== true || !ctx.isPeer(sender)) return;
  const e = tbl(value);
  if (!e) return;
  const id = finite(e.get('id'));
  const ok = e.get('ok');
  if (id === undefined || typeof ok !== 'boolean') return;
  const p = ctx.roster.get(id);
  if (!p || p.system === true || !p.inWorld || !avatarOwner(ctx, sender, p)) return;
  const now = Date.now();
  const w = blowWindow.get(p);
  if (!w || now - w.at >= BLOW_WINDOW_MS) blowWindow.set(p, { at: now, n: 1 });
  else if (++w.n > BLOWS_PER_WINDOW) return;
  // Finding 1918: whom the blow struck, so that the cue goes to that body and not to whoever the
  // owner's swing met last. A verdict without it (an actor nobody has named yet) is passed on as it is.
  const struck = parseObjRef(e);
  const pid = finite(e.get('pid'));
  const foe = ok && pid !== undefined ? ctx.roster.get(pid) : undefined;
  if (foe && foe.system !== true) ctx.fought?.(p, foe); // finding 2290
  // Finding 2061: a critical blow: 1 the original's words, 2 its sound, 3 both.
  const crit = finite(e.get('crit'));
  p.peer.sendEvent('SelfBlow', { ok, ...(ok && (crit === 1 || crit === 2 || crit === 3) ? { crit } : {}), ...(pid !== undefined ? (ctx.roster.get(pid) ? { pid } : {}) : struck ? objRefToJs(struck) : {}) });
}

// Phase 4D: the peer's avatar item-state reports (wear, enchantment charge, soul) -- the
// peer swings the weapon (4C), so the peer is where wear happens. Same shape the doc keeps
// (record id -> positional bucket), same one-writer gate as bars, same owner forward.
// Shared by the client's PlayerInventory and the peer's report. Every entry may carry `n`
// (its stack size, #234) and a stateless stack is a bare {n} -- kept, so the positions of the
// stateful ones stay aligned with the inventory walk. `own` (#233) survives the parse.
const MAX_ITEM_STATE = 65_535;
function clampState(v: number, max: number | undefined, kind: string): number {
  const cap = max !== undefined && max > 0 ? Math.min(max, MAX_ITEM_STATE) : MAX_ITEM_STATE;
  if (v > cap + 0.5) metrics.itemRestoreUnexplained.inc({ kind });
  return Math.min(v, cap);
}
// OT3-322 (M1): the player opened an NPC's repair window (ServiceOpen mode=MerchantRepair): with
// gold falling, the cause of a condition rise. Capped like the cure-cause reports.
const SERVICE_MS = 120_000;
const SERVICE_REPORT_CAP = 6;
const SERVICE_REPORT_WINDOW_MS = 10_000;
const repairServiceSeen = new WeakMap<Player, { at: number; reports: number; windowAt: number; key?: string }>();
// OT3-1063 finding 221: the repair window stays open as long as the conversation under it. The cause
// used to last SERVICE_MS from the window's OPENING only, so a player who browsed the list (or waited
// for a friend, or repaired a whole kit item by item) for over two minutes had every later repair
// judged unexplained: the record kept the worn condition (paid for, lost at the next relog) and the
// claim was noted. The smith the player was talking to when the window opened (lastTalkKey) explains
// repairs for as long as the server still holds that conversation for the player (quests.ts dialogue
// lock: released at the window's close, the goodbye, or DIALOGUE_IDLE_MS of silence).
let repairTalkProbe: ((refKey: string, playerId: number) => boolean) | undefined;
export function setRepairTalkProbe(fn: ((refKey: string, playerId: number) => boolean) | undefined): void { repairTalkProbe = fn; }
function repairWindowLive(player: Player, now: number): boolean {
  const r = repairServiceSeen.get(player);
  if (!r || r.at <= 0) return false;
  if (now - r.at <= SERVICE_MS) return true;
  return r.key !== undefined && r.key === player.lastTalkKey && repairTalkProbe?.(r.key, player.id) === true;
}
function handleServiceOpen(_ctx: StateCtx, player: Player, body: LTable): boolean {
  const mode = body.get('mode');
  if (typeof mode !== 'string' || mode.length > 32) return false;
  if (mode !== 'MerchantRepair') return true; // only the repair service explains anything (today)
  const now = Date.now();
  const r = repairServiceSeen.get(player) ?? { at: 0, reports: 0, windowAt: now };
  if (now - r.windowAt > SERVICE_REPORT_WINDOW_MS) { r.windowAt = now; r.reports = 0; }
  if (++r.reports > SERVICE_REPORT_CAP) { metrics.cureRefused.inc({ kind: 'cause_capped' }); repairServiceSeen.set(player, r); return true; }
  r.at = now;
  r.key = player.lastTalkKey;
  repairServiceSeen.set(player, r);
  return true;
}
export function noteRepairService(player: Player, at = Date.now(), key: string | undefined = player.lastTalkKey): void {
  repairServiceSeen.set(player, { at, reports: 0, windowAt: at, ...(key !== undefined ? { key } : {}) });
}

// OT3-968: the causes a stale-report declaration may raise an item state on (core/stalestates.ts).
const soulsIn = (b: readonly ItemStateDoc[] | undefined): number =>
  (b ?? []).reduce((s, st) => s + (st.soul !== undefined ? Math.max(1, st.n ?? 1) : 0), 0);
function staleCauses(player: Player, stored: Record<string, ItemStateDoc[]>, claim: Record<string, ItemStateDoc[]>,
  ownKinds: ReadonlyMap<string, string>, before: ReadonlyMap<string, number>, out: { id: string; n: number }[],
  goldFell: boolean, maxOf?: StateCtx['itemMax'], now = Date.now()): StaleCauses {
  // Which `own` records are repair tools: this declaration's tags, remembered (a tool used up
  // is in no later claim). Bounded.
  const kinds = (player.ownKinds ??= new Map());
  for (const [id, k] of ownKinds) { if (kinds.size >= 256 && !kinds.has(id)) kinds.clear(); kinds.set(id, k); }
  const after = new Map(out.map((i) => [i.id, i.n]));
  // A repair: each use of a hammer or tongs spends one point of its condition (its uses left),
  // and a tool used up leaves the pack. One raised stack per use spent.
  let repairs = 0;
  for (const rid of new Set([...Object.keys(stored), ...Object.keys(claim)])) {
    if (kinds.get(rid) !== 'Repair') continue;
    const h = maxOf?.(rid)?.h ?? 0;
    const uses = (b: readonly ItemStateDoc[] | undefined): number =>
      (b ?? []).reduce((s, st) => s + (st.condition ?? h) * Math.max(1, st.n ?? 1), 0);
    const spent = Math.ceil(uses(stored[rid]) - uses(claim[rid]) - 1e-6);
    repairs += Math.max(0, spent, (before.get(rid) ?? 0) - (after.get(rid) ?? 0));
  }
  // An NPC smith: the repair window open lately and gold gone from the pack lately.
  if (smithRepairSeen(player, goldFell, now)) repairs = Infinity;
  // A soul-gem recharge: a soul the record held is gone (the gem used up, or Azura's Star emptied).
  let recharges = 0;
  for (const rid of Object.keys(stored)) recharges += Math.max(0, soulsIn(stored[rid]) - soulsIn(claim[rid]));
  return { repairs, recharges, naturalCharge: naturalChargeSince(player, now) };
}
function smithRepairSeen(player: Player, goldFell: boolean, now: number): boolean {
  const goldGone = goldFell || (player.goldPeak !== undefined && now - player.goldPeak.at <= SERVICE_MS);
  return repairWindowLive(player, now) && goldGone;
}
/** Natural recharge since the client's last declaration (markItemStates): wall time, and the
 *  rests and waits the server moved this character's clock for (World::advanceTime recharges those). */
function naturalChargeSince(player: Player, now: number): number {
  const base = player.itemStatesAt ?? player.joinedWorldAt ?? now;
  const restH = Math.max(0, (player.restHoursTotal ?? 0) - (player.itemStatesRestMark ?? 0));
  return (Math.max(0, now - base) / 1000 + restH * REAL_S_PER_REST_HOUR) * STALE_RECHARGE_PER_S;
}
/** Finding 2502: the most a weapon's charge has risen on its own since the last declaration, as the game does it: a twentieth of a point a second.
 *  The body recharges as well, but not over a rest: 0 then, and the page's figure goes to it. */
export function selfRecharge(player: Player, now = Date.now()): number {
  if (player.itemStatesAt === undefined || (player.restHoursTotal ?? 0) > (player.itemStatesRestMark ?? 0)) return 0;
  return Math.max(0, now - player.itemStatesAt) / 1000 * 0.05 * 1.5 + 0.1; // (half as much again, and two seconds: declarations do not arrive evenly)
}
/** OT3-973: what explains a raise at a drop (core/dropstate.ts): a smith's repair service seen
 *  lately (with gold gone), and the natural recharge since the last declaration. A hammer's use
 *  or a soul gem spent shows only in a declaration, so a drop cannot see one. */
export function dropRaiseCauses(player: Player, now = Date.now()): { repairs: number; naturalCharge: number } {
  return { repairs: smithRepairSeen(player, false, now) ? Infinity : 0, naturalCharge: naturalChargeSince(player, now) };
}
/** The record's item states were just written from a declaration. OT3-973: a peer report does
 *  not move this mark: it can only lower a charge (handleAvatarItemStatesBatch's min), so the
 *  natural recharge an honest client accrues runs from its own last declaration; reset by every
 *  report (several a second while driving), the allowance was a fraction of what the engine
 *  recharges between two declarations. */
function markItemStates(p: Player, now = Date.now()): void {
  p.itemStatesAt = now;
  p.itemStatesRestMark = p.restHoursTotal ?? 0;
}
/** OT3-991: spend the parked states this declaration's grown stacks were judged against, and park
 *  the record stacks it took off the pack (core/leftstates.ts). */
function parkJudged(player: Player, r: StaleJudgeResult, now: number): void {
  for (const [rid, used] of Object.entries(r.fromParked)) spendParked(player.charId, rid, used, now);
  // OT3-992: tagged declared -- a drop or put this declaration overtook draws on them.
  for (const [rid, gone] of Object.entries(r.left)) { parkLeftStates(player.charId, rid, gone, now, true); pickedSoulsAway(player, rid, gone); } // (OT3-3843)
  if (Object.keys(r.fromParked).length > 0) {
    log('debug', 'state.item_state_parked_back', { player: player.name,
      items: Object.entries(r.fromParked).map(([rid, u]) => `${rid}x${u.length}`).join(',') });
  }
}
const STALE_LOG_MS = 30_000;
const MAX_STALE_SEEN = 256;
/** Counts a judged declaration: 'stale' with no fresh peer report (OT3-968), 'fresh' while the
 *  peer reports the avatar (OT3-973). One metric, one anomaly kind and one log line per path. */
function noteStaleJudgement(ctx: StateCtx, player: Player, r: StaleJudgeResult, path: 'stale' | 'fresh'): void {
  const counter = path === 'stale' ? metrics.staleItemStates : metrics.raisedItemStates;
  for (const k of ['repair', 'recharge', 'natural', 'picked', 'parked'] as const) {
    if (r.explained[k] > 0) counter.inc({ result: k }, r.explained[k]);
  }
  if (r.unbelieved.length === 0) return;
  // Once per distinct claim: a client that keeps declaring what it was not believed on (its
  // engine still shows it) is one anomaly, not one per declaration -- whichever path judged it.
  const seen = (player.staleClaimsSeen ??= new Set());
  const fresh = r.unbelieved.filter((u) => {
    const key = `${u.recId}:${u.field}:${String(u.claimed)}`;
    if (seen.has(key)) return false;
    if (seen.size >= MAX_STALE_SEEN) seen.clear();
    seen.add(key);
    return true;
  });
  for (const u of fresh) {
    counter.inc({ result: `kept_${u.field}` });
    ctx.noteAnomaly?.(player.accountKey, `item_state_${path === 'stale' ? 'stale' : 'raise'}_${u.field}`);
  }
  const now = Date.now();
  if (fresh.length > 0 && (player.staleLoggedAt === undefined || now - player.staleLoggedAt >= STALE_LOG_MS)) {
    player.staleLoggedAt = now;
    log('warn', path === 'stale' ? 'state.item_state_stale_unbelieved' : 'state.item_state_raise_unbelieved', {
      player: player.name, account: player.accountKey, mode: 'observe',
      claims: fresh.slice(0, 8).map((u) => `${u.field}:${u.recId}:${String(u.claimed)}->${String(u.kept)}`) });
  }
}

// OT3-322 (M1): A REPAIR OR RECHARGE NEEDS A CAUSE IN THE SAME REPORT -- OBSERVED, never refused.
// Condition and charge are the client's to RAISE (repair hammers, soul-gem recharge, a smith or
// enchanter service), so a modified client could refill both for free. A rise is explained by:
//   repair    an `own` stack (repair tool, lockpick, probe) lost condition, or one was used up;
//   recharge  a soul gem stack fell or left, or a stack's soul was spent;
//   service   gold fell (a smith's repair or an enchanter's recharge);
//   time      (charge only) natural recharge: at most NATURAL_RECHARGE_PER_S since the last report.
// Unexplained rises are counted (omwmp_item_restore_unexplained_total{kind}) and logged once per
// LOG window per player. Observe-only: the server has no record maxima or rates to enforce with.
const NATURAL_RECHARGE_PER_S = 1; // generous: vanilla's fMagicItemRechargePerSecond is 0.05 per point of capacity scale
const ITEM_RESTORE_LOG_MS = 30_000;
const itemRestoreSeen = new WeakMap<Player, { at: number; loggedAt?: number; restMark?: number }>();
// OT3-328: A RISE IS JUDGED PER RECORD, NOT PER POSITION. The states are positional (one entry per
// stack, in the inventory's walk order), so dropping or selling the worse of two iron longswords
// moved the better one into its slot, and that read as a repair; so did a stack that merged or
// split. Each record's values are compared as sorted lists (largest first, weighted by stack
// size): a sub-set of what the record held is never larger, rank for rank, while a real rise is.
// A record that gained stacks (bought, looted, picked up) is not judged -- a new item's state is
// not a rise -- nor one whose stack the peer changed after this snapshot was taken (OT3-278
// statesSeen: the client's figure is the older one, and the store ignores it too).
const MAX_WEIGHT = 64;
function sortedStates(bucket: ItemStateDoc[] | undefined, field: 'condition' | 'charge'): number[] {
  const v: number[] = [];
  for (const e of bucket ?? []) {
    if (field === 'condition' && e.own) continue; // a tool's own wear is the repair cause, not a repair
    const x = e[field];
    if (x === undefined) continue;
    for (let k = Math.min(Math.max(1, e.n ?? 1), MAX_WEIGHT); k > 0; k--) v.push(x);
  }
  return v.sort((a, b) => b - a);
}
function rose(had: ItemStateDoc[] | undefined, now_: ItemStateDoc[] | undefined, field: 'condition' | 'charge', slack: number): boolean {
  const was = sortedStates(had, field), is = sortedStates(now_, field);
  if (is.length > was.length) return false;
  return is.some((x, i) => x > was[i]! + slack);
}
export function observeItemRestore(player: Player, stored: Record<string, ItemStateDoc[]> | undefined,
  states: Record<string, ItemStateDoc[]>, before: Map<string, number>, out: { id: string; n: number }[], now = Date.now(),
  statesSeen?: number): string[] {
  const last = itemRestoreSeen.get(player);
  const restMark = player.restHoursTotal ?? 0;
  itemRestoreSeen.set(player, { at: now, loggedAt: last?.loggedAt, restMark });
  if (!stored) return [];
  const after = new Map(out.map((i) => [i.id, i.n]));
  const fell = (id: string) => (after.get(id) ?? 0) < (before.get(id) ?? 0);
  // A smith's repair: gold fell with the repair window open recently (ServiceOpen). There is no
  // recharge service in the game: charge rises need a soul gem or time.
  const service = fell(GOLD) && repairWindowLive(player, now);
  let repair = false, recharge = false;
  for (const id of before.keys()) if (/soul ?gem/i.test(id) && fell(id)) recharge = true;
  for (const [recId, had] of Object.entries(stored)) {
    const now_ = states[recId];
    had.forEach((h, i) => {
      const m = now_?.[i];
      if (h.own && h.condition !== undefined && (!m || (m.condition !== undefined && m.condition < h.condition))) repair = true;
      if (h.soul && m && !m.soul) recharge = true;
    });
  }
  // OT3-322: an enchanted item's charge fell (cast on use, a scroll's cast-once): a cure cause
  // with that item's enchantment effects.
  const spent = new Set<string>();
  for (const [recId, bucket] of Object.entries(states)) {
    const had = stored[recId];
    if (had) bucket.forEach((m, i) => { const h = had[i]; if (h && m.charge !== undefined && h.charge !== undefined && m.charge < h.charge - 0.5) spent.add(recId); });
  }
  if (spent.size > 0) cureCheck.noteCause(player, 'charge', cureCheck.effectsOfIds([...spent].slice(0, 16)));
  // OT3-1511 (finding 076): hours rested, waited, jailed or travelled since the last report
  // recharge too (World::advanceTime), as the stale/fresh judge counts them (naturalChargeSince):
  // wall time alone flagged every honest player whose ring refilled over a night's rest.
  const restS = last ? Math.max(0, restMark - (last.restMark ?? restMark)) * REAL_S_PER_REST_HOUR : 0;
  const elapsedS = last ? Math.max(0, (now - last.at) / 1000) + restS : 0;
  const unexplained: string[] = [];
  for (const [recId, bucket] of Object.entries(states)) {
    const had = stored[recId];
    if (!had) continue;
    if (had.some((_, i) => stalePeerChange(player, recId, i, statesSeen))) continue;
    if (!repair && !service && rose(had, bucket, 'condition', 0.5)) unexplained.push(`condition:${recId}`);
    if (!recharge && rose(had, bucket, 'charge', elapsedS * NATURAL_RECHARGE_PER_S + 0.5)) unexplained.push(`charge:${recId}`);
  }
  for (const u of unexplained) metrics.itemRestoreUnexplained.inc({ kind: u.slice(0, u.indexOf(':')) });
  if (unexplained.length > 0) {
    const rec = itemRestoreSeen.get(player)!;
    if (rec.loggedAt === undefined || now - rec.loggedAt >= ITEM_RESTORE_LOG_MS) {
      rec.loggedAt = now;
      log('warn', 'state.item_restore_unexplained', { player: player.name, account: player.accountKey, items: unexplained.slice(0, 8), mode: 'observe' });
    }
  }
  return unexplained;
}

export function parseItemStatesL(raw: LTable | undefined, maxOf?: StateCtx['itemMax'], kinds?: Map<string, string>,
  kindOf?: StateCtx['ownKind']): Record<string, ItemStateDoc[]> {
  const states: Record<string, ItemStateDoc[]> = {};
  if (!raw) return states;
  for (const [k, v] of raw) {
    const id = typeof k === 'string' ? recordId(k) : undefined;
    const list = tbl(v);
    if (!id || !list) continue;
    const bucket: ItemStateDoc[] = [];
    for (const [, e] of list) {
      const t = tbl(e);
      if (!t) continue;
      const n = finite(t.get('n'));
      const cond = finite(t.get('condition'));
      const charge = finite(t.get('charge'));
      const soul = recordId(t.get('soul'));
      const one: ItemStateDoc = {};
      if (n !== undefined && Number.isInteger(n) && n >= 1 && n <= (id === GOLD ? MAX_GOLD : MAX_COUNT)) one.n = n;
      // OT3-322 (M1): clamped to the record's true maximum when the content table has it (a value
      // above it is never honest: ALWAYS enforced, counted as *_over_max), else to a sanity bound
      // no vanilla or mod item comes near. Clamped, not refused (a bad state costs fidelity).
      const max = maxOf?.(id);
      if (cond !== undefined && cond >= 0) one.condition = clampState(cond, max?.h, 'condition_over_max');
      if (charge !== undefined && charge >= 0) one.charge = clampState(charge, max?.ch, 'charge_over_max');
      if (soul) one.soul = soul;
      const claimedKind = t.get('t');
      if (t.get('own') === true && typeof claimedKind === 'string' && OWN_WEAR_TYPES.has(claimedKind)) {
        // OT3-973: the tag is the client's word, and it moves wear off the peer (the peer merge
        // keeps the record's condition for an `own` stack) and makes a stack a repair tool (a
        // repair's cause). So it holds only for a record the content table says wears on the
        // client, as the table's kind: a sword tagged `own` would never wear, a hammer tagged
        // `Lockpick` (or a sword tagged `Repair`) would be no cause, or a cause it is not.
        const known = kindOf ? kindOf(id) : 'unchecked';
        const kind = known === 'unchecked' ? claimedKind : known;
        if (kind !== undefined) {
          one.own = true;
          kinds?.set(id, kind); // OT3-968: which `own` records are repair tools (a repair's cause)
        }
        if (known !== 'unchecked' && known !== claimedKind) metrics.itemRestoreUnexplained.inc({ kind: 'own_kind_mismatch' });
      }
      bucket.push(one);
      if (bucket.length >= MAX_COUNT) break;
    }
    if (bucket.length > 0) states[id] = bucket;
    if (Object.keys(states).length >= MAX_INVENTORY) break;
  }
  return states;
}

// ---------------------------------------------------------------- item-state stamps (OT3-278)
// An item's condition / charge / soul has TWO writers: the peer (wear and cast-on-strike drain
// on the avatar's swings, the soul its trap catches) and the client (a repair, a soul-gem
// recharge, a cast from the item, a stack it just acquired). Each report is an absolute figure
// that is already old when it lands, so whichever came second used to undo the other: every
// AvatarState re-applied the record's wear figure on the peer (wear since the last report
// refunded), every peer report clipped a repair the body had not applied yet. Fix: each change
// the record takes is stamped from one counter with who made it, and each side tells the
// server the newest stamp it has applied (peer: AvatarItemStatesBatch `vSeen`; client:
// PlayerInventory `statesSeen`). A report about a stack the other side changed after that is
// stale for that stack and does not overwrite it; AvatarState carries the client stamps
// (`itemStatesV`) so the peer applies a stack's state on first sight and then only when a
// client change is newer than what it applied (avatars.lua applyAvatarDoc).
const stampKey = (rid: string, i: number): string => `${rid}#${i}`;
const MAX_STAMPS = 4096;
// OT3-300: A STACK THAT MOVED KEEPS ITS STAMP. The key is the stack's position, and positions
// shift mid-session (a stack used up or sold ahead of it, a split, two stacks merged, a stack
// equipped out of a pile): every shifted stack compared unequal at its index and took a NEW stamp
// for a change nobody made -- a client report then stamped the doc's (possibly stale) wear as a
// fresh client change and the peer wrote it over its newer wear. A record carries no per-stack
// identity across the two engines, so the stack's state tuple stands in for one: an entry equal
// to the old entry at its own index keeps that stamp, else one equal to an unused old entry
// elsewhere carries THAT entry's stamp (it moved), and only a genuinely new tuple is stamped.
// Two identical stacks may swap stamps, which is harmless (same state). What stays wrong: a stack
// that moved AND changed in the same report is stamped as a change by this writer (one stale
// write of that stack, bounded to it), and the peer's own positional walk (applyItemStates) is
// the client's layout, so a body whose stacks are laid out differently writes by position.
// Finding 2502: `recharged`: a charge that rose by no more than this, and nothing else, is nobody's change: the item recharged by itself, on
// the page and on the body alike. Stamped, every declaration of a weapon that is not full wrote the page's figure onto the body, and a
// strike the body had not reported yet had cost nothing. A weapon that is full again (no figure) is stamped as before.
export function stampItemStates(p: Player, before: Record<string, ItemStateDoc[]>, after: Record<string, ItemStateDoc[]>, who: 'v' | 'pv', recharged = 0): void {
  const same = (a: ItemStateDoc | undefined, b: ItemStateDoc | undefined): boolean =>
    a?.condition === b?.condition && a?.charge === b?.charge && a?.soul === b?.soul;
  const byItself = (a: ItemStateDoc, b: ItemStateDoc): boolean => a.charge !== undefined && b.charge !== undefined
    && a.charge > b.charge && a.charge - b.charge <= recharged && same({ ...a, charge: b.charge }, b);
  const statefulOf = (st: ItemStateDoc | undefined): boolean =>
    st !== undefined && (st.condition !== undefined || st.charge !== undefined || st.soul !== undefined);
  const stamps = (p.itemStateStamps ??= new Map());
  const rids = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const rid of rids) {
    const b = before[rid] ?? [], a = after[rid] ?? [];
    const old: ({ v?: number; pv?: number } | undefined)[] = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) old[i] = stamps.get(stampKey(rid, i));
    // Nothing stamped, nothing to stamp. Finding 1697: a state that went (Azura's Star, emptied) is a change too.
    if (!old.some((x) => x !== undefined) && !a.some(statefulOf) && !(a.length > 0 && b.some(statefulOf))) continue;
    const used = new Set<number>(); // old indexes whose stamp has a home
    const kept = new Set<number>(); // new indexes already resolved
    const next: ({ v?: number; pv?: number } | undefined)[] = [];
    a.forEach((st, i) => { if (i < b.length && (same(st, b[i]) || byItself(st, b[i]!))) { next[i] = old[i]; used.add(i); kept.add(i); } });
    a.forEach((st, i) => {
      if (kept.has(i)) return;
      if (statefulOf(st)) {
        const j = b.findIndex((bs, k) => !used.has(k) && same(st, bs) && old[k] !== undefined);
        if (j >= 0) { next[i] = old[j]; used.add(j); return; }
      }
      // Finding 1697 (s2206): a state that went (the Star emptied, a blade made new) is news to the other side, also when nobody had
      // changed that stack since the login. Without a stamp the body was never told, and its next report put the soul back.
      const went = statefulOf(b[i]) && !a.some((x) => same(x, b[i]));
      if (!statefulOf(st) && old[i] === undefined && !went) return;
      if (stamps.size >= MAX_STAMPS && old[i] === undefined) stamps.clear(); // bounded; a cleared stamp is "as before"
      const seq = (p.itemStateSeq = (p.itemStateSeq ?? 0) + 1);
      if (who === 'v') p.sheetStatesDue = true; // finding 2030
      next[i] = { ...old[i], [who]: seq };
    });
    for (let i = 0; i < old.length; i++) stamps.delete(stampKey(rid, i));
    next.forEach((v, i) => { if (v !== undefined) stamps.set(stampKey(rid, i), v); });
  }
}
/** The peer changed this stack after the client's snapshot was taken (OT3-278). */
function stalePeerChange(p: Player, rid: string, i: number, statesSeen: number | undefined): boolean {
  if (statesSeen === undefined) return false;
  const pv = p.itemStateStamps?.get(stampKey(rid, i))?.pv;
  return pv !== undefined && pv > statesSeen;
}
/** The client changed this stack after the peer's body last applied a client stamp (OT3-278). */
function staleClientChange(p: Player, rid: string, i: number, vSeen: number | undefined): boolean {
  if (vSeen === undefined) return false;
  const v = p.itemStateStamps?.get(stampKey(rid, i))?.v;
  return v !== undefined && v > vSeen;
}
/** Finding 2502: is a charge that is `behind` the record's on the body no strike, but a body that did not recharge meanwhile (the simulator stood
 *  still, or ran slowly)? With no word of the page's since the body's last report its figure has fallen only by a strike. Has the page had one, the
 *  body went on from there, and the time since that report says how far it can have fallen behind; a strike costs a point. Notes the figure. */
export function bodyWasSlow(p: Player, key: string, charge: number, behind: number, now = Date.now()): boolean {
  const v = p.itemStateStamps?.get(key)?.v, all = (p.bodyCharges ??= new Map()), was = all.get(key);
  if (!was && all.size >= MAX_STAMPS) all.clear();
  all.set(key, { charge, v, at: now });
  if (!was) return false;
  return was.v === v ? charge >= was.charge - 0.01 : behind < Math.min(0.9, CHARGE_DRIFT + (now - was.at) / 1000 * 0.05);
}
/** Per record, the client stamp of each stack (0 = none), parallel to doc.itemStates. */
function itemStatesV(p: Player | undefined, states: Record<string, ItemStateDoc[]> | undefined): Record<string, number[]> | undefined {
  if (!p?.itemStateStamps || !states) return undefined;
  const out: Record<string, number[]> = {};
  for (const [rid, bucket] of Object.entries(states)) {
    const vs = bucket.map((_, i) => p.itemStateStamps!.get(stampKey(rid, i))?.v ?? 0);
    if (vs.some((v) => v > 0)) out[rid] = vs;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function handleAvatarItemStatesBatch(ctx: StateCtx, sender: Player, value: LValue | undefined): void {
  if (sender.system !== true || !ctx.isPeer(sender)) return; // only THE world peer reports avatars
  const body = tbl(value);
  const entries = body ? tbl(body.get('entries')) : undefined;
  if (!entries) return;
  const now = Date.now();
  for (const [, ev] of entries) {
    const e = tbl(ev);
    if (!e) continue;
    const id = finite(e.get('id'));
    if (id === undefined) continue;
    const p = ctx.roster.get(id);
    if (!p || p.system === true || !p.inWorld || !avatarOwner(ctx, sender, p)) continue;
    if (p.lastInputAt === undefined || now - p.lastInputAt > drivingWindowMs(ctx)) continue; // not driving
    const states = parseItemStatesL(tbl(e.get('itemStates')), ctx.itemMax);
    if (Object.keys(states).length > MAX_INVENTORY) continue;
    p.peerItemStatesAt = now;
    // OT3-323: what the avatar held, as the peer counted it (before the layout check drops any).
    const counts: Record<string, number> = {};
    for (const [rid, bucket] of Object.entries(states)) {
      if (bucket.length > 0 && bucket.every((st) => st.n !== undefined)) counts[rid] = bucket.reduce((sum, st) => sum + (st.n as number), 0);
    }
    p.peerItemCounts = { at: now, counts };
    // THE AVATAR'S STACKS ARE ONLY THE OWNER'S STACKS WHEN THEY HOLD THE SAME NUMBER (backlog
    // 507). A bucket is POSITIONAL -- one entry per stack, with its size -- and the owner's
    // client applies it by splitting its own stacks to match (applyItemStates). While the
    // avatar is still catching up to the doc (a slow peer frame, a pack changing fast) its
    // layout describes a different pack, and applying it moved the PLAYER'S real count:
    // twelve cuirasses given one by one reached the peer as 5, 2, 5, 8, 7, 4, 10, 2..., the
    // avatar chased each figure, and after a drop it was left holding ten, over-encumbered,
    // pinning its player in place (s151; switching this forward off made the sequence
    // 1..12 exactly). So a record whose bucket counts a different number of items than the
    // doc holds is left out -- of the doc merge (its stored states stand) and of the forward
    // -- until a report arrives in which the two agree. A bucket that does not size every
    // stack is taken as before: it cannot re-split a pack the owner holds.
    // OT3-990: A RECORD THE DOC DOES NOT LIST IS NOT THE OWNER'S AT ALL. The avatar's body
    // trails the doc (the doc changes first: a trade, a put, a drop; the body sheds on the next
    // AvatarState, and a trade's hold delays that), so the body still carries what the player
    // just gave away, and its reports name it. That bucket was written onto the doc of a pack
    // that held none -- the body's own figure, often a fresh copy at full condition (s463 round
    // 4: the giver's avatar had just re-added the cuirass new) -- and the next stack of that
    // record to arrive was APPENDED behind it: s463 round 5's receiver was handed
    // [{condition 2000}, {condition 100}] for one cuirass, its client wrote the first, and the
    // trade had repaired the worn cuirass. Such a record is left out of the merge and of the
    // forward; the doc's states for it (none) stand. (The body never holds a record before the
    // doc: its items come from the doc.)
    const inv = ctx.store.getCached(p.charId)?.inventory;
    const held = new Map((inv ?? []).map((it) => [it.id, it.n]));
    const listed = new Set((inv ?? []).map((it) => it.id.toLowerCase()));
    const unheld: string[] = [];
    const mismatched = new Set<string>();
    for (const [rid, bucket] of Object.entries(states)) {
      if (inv && !listed.has(rid.toLowerCase())) { unheld.push(rid); delete states[rid]; continue; }
      const have = held.get(rid);
      if (have === undefined || bucket.some((st) => st.n === undefined)) continue;
      const counted = bucket.reduce((sum, st) => sum + (st.n as number), 0);
      if (counted !== have) { mismatched.add(rid); delete states[rid]; }
    }
    if (mismatched.size > 0) {
      metrics.avatarItemLayoutSkipped.inc({}, mismatched.size);
      p.sheetStatesDue = true; // finding 2030: the body is out of step with the pack; the next declaration tells it again
      log('debug', 'state.avatar_layout_mismatch', { player: p.name, records: [...mismatched].slice(0, 8) });
    }
    if (unheld.length > 0) log('debug', 'state.avatar_unheld_states', { player: p.name, records: unheld.slice(0, 8) });
    // PER FIELD, the mirror of the client->doc rule above. A wholesale replace refunded within
    // one report interval what only the client spends: a cast-when-used charge (the avatar
    // still held the pre-cast charge and reported it back), a repair likewise. Charge and
    // condition can only go DOWN by a peer report (wear and cast-on-strike drain are the
    // peer's); the soul is the peer's outright (the kill resolves in the avatar's gem).
    // ponytail: a client raise (repair, recharge) that lands between two peer reports is
    // clipped to the older figure once; a seq stamp on AvatarState would close that window.
    // OT3-278: the newest client stamp (`v`) this body had applied when the peer took the
    // report. A stack the client changed after that (a repair, a recharge, a cast from it, a
    // stack just acquired) is described by the record, not by this report: the body still holds
    // the pre-change figure, and the min() below clipped every repair back once (the ponytail
    // this replaces). Absent from an older peer: merged as before.
    const vRaw = finite(e.get('vSeen'));
    const vSeen = vRaw !== undefined && Number.isInteger(vRaw) && vRaw >= 0 ? vRaw : undefined;
    const merged: Record<string, ItemStateDoc[]> = {};
    // OT3-1475: records where the body reported a gem empty that the record holds filled.
    const soulsKept = new Set<string>();
    const apart: [string, number][] = []; // finding 2502: weapons whose charge on the body has moved away from the record's
    ctx.store.update(p.charId, (doc) => {
      const have = doc.itemStates ?? {};
      for (const [rid, bucket] of Object.entries(states)) {
        // OT3-1024: paired unit by unit with the record's stacks and kept in the record's order
        // (the owner's), never the body's: see alignToRecord.
        const units = bucket.reduce((sum, st) => sum + Math.max(1, st.n ?? 1), 0);
        merged[rid] = alignToRecord(bucket, have[rid] ?? [], held.get(rid) ?? units, (theirs, mine, i) => {
          if (i >= 0 && staleClientChange(p, rid, i, vSeen)) { p.sheetStatesDue = true; return { ...mine }; } // finding 2030: it has not taken the page's change yet
          const out: ItemStateDoc = { ...theirs };
          // OT3-1475: the peer fills gems (a trap resolves in the avatar's gem) but never empties
          // one the pack keeps (soulStaysInPack): a body that reads a filled gem empty has lost
          // track of it (s1030 leg 2 round 2: the record ended {n:2} with both gems empty).
          if (theirs.soul === undefined && mine.soul !== undefined && soulStaysInPack(rid)) {
            out.soul = mine.soul;
            soulsKept.add(rid);
          }
          // OT3-1518 (finding 078): only a weapon's charge drains on the body (cast on strike); the
          // avatar never casts, so a ring's or an amulet's lower figure is the body trailing the
          // owner's recharge, and taking it rolled the record back under an honest client (live
          // 12-03: ring_keley claimed 16.1, kept 14.2). A record the table knows with no health
          // (charge only) is never a weapon: the doc's charge stands. Unknown records: as before.
          const maxOf = ctx.itemMax?.(rid);
          const strikes = maxOf === undefined || maxOf.h !== undefined;
          if (!strikes && mine.charge !== undefined) out.charge = mine.charge;
          // Finding 1700: a body a hair behind has cast nothing. Taken, it was stamped as the body's newer word, and a
          // soul-gem recharge the page declared at that moment was thrown out as made before it.
          else if (theirs.charge !== undefined && mine.charge !== undefined) {
            const behind = mine.charge - theirs.charge, slow = i >= 0 && bodyWasSlow(p, stampKey(rid, i), theirs.charge, behind), noStrike = behind < CHARGE_DRIFT || slow;
            out.charge = noStrike ? mine.charge : theirs.charge;
            if (i >= 0 && vSeen !== undefined && noStrike && (behind >= CHARGE_LAG || -behind >= CHARGE_DRIFT)) apart.push([rid, i]);
          }
          // `own` (#233): the avatar never uses a lockpick or burns a torch, so its copy's
          // condition is the untouched original -- the doc's (the client's) stands.
          if (mine.own) {
            out.own = true;
            if (mine.condition !== undefined) out.condition = mine.condition;
            else delete out.condition;
          } else if (theirs.condition !== undefined && mine.condition !== undefined) {
            out.condition = Math.min(theirs.condition, mine.condition);
          }
          return out;
        });
      }
      // A record left out above keeps what the doc already had (the merge below replaces the
      // map wholesale).
      const kept: Record<string, ItemStateDoc[]> = {};
      for (const rid of mismatched) if (have[rid]) kept[rid] = have[rid];
      // OT3-961: A RECORD THE AVATAR DOES NOT HOLD YET IS THE SAME MISMATCH (it counts 0, the
      // doc holds some). A trade or a pickup lands in the doc before the avatar's copy catches
      // up, and a report taken in between named no such record: replacing the map wholesale
      // erased the stack's state. Wear and charge came back with the client's next claim; a
      // soul (never the client's to name) was gone for good -- the record, the avatar's copy,
      // the next trade and the relog all held an empty gem. A record the doc no longer holds
      // is still dropped: a stale state must not land on the next stack of that record.
      for (const [rid, bucket] of Object.entries(have)) {
        if (!(rid in states) && !mismatched.has(rid) && (held.get(rid) ?? 0) > 0) kept[rid] = bucket;
      }
      const next = { ...kept, ...merged };
      stampItemStates(p, have, next, 'pv');
      // OT3-1475: and the body is told again: the kept soul's stacks get a client stamp, so the
      // next AvatarState writes it onto the body (avatars.lua itemStatesToApply) instead of the
      // body reporting the empty gem forever.
      // Finding 2502: nor may a body that runs slower than the page (or on, while the page stands still) drift until it reads as a
      // strike, or hides one: it is told the record's figure.
      for (const [rid, i] of apart) {
        const k = stampKey(rid, i), was = p.itemStateStamps?.get(k);
        if (next[rid]?.[i]?.charge === have[rid]?.[i]?.charge) (p.itemStateStamps ??= new Map()).set(k, { ...was, v: (p.itemStateSeq = (p.itemStateSeq ?? 0) + 1) });
      }
      for (const rid of soulsKept) {
        const stamps = (p.itemStateStamps ??= new Map());
        (next[rid] ?? []).forEach((st, i) => {
          if (st.soul === undefined) return;
          const k = stampKey(rid, i);
          stamps.set(k, { ...stamps.get(k), v: (p.itemStateSeq = (p.itemStateSeq ?? 0) + 1) });
        });
      }
      if (Object.keys(next).length > 0) doc.itemStates = next;
      else delete doc.itemStates;
    }, 'sweep');
    const wire: Record<string, JsLike[]> = {};
    for (const [rid, bucket] of Object.entries(merged)) if (!pageHas(p.statesDeclared?.[rid], bucket)) wire[rid] = bucket as JsLike[];
    // `seq` (OT3-278): the client echoes it as PlayerInventory.statesSeen once applied.
    p.peer.sendEvent('SelfItemStates', { itemStates: wire, seq: p.itemStateSeq ?? 0 }); // bare name; the engine adds MP_
    if (apart.length > 0 && soulsKept.size === 0) sendAvatarRefresh(ctx, p);
    if (soulsKept.size > 0) {
      metrics.avatarSoulKept.inc({}, soulsKept.size);
      log('debug', 'state.avatar_soul_kept', { player: p.name, records: [...soulsKept].slice(0, 8) });
      sendAvatarRefresh(ctx, p);
    }
  }
}

// ------------------------------------------------------------------- router

// Returns true when `name` belongs to the M2 state family (whether or not the body
// validated — invalid bodies are dropped with a warn, never relayed).
// The owner's temporary active effects, for the avatar (identity.lua snapActive). Nothing is
// stored: an effect is as long-lived as its duration, and the avatar re-derives nothing from
// the doc. Validated for shape and bounded, then forwarded to the world peer verbatim.
const MAX_ACTIVE_SPELL_OPS = 32; // in one entry of the simulator's report
// Finding 1872: what the owner may say at once is what a body can have on it (MAX_LIVE_ACTIVES): the pack stands the game
// still, so forty potions drunk in it start in one frame and come in one message, and so does everything still running
// at a login or on a new simulator. 32 a message and 40 in five seconds dropped the lot. The rate stays 40 in five seconds.
const ACTIVE_OPS_PER_SEC = 8; // adds and removes, on top of one full body
const MAX_EFFECT_INDEXES = 8; // ESM spells carry at most 8 effects
// #359: the avatar receives the WHOLE effect of every add, so adds are budgeted by the
// magnitude they carry, per 10 s: a custom record's own magnitudeMax per effect index (the
// exploit vector -- m7 caps it at 100 now), a nominal 50 for a retail id the server cannot
// read. 800 is one maximal eight-effect custom spell; a potion binge is a few hundred.
// OT3-278 (false-positives F7): 800 per 10 s was ONE such spell, and the next add was dropped
// silently -- the player's own Fortify / Resist / Water Breathing never reached the body NPCs hit.
// Honest worst case at the m7 cap (100 per effect): a self-buff spellmaker spell of 8 effects
// (800) + four 4-effect brewed potions drunk back to back (1,600) + an enchanted ring cast (up
// to 800) = 3,200. The budget is 4,000, and over it an add is CLAMPED (its rolled magnitudes
// scaled into what is left) and the client is told (Refused), never dropped.
const ACTIVE_MAG_WINDOW_MS = 10_000;
const ACTIVE_MAG_BUDGET = 4_000;
const NOMINAL_EFFECT_MAG = 50;
// OT3-2158 (finding 1120): ...and a potion past 100 was judged when it was brewed (brewlimit.ts), so it
// is charged as the 100 this budget was sized for: two strong potions in ten seconds spent it, and the
// avatar (the body that fights) got the third one weakened.
const CHARGED_EFFECT_MAG = 100;
// Finding 1872: ...and a brewed potion is not charged at all: its strength was judged at the brewing, one is used up for each,
// and the count above bounds them. Forty of them passed the 4,000 and the last ones reached that body as nothing.
function effectMagnitudes(ctx: StateCtx, op: ActiveOp): number[] {
  const rec = ctx.recordOf?.(op.id);
  if (rec?.kind === 'potion') return (op.effects ?? []).map(() => 0);
  const data = rec?.data as { effects?: { magnitudeMax?: unknown }[] } | undefined;
  const fx = Array.isArray(data?.effects) ? data.effects : undefined;
  return (op.effects ?? []).map((i) => {
    const m = fx?.[i]?.magnitudeMax;
    return typeof m === 'number' && Number.isFinite(m) ? Math.min(CHARGED_EFFECT_MAG, Math.max(0, m)) : NOMINAL_EFFECT_MAG;
  });
}
function effectMagnitude(ctx: StateCtx, op: ActiveOp): number {
  return effectMagnitudes(ctx, op).reduce((a, b) => a + b, 0);
}
// once (finding 2041): over in the frame it lands. own (2040, on a remove): the owner's own instance, dispelled or cured.
type ActiveOp = { key: string; id: string; effects?: number[]; mags?: number[]; once?: true; own?: true };
// The sender's ROLLED magnitude per effect (identity.lua snapActive / global.lua
// avatarEffectsTick), parallel to `effects`, -1 = none: the other body applies exactly that
// instead of re-rolling a ranged effect into a different speed. Optional (older clients send
// none); a malformed list refuses the op like a bad index. Bounded for shape only -- the
// engine caps each one at its record's own max (magicbindings.cpp), so a claim can never
// exceed a legitimate roll, and the magnitude budget above already charges that max.
const MAX_ROLLED_MAG = 10_000;
function magsOf(e: LTable, n: number): number[] | undefined | null {
  const raw = e.get('mags');
  if (raw === undefined) return undefined;
  const t = tbl(raw);
  if (!t || t.size !== n) return null;
  const out: number[] = [];
  for (const [, mv] of t) {
    const m = finite(mv);
    if (m === undefined || m < -1 || m > MAX_ROLLED_MAG) return null;
    out.push(m);
  }
  return out;
}
// OT3-322: the [effect, attribute] pairs these active-spell adds apply: the record's effects at
// the indexes each add names. undefined when the table does not know one of the records.
function activeEffects(add: ActiveOp[]): Eff[] | undefined {
  if (!cureCheck.effectsOf) return undefined;
  const out: Eff[] = [];
  for (const op of add) {
    const fx = cureCheck.effectsOf(op.id);
    if (!fx) return undefined;
    for (const i of op.effects ?? []) { const e = fx[i]; if (e) out.push(e); }
  }
  return out;
}
// OT3-1063 (sp-with-friends 006): the magic effects (ESM index) that can only hurt the body they
// land on: the Harmful flag of components/esm3/loadmgef.cpp's hardcoded table, without Absorb
// (85-89: a transfer, caster and target are one avatar), Soultrap (58) and Turn Undead (101).
// Burden 7; Fire/Shock/Frost 14-16; Drain 17-21; Damage 22-26; Poison 27; Weakness 28-36;
// Disintegrate Weapon/Armor 37-38; Paralyze 45, Silence 46, Blind 47, Sound 48.
export const SELF_HARM_EFFECTS: ReadonlySet<number> = new Set([7, ...Array.from({ length: 32 }, (_, i) => 14 + i).filter((e) => e <= 38), 45, 46, 47, 48]);
/** True when every effect this add names is one that only hurts its own body (the record's
 *  effects at the op's indexes, from the content tables); false when any is unknown or helps. */
export function selfHarmOnly(op: { id: string; effects?: number[] }): boolean {
  const fx = cureCheck.effectsOf?.(op.id);
  if (!fx || fx.length === 0 || !op.effects || op.effects.length === 0) return false;
  return op.effects.every((i) => { const e = fx[i]; return e !== undefined && SELF_HARM_EFFECTS.has(e[0]); });
}
function handleActiveSpells(ctx: StateCtx, player: Player, body: LTable): boolean {
  const list = (v: LValue | undefined, withEffects: boolean): ActiveOp[] | undefined => {
    const t = tbl(v);
    if (!t) return [];
    if (t.size > MAX_LIVE_ACTIVES) return undefined;
    const out: ActiveOp[] = [];
    for (const [, ev] of t) {
      const e = tbl(ev);
      const kv = e?.get('key');
      const key = typeof kv === 'string' && kv.length > 0 && kv.length <= 32 ? kv : undefined;
      const id = e ? recordId(e.get('id')) : undefined;
      if (!e || !key || !id) return undefined;
      if (!withEffects) { out.push({ key, id }); continue; }
      const fx = tbl(e.get('effects'));
      if (!fx || fx.size === 0 || fx.size > MAX_EFFECT_INDEXES) return undefined;
      const effects: number[] = [];
      for (const [, iv] of fx) {
        const i = finite(iv);
        if (i === undefined || !Number.isInteger(i) || i < 0 || i >= MAX_EFFECT_INDEXES) return undefined;
        effects.push(i);
      }
      const mags = magsOf(e, effects.length);
      if (mags === null) return undefined;
      out.push(mags ? { key, id, effects, mags } : { key, id, effects });
    }
    return out;
  };
  const add = list(body.get('add'), true);
  const remove = list(body.get('remove'), false);
  if (!add || !remove) return false;
  // Finding 1860: `shown`: Invisibility ended (a door, a taken cup) while the spell's other effects run on.
  // What is left of each such instance; the peer and those in view take the Invisibility off.
  const shown: { key: string; effects: number[] }[] = [];
  const rawShown = tbl(body.get('shown'));
  if (rawShown && rawShown.size > MAX_ACTIVE_SPELL_OPS) return false;
  for (const [, ev] of rawShown ?? []) {
    const e = tbl(ev);
    const kv = e?.get('key');
    const key = typeof kv === 'string' && kv.length <= 32 ? kv : undefined;
    const fx = [...(tbl(e?.get('effects'))?.values() ?? [])].map((i) => finite(i));
    if (!key || fx.length === 0 || fx.length > MAX_EFFECT_INDEXES || !fx.every((i): i is number => i !== undefined && Number.isInteger(i) && i >= 0 && i < MAX_EFFECT_INDEXES)) return false;
    shown.push({ key, effects: fx });
  }
  // THE PEER PAYS FOR EVERY ADD. An honest client diffs ten times a second and a potion is one entry;
  // 60 messages a second of 32 adds each is a way to make the world's one simulator spend
  // its frame on activeSpells:add. Budgeted per player, and over budget is dropped and
  // counted -- the same "signal, never an action" shape as the movement envelope.
  const nowMs = Date.now();
  // integration (state F1 x false-positives F7): THE JOIN RESTORE IS NOT A BINGE. The effects the
  // record carried over (doc.actives, up to 64) are re-added by the client's restore and mirrored
  // here in one diff; they were budgeted when first applied. Each such effect is exempt from the
  // op and magnitude budgets ONCE per session (counted at the first diff after the join: 1872, two of a kind are two).
  if (!player.restoredActives) {
    player.restoredActives = new Map();
    for (const a of ctx.store.getCached(player.charId)?.actives ?? []) player.restoredActives.set(a.id, (player.restoredActives.get(a.id) ?? 0) + 1);
  }
  const restoredOps = new Set(add.filter((op) => {
    const left = player.restoredActives!.get(op.id) ?? 0;
    if (left > 0) player.restoredActives!.set(op.id, left - 1);
    return left > 0;
  }));
  const ops = add.length - restoredOps.size + remove.length + shown.length;
  if (!(player.activeOps ??= new TokenBucket(ACTIVE_OPS_PER_SEC, MAX_LIVE_ACTIVES)).take(ops)) {
    noteGain(ctx, player, 'active_spell_flood', { ops });
    return true; // consumed, not forwarded
  }
  if (add.length === 0 && remove.length === 0 && shown.length === 0) return true;
  // #359: EVERY ADD NEEDS A SOURCE THE PLAYER HAS -- a spell in their book or an item (a
  // potion, a scroll) in their inventory, the same test CombatSpellHit applies. A retail
  // NPC-only spell or a stranger's custom record applied to one's own avatar is refused.
  const doc = ctx.store.getCached(player.charId);
  // ...or an item the last inventory diff just took away: the last potion of a kind is drunk
  // before the 2 s inventory diff lands, and the 0.5 s active diff may lose that race.
  const known = (id: string) => doc?.spells?.includes(id) === true || doc?.inventory?.some((i) => i.id === id) === true
    || (player.recentlyUsed?.get(id) ?? 0) > nowMs - ACTIVE_MAG_WINDOW_MS
    // ...or one credited since the last snapshot: looted or bought and drunk inside one diff,
    // it was never in the doc at all.
    || (player.pendingAcquired?.get(id) ?? 0) > 0
    // ...or one the character record carried over from the last session (OT3-278 state F1: the
    // restore re-adds it on the client, and this diff mirrors it onto the new avatar).
    || doc?.actives?.some((a) => a.id === id) === true;
  // OT3-945: ...or a blessing the shrine (altar, standing stone) the player just activated casts at
  // them (blessings.ts: the content ref's own spells, one add per activation), or the same instance
  // this session already relayed (a resync after an avatar rebuild re-adds every running effect).
  const blessed = new Map<string, number>();
  const unknownOf = (op: ActiveOp): boolean => {
    if (known(op.id) || player.actives?.get(op.key)?.id === op.id) return false;
    // OT3-1063 (sp-with-friends 006): ...or an add that can only hurt its own body: a TRAP the
    // player sprang (468 trapped doors and chests cast trap_fire00, trap_poison00, five fingers of
    // pain... at whoever opens them), a harmful curse a script casts. No source the player holds
    // explains it, so it was refused and the avatar -- the body that fights -- never took it: the
    // damage landed on the client alone and the peer's next report erased it. Traps did nothing.
    if (selfHarmOnly(op)) return false;
    const lc = op.id.toLowerCase();
    const k = (blessed.get(lc) ?? 0) + 1;
    if (blessings.available(player, lc) < k) return true;
    blessed.set(lc, k);
    return false;
  };
  // OT3-1063 (006): ONE UNKNOWN ADD COSTS ONLY ITSELF. The whole diff used to be consumed: a potion
  // drunk in the same half second as a refused add never reached the avatar either.
  for (let k = 0; k < add.length; k++) {
    const op = add[k]!;
    if (!unknownOf(op)) continue;
    noteGain(ctx, player, 'active_spell_unknown', { id: op.id });
    add.splice(k--, 1);
  }
  if (add.length === 0 && remove.length === 0 && shown.length === 0) return true; // consumed, nothing to forward
  if (blessed.size > 0) {
    blessings.take(player, blessed);
    log('info', 'state.blessing', { from: player.name, spells: [...blessed.keys()].slice(0, 8) });
  }
  if (player.activeMagWindowAt === undefined || nowMs - player.activeMagWindowAt > ACTIVE_MAG_WINDOW_MS) {
    player.activeMagWindowAt = nowMs;
    player.activeMagInWindow = 0;
  }
  const mag = add.reduce((n, op) => n + (restoredOps.has(op) ? 0 : effectMagnitude(ctx, op)), 0);
  if ((player.activeMagInWindow ?? 0) + mag > ACTIVE_MAG_BUDGET) {
    // OT3-278 (F7): clamped, not dropped. Ops are charged in order; the first that does not fit
    // and every later one carry their magnitudes scaled into what is left (0 once it is spent).
    noteGain(ctx, player, 'active_spell_magnitude', { magnitude: mag, inWindow: player.activeMagInWindow ?? 0 });
    let left = Math.max(0, ACTIVE_MAG_BUDGET - (player.activeMagInWindow ?? 0));
    for (let k = 0; k < add.length; k++) {
      const op = add[k]!;
      if (restoredOps.has(op)) continue; // carried over by the record: not charged, not scaled
      const maxes = effectMagnitudes(ctx, op);
      const m = maxes.reduce((a, b) => a + b, 0);
      if (m <= left) { left -= m; continue; }
      const f = m > 0 ? left / m : 0;
      const rolled = op.mags ?? maxes;
      add[k] = { ...op, mags: rolled.map((r) => (r < 0 ? -1 : Math.floor(r * f))) };
      left = 0;
    }
    player.activeMagInWindow = ACTIVE_MAG_BUDGET;
    refusals.refuse(player, 'active_spell_magnitude', 'clamped', { detail: { magnitude: mag } });
  } else {
    player.activeMagInWindow = (player.activeMagInWindow ?? 0) + mag;
  }
  // OT3-322: relayed to the peer below; the cause carries the record's effects at the indexes.
  if (add.length > 0) cureCheck.noteCause(player, 'effect', activeEffects(add));
  player.actives ??= new Map();
  for (const op of remove) {
    if (!player.actives.delete(op.key)) dropWorldEffect(player, op.id); // the world's, over on the owner's body (865)
    cureCheck.dropActive(player, op.key);
  }
  // OT3-569: an add never removed stayed for the session, and every joiner got the whole map of
  // every player: invented keys grew it without bound. Past MAX_LIVE_ACTIVES a NEW key is dropped
  // (not relayed either); an honest character is under a few dozen effects.
  for (let k = 0; k < add.length; k++) {
    const op = add[k]!;
    if (!player.actives.has(op.key) && player.actives.size >= MAX_LIVE_ACTIVES) {
      refusals.refuse(player, 'active_spell_count', 'full', { detail: { live: player.actives.size } });
      add.splice(k--, 1);
      continue;
    }
    castAt.set(op, nowMs);
    player.actives.set(op.key, op);
    cureCheck.noteActive(player, op.key, activeEffects([op])); // OT3-328: a cause while it runs
  }
  for (const s of shown) { // in place: castAt knows the op by identity
    const op = player.actives.get(s.key) as ActiveOp | undefined;
    if (!op?.effects) continue;
    const keep = op.effects.map((i) => s.effects.includes(i));
    if (op.mags) op.mags = op.mags.filter((_, n) => keep[n]);
    op.effects = op.effects.filter((_, n) => keep[n]);
  }
  if (add.length === 0 && remove.length === 0 && shown.length === 0) return true;
  // The peer applies the whole effect to the avatar; every other client gets the same op and
  // keeps only what is VISIBLE on a puppet (invisibility, chameleon, light -- global.lua),
  // so a friend who drank an invisibility potion fades on your screen too.
  // OT3-509: ...every other client IN VIEW (MP_AvatarActiveSpells drops an op for a player it
  // has no puppet of), and the peer. It went to the whole world: a potion in Balmora was a
  // message to everyone in Vvardenfell, and a roster walk per diff.
  // OT3-452: one body, encoded once for every recipient.
  fanOut({ id: player.id, add, remove, ...(shown.length > 0 ? { shown } : {}) }, (op) => ctx.roster.viewersAndPeers(player.cellKey, (other) => {
    if (other.id !== player.id) other.peer.sendEvent('AvatarActiveSpells', op);
  }));
  return true;
}

// OT3-1063 (finding 264): an AvatarEffectsBatch entry's `absorb` (combat.lua absorbReport), or
// undefined when it is absent or malformed. `levels` (with lv) replaces the owner's set of Absorb
// Attribute/Skill gains; `dyn` adds Absorb Health/Magicka/Fatigue transferred since the last one.
const ABSORB_STAT = /^(attr|skill):[a-z]{2,24}$/;
const ABSORB_DYN = new Set(['health', 'magicka', 'fatigue']);
const MAX_ABSORB_LEVELS = 32;
const MAX_ABSORB_MAG = 1000;
export function absorbReportOf(v: LValue | undefined): { lv?: true; levels?: { stat: string; mag: number }[]; dyn?: { stat: string; amt: number }[] } | undefined {
  const t = tbl(v);
  if (!t) return undefined;
  const out: { lv?: true; levels?: { stat: string; mag: number }[]; dyn?: { stat: string; amt: number }[] } = {};
  if (t.get('lv') === true) {
    const levels: { stat: string; mag: number }[] = [];
    const raw = tbl(t.get('levels'));
    if (raw) {
      if (raw.size > MAX_ABSORB_LEVELS) return undefined;
      for (const [, lv] of raw) {
        const l = tbl(lv); const stat = l?.get('stat'); const mag = l ? finite(l.get('mag')) : undefined;
        if (typeof stat !== 'string' || !ABSORB_STAT.test(stat) || mag === undefined || mag < 0 || mag > MAX_ABSORB_MAG) return undefined;
        levels.push({ stat, mag: Math.round(mag) });
      }
    }
    out.lv = true; out.levels = levels;
  }
  const rawDyn = tbl(t.get('dyn'));
  if (rawDyn) {
    if (rawDyn.size > 3) return undefined;
    const dyn: { stat: string; amt: number }[] = [];
    for (const [, dv] of rawDyn) {
      const d = tbl(dv); const stat = d?.get('stat'); const amt = d ? finite(d.get('amt')) : undefined;
      if (typeof stat !== 'string' || !ABSORB_DYN.has(stat) || amt === undefined || amt <= 0 || amt > MAX_ABSORB_MAG) return undefined;
      dyn.push({ stat, amt: Math.round(amt) });
    }
    if (dyn.length > 0) out.dyn = dyn;
  }
  return out.lv || out.dyn ? out : undefined;
}

// Finding 865: WHAT RUNS ON A PLAYER IS KNOWN HERE, NOT ONLY ON ONE PEER'S BODY OF THEM. The world's effects were
// told to the owner's screen and to nobody else: after a restart of the peer, or on the next peer's ground, the
// player saw a friend's Shield or an enemy's Paralyze running that the body in the fight did not have.
const castAt = new WeakMap<ActiveOp, number>(); // the owner's own (player.actives), for a peer that joins later
const agedOp = (op: ActiveOp, at: number, now: number) => ({ ...op, elapsed: Math.max(0, Math.round((now - at) / 100) / 10) });
/** What `p` is under that `peer`'s body of them lacks. `own`: the player's own effects too (a peer that just joined;
 *  every other one heard them as they began). */
export function sendEffectsToPeer(p: Player, peer: Player, own = false): void {
  const now = Date.now();
  const add = own ? [...(p.actives?.values() ?? [])].map((op) => agedOp(op, castAt.get(op) ?? now, now)) : [];
  for (const w of p.worldEffects ?? []) {
    if (w.on.has(peer.id)) continue;
    w.on.add(peer.id);
    add.push(agedOp(w.op, w.at, now));
  }
  if (add.length > 0) peer.peer.sendEvent('AvatarActiveSpells', { id: p.id, add, remove: [] });
}
function noteWorldEffects(ctx: StateCtx, p: Player, from: Player, add: readonly ActiveOp[], remove: readonly ActiveOp[]): void {
  const list = (p.worldEffects ??= []);
  for (const op of remove) {
    const w = dropWorldEffect(p, op.id);
    for (const id of w?.on ?? []) {
      const peer = id === from.id ? undefined : ctx.roster.get(id);
      if (peer?.system === true) peer.peer.sendEvent('AvatarActiveSpells', { id: p.id, add: [], remove: [{ key: w!.op.key, id: op.id }] });
    }
  }
  for (const op of add) {
    if (list.length >= MAX_LIVE_ACTIVES) list.shift();
    p.worldEffectNo = (p.worldEffectNo ?? 0) + 1;
    list.push({ op: { ...op, key: `w:${p.worldEffectNo}` }, at: Date.now(), on: new Set([from.id]) });
  }
  if (add.length > 0) for (const peer of ctx.peersNear?.(p.cellKey) ?? []) sendEffectsToPeer(p, peer);
}
/** One instance of `id` that the world put on `p` is over; the oldest, as the bodies drop them. */
function dropWorldEffect(p: Player, id: string): NonNullable<Player['worldEffects']>[number] | undefined {
  const i = p.worldEffects?.findIndex((w) => w.op.id === id) ?? -1;
  return i < 0 ? undefined : p.worldEffects!.splice(i, 1)[0];
}

// WHAT THE WORLD DID TO THE AVATAR, from the peer (global.lua avatarEffectsTick): spells the
// avatar acquired (a disease from a bite) and temporary effects landed on it (Paralyze, Burden,
// Silence from a hostile caster). Spells are persisted -- a disease is a fact about the
// character -- and both halves go to the owner's client, which applies them to the body the
// player is actually looking at. World peer only: a client saying this would be cursing others.
// Finding 1873: an entry a player with news. The simulator says a thing once, so a report cut off is news lost: 32 was from
// before a world held hundreds. A bound on a message, not a rule.
const MAX_BATCH_PLAYERS = 1024;
export function handleAvatarEffectsBatch(ctx: StateCtx, sender: Player, value: LValue | undefined): void {
  if (sender.system !== true || !ctx.isPeer(sender)) return;
  const body = tbl(value);
  const entries = body ? tbl(body.get('entries')) : undefined;
  if (!entries || entries.size > MAX_BATCH_PLAYERS) return;
  for (const [, ev] of entries) {
    const e = tbl(ev);
    if (!e) continue;
    const id = finite(e.get('id'));
    const p = id !== undefined ? ctx.roster.get(id) : undefined;
    if (!p || p.system === true || !p.inWorld || !avatarOwner(ctx, sender, p)) continue;
    const spellsAdd: string[] = [];
    const rawSpells = tbl(e.get('spellsAdd'));
    if (rawSpells) {
      if (rawSpells.size > MAX_ACTIVE_SPELL_OPS) continue;
      for (const [, sv] of rawSpells) { const sid = recordId(sv); if (!sid) { spellsAdd.length = 0; break; } spellsAdd.push(sid); }
    }
    const ops = (v: LValue | undefined, withEffects: boolean): ActiveOp[] => {
      const t = tbl(v); const out: ActiveOp[] = [];
      if (!t || t.size > MAX_ACTIVE_SPELL_OPS) return out;
      for (const [, ov] of t) {
        const o = tbl(ov); const rid = o ? recordId(o.get('id')) : undefined;
        if (!o || !rid) return [];
        if (!withEffects) { out.push({ key: rid, id: rid, ...(o.get('own') === true ? { own: true as const } : {}) }); continue; }
        const fx = tbl(o.get('effects')); const effects: number[] = [];
        if (!fx || fx.size === 0 || fx.size > MAX_EFFECT_INDEXES) return [];
        for (const [, iv] of fx) { const i = finite(iv); if (i === undefined || !Number.isInteger(i) || i < 0 || i >= MAX_EFFECT_INDEXES) return []; effects.push(i); }
        const mags = magsOf(o, effects.length);
        if (mags === null) return [];
        out.push({ key: rid, id: rid, effects, ...(mags ? { mags } : {}), ...(o.get('once') === true ? { once: true as const } : {}) });
      }
      return out;
    };
    // OT3-1063 (finding 260): a disease or blight the WORLD cured on the avatar -- a friend's Cure
    // Common Disease Other (touch) lands on the driving player's avatar, not their own body, and
    // the cure is instant, so no effect is ever relayed. Out of the record and off the owner's book.
    const spellsRemove: string[] = [];
    const rawCured = tbl(e.get('spellsRemove'));
    if (rawCured && rawCured.size <= MAX_ACTIVE_SPELL_OPS) {
      for (const [, sv] of rawCured) { const sid = recordId(sv); if (!sid) { spellsRemove.length = 0; break; } spellsRemove.push(sid); }
    }
    const add = ops(e.get('effectsAdd'), true);
    const remove = ops(e.get('effectsRemove'), false);
    // What stands on the body until it is told gone: not what was over at once, and the owner's own ends are the owner's.
    const lasting = add.filter((o) => !o.once), ended = remove.filter((o) => !o.own);
    if (add.length > 0 || spellsAdd.length > 0) cureCheck.noteHit(p); // OT3-322: the world did something to the avatar
    // OT3-328: ...and what it landed is a cause, like the owner's own relayed add: a companion's,
    // a healer's or another player's Restore / Cure on the avatar reaches the owner's body, whose
    // damage then falls. Seen by the peer, so it stands until the peer reports it gone.
    if (add.length > 0) {
      cureCheck.noteCause(p, 'effect', activeEffects(add));
      for (const op of lasting) cureCheck.noteActive(p, `w:${op.id}`, activeEffects([op]));
    }
    for (const op of ended) cureCheck.dropActive(p, `w:${op.id}`);
    // OT3-825: what the world put on whom, by name. An area blast from another phase's caster (s718:
    // Almalexia's Wrath on B) left no line in the log, so the cause could only be inferred.
    if (add.length > 0 || spellsAdd.length > 0) log('info', 'state.peer_effects', { player: p.name, add: add.map((o) => o.id).slice(0, 8), spells: spellsAdd.slice(0, 8), remove: remove.length });
    // OT3-300: a report taken before the owner's cure reached the body (spellCuredAt) is stale.
    // Finding 988: ...or a new catch (cured in the middle of the fight, bitten again). The peer says a spell once, so
    // a dropped report left the disease on the body that fights, under a healthy sheet. The body goes with the sheet;
    // for a stale report the cure is already on its way and a second one changes nothing.
    const nowMs = Date.now();
    const stale: string[] = [];
    for (let i = spellsAdd.length - 1; i >= 0; i--) {
      const t = p.spellCuredAt?.get(spellsAdd[i]!);
      if (t !== undefined && nowMs - t <= CURE_RACE_MS) {
        log('info', 'state.peer_spell_after_cure', { player: p.name, spell: spellsAdd[i], msAgo: nowMs - t });
        stale.push(...spellsAdd.splice(i, 1));
      }
    }
    if (stale.length > 0) sender.peer.sendEvent('AvatarRestore', { id: p.id, cure: stale });
    if (spellsAdd.length > 0) {
      ctx.store.update(p.charId, (doc) => {
        const have = new Set(doc.spells ?? []);
        const src: Record<string, 'c' | 'p'> = Object.assign(Object.create(null), doc.spellSrc ?? {});
        for (const sid of spellsAdd) { have.add(sid); src[sid] = 'p'; } // OT3-322: the world gave it
        doc.spells = [...have].slice(0, MAX_SPELLS);
        doc.spellSrc = src;
        bookSettled(doc, spellsAdd);
      }, 'now');
      p.peer.sendEvent('SelfSpells', { add: spellsAdd });
    }
    const held = new Set(ctx.store.getCached(p.charId)?.spells ?? []);
    const cured = spellsRemove.filter((sid) => held.has(sid) && !spellsAdd.includes(sid));
    if (cured.length > 0) {
      ctx.store.update(p.charId, (doc) => {
        doc.spells = (doc.spells ?? []).filter((s) => !cured.includes(s));
        if (doc.spellSrc) { const src = { ...doc.spellSrc }; for (const sid of cured) delete src[sid]; doc.spellSrc = src; }
        bookTaken(doc, cured);
      }, 'now');
      const at = (p.spellCuredAt ??= new Map());
      for (const sid of cured) at.set(sid, nowMs);
      log('info', 'state.peer_spell_cured', { player: p.name, spells: cured.slice(0, 8) });
      p.peer.sendEvent('SelfSpells', { remove: cured, cured: true });
    }
    // OT3-1063 (finding 264): the caster's half of this player's Absorb hits, as the peer's
    // instances hold it. The peer applies a forwarded Absorb with the AVATAR as caster, so the gain
    // sat on the avatar; the owner's body is the one the player plays. Shape-checked and bounded,
    // never stored (a stat modifier is not saved; a relog starts at zero and the peer reports again).
    const absorb = absorbReportOf(e.get('absorb'));
    if (absorb) p.peer.sendEvent('SelfAbsorb', absorb);
    noteWorldEffects(ctx, p, sender, lasting, ended);
    if (add.length > 0) { p.peerActiveIds ??= new Set(); for (const op of add) if (p.peerActiveIds.size < 256) p.peerActiveIds.add(op.id); }
    if (add.length > 0 || remove.length > 0) p.peer.sendEvent('SelfActiveSpells', { add, remove });
  }
}

// OT3-278 (state F1): THE TIMED EFFECTS RUNNING ON THE OWNER, for the next login. Before this the
// only copy was the session map above, so a tab reload cured a Drain, a Paralysis or a curse and
// lost a paid Fortify. The client sends its whole list every 10 s (identity.lua
// snapActivesForSave); it REPLACES the stored one. An entry must name a source the server has
// seen this character hold: a spell or item it knows (the PlayerActiveSpells test), one the
// active diff already accepted this session, one the peer put on the avatar, or one the record
// already carried. Anything else is dropped and counted, so a modified client cannot save itself
// a buff it never had. The restore can only shorten an effect (magicbindings.cpp `elapsed`).
// OT3-278 (state F6): the selected spell / enchanted item and the stance. UI state, no authority:
// shape-checked and stored, never relayed; restored through the client's own setters, which
// refuse a spell it does not know or an item it does not carry.
function handleSelection(ctx: StateCtx, player: Player, body: LTable): boolean {
  const spellRaw = body.get('spell'), itemRaw = body.get('item'), stanceRaw = body.get('stance');
  const spell = spellRaw === undefined ? undefined : recordId(spellRaw);
  const item = itemRaw === undefined ? undefined : recordId(itemRaw);
  const stance = stanceRaw === undefined ? undefined : finite(stanceRaw);
  if ((spellRaw !== undefined && !spell) || (itemRaw !== undefined && !item)
    || (stance !== undefined && !(stance === 0 || stance === 1 || stance === 2))) return false;
  ctx.store.update(player.charId, (d) => {
    d.selection = { ...(spell ? { spell } : {}), ...(item ? { item } : {}), ...(stance !== undefined ? { stance } : {}) };
  }, 'sweep');
  return true;
}

export const MAX_SAVED_ACTIVES = 64;
/** OT3-569: live active-spell instances kept (and sent to joiners) per player. */
export const MAX_LIVE_ACTIVES = 128;
const MAX_ACTIVE_ELAPSED_S = 1_000_000;
function handleActivesSave(ctx: StateCtx, player: Player, body: LTable): boolean {
  const t = tbl(body.get('list'));
  if (!t) return false;
  const doc = ctx.store.getCached(player.charId);
  const sessionIds = new Set([...(player.actives?.values() ?? [])].map((a) => a.id));
  const nowMs = Date.now();
  const known = (id: string) => doc?.spells?.includes(id) === true || doc?.inventory?.some((i) => i.id === id) === true
    || sessionIds.has(id) || player.peerActiveIds?.has(id) === true || doc?.actives?.some((a) => a.id === id) === true
    || (player.recentlyUsed?.get(id) ?? 0) > nowMs - ACTIVE_MAG_WINDOW_MS || (player.pendingAcquired?.get(id) ?? 0) > 0;
  const out: NonNullable<PlayerDoc['actives']> = [];
  let dropped = 0;
  for (const [, ev] of t) {
    if (out.length >= MAX_SAVED_ACTIVES) { dropped++; continue; }
    const e = tbl(ev);
    const id = e ? recordId(e.get('id')) : undefined;
    const fx = e ? tbl(e.get('effects')) : undefined;
    const elapsed = e ? finite(e.get('elapsed')) : undefined;
    if (!e || !id || !fx || fx.size === 0 || fx.size > MAX_EFFECT_INDEXES
      || elapsed === undefined || elapsed < 0 || elapsed > MAX_ACTIVE_ELAPSED_S) { dropped++; continue; }
    const effects: number[] = [];
    for (const [, iv] of fx) {
      const i = finite(iv);
      if (i === undefined || !Number.isInteger(i) || i < 0 || i >= MAX_EFFECT_INDEXES) { effects.length = 0; break; }
      effects.push(i);
    }
    const mags = magsOf(e, effects.length);
    if (effects.length === 0 || mags === null || !known(id)) { dropped++; continue; }
    out.push(mags ? { id, effects, mags, elapsed } : { id, effects, elapsed });
  }
  if (dropped > 0) noteGain(ctx, player, 'active_save_dropped', { dropped });
  ctx.store.update(player.charId, (d) => {
    if (out.length > 0) d.actives = out; else delete d.actives;
  }, 'sweep');
  return true;
}

// OT3-314: WHAT THE CLIENT'S OWN ENGINE PUT INTO ITS PACK that no server-seen event explains:
// a script's AddItem on the player (a dialogue result, a quest script; why="script"), and from
// later clients a harvest or a brew. Item-source attribution ONLY (core/itemsource.ts THE
// INVARIANT): credits are budgeted per character, an entry naming a record the content does not
// define is dropped, and nothing is granted. Always answered true: a bad entry costs the
// client its credit, never a StateRefused resend loop.
const ITEM_GAIN_MAX = 16;
const ITEM_GAIN_KIND: Record<string, import('./itemsource').CreditKind> = { script: 'grant', harvest: 'harvest', alchemy: 'alchemy' };
function handleItemGain(ctx: StateCtx, player: Player, body: LTable): boolean {
  const items = tbl(body.get('items'));
  if (!items || items.size > ITEM_GAIN_MAX) {
    metrics.itemCreditReports.inc({ kind: 'grant', result: 'invalid' });
    return true;
  }
  const byKind = new Map<import('./itemsource').CreditKind, { id: string; n: number }[]>();
  for (const [, v] of items) {
    const e = tbl(v);
    const why = e?.get('why');
    const kind = typeof why === 'string' ? ITEM_GAIN_KIND[why] : undefined;
    const id = e ? recordId(e.get('id'))?.toLowerCase() : undefined;
    const n = e ? finite(e.get('n')) : undefined;
    if (!kind || !id || n === undefined || !Number.isInteger(n) || n < 1 || n > (id === GOLD ? MAX_GOLD : MAX_COUNT)) {
      metrics.itemCreditReports.inc({ kind: kind ?? 'grant', result: 'invalid' });
      continue;
    }
    if (ctx.isKnownItem && !ctx.isKnownItem(id)) {
      metrics.itemCreditReports.inc({ kind, result: 'implausible' });
      continue;
    }
    let list = byKind.get(kind);
    if (!list) byKind.set(kind, (list = []));
    list.push({ id, n });
  }
  // OT3-319: a bystander's engine ran a dead NPC's OnDeath AddItem too. Counted and logged
  // (quest.kill_effect_bystander kind=item) in observe and enforce alike: the item is already
  // in their pack and nothing server-side can take it back, so the credit stands.
  const grants = byKind.get('grant');
  if (grants && ctx.killEffects) for (const g of grants) ctx.killEffects.allowEffect(player, 'item', g.id);
  for (const [kind, list] of byKind) itemSources.reportCredits(player, kind, list, player.cellKey);
  return true;
}

// OT3-497: WHY a declaration was refused, for StateRefused {kind, why}. A handler that refuses
// for a reason the player can act on (or should be told about) returns no('<code>'); every other
// `return false` is a malformed body and reads as 'shape'. Set and read synchronously within one
// handleStateEvent call, so there is no interleaving to guard.
let refusedWhy: string | undefined;
function no(why: string): false { refusedWhy = why; return false; }
// The player-facing sentence for a refusal code (told once per session per kind; refusals.ts).
// 'shape' is a client bug, not something the player did: logged and counted, never told.
// OT3-721: message codes; the English sentences are in src/l10n/en.json.
const STATE_KIND_WORDS: Record<string, MsgCode> = {
  PlayerAttributes: 'srv.state.kind.attributes', PlayerSkills: 'srv.state.kind.skills', PlayerLevel: 'srv.state.kind.level',
  PlayerSpellbook: 'srv.state.kind.spellbook', PlayerInventory: 'srv.state.kind.inventory',
  PlayerItemAcquired: 'srv.state.kind.inventory', PlayerAppearance: 'srv.state.kind.appearance',
};
const STATE_WHY_WORDS: Record<string, MsgCode> = {
  raise_rate: 'srv.state.why.raise_rate',
  level_rate: 'srv.state.why.level_rate',
  level_jump: 'srv.state.why.level_jump',
  foreign_record: 'srv.state.why.foreign_record',
  unknown_record: 'srv.state.why.unknown_record',
  too_many_items: 'srv.state.why.too_many_items',
  incomplete: 'srv.state.why.incomplete',
  unknown_content: 'srv.state.why.unknown_content',
};
export function stateRefusalTell(kind: string, why: string): Msg | undefined {
  const words = Object.prototype.hasOwnProperty.call(STATE_WHY_WORDS, why) ? STATE_WHY_WORDS[why] : undefined;
  if (!words) return undefined;
  const what = Object.prototype.hasOwnProperty.call(STATE_KIND_WORDS, kind) ? STATE_KIND_WORDS[kind]! : 'srv.state.kind.character';
  return msg('srv.state.not_saved', { what: msg(what), why: msg(words) });
}

const HANDLERS: Record<string, (ctx: StateCtx, player: Player, body: LTable) => boolean> = {
  PlayerActiveSpells: handleActiveSpells,
  PlayerActivesSave: handleActivesSave, // OT3-278 (state F1)
  PlayerSelection: handleSelection, // OT3-278 (state F6)
  PlayerAppearance: handleAppearance,
  PlayerEquipment: handleEquipment,
  PlayerStatsDynamic: handleBarClaim,
  PlayerBarsOwed: handleBarsOwed, // finding 2601
  PlayerAttributes: (c, p, b) => handleNumberMap(c, p, b, 'attributes'),
  PlayerSkills: (c, p, b) => handleNumberMap(c, p, b, 'skills'),
  PlayerLevel: handleLevel,
  PlayerMark: handleMark,
  PlayerTalkedTo: handleTalkedTo,
  PlayerBooksRead: handleBooksRead,
  PlayerStolen: handleStolen, // OT3-505
  PlayerPowers: handlePowers, // OT3-1596 (finding 132)
  PlayerCorprus: handleCorprus, // OT3-1598 (finding 134)
  PlayerQuickKeys: handleQuickKeys, // OT3-469
  PlayerMapNotes: handleMapNotes, // OT3-469
  PlayerSpellbook: handleSpellbook,
  PlayerInventory: handleInventory,
  PlayerItemAcquired: handleItemAcquired,
  ItemGain: handleItemGain, // OT3-314
  ServiceOpen: handleServiceOpen, // OT3-322 (M1)
};

export function handleStateEvent(ctx: StateCtx, player: Player, name: string, value: LValue | undefined): boolean {
  // OT3-278: what the raise bucket (progression) and the inventory budget (false-positives F3)
  // held back is paid out as each refills; one AvatarState covers both.
  if (player.statRaiseHeld) judgeHeldStatRaises(ctx, player); // finding 191
  const statsSettled = !!player.statPending && settlePendingStats(ctx, player);
  const invSettled = !!player.invHeld && name !== 'PlayerInventory' && settleHeldInventory(ctx, player);
  if (player.repHeld !== undefined && name !== 'PlayerLevel') settleHeldReputation(ctx, player); // OT3-1063 (finding 043)
  if (statsSettled || invSettled) sendAvatarRefresh(ctx, player);
  if (name === 'PlayerDeath') {
    { // OT3-707: the death's number (a resend repeats it); core/downed.ts tells a new death by it.
      const n = tbl(value)?.get('n');
      player.deathSeq = typeof n === 'number' && Number.isInteger(n) ? n : undefined;
    }
    // Finding 722: the body a relog laid down, reported after its respawn: the death already waited out.
    if (ctx.adoptResumedDeath?.(player) === true) player.deathTakenSeq = player.deathSeq;
    // A death the peer does not confirm is not a death. The peer rules this player's bars,
    // and the raise-only path already refuses a client's hp claim -- but the death EVENT
    // used to be taken on faith, and a respawn is a free full heal and a teleport.
    // OT3-122: STALE OR MISSING PEER STATS TOO. The doc's hp is then the client's own last
    // declaration, still the server's record: a death it does not agree with waits for the
    // hp 0 report (the 5 s resend), and is never accepted on faith.
    {
      const hp = ctx.store.getCached(player.charId)?.stats?.dynamic?.hp?.c;
      if (hp !== undefined && hp > 0 && player.deathSeq !== undefined && player.deathSeq === player.deathTakenSeq) {
        // OT3-1512 (finding 077): the resend of a death already taken, landing after the respawn
        // refilled the body (live: hp 55 one second after respawn.sent). Nothing to confirm, refuse
        // or stand up: dropped quietly, never counted against the player.
        log('debug', 'state.death_resend_after_respawn', { from: player.name, n: player.deathSeq, hp });
        // Finding 722: the client repeats it every 5 s only while its body lies there, so the next one
        // means the respawn did not stand it up: up where it lies, as a refused death below.
        const since = player.deathResentAt === undefined ? Infinity : Date.now() - player.deathResentAt;
        if (since > 15000) player.deathResentAt = Date.now();
        else if (since >= 4000) {
          player.peer.sendEvent('PlayerResurrect', { restoreHp: false, standUp: true, hp });
          player.deathResentAt = undefined;
        }
        return true;
      }
      if (hp !== undefined && hp > 0) {
        log('warn', 'state.death_unconfirmed', { from: player.name, hp });
        ctx.noteAnomaly?.(player.accountKey, 'death_unconfirmed');
        // STILL ALIVE BY THE PEER'S WORD, AGAIN: the client died of something the peer never
        // simulated, and its 5 s resend was refused forever -- a corpse with healthy bars. The
        // first refusal waits (the peer's own 0 may simply be late); the next stands it back up
        // where it lies, at the peer's health (no teleport, no refill).
        const now = Date.now();
        if (player.deathRefusedAt !== undefined && now - player.deathRefusedAt <= 15000) {
          player.peer.sendEvent('PlayerResurrect', { restoreHp: false, standUp: true, hp });
          player.deathRefusedAt = undefined;
        } else {
          player.deathRefusedAt = now;
        }
        return true;
      }
    }
    player.deathTakenSeq = player.deathSeq; // OT3-1512
    ctx.onPlayerDeath(player); // the body carries only the death's number (deathSeq above)
    return true;
  }
  const handler = HANDLERS[name];
  if (!handler) return false;
  const body = tbl(value);
  refusedWhy = undefined;
  const before = name === 'PlayerLevel' ? ctx.store.getCached(player.charId)?.stats : undefined;
  const levelWas = before?.level, repWas = before?.reputation;
  const ok = body ? handler(ctx, player, body) : false;
  if (!ok) {
    const why = refusedWhy ?? 'shape';
    refusedWhy = undefined;
    log('warn', 'state.invalid_body', { from: player.name, name, why });
    // TELL THE CLIENT. Its diff cache marks a snapshot as sent BEFORE the answer, so a refused
    // one was never re-sent until the fingerprint happened to change again -- and for the
    // inventory the next one was judged against the same stale doc. The client forgets the
    // kind and says it again on its next tick.
    // OT3-497: with the reason, and the player told once per session per kind in plain words.
    player.peer.sendEvent('StateRefused', { kind: name, why });
    const tell = stateRefusalTell(name, why);
    refusals.refuse(player, `state_${name}`, why, { client: false, ...(tell ? { tell } : {}) }); // OT3-278: counted + listed
  }
  // PROGRESSION HAS TO REACH THE PEER, or the peer fights with a character who never improved.
  //
  // These three handlers wrote the doc and stopped there. The peer holds its own copy of each
  // character (AvatarState) and computes combat from it, and in Morrowind weapon damage depends
  // directly on the relevant SKILL and on Strength -- so a player who trained, or levelled, kept
  // hitting with their old numbers on the peer for the rest of the session. It self-corrected
  // only if some unrelated inventory change happened to re-push the doc (the 4D sync below).
  //
  // The client sends these on a DIFF, so this is bounded by how often a character actually
  // changes, not by tick rate.
  //
  // The SPELLBOOK too: a disease cured at a shrine (no bottle, so no inventory diff), a
  // vampire's new abilities, a curse lifted -- the avatar kept the old spell list until some
  // unrelated inventory change pushed the doc.
  if (ok && (name === 'PlayerAttributes' || name === 'PlayerSkills' || name === 'PlayerLevel' || name === 'PlayerSpellbook')) {
    const worldPeer = ctx.peerFor(player.cellKey);
    const doc = ctx.store.getCached(player.charId);
    // Finding 1879: how far a skill is on its way to the next point moves every second of a run or a fight, and no body fights
    // with it: the whole sheet, pack and spells went to the simulator for it, which went through all of it again.
    // Once a minute all the same: a sheet the simulator gave up on (its third error in a row) has no other second try.
    if (name === 'PlayerLevel' && doc?.stats?.level === levelWas && doc?.stats?.reputation === repWas
      && Date.now() - (player.sheetSentAt ?? player.joinedWorldAt ?? 0) < SHEET_AGAIN_MS) return true;
    sendAvatarRefresh(ctx, player);
    // OT3-278 (s118/s128): the peer rolled hits at Long Blade 5 after a setskill:longblade:100.
    // Diff-bounded (a skill map changes rarely), so one line per change.
    if (name === 'PlayerSkills') {
      log(triageLevel(), 'state.avatar_skills', { from: player.name, cell: player.cellKey, peer: worldPeer?.name ?? null,
        doc: !!doc, longblade: doc?.stats?.skills?.longblade ?? null });
    }
  }
  return true;
}

// Late-joiner state sync (M2 design, documented in README/report):
// on world join the server (1) sends the JOINER the cached appearance+equipment of every
// other in-world player, and (2) broadcasts the joiner's STORED appearance+equipment to
// the OTHERS (the joiner already has its own via SessionWelcome.playerRecord). Fresh
// players have no doc; their state reaches everyone via their own post-chargen
// PlayerAppearance/PlayerEquipment broadcasts.
export function syncStateOnJoin(ctx: StateCtx, joiner: Player): void {
  for (const other of ctx.roster.inWorld()) {
    if (other.id === joiner.id) continue;
    const doc = ctx.store.getCached(other.charId);
    // OT3-59: looks only for those in view (the rest arrive with the cell change, sendLooks).
    if (joiner.system === true || other.system === true || cellsVisible(other.cellKey, joiner.cellKey)) sendLooks(ctx.store, joiner, other);
    // What the others in view are under right now rides sendLooks above (OT3-1063 finding 013:
    // a resync, sent again whenever one comes into view; a joining PEER gets these from each
    // owner's resyncActive on SimReady instead, with their real instance keys).
    // Phase 2b: a JOINING PEER gets the whole character of everyone already here.
    if (joiner.system === true && !other.system && doc) {
      joiner.peer.sendEvent('AvatarState', avatarStateBody(other.id, doc, other.bounty, JOIN_SEED, other));
    }
  }
  const own = ctx.store.getCached(joiner.charId);
  if (!own) return;
  for (const other of ctx.roster.inWorld()) {
    if (other.id === joiner.id) continue;
    if (other.system === true || joiner.system === true || cellsVisible(other.cellKey, joiner.cellKey)) sendLooks(ctx.store, other, joiner);
    // Phase 2b: every PEER gets the whole character of a joining player.
    if (other.system === true && joiner.system !== true) {
      other.peer.sendEvent('AvatarState', avatarStateBody(joiner.id, own, joiner.bounty, JOIN_SEED, joiner));
    }
  }
}

// A PEER THAT REPLACES A DEAD ONE HAS TO BE HANDED THE CHARACTERS AGAIN.
//
// syncStateOnJoin pushes AvatarState to a peer when that PEER JOINS -- which is strictly
// before it holds any cell, so it files the docs and spawns nothing. That is correct for the
// ordinary case (players arrive after the peer and are pushed individually as they join), and
// silently wrong for a RESTART: the replacement peer joins into a world that is already full
// of players, becomes the world peer, takes the cells -- and has an avatar for nobody.
//
// Everyone it is now responsible for is then FROZEN, because the two halves disagree in the
// worst possible way: the client's own 0x0100 path re-gates the instant the peer's poses look
// fresh again, while the peer is not simulating them at all. s69 step 4 caught it -- degraded
// mode kept everyone moving with NO peer, and the walker could not move once a peer came back.
export function pushAvatarsToPeer(ctx: StateCtx, peer: Player): void {
  if (peer.system !== true) return;
  for (const other of ctx.roster.inWorld()) {
    if (other.system === true) continue;
    const doc = ctx.store.getCached(other.charId);
    // Finding 1878: one that took over as it logged in gets them with the login, not twice over.
    if (doc && peer.sheetsWithLogin !== true) peer.peer.sendEvent('AvatarState', avatarStateBody(other.id, doc, other.bounty, JOIN_SEED, other));
    // The first pose the NEW peer streams for each player goes on record too (s69 #132: a
    // watcher ended up at the world origin after a restart, and the log had no first pose).
    other.avatarPoseLogged = false;
  }
}

// Phase 2b: the peer's copy of a character. A cosmetic puppet needs appearance and
// equipment; an AUTHORITATIVE avatar needs the whole PlayerDoc — attributes, skills,
// level, spells, inventory WITH per-item state (condition/charge/soul), factions, bounty —
// or the peer computes fights and trades against a default-statted mannequin. The doc
// shape (persist/playerstore.ts) is already exactly the right payload; this only sends it.
// Incremental freshness rides the existing Player* identity relays, which peers receive
// like any client; this is the join-time snapshot that must precede the avatar acting.
//
// BARS ONLY WHERE THE PEER HAS NO BODY YET (OT3-278). The peer owns an avatar's current
// health/magicka/fatigue; the doc's `c` is only its last ~1 Hz report, older than any damage
// or spend since. The three join/handover sends below (a joining peer, a joining player, a
// replacement peer) seed a body that does not exist yet, so they carry `c`. Every mid-session
// refresh (inventory diff, attributes/skills/level/spellbook) is MID_SESSION: base values only
// -- a level-up or fortify still moves the max -- because an absolute `c` there set the bar
// back to the stale report (an arrow fired undid the last hit; a potion counted twice with the
// AvatarRestore `g`). Respawn/revive bars travel on AvatarResurrect, never on AvatarState.
const MID_SESSION = { bars: false } as const;
const JOIN_SEED = { bars: true } as const;
/** A character global by name, any case (doc.globals keeps the script's spelling). */
export function charGlobal(doc: PlayerDoc | undefined, name: string): number | undefined {
  for (const [k, v] of Object.entries(doc?.globals ?? {})) if (k.toLowerCase() === name) return typeof v === 'number' ? v : undefined;
  return undefined;
}
/** A character's stage of a quest, any case; -1 for none. */
export function charStage(doc: PlayerDoc | undefined, quest: string): number {
  let at = -1;
  for (const [k, v] of Object.entries(doc?.journal ?? {})) if (typeof v === 'number' && k.toLowerCase() === quest) at = Math.max(at, v);
  return at;
}
/** OT3-328: the game made this character a lycanthrope: the disease, or PCWerewolf 1 (-2: Hircine's Ring). */
export function isLycanthrope(doc: PlayerDoc | undefined): boolean {
  const g = charGlobal(doc, 'pcwerewolf');
  return g === 1 || g === -2 || (doc?.spells ?? []).some((sp) => String(sp).toLowerCase() === LYCANTHROPY);
}

/** Finding 595: may this character take the wolf's form at all: a lycanthrope, or whoever carries the
 *  Ring of Hircine (hircineRingScript: BecomeWereWolf for its wearer, six hours). The ring stays in the
 *  pack while it works: a wolf's inventory is shut. */
export const HIRCINE_RING = 'bm_ring_hircine';
export function canTurnWolf(doc: PlayerDoc | undefined): boolean {
  return isLycanthrope(doc) || (doc?.inventory ?? []).some((i) => String(i.id).toLowerCase() === HIRCINE_RING);
}

/** OT3-348: is this character a known werewolf (their PCKnownWerewolf global, any case)? */
export function knownWerewolf(doc: PlayerDoc): boolean {
  for (const [k, v] of Object.entries(doc.globals ?? {})) if (k.toLowerCase() === 'pcknownwerewolf' && v !== 0) return true;
  return false;
}

/** Finding 596: the claws of this character's werewolf form (their WerewolfClawMult), undefined when
 *  no dream ever set it (the game's own 25). The client says it, so never more than the most the
 *  game gives: 35, by the two scripts that write it. */
const WOLF_CLAWS_MAX = 35;
export const boundedClaws = (v: number): number => Math.min(WOLF_CLAWS_MAX, Math.max(0, v));
export function wolfClaws(doc: PlayerDoc): number | undefined {
  for (const [k, v] of Object.entries(doc.globals ?? {})) if (k.toLowerCase() === 'werewolfclawmult') return boundedClaws(v);
  return undefined;
}

/** OT3-1076: the doc holds a death wait not yet ended by its respawn (deathwait.ts clears the
 *  record at the respawn, a heal's cancel and a staff respawn). Same shape check as deathwait.ts. */
function deathWaitPending(doc: PlayerDoc): boolean {
  const r = doc.deathWait;
  return !!r && typeof r === 'object' && typeof r.at === 'number' && typeof r.until === 'number'
    && Number.isFinite(r.at) && Number.isFinite(r.until) && r.until >= r.at;
}

export function avatarStateBody(id: number, doc: PlayerDoc, liveBounty?: number, opts: { bars: boolean } = { bars: true }, player?: Player): JsLike {
  // Findings 1879 and 2030: every sheet that goes out is built here, a login's as well as a refresh.
  if (player) { player.sheetSentAt = Date.now(); player.sheetPack = packLine(doc.inventory); player.sheetStatesDue = false; }
  const bounty = liveBounty ?? doc.bounty;
  // NEVER BUILD A CORPSE. Death is a flush point, so a character who died and left has hp 0
  // on record; an avatar built from that is dead on arrival and its first bar report kills
  // the player who just rejoined (identity.lua restores them at a sliver for the same
  // reason -- the two copies must agree). The death was already paid for last session.
  // OT3-1076: ...UNLESS THE DEATH IS STILL BEING WAITED OUT. A death with a running wait on record
  // (doc.deathWait: a relog, a reload or a reconnect inside the minute) was NOT paid for yet: the
  // session resumes it (deathwait.ts onJoin) and the client lies down for it (PlayerDeathWait
  // resume). Built at a sliver, this body reported hp 3/30 every second, and the client's
  // stand-up on the peer's word (player.lua MP_SelfStats, OT3-532) stood the owner up under
  // "You have died." 3.5 s after the relog (s1300 on d302fd67). The two copies agree on a
  // corpse; the wait's respawn stands both up (PlayerResurrect -> AvatarResurrect), and the
  // client's death reports meanwhile are the wait's resends, never a new death.
  let stats = settledBars(doc.stats); // finding 1126: the body puts its effects on by itself
  const hp = stats?.dynamic?.hp;
  if (stats && hp && hp.c <= 0 && !deathWaitPending(doc)) {
    stats = { ...stats, dynamic: { ...stats.dynamic!, hp: { c: Math.max(1, Math.floor(hp.b * 0.1)), b: hp.b } } };
  }
  if (stats?.dynamic && !opts.bars) {
    const baseOnly: Record<string, { b: number }> = {};
    for (const [k, v] of Object.entries(stats.dynamic)) if (v) baseOnly[k] = { b: v.b };
    stats = { ...stats, dynamic: baseOnly as unknown as typeof stats.dynamic };
  }
  // Attribute DAMAGE likewise (OT3-278): the peer applies Damage/Restore Attribute to the body
  // itself (a creature's touch there, the owner's potion relayed as its effect); the doc's
  // `<attr>_damage` is the owner's mirror of that, a report behind. Seeds only.
  if (stats?.attributes && !opts.bars) {
    const bases: Record<string, number> = {};
    for (const [k, v] of Object.entries(stats.attributes)) if (!k.endsWith('_damage')) bases[k] = v;
    stats = { ...stats, attributes: bases };
  }
  // OT3-448: and skill damage (`<skill>_damage` in the skills map, identity.lua), the same way.
  if (stats?.skills && !opts.bars) {
    const bases: Record<string, number> = {};
    for (const [k, v] of Object.entries(stats.skills)) if (!k.endsWith('_damage')) bases[k] = v;
    stats = { ...stats, skills: bases };
  }
  return {
    id,
    ...(stats ? { stats } : {}),
    ...(doc.spells ? { spells: doc.spells } : {}),
    ...(doc.inventory ? { inventory: doc.inventory } : {}),
    ...(doc.itemStates ? { itemStates: doc.itemStates } : {}),
    // OT3-278: the client stamp of each stack's state (stampItemStates). The peer seeds a body
    // from the states and afterwards applies only a stack whose stamp is newer than it applied.
    ...(() => { const v = itemStatesV(player, doc.itemStates); return v ? { itemStatesV: v } : {}; })(),
    ...(doc.factions ? { factions: doc.factions } : {}),
    ...(bounty !== undefined ? { bounty } : {}),
    // OT3-348: the character's PCKnownWerewolf (a CHARACTER global the peer never has): the
    // peer's NPCs add iWerewolfFightMod against this body.
    ...(knownWerewolf(doc) ? { kw: 1 } : {}),
    ...(wolfClaws(doc) !== undefined ? { claw: wolfClaws(doc) } : {}), // finding 596
    // crime-law F2: the character key the peer files this body's crime marks under.
    ...(typeof player?.charId === 'string' && player.charId.length > 0 ? { ck: player.charId } : {}),
  } as unknown as JsLike;
}
