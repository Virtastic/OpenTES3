// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M5 combat relay (PROTOCOL.md §M5). The attacker's client detects the hit; the VICTIM's
// client applies it — for NPCs/creatures the victim's client is that cell's M4 authority
// holder. The server validates shape/plausibility and routes; it NEVER computes damage
// (no game data: armor, resistances and difficulty all apply on the victim).
//
// Routing:
//   CombatHit / CombatSpellHit  -> {playerId} : that player's session only
//                                  {ref,cellKey,epoch} : the cell's authority holder only
//   CombatCast       -> cell-scoped cosmetic relay, excluding the sender
//   CombatProjectile -> the interest 3x3 around the sender, humans only, bounded (OT3-517)

import { lToJs, tbl, finite, str, type LTable, type LValue, type JsLike } from '../proto/lser';
import { fanOut } from '../proto/fanout';
import { parseObjRef, type ObjRef } from '../proto/ref';
import type { Player, Roster } from './players';
import { INPUT_DRIVING_MS } from './players';
import { cellsVisible, MAX_ABS_COORD } from './movement';
import { TokenBucket } from '../net/ratelimit';
import { metrics } from '../metrics';
import { VARIANT_FIELD } from '../phase/variants';
import { log } from '../log';
import { castCheck } from './castcheck';

const MAX_CELL_KEY = 128;
const MAX_EFFECTS = 64;

// OT3-169: effects that never land through the relay, by target kind. A player is an avatar
// on the peer: a mind effect would hand its AI to whoever cast it, a soul trap or a teleport
// would act on a body its owner doesn't drive. On actors, Command/Frenzy Humanoid would turn
// a town's NPCs on everyone, and a teleport would move a shared NPC out of every world.
// combat.lua MP_CombatSpellHit enforces the same table on the RECORD (authoritative); this
// is the early drop, against the claimed ids. Ids compare lowercased without '_'.
const MIND = ['commandhumanoid', 'commandcreature', 'frenzyhumanoid', 'frenzycreature', 'calmhumanoid',
  'calmcreature', 'demoralizehumanoid', 'demoralizecreature', 'rallyhumanoid', 'rallycreature'];
const TELEPORT = ['divineintervention', 'almsiviintervention', 'recall', 'mark'];
export const EFFECTS_NEVER_ON_PLAYERS: ReadonlySet<string> = new Set([...MIND, ...TELEPORT,
  'soultrap', 'telekinesis', 'open', 'lock']);
export const EFFECTS_NEVER_ON_ACTORS: ReadonlySet<string> = new Set(['commandhumanoid', 'frenzyhumanoid', ...TELEPORT]);
const effectKey = (id: string): string => id.toLowerCase().replace(/_/g, '');

const COMBAT_EVENTS = new Set(['CombatHit', 'CombatSpellHit', 'CombatCast', 'CombatProjectile', 'AvatarBorderHit']);

// Target union: a player session, or an actor owned by a cell's authority holder.
// epoch is OPTIONAL on actor targets: the attacker is usually a NON-holder, and until it
// has seen an ActorAuthorityInfo/Grant for that cell it has no legal epoch to quote.
// Presence is proven by proximity instead (see resolveOwner); when an epoch IS supplied
// it must be current, which keeps a mid-handoff hit from landing on the wrong simulator.
type CombatTarget =
  | { kind: 'player'; playerId: number }
  | { kind: 'actor'; ref: ObjRef; cellKey: string; epoch?: number };

interface CombatCtx {
  worldPeer(): Player | undefined;
  /** Region peer for a cell; falls back to worldPeer when not wired (single region). */
  peerFor?(cellKey?: string): Player | undefined;
  /** OT3-500: every region peer loading the 3x3 around a cell, owner first (server.ts peersNear). */
  peersNear?(cellKey?: string): Player[];
  roster: Roster;
  maxHitDamage: number;
  // #390: the browser scenarios relay hitn:/hitp: under a holder on purpose (limits.harness).
  harness?: boolean;
  // Current authority holder / epoch for a cell (M4); undefined when dormant.
  holderOf(cellKey: string): number | undefined;
  epochOf(cellKey: string): number | undefined;
  // Plugin gate: false vetoes a player-targeted hit (the pvp builtin owns this).
  allowPlayerHit(attacker: Player, victimId: number, name: string): boolean;
  // Does this player's doc know the cast's source: a spell in their spellbook, or an item
  // (a scroll, a cast-when-used ring) in their inventory? A modified client used to land any
  // retail spell on anyone in a neighbouring cell with no magicka at all (backlog 252).
  // Which of the two it is matters: a spell must also have been cast (OT3-8).
  knowsSource(caster: Player, id: string): 'spell' | 'item' | false;
  // OT3-9: the spell record's largest magnitude and duration (content table, or a custom
  // record's own). undefined = unknown record (an item's enchantment): maxHitDamage bounds it.
  spellBounds?(id: string): { mag: number; dur: number } | undefined;
  // OT3-174: a Restore Health landed on a player. The respawn plugin decides whether it is
  // a party revive; a living target just gets the heal as before.
  revive?(healer: Player, victimId: number): boolean;
  // OT3-584: the magic effect indices a spell / enchanted item / custom record carries (the
  // content table, else the RecordStore record); undefined = unknown (the claim stands).
  effectsOf?(id: string): readonly number[] | undefined;
  /** Finding 965: the two are in one party (friends); absent = nobody is. */
  sameParty?(a: number, b: number): boolean;
  // OT3-294: a downed player sends no hits, and no harmful hit lands on a downed or
  // just-revived (protected) player -- not a finishing blow, not a duel's last swing.
  isDowned?(id: number): boolean;
  untouchable?(id: number): boolean;
  // OT3-278: a player's own harmful attack/cast (before the checks: it ends their protection).
  onAttack?(attacker: Player): void;
  // OT3-278: a busy / away / arriving player takes no harm from another PLAYER (NPCs unaffected).
  pvpShielded?(id: number): boolean;
  // OT3-267: is this ref in the attacker's phase of the cell (worldstate.ts refPresentFor)?
  refPresentFor?(p: Player, cellKey: string, refKey: string): boolean;
  /** OT3-566: the holder streams this actor in another cell, not the claimed one (worldstate). */
  actorElsewhere?(cellKey: string, refKey: string, player?: Player): boolean;
  /** The home cell of an actor a quest moved into `cellKey` in this player's world (worldstate). */
  refHome?(p: Player, cellKey: string, refKey: string): string | undefined;
  // OT3-268: the phase of the variant this attacker's hit on `refKey` lands on (worldstate.ts
  // variantRouteFor); undefined = the original, phase-checked as before.
  variantRouteFor?(p: Player, cellKey: string, refKey: string): string | undefined;
  /** OT3-400 (decision OT3-423): this viewer is phase-capped in the cell (the peer holds them as
   *  BASE) and their own world has the ref dead or disabled: their hit on it is dropped. */
  cappedHides?(p: Player, cellKey: string, refKey: string): boolean;
  /** OT3-274: a blow/spell/projectile routed to a variant: the attacker is fighting it (ghosts). */
  ghostFight?(p: Player, cellKey: string, refKey: string, vphase: string): void;
  /** OT3-319: a human's harmful hit on an actor reached its holder (kill assists, killeffects.ts). */
  actorHit?(p: Player, cellKey: string, refKey: string): void;
  /** OT3-1163: the world has this actor dead (its death row stands): true = the hit is dropped, and
   *  the attacker, whose screen kept the body standing, is told the death again (worldstate.ts). */
  deadTarget?(p: Player, cellKey: string, refKey: string): boolean;
}

function coord(v: LValue | undefined): number | undefined {
  const n = finite(v);
  return n !== undefined && Math.abs(n) <= MAX_ABS_COORD ? n : undefined;
}

function vec3(v: LValue | undefined): { x: number; y: number; z: number } | undefined {
  const t = tbl(v);
  if (!t) return undefined;
  const x = coord(t.get('x'));
  const y = coord(t.get('y'));
  const z = coord(t.get('z'));
  return x !== undefined && y !== undefined && z !== undefined ? { x, y, z } : undefined;
}

// {playerId=u16} | {ref=RefNum, cellKey=, epoch=}. Returns null on malformed input.
function parseTarget(v: LValue | undefined): CombatTarget | null {
  const t = tbl(v);
  if (!t) return null;
  const playerId = finite(t.get('playerId'));
  if (playerId !== undefined) {
    return Number.isInteger(playerId) && playerId >= 1 && playerId <= 0xffff
      ? { kind: 'player', playerId }
      : null;
  }
  const ref = parseObjRef(t);
  const cellKey = str(t.get('cellKey'), MAX_CELL_KEY);
  const rawEpoch = t.get('epoch');
  const epoch = rawEpoch === undefined ? undefined : finite(rawEpoch);
  if (!ref || !cellKey) return null; // a content ref, or the net id of a runtime actor the holder named
  if (rawEpoch !== undefined && epoch === undefined) return null; // present but not a number
  return { kind: 'actor', ref, cellKey, ...(epoch !== undefined ? { epoch } : {}) };
}

// Damage/effect magnitudes: finite and within the sanity cap (never balance logic).
function checkedMagnitude(v: LValue | undefined, cap: number): number | undefined {
  const n = finite(v);
  return n !== undefined && Math.abs(n) <= cap ? n : undefined;
}

// THE CAP BOUNDS ONE HIT; THIS BOUNDS THE RATE. maxHitDamage refuses an absurd single blow,
// but nothing stopped a modified client sending a capped hit every frame, which is the same
// kill with more messages. Morrowind's fastest weapons swing a few times a second and spells
// are slower still, so this is far above any real attack sequence and only bites automation.
// ponytail: per-attacker, not per-victim — a focus-fire party is legitimate.
// OT3-8: a spell hit lands only after its caster sent a CombatCast of that spell this long
// ago at most (a bolt's flight; a slow-moving area spell). Items (scrolls, rings) send no
// cast and are gated by the inventory check alone.
// ponytail: the cast is the client's word too (no magicka seen spent); a peer-confirmed cast
// replaces it when the peer reports the caster's magicka.
const CAST_WINDOW_MS = 10_000;
const RESTORE_HEALTH = 75; // ESM magic effect index (curecheck.ts EFFECT)
// OT3-1063 (finding 965): NOT CALLED HARMFUL, AND STILL NOT A STRANGER'S TO CAST AT YOU. The game's data
// flags neither, so both passed as help: a Dispel ends your spells (the Levitate you fly by, your
// summons), a one-point Levitate holds you to a crawl for as long as it lasts. A party friend may, an
// opponent in a duel may; from anybody else it needs the consent a harmful spell needs.
const FRIENDS_ONLY = new Map<string, number>([['levitate', 10], ['dispel', 57]]);
const HITS_PER_SEC = 8;
const HITS_BURST = 20;

// HOW LONG A SWING MAY WAIT FOR ITS SIMULATOR, and how many may wait.
//
// A cell whose sim peer is restarting has no holder, and every attack into it used to be
// discarded — the attacker's client having already cancelled its own damage, so the swing was
// simply gone. Holding them briefly turns a peer restart from "my hits stopped working" into a
// half-second of lag.
//
// BOUNDED IN BOTH DIRECTIONS, because a queue is how you turn a brief outage into a stampede.
// 6s: past that the fight has moved on and landing an old hit is worse than dropping it — the
// target may be dead, fled, or someone else's problem. 64 per cell: enough for a party mid-fight,
// far below what an attacker could use to make the server hold state on their behalf.
const HOLD_MS = 6_000;

// AREA SPELLS. The client sends one CombatSpellHit per target an area spell touches, and they
// shared melee's 8/s (burst 20) bucket: a fireball into a crowd, or two casts inside 2 s, lost
// targets silently. A spell's budget is per CAST instead: the first hit of a cast (its
// CombatCast stamp; an item, which sends no cast, groups hits of the same id inside
// ITEM_GROUP_MS) takes one token from a spell bucket of melee's size, and every further DISTINCT
// target of that cast is free, up to MAX_TARGETS_PER_CAST. A repeat target in one cast takes a
// token like a new cast. Bound: 8 casts/s x the targets a cast can really reach.
const MAX_TARGETS_PER_CAST = 64;
const ITEM_GROUP_MS = 1_500;
const HOLD_MAX_PER_CELL = 64;
// OT3-517: CombatProjectile bounds (see projectile()).
const PROJECTILES_PER_SEC = 4;
const PROJECTILES_BURST = 8;
// OT3-584: CombatCast relays (cosmetic; a cast takes about a second of animation, so melee's
// bound is far above any real caster and far below the 60/s a modified client sent).
const CASTS_RELAYED_PER_SEC = 8;
const CASTS_RELAYED_BURST = 20;
const MAX_PROJECTILE_ID = 64;
const MAX_PROJECTILE_SPEED = 10_000;
const PROJECTILE_FROM_RANGE = 1_024;

export class Combat {
  // Keyed by the Player object, so a disconnected session's bucket is collected with it —
  // a Map keyed by id would grow for the life of the world.
  private readonly hitRate = new WeakMap<Player, TokenBucket>();
  private readonly castRate = new WeakMap<Player, TokenBucket>();
  private readonly projectileRate = new WeakMap<Player, TokenBucket>();
  private readonly castRelayRate = new WeakMap<Player, TokenBucket>(); // OT3-584
  // Per player: spellId -> the cast its hits are being counted against (see MAX_TARGETS_PER_CAST).
  private readonly castHits = new WeakMap<Player, Map<string, { stamp: number; targets: Set<string> }>>();
  // cellKey -> swings waiting for that cell to get a simulator back.
  private readonly waiting = new Map<string, { player: Player; name: string; body: LTable; at: number }[]>();
  // The body currently being routed. resolveOwner needs it to park a swing, and threading it
  // through every call site would touch four handlers for one case.
  private holding: LTable | null = null;
  // OT3-268: the variant phase resolveOwner routed the current hit to (undefined = the original).
  private routed: string | undefined;
  private routedField(): Record<string, JsLike> {
    return this.routed === undefined ? {} : { [VARIANT_FIELD]: this.routed };
  }

  constructor(private readonly ctx: CombatCtx) {}

  /** False when this attacker is swinging faster than any real client can. */
  private hitAllowed(player: Player): boolean {
    let b = this.hitRate.get(player);
    if (!b) {
      b = new TokenBucket(HITS_PER_SEC, HITS_BURST);
      this.hitRate.set(player, b);
    }
    return b.take(1);
  }

  /** False when this cast's hits exceed what an area spell can touch, or casts come too fast. */
  private spellHitAllowed(player: Player, spellId: string, targetKey: string, now = Date.now()): boolean {
    const id = spellId.toLowerCase();
    const castAt = player.casts?.get(id);
    let groups = this.castHits.get(player);
    if (!groups) this.castHits.set(player, (groups = new Map()));
    const g = groups.get(id);
    // The cast this hit belongs to: its CombatCast stamp, or (an item) the open group.
    const stamp = castAt !== undefined && now - castAt <= CAST_WINDOW_MS ? castAt
      : g !== undefined && g.stamp < 0 && now + g.stamp <= ITEM_GROUP_MS ? g.stamp : -now;
    if (g && g.stamp === stamp && !g.targets.has(targetKey) && g.targets.size < MAX_TARGETS_PER_CAST) {
      g.targets.add(targetKey);
      return true;
    }
    let b = this.castRate.get(player);
    if (!b) this.castRate.set(player, (b = new TokenBucket(HITS_PER_SEC, HITS_BURST)));
    if (!b.take(1)) return false;
    if (!g || g.stamp !== stamp) {
      if (groups.size >= 32) groups.clear();
      groups.set(id, { stamp, targets: new Set([targetKey]) });
    }
    return true;
  }

  // Reasons the ATTACKER should be told about, because they are about the world rather than
  // about them. A cell whose simulator is missing or mid-handoff will swallow every swing until
  // it comes back, and the player has no way to see that: their client already cancelled the
  // local damage, so the attack simply does nothing. The rest are deliberately NOT reported —
  // 'invalid shape' and 'malformed body' are client bugs a player cannot act on, and telling a
  // cheat client which check it tripped ('hit rate above any real client') only helps it tune.
  private static readonly TELL_ATTACKER = new Set([
    'cell has no authority holder',
    'authority holder gone',
    'stale epoch',
  ]);

  /** Park a swing until its cell has a simulator again. Called instead of dropping it. */
  private hold(player: Player, name: string, cellKey: string): void {
    const body = this.holding;
    if (!body) { this.drop(player, name, 'cell has no authority holder'); return; }
    const q = this.waiting.get(cellKey) ?? [];
    if (q.length >= HOLD_MAX_PER_CELL) {
      // Full. Drop the OLDEST rather than refusing the newest: if a cell is this busy the recent
      // swings are the ones still worth landing.
      const stale = q.shift();
      if (stale) this.drop(stale.player, stale.name, 'cell has no authority holder');
    }
    q.push({ player, name, body, at: Date.now() });
    this.waiting.set(cellKey, q);
    metrics.combatHeld.inc({ outcome: 'held' });
    log('info', 'combat.held', { from: player.name, name, cellKey, waiting: q.length });
  }

  /**
   * A cell just got a simulator. Deliver everything that was waiting on it.
   * Wired from worldstate's authority grant.
   */
  flushCell(cellKey: string): void {
    const q = this.waiting.get(cellKey);
    if (!q || q.length === 0) return;
    this.waiting.delete(cellKey);
    const now = Date.now();
    for (const held of q) {
      if (now - held.at > HOLD_MS) {
        // Too old to land honestly — the fight has moved on.
        metrics.combatHeld.inc({ outcome: 'expired' });
        this.drop(held.player, held.name, 'cell has no authority holder');
        continue;
      }
      if (!held.player.inWorld) { metrics.combatHeld.inc({ outcome: 'expired' }); continue; }
      metrics.combatHeld.inc({ outcome: 'delivered' });
      // Re-run the ordinary path: the cell has a holder now, so it routes normally. Re-parsed
      // rather than cached-through, so every guard (proximity, epoch, damage cap) applies to
      // the delivery exactly as it would have to the original.
      this.handleEvent(held.player, held.name, held.body as unknown as LValue);
    }
  }

  /** Expire anything that has been waiting too long, whether or not a grant ever arrives. */
  sweepHeld(): void {
    const now = Date.now();
    for (const [cellKey, q] of this.waiting) {
      const live = q.filter((h) => {
        if (now - h.at <= HOLD_MS) return true;
        metrics.combatHeld.inc({ outcome: 'expired' });
        this.drop(h.player, h.name, 'cell has no authority holder');
        return false;
      });
      if (live.length === 0) this.waiting.delete(cellKey);
      else this.waiting.set(cellKey, live);
    }
  }

  private drop(player: Player, name: string, why: string, detail?: Record<string, string>): void {
    log('warn', 'combat.dropped', { from: player.name, name, why, ...detail });
    // COUNT IT. The attacker's client cancelled its own damage before sending, so every drop
    // here is an attack the player made that did nothing at all and was told nothing about.
    // A rising rate on any reason is the machine-readable form of "my hits are not landing".
    metrics.combatDropped.inc({ reason: why });
    if (Combat.TELL_ATTACKER.has(why)) {
      // The client throttles this — a player swinging at a dormant cell generates one of these
      // per swing, and the point is to explain the situation once, not to narrate every miss.
      player.peer.sendEvent('CombatRefused', { reason: why });
    }
  }

  // Resolves the union to the single session that owns damage application, or null when
  // the target is unknown / the actor's cell authority does not match the sender's claim.
  private resolveOwner(attacker: Player, target: CombatTarget, name: string, beneficial = false): Player | null {
    if (!beneficial && !attacker.system) this.ctx.onAttack?.(attacker);
    if (!attacker.system && this.ctx.isDowned?.(attacker.id)) {
      this.drop(attacker, name, 'attacker is downed');
      return null;
    }
    // Part 4: nor does a just-revived player deal harm inside their protection window (a cast
    // their client forwards; their avatar's swings are stopped on the peer).
    if (!beneficial && !attacker.system && this.ctx.untouchable?.(attacker.id)) {
      this.drop(attacker, name, 'attacker is protected');
      return null;
    }
    if (target.kind === 'player') {
      const victim = this.ctx.roster.get(target.playerId);
      if (!victim || !victim.inWorld) {
        this.drop(attacker, name, 'unknown target player');
        return null;
      }
      // THE ACTOR PATH CHECKED PROXIMITY AND THIS ONE DID NOT, so a player could be hit from
      // anywhere in the world. Same rule for both: you must be near enough to see the target.
      if (!cellsVisible(attacker.cellKey, victim.cellKey)) {
        this.drop(attacker, name, 'attacker not near the target player');
        return null;
      }
      if (!beneficial && this.ctx.untouchable?.(victim.id)) {
        this.drop(attacker, name, 'target is downed or protected');
        return null;
      }
      if (!beneficial && !attacker.system && this.ctx.pvpShielded?.(victim.id)) {
        this.drop(attacker, name, 'target is busy');
        return null;
      }
      if (!beneficial && !this.ctx.allowPlayerHit(attacker, victim.id, name)) return null; // pvp plugin veto (harm only)
      if (!beneficial && !attacker.system) victim.lastHitBy = { id: attacker.id, name: attacker.name, at: Date.now() }; // #35
      // Phase 4B: while the victim is DRIVING the input tier, their own stat assertions are
      // ignored (4A one-writer rule) -- so damage applied on their client would vanish. The
      // world peer applies the hit to the victim's AVATAR instead, and the damage travels
      // back through the peer's bar reports. An input-less victim keeps the old delivery.
      if (victim.lastInputAt !== undefined && Date.now() - victim.lastInputAt <= INPUT_DRIVING_MS) {
        const worldPeer = this.ctx.peerFor ? this.ctx.peerFor(victim.cellKey) : this.ctx.worldPeer();
        if (worldPeer) return worldPeer;
      }
      return victim;
    }
    // Actor target: the owner is whoever currently simulates the cell. Unlike the Actor*
    // family (authored BY the holder, where the epoch is the race-killer), the attacker
    // here is typically a non-holder, so presence is proven by proximity and the epoch is
    // only checked when supplied.
    if (!cellsVisible(attacker.cellKey, target.cellKey)) {
      this.drop(attacker, name, 'attacker not near the target cell');
      return null;
    }
    // OT3-566: the claimed cell must be where the actor is. The peer finds the victim by RefNum
    // wherever it is loaded, so a client naming its own cell and a far NPC's ref hit that NPC.
    if (!attacker.system && target.ref.kind === 'ref' && this.ctx.actorElsewhere?.(target.cellKey, target.ref.key, attacker) === true) {
      this.drop(attacker, name, 'target actor is in another cell');
      return null;
    }
    // OT3-278: a character in creation fights its OWN copies of the actors (it is never told a
    // cell has a holder, so its engine runs them): its hits never reach the shared actor.
    if (attacker.system !== true && attacker.inChargen === true) {
      this.drop(attacker, name, 'in chargen: private view');
      return null;
    }
    // OT3-268: a viewer in a variant's phase hitting the original hits the variant.
    const routed = attacker.system ? undefined : this.ctx.variantRouteFor?.(attacker, target.cellKey, target.ref.key);
    if (routed !== undefined) this.ctx.ghostFight?.(attacker, target.cellKey, target.ref.key, routed); // OT3-274
    // OT3-267: an actor absent from the attacker's phase cannot be hit by them.
    if (routed === undefined && !attacker.system && this.ctx.refPresentFor && !this.ctx.refPresentFor(attacker, target.cellKey, target.ref.key)) {
      metrics.phaseRefused.inc({ event: name });
      this.drop(attacker, name, 'absent_in_phase');
      return null;
    }
    // OT3-400: a capped viewer's world has this actor dead, but the peer holds them in BASE, where it
    // stands: a hit from them would land on the shared actor they cannot see. Their own world
    // already has it dead, so nothing honest is lost.
    if (routed === undefined && !attacker.system && this.ctx.cappedHides?.(attacker, target.cellKey, target.ref.key)) {
      metrics.phaseRefused.inc({ event: name });
      this.drop(attacker, name, 'capped_viewer_hidden_ref');
      return null;
    }
    // OT3-1163 (s1310 on fb7ea79e): A CORPSE TAKES NO BLOW. B's screen kept a crab A had killed
    // standing, and B's blows went on to the peer, which applied them to the dead body (and credited
    // B as its fighter, actorHit below). The world's death row says it is dead: dropped here, never
    // credited, and B is told the death again. A variant (routed) is another body: not this row's.
    if (routed === undefined && !attacker.system && this.ctx.deadTarget?.(attacker, target.cellKey, target.ref.key) === true) {
      this.drop(attacker, name, 'target is dead');
      return null;
    }
    const holderId = this.ctx.holderOf(target.cellKey);
    if (holderId === undefined) {
      // NOT A DROP: the cell has no simulator AT THIS MOMENT — the peer is restarting, or has
      // not picked this cell up yet. The attacker's client already cancelled its own damage, so
      // discarding here costs them the whole swing. Hold it and deliver when the cell is
      // granted; `flushCell` does that, and anything still waiting after HOLD_MS is dropped for
      // real (with the same metric and log, so a peer that never comes back still shows up).
      this.hold(attacker, name, target.cellKey);
      return null;
    }
    // Finding 1990: moved here in the attacker's world only, and the copy of their own does not run yet (or there is no room for
    // it): the peer finds a body by its RefNum wherever it is loaded, so the blow would land on the one at home, beside a stranger.
    if (routed === undefined && !attacker.system && this.ctx.refHome?.(attacker, target.cellKey, target.ref.key) !== undefined) {
      this.drop(attacker, name, 'own copy not there yet');
      return null;
    }
    if (target.epoch !== undefined && this.ctx.epochOf(target.cellKey) !== target.epoch) {
      this.drop(attacker, name, 'stale epoch');
      return null;
    }
    const holder = this.ctx.roster.get(holderId);
    if (!holder) {
      this.drop(attacker, name, 'authority holder gone');
      return null;
    }
    this.routed = routed;
    return holder;
  }

  // Returns true when `name` belongs to the combat family (handled or dropped).
  handleEvent(player: Player, name: string, value: LValue | undefined): boolean {
    if (!COMBAT_EVENTS.has(name)) return false;
    const body = tbl(value);
    if (!body) {
      this.drop(player, name, 'malformed body');
      return true;
    }
    this.holding = body; // see `holding` — resolveOwner may need to park this swing
    body.delete(VARIANT_FIELD); // OT3-268: only the server names a variant (resolveOwner sets `routed`)
    this.routed = undefined;
    switch (name) {
      case 'CombatHit': this.hit(player, body); break;
      case 'CombatSpellHit': this.spellHit(player, body); break;
      case 'CombatCast': this.cast(player, body); break;
      case 'CombatProjectile': this.projectile(player, body); break;
      case 'AvatarBorderHit': this.borderHit(player, body); break;
    }
    return true;
  }

  /** OT3-278: these bodies are re-serialised WHOLE to the peer (and viewers), so the fields the
   *  handlers do not check are bounded here: at most 24 keys per table, 3 levels deep, strings
   *  of 256 chars, finite numbers. An honest hit/cast body is a handful of short fields. */
  private boundedBody(player: Player, name: string, body: LTable): boolean {
    const ok = (v: LValue, depth: number): boolean => {
      if (typeof v === 'string') return v.length <= 256;
      if (typeof v === 'number') return Number.isFinite(v);
      if (v instanceof Map) {
        if (depth >= 3 || v.size > 24) return false;
        for (const [k, x] of v) if ((typeof k === 'string' && k.length > 64) || !ok(x as LValue, depth + 1)) return false;
        return true;
      }
      return true; // booleans, nil
    };
    if (ok(body, 0)) return true;
    this.drop(player, name, 'body out of bounds');
    return false;
  }

  private hit(player: Player, body: LTable): void {
    if (!this.hitAllowed(player)) {
      this.drop(player, 'CombatHit', 'hit rate above any real client');
      return;
    }
    const target = parseTarget(body.get('target'));
    const damage = tbl(body.get('damage'));
    const strength = finite(body.get('strength'));
    const sourceType = str(body.get('sourceType'));
    const successful = body.get('successful');
    if (!target || !damage || strength === undefined || !sourceType || typeof successful !== 'boolean') {
      this.drop(player, 'CombatHit', 'invalid shape');
      return;
    }
    const cap = this.ctx.maxHitDamage;
    // AT LEAST ONE damage channel — NOT `health` specifically.
    //
    // The engine builds this table with EITHER health OR fatigue and never both
    // (mwlua/luamanagerimp.cpp onHit: `if (isHealth) damageTable["health"] = damage; else
    // damageTable["fatigue"] = damage;`), and in Morrowind an UNARMED attack damages
    // FATIGUE. Demanding health therefore dropped every hand-to-hand swing in the game:
    // a character with no weapon equipped could not land a single blow.
    //
    // It fails silently and total. puppet.lua's onHitIntercept has already returned false
    // and cancelled the local damage chain by the time the server sees this, so a dropped
    // hit is not a lost message but a lost SWING — no damage, no miss, no sound, no blood.
    // The player swings through the target and the game says nothing at all, which is
    // exactly how it was reported: "I cannot attack anything".
    let channels = 0;
    for (const key of ['health', 'fatigue', 'magicka'] as const) {
      const raw = damage.get(key);
      if (raw === undefined) continue;
      if (checkedMagnitude(raw, cap) === undefined) {
        this.drop(player, 'CombatHit', `damage.${key} over cap`);
        return;
      }
      channels++;
    }
    if (channels === 0) {
      this.drop(player, 'CombatHit', 'damage has no health/fatigue/magicka channel');
      return;
    }
    // Optional ids/position, validated when present.
    for (const key of ['weaponId', 'ammoId'] as const) {
      if (body.get(key) !== undefined && !str(body.get(key))) {
        this.drop(player, 'CombatHit', `${key} invalid`);
        return;
      }
    }
    if (body.get('hitPos') !== undefined && !vec3(body.get('hitPos'))) {
      this.drop(player, 'CombatHit', 'hitPos out of bounds');
      return;
    }
    // #362: WHILE A SIMULATOR HOLDS THE TARGET'S CELL, MELEE IS ITS TO RESOLVE. A real client
    // never forwards a swing there (combat.lua: cancel-only under Phase 4C, only mpTest hits
    // ride the relay), so a human CombatHit arriving with a holder present is a modified
    // client's declared damage. Degraded mode (no holder) keeps the relay, as before.
    const targetCell = target.kind === 'player' ? this.ctx.roster.get(target.playerId)?.cellKey : target.cellKey;
    if (!player.system && !this.ctx.harness && targetCell !== undefined && this.ctx.holderOf(targetCell) !== undefined) {
      this.drop(player, 'CombatHit', 'combat_hit_refused');
      return;
    }
    const owner = this.resolveOwner(player, target, 'CombatHit');
    if (!owner) return;
    if (!this.boundedBody(player, 'CombatHit', body)) return;
    owner.peer.sendEvent('CombatHit', { ...(lToJs(body) as Record<string, JsLike>), attackerId: player.id, ...this.routedField() });
    if (target.kind === 'actor' && !player.system) this.ctx.actorHit?.(player, target.cellKey, target.ref.key); // OT3-319
  }

  /**
   * OT3-500 BORDER DAMAGE. With 2+ regions, every peer whose ring reaches a player drives an
   * avatar of them (peersNear), and its creatures fight that avatar natively. Only the owner of
   * the player's cell is canonical: the other's bar reports are dropped (playerstate.ts), so a
   * blow landed on a non-canonical avatar was simply lost. That peer now cancels it locally
   * (avatar.lua, told by AvatarCanonical) and sends it here; it goes to the canonical peer as a
   * CombatHit on the player, flagged `border` so that body applies it instead of sending it on.
   * Only a non-canonical peer near the victim may send one; nothing else about it is trusted
   * beyond the shape a CombatHit has (damage channels under maxHitDamage).
   */
  private borderHit(sender: Player, body: LTable): void {
    const id = finite(body.get('id'));
    const victim = id === undefined ? undefined : this.ctx.roster.get(id);
    if (!victim || !victim.inWorld || victim.system === true || victim.cellKey === undefined) {
      this.drop(sender, 'AvatarBorderHit', 'unknown target player');
      return;
    }
    if (sender.system !== true || !this.ctx.peersNear || !this.ctx.peerFor || !this.ctx.peersNear(victim.cellKey).includes(sender)) {
      this.drop(sender, 'AvatarBorderHit', 'not a peer near the target');
      return;
    }
    const canonical = this.ctx.peerFor(victim.cellKey);
    if (!canonical || canonical === sender) {
      // Its own avatar is canonical (the map changed under it): the next AvatarCanonical fixes
      // its view. Not applied here: the sender already cancelled it, and bouncing it back would
      // loop if the view does not change.
      this.drop(sender, 'AvatarBorderHit', canonical ? 'sender is canonical' : 'no canonical peer');
      return;
    }
    if (this.ctx.untouchable?.(victim.id)) {
      this.drop(sender, 'AvatarBorderHit', 'target is downed or protected');
      return;
    }
    const damage = tbl(body.get('damage'));
    const strength = finite(body.get('strength'));
    const sourceType = str(body.get('sourceType'));
    if (!damage || strength === undefined || !sourceType) {
      this.drop(sender, 'AvatarBorderHit', 'invalid shape');
      return;
    }
    const out: Record<string, number> = {};
    for (const key of ['health', 'fatigue', 'magicka'] as const) {
      const raw = damage.get(key);
      if (raw === undefined) continue;
      const v = checkedMagnitude(raw, this.ctx.maxHitDamage);
      if (v === undefined) {
        this.drop(sender, 'AvatarBorderHit', `damage.${key} over cap`);
        return;
      }
      out[key] = v;
    }
    if (Object.keys(out).length === 0) {
      this.drop(sender, 'AvatarBorderHit', 'damage has no health/fatigue/magicka channel');
      return;
    }
    const hitPos = body.get('hitPos') === undefined ? undefined : vec3(body.get('hitPos'));
    const ammoId = str(body.get('ammoId'));
    // OT3-552: the striking player, when the non-canonical peer names one (an avatar or a summon
    // of theirs). Without it the canonical body was told the forwarding PEER struck it: no
    // attacker resolved there (puppetObjOf), so no kill credit, no combat response, no PvP check.
    // Only a player in the world who is not the victim; anything else stays the peer's blow.
    const byRaw = finite(body.get('by'));
    const striker = byRaw === undefined ? undefined : this.ctx.roster.get(byRaw);
    const attackerId = striker && striker.inWorld && striker.system !== true && striker.id !== victim.id ? striker.id : sender.id;
    metrics.combatBorderRouted.inc({});
    canonical.peer.sendEvent('CombatHit', {
      target: { playerId: victim.id }, damage: out, strength, sourceType, successful: true, border: true,
      attackerId, ...(hitPos ? { hitPos } : {}), ...(ammoId ? { ammoId } : {}),
    });
  }

  private spellHit(player: Player, body: LTable): void {
    const target = parseTarget(body.get('target'));
    const spellId = str(body.get('spellId'));
    const effects = tbl(body.get('effects'));
    const casterId = finite(body.get('casterId'));
    if (!target || !spellId || !effects || casterId === undefined || effects.size > MAX_EFFECTS) {
      if (!this.hitAllowed(player)) { this.drop(player, 'CombatSpellHit', 'hit rate above any real client'); return; }
      this.drop(player, 'CombatSpellHit', 'invalid shape');
      return;
    }
    const targetKey = target.kind === 'player' ? `p:${target.playerId}` : `a:${target.cellKey}|${target.ref.key}`;
    if (!this.spellHitAllowed(player, spellId, targetKey)) {
      this.drop(player, 'CombatSpellHit', 'hit rate above any real client');
      return;
    }
    const cap = this.ctx.maxHitDamage;
    // OT3-9: a hit claims no more than its record can roll. The owner re-rolls by id anyway;
    // this keeps an inflated claim off the wire instead of trusting it as far as the cap.
    const bounds = this.ctx.spellBounds?.(spellId);
    const magCap = bounds ? Math.min(cap, Math.max(1, bounds.mag)) : cap; // a magnitude-less effect rolls 1
    const durCap = bounds ? Math.min(cap, Math.max(1, bounds.dur)) : cap;
    // A beneficial spell (a helper's heal) is not an attack: it crosses the PvP veto, which
    // exists to stop players harming each other, not helping. Everything else about the route
    // (proximity, the input-driving avatar redirect) is unchanged. The word is EVERY hit's:
    // one Restore riding a Fire Damage does not make the cast a heal (backlog 249), so an
    // entry that calls itself harmful vetoes the whole-cast claim.
    let beneficial = body.get('beneficial') === true;
    let heals = false;
    let friendsOnly = false; // finding 965
    const never = target.kind === 'player' ? EFFECTS_NEVER_ON_PLAYERS : EFFECTS_NEVER_ON_ACTORS;
    for (const [, entry] of effects) {
      const e = tbl(entry);
      const id = e ? str(e.get('id')) : undefined;
      const magnitude = e ? checkedMagnitude(e.get('magnitude'), magCap) : undefined;
      const duration = e ? checkedMagnitude(e.get('duration'), durCap) : undefined;
      if (!id || magnitude === undefined || duration === undefined) {
        this.drop(player, 'CombatSpellHit', 'invalid effect entry or over cap');
        return;
      }
      if (never.has(effectKey(id))) {
        this.drop(player, 'CombatSpellHit', 'effect not allowed on target', { effect: id, kind: target.kind });
        return;
      }
      if (e!.get('beneficial') === false) beneficial = false;
      if (effectKey(id) === 'restorehealth') heals = true;
      if (FRIENDS_ONLY.has(effectKey(id))) friendsOnly = true;
    }
    // WHICH effects of the record hit (backlog 250): optional, small non-negative ints.
    const indexes = body.get('indexes');
    let hit: readonly number[] = []; // finding 965; empty = the whole record
    if (indexes !== undefined) {
      const t = tbl(indexes);
      const ok = t !== undefined && t.size <= MAX_EFFECTS
        && [...t.values()].every((i) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < MAX_EFFECTS);
      if (!ok) {
        this.drop(player, 'CombatSpellHit', 'invalid indexes');
        return;
      }
      hit = [...t.values()] as number[];
    }
    // The caster must be able to cast it: the spell is in their doc, or the item (a scroll, a
    // cast-when-used ring) is in their inventory. The sim peer forwards the WORLD's casts at
    // avatars (an NPC's spell on a puppet) and has no doc to check against.
    const source = player.system === true ? 'item' : this.ctx.knowsSource(player, spellId);
    if (!source) {
      this.drop(player, 'CombatSpellHit', 'spell not known to the caster', { spellId });
      return;
    }
    const castAt = player.casts?.get(spellId.toLowerCase());
    if (source === 'spell' && (castAt === undefined || Date.now() - castAt > CAST_WINDOW_MS)) {
      this.drop(player, 'CombatSpellHit', 'spell hit with no cast', { spellId });
      return;
    }
    // What the client says about magnitude and Harmful is NOT what lands: the owner (a peer,
    // or with no holder the victim's own client) applies the RECORD by id and indexes, re-rolls
    // the record's range, and drops harmful effects from a cast called beneficial
    // (combat.lua MP_CombatSpellHit). The cap above only bounds what crosses the wire.
    // Finding 965: the record's own effects too, whatever the client calls them.
    if (target.kind === 'player' && beneficial && !player.system && target.playerId !== player.id) {
      const record = this.ctx.effectsOf?.(spellId) ?? [];
      for (const no of FRIENDS_ONLY.values()) if (record.some((e, i) => e === no && (hit.length === 0 || hit.includes(i)))) friendsOnly = true;
      if (friendsOnly && this.ctx.sameParty?.(player.id, target.playerId) !== true) beneficial = false;
    }
    const owner = this.resolveOwner(player, target, 'CombatSpellHit', beneficial);
    if (!owner) return;
    // OT3-584: whether the cast heals is the RECORD's word, not the client's effect list: any
    // known spell claimed as "restorehealth, beneficial" used to stand a downed member up. An id
    // the tables cannot resolve keeps the claim (the owner applies the record either way).
    const recorded = this.ctx.effectsOf?.(spellId);
    if (recorded !== undefined) heals = recorded.includes(RESTORE_HEALTH);
    // A heal on a downed party member stands them up; a corpse has nothing to apply it to.
    if (target.kind === 'player' && beneficial && heals && this.ctx.revive?.(player, target.playerId)) return;
    if (!this.boundedBody(player, 'CombatSpellHit', body)) return;
    owner.peer.sendEvent('CombatSpellHit', { ...(lToJs(body) as Record<string, JsLike>), attackerId: player.id, beneficial, ...this.routedField() });
    if (target.kind === 'actor' && !beneficial && !player.system) this.ctx.actorHit?.(player, target.cellKey, target.ref.key); // OT3-319
  }

  // Cosmetic mirrors: relayed to the sender's cell, excluding the sender (who already
  // played the animation locally). No target ownership involved.
  private relayCosmetic(player: Player, name: string, body: LTable): void {
    const cellKey = player.cellKey;
    if (!cellKey || !this.boundedBody(player, name, body)) return;
    const out = { ...(lToJs(body) as Record<string, JsLike>), fromId: player.id };
    // OT3-509: the 3x3 from the interest index, not a walk of the whole roster per swing.
    fanOut(out, (o) => this.ctx.roster.interest.near(cellKey, (p) => { if (p.id !== player.id) p.peer.sendEvent(name, o); })); // OT3-525: one encoding
  }

  private cast(player: Player, body: LTable): void {
    const spellId = str(body.get('spellId'));
    const casterId = finite(body.get('casterId'));
    const kind = body.get('kind');
    if (!spellId || casterId === undefined || (kind !== 'spell' && kind !== 'enchant' && kind !== 'potion')) {
      this.drop(player, 'CombatCast', 'invalid shape');
      return;
    }
    // target is optional here (self-cast / area) and purely informational.
    if (body.get('target') !== undefined && !parseTarget(body.get('target'))) {
      this.drop(player, 'CombatCast', 'invalid target');
      return;
    }
    if (!player.system) {
      const now = Date.now();
      player.lastCastAt = now; // #361: a Recall/Intervention leaves this trace
      player.casts ??= new Map();
      if (player.casts.size >= 32) {
        for (const [id, at] of player.casts) if (now - at > CAST_WINDOW_MS) player.casts.delete(id);
      }
      player.casts.set(spellId.toLowerCase(), now);
      if (kind === 'spell') castCheck.noteCast(player, spellId, now); // observe only
      // OT3-584: the cast is the SENDER's. Viewers play it on puppetObjOf(casterId), so a claimed
      // casterId put spell animations on another player's puppet. The relay is cosmetic and
      // rate-bound like a projectile's; the stamp above (what a later hit pairs with) is kept.
      body.set('casterId', player.id);
      let b = this.castRelayRate.get(player);
      if (!b) this.castRelayRate.set(player, (b = new TokenBucket(CASTS_RELAYED_PER_SEC, CASTS_RELAYED_BURST)));
      if (!b.take(1)) { metrics.combatDropped.inc({ reason: 'cast relay rate' }); return; }
    }
    this.relayCosmetic(player, 'CombatCast', body);
  }

  // OT3-517: ANOTHER PLAYER'S ARROW, BOLT, THROWN WEAPON OR SPELL BOLT IN FLIGHT. The shooter's
  // engine notes each launch of its own player (projectilemanager.cpp -> mp.takeProjectileLaunches)
  // and combat.lua sends it here; every viewer's engine flies a COSMETIC copy from the shooter's
  // puppet that can never hit, inflict or wake OnPCHitMe (ProjectileManager mCosmetic). The real
  // hit still travels as it always did (the peer's avatar / CombatSpellHit), so this message
  // decides nothing: it is bounded so a modified client cannot use it as a megaphone.
  //   - rate: PROJECTILES_PER_SEC per sender (burst PROJECTILES_BURST); a bow fires about once a
  //     second, a spell bolt per cast;
  //   - fields: a known kind, an id (recordId for ammo/thrown, spellId for magic) of at most
  //     MAX_PROJECTILE_ID chars, from within PROJECTILE_FROM_RANGE of the sender's own pose, a unit
  //     dir, 0 <= speed <= MAX_PROJECTILE_SPEED; NOTHING else is relayed (the body is rebuilt);
  //   - who hears it: the interest index's 3x3 around the sender's cell (roster.interest.near),
  //     humans only (the sim peer has no screen), never the sender; casterId is always the sender.
  private projectile(player: Player, body: LTable): void {
    if (player.system) return; // the peer has nobody to show a flight to
    const kind = body.get('kind');
    const from = vec3(body.get('from'));
    const dir = vec3(body.get('dir'));
    const speed = finite(body.get('speed'));
    if (
      (kind !== 'arrow' && kind !== 'bolt' && kind !== 'thrown' && kind !== 'magic') ||
      !from || !dir || speed === undefined
    ) {
      this.drop(player, 'CombatProjectile', 'invalid shape');
      return;
    }
    const idKey = kind === 'magic' ? 'spellId' : 'recordId';
    const id = str(body.get(idKey));
    if (!id || id.length > MAX_PROJECTILE_ID) {
      this.drop(player, 'CombatProjectile', `${idKey} invalid`);
      return;
    }
    const len = Math.hypot(dir.x, dir.y, dir.z);
    if (len < 0.9 || len > 1.1 || speed < 0 || speed > MAX_PROJECTILE_SPEED) {
      this.drop(player, 'CombatProjectile', 'out of bounds');
      return;
    }
    const pose = player.pose;
    if (pose && Math.hypot(from.x - pose.x, from.y - pose.y, from.z - pose.z) > PROJECTILE_FROM_RANGE) {
      this.drop(player, 'CombatProjectile', 'not from the shooter');
      return;
    }
    let b = this.projectileRate.get(player);
    if (!b) this.projectileRate.set(player, (b = new TokenBucket(PROJECTILES_PER_SEC, PROJECTILES_BURST)));
    if (!b.take(1)) {
      metrics.combatDropped.inc({ reason: 'projectile rate' }); // not logged: a flood would flood the log
      return;
    }
    const cellKey = player.cellKey;
    if (!cellKey) return;
    const out: Record<string, JsLike> = {
      kind, [idKey]: id, from, dir: { x: dir.x / len, y: dir.y / len, z: dir.z / len }, speed,
      casterId: player.id, fromId: player.id,
    };
    fanOut(out, (o) => this.ctx.roster.interest.near(cellKey, (p) => { // OT3-525: one encoding
      if (p !== player && p.inWorld && !p.system) p.peer.sendEvent('CombatProjectile', o);
    }));
  }
}
