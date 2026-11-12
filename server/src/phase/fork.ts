// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-269 (P7): A PLAYER'S FIGHT WITH A PER-CHARACTER ACTOR FORKS INTO THE ATTACKER'S PHASE.
//
// THE TRIGGER: THE FIRST BLOW, WITHHELD. The sim peer resolves every melee swing natively (the
// avatar swings, companion.lua's onHit handler runs on the victim) and lands every player spell
// (combat.lua MP_CombatSpellHit). Both already had the OT3-164 story veto, and that is the one
// place where a blow on the SHARED original can still be stopped before any damage lands. So:
//   - a blow from a player's avatar on an ORIGINAL content actor that forks (scripts/mp/
//     forkrule.lua) is refused there (return false: no damage, the engine's pipeline stops) and
//     the peer sends ActorForkRequest {cellKey, ref, recordId, playerId, hp} -- hp = the
//     original's health MINUS the withheld blow;
//   - this module writes the fork fact for the attacker (and who forks with them), which gives
//     them a peer phase of their own, and asks for a variant of the actor in that phase seeded
//     with that hp and in combat with the attacker: the first blow lands on the variant;
//   - from then on the attacker's avatar is tagged with the fork's phase, the original is
//     tagged "every phase but it", so their swings meet only the variant (melee contact and AI
//     are phase-filtered on the peer) and their spells are routed to it (variants.ts).
// Earlier points were rejected: a fork when a licence is granted would copy every story actor
// for every licensed player near it; one on "weapon drawn near X" forks bystanders who never
// attack and has no engine signal on the peer. The first blow is the latest point at which
// nothing has reached the shared original yet, and the peer's hit handler is where it is seen.
//
// THE FACT. {t:'forked', id} on the actor's ref (facts.ts). It projects into the PEER key (the
// overlay's `forked` map), so the attacker leaves the base phase for one nobody else holds (the
// id is fresh per fork); the viewer still sees their own copy of the actor, now puppeting the
// variant. On the variant's death every member's fact becomes `dead` (onDeath).
//
// DISENGAGE WITHOUT A KILL. When the variant is retired (nobody of the fork's phase in or beside
// the cell any more: the attacker fled, logged out, or a quest fact moved them to another key)
// the fork is dropped: the members' `forked` facts are cleared and they are back in the base
// phase, where the original stands at full health. Nothing of the fight survives. This is the
// simple choice and it cannot be abused: the copy's wounds never existed for anyone else, the
// original never took a blow, and walking away only resets the attacker's own fight. A restart
// loses every variant, so the same sweep clears any `forked` fact without a live fork.
//
// THE BUDGET. A fork needs a NEW peer phase. If the cell or its region has no slot
// (budget.ts hasRoom), the fork is refused, the blow stays withheld (it never landed on the
// shared original), the attacker is told "too many stories unfolding here" and it is counted.
//
// WHO FORKS WITH THE ATTACKER. `sharers` (same shape as capture.ts's hook, so the party ticket
// P11 can replace it): by default the attacker plus party members in or beside the cell who are
// licensed for the actor or present for credit (quests.ts presentForCredit). Only those whose
// peer phase in the cell is the attacker's own join (they then share the fork's phase key).
import { randomBytes } from 'node:crypto';
import { log } from '../log';
import { metrics } from '../metrics';
import type { CellFacts, Fact } from './facts';
import type { VariantDeath, VariantStats } from './variants';

export const FORK_REFUSED_TEXT = 'Too many stories are unfolding here; try again shortly.';
const CONTENT_REF = /^c:\d+:\d+$/;
/** How long a refused (capped) fork keeps the attacker from being told again. */
const TELL_EVERY_MS = 10_000;

export interface ForkRequest {
  cellKey: string;
  refKey: string;
  /** The actor's record id (lowercased here): what the story licence names. */
  recordId?: string;
  playerId: number;
  /** The original's health after the withheld blow: the variant starts with it. */
  hp?: { c: number; b: number };
}

export interface ForkPlayer { id: number; charId: string; cellKey?: string; system?: boolean; bot?: boolean; accountKey?: string }

export interface Fork {
  id: string;
  cellKey: string;
  refKey: string;
  recordId?: string;
  phase: string;
  members: string[];
  attacker: number;
  since: number;
}

export type ForkOutcome = 'forked' | 'already' | 'capped' | 'unlicensed' | 'not_forkable' | 'no_player' | 'refused';

export interface ForkDeps {
  player(id: number): ForkPlayer | undefined;
  /** Online humans (the stale-fact sweep reads their facts). */
  online(): Iterable<ForkPlayer>;
  facts(charId: string, cellKey: string): CellFacts | undefined;
  allFacts(charId: string): Record<string, CellFacts> | undefined;
  /** Writes (fact) or clears (undefined) one ref's fact for every listed character. */
  writeFacts(charIds: string[], cellKey: string, refKey: string, fact: Fact | undefined): boolean;
  /** The admitted peer key (undefined = base or capped). */
  keyOf(charId: string, cellKey: string): string | undefined;
  /** The peer key the facts ask for, before the budget. */
  wantedKeyOf(charId: string, cellKey: string): string | undefined;
  /** Is there a peer phase slot for a new key in this cell? Absent = always. */
  hasRoom?(cellKey: string): boolean;
  requestVariant(cellKey: string, refKey: string, phase: string, opts: { combat?: number; seed?: VariantStats }): { ok: boolean; reason?: string };
  retireVariant(cellKey: string, refKey: string, phase: string, why: string): boolean;
  variantState(cellKey: string, refKey: string, phase: string): 'live' | 'dead' | undefined;
  /** A protected story actor (content-table storyActors): only a licensed player forks it. */
  isStory(recordId: string): boolean;
  licensed(p: ForkPlayer, recordId: string): boolean;
  /** OT3-270 extends what forks; P7: story actors only. */
  forkable?(req: ForkRequest, story: boolean): boolean;
  /** The characters who fork with `attacker` (P11 replaces it). Default: the attacker alone. */
  sharers?(attacker: ForkPlayer, ctx: { cellKey: string; refKey: string; recordId?: string }): string[];
  tell?(playerId: number, text: string): void;
  now?(): number;
}

export class PhaseForks {
  private forks = new Map<string, Fork>();
  private told = new Map<number, number>();

  constructor(private deps: ForkDeps) {}

  private now(): number { return this.deps.now?.() ?? Date.now(); }

  get size(): number { return this.forks.size; }
  all(): Fork[] { return [...this.forks.values()]; }

  /** The live fork whose variant is (cellKey, refKey, phase). */
  find(cellKey: string, refKey: string, phase: string): Fork | undefined {
    for (const f of this.forks.values()) if (f.cellKey === cellKey && f.refKey === refKey && f.phase === phase) return f;
    return undefined;
  }

  /** The peer withheld a player's blow on an original and asks for the fork. */
  request(req: ForkRequest): ForkOutcome {
    const count = (result: string) => metrics.phaseForks.inc({ result });
    const p = this.deps.player(req.playerId);
    if (!p || p.system === true || p.bot === true) { count('refused_no_player'); return 'no_player'; }
    if (!CONTENT_REF.test(req.refKey)) { count('refused_not_content'); return 'not_forkable'; }
    const rid = req.recordId?.toLowerCase();
    const story = rid !== undefined && this.deps.isStory(rid);
    if (story && !this.deps.licensed(p, rid)) { count('refused_unlicensed'); return 'unlicensed'; }
    if (!(this.deps.forkable ? this.deps.forkable(req, story) : story)) { count('refused_not_forkable'); return 'not_forkable'; }
    const cur = this.deps.facts(p.charId, req.cellKey)?.[req.refKey];
    if (cur?.t === 'forked') {
      // A blow from a member whose variant is still standing: the peer's original did not see the
      // retag yet. Keep the variant fighting them; nothing else to do.
      const f = this.forks.get(cur.id);
      if (f && this.deps.variantState(f.cellKey, f.refKey, f.phase) === 'live') {
        this.deps.requestVariant(f.cellKey, f.refKey, f.phase, { combat: p.id });
        count('already');
        return 'already';
      }
    } else if (cur !== undefined) {
      // dead / disabled / moved: the original is not in their world (a stale hit). Nothing to fork.
      count('refused_has_fact');
      return 'refused';
    }

    const wanted = (c: string) => this.deps.wantedKeyOf(c, req.cellKey);
    const mine = wanted(p.charId);
    const listed = this.deps.sharers?.(p, { cellKey: req.cellKey, refKey: req.refKey, ...(rid ? { recordId: rid } : {}) }) ?? [p.charId];
    // Only characters who stand in the attacker's phase of the cell now land in the fork's phase
    // with them (same facts + the same fork id = the same key), and none who hold a fact on X.
    const members = [p.charId, ...listed.filter((c) => c !== p.charId
      && wanted(c) === mine && this.deps.facts(c, req.cellKey)?.[req.refKey] === undefined)];
    const uniq = [...new Set(members)];

    if (this.deps.hasRoom && !this.deps.hasRoom(req.cellKey)) return this.capped(p, req, 'budget');
    const id = randomBytes(6).toString('hex');
    if (!this.deps.writeFacts(uniq, req.cellKey, req.refKey, { t: 'forked', id })) {
      this.rollback(uniq, req.cellKey, req.refKey, id);
      count('refused_write');
      return 'refused';
    }
    const phase = this.deps.keyOf(p.charId, req.cellKey);
    if (phase === undefined) { this.rollback(uniq, req.cellKey, req.refKey, id); return this.capped(p, req, 'not_admitted'); }
    const seed: VariantStats | undefined = req.hp ? { hp: req.hp } : undefined;
    const v = this.deps.requestVariant(req.cellKey, req.refKey, phase, { combat: p.id, ...(seed ? { seed } : {}) });
    if (!v.ok) {
      this.rollback(uniq, req.cellKey, req.refKey, id);
      // A cell with MAX_VARIANTS_PER_CELL forks already is as full as a capped budget.
      return this.capped(p, req, v.reason ?? 'variant_refused');
    }
    this.forks.set(id, { id, cellKey: req.cellKey, refKey: req.refKey, ...(rid ? { recordId: rid } : {}), phase, members: uniq,
      attacker: p.id, since: this.now() });
    count('forked');
    log('info', 'phase.fork', { id, cellKey: req.cellKey, refKey: req.refKey, refId: rid ?? null, phase, attacker: p.id, members: uniq.length });
    return 'forked';
  }

  private capped(p: ForkPlayer, req: ForkRequest, why: string): ForkOutcome {
    metrics.phaseForks.inc({ result: 'capped' });
    log('warn', 'phase.fork_capped', { cellKey: req.cellKey, refKey: req.refKey, attacker: p.id, why,
      effect: 'the blow stays withheld; the shared actor is untouched' });
    const now = this.now();
    if ((this.told.get(p.id) ?? -Infinity) <= now - TELL_EVERY_MS) {
      this.told.set(p.id, now);
      this.deps.tell?.(p.id, FORK_REFUSED_TEXT);
    }
    if (this.told.size > 1024) for (const [k, at] of this.told) if (at <= now - TELL_EVERY_MS) this.told.delete(k);
    return 'capped';
  }

  /** Clears the fork fact `id` wherever it is still held among `charIds`. */
  private rollback(charIds: string[], cellKey: string, refKey: string, id: string): void {
    const holding = charIds.filter((c) => { const f = this.deps.facts(c, cellKey)?.[refKey]; return f?.t === 'forked' && f.id === id; });
    if (holding.length) this.deps.writeFacts(holding, cellKey, refKey, undefined);
  }

  /** world.onVariantDeath: the fork's copy died. Its members' fact becomes `dead`. True = ours. */
  onDeath(d: VariantDeath): boolean {
    const f = this.find(d.cellKey, d.refKey, d.phase);
    if (!f) return false;
    this.forks.delete(f.id);
    const holding = f.members.filter((c) => { const x = this.deps.facts(c, f.cellKey)?.[f.refKey]; return x?.t === 'forked' && x.id === f.id; });
    if (holding.length) this.deps.writeFacts(holding, f.cellKey, f.refKey, { t: 'dead' });
    metrics.phaseForks.inc({ result: 'killed' });
    log('info', 'phase.fork_killed', { id: f.id, cellKey: f.cellKey, refKey: f.refKey, refId: f.recordId ?? null, members: holding.length });
    return true;
  }

  /** The 2 s pass, after world.sweepVariants: a fork whose variant is gone is abandoned (its
   *  members go back to the base with the original), and a `forked` fact no live fork owns (a
   *  restart, a write that outlived its fork) is cleared. */
  sweep(): number {
    let n = 0;
    for (const f of [...this.forks.values()]) {
      const st = this.deps.variantState(f.cellKey, f.refKey, f.phase);
      if (st === 'live') continue;
      if (st === 'dead') continue; // onDeath is on its way (same death report)
      this.forks.delete(f.id);
      this.rollback(f.members, f.cellKey, f.refKey, f.id);
      metrics.phaseForks.inc({ result: 'disengaged' });
      log('info', 'phase.fork_disengaged', { id: f.id, cellKey: f.cellKey, refKey: f.refKey, members: f.members.length });
      n++;
    }
    for (const p of this.deps.online()) {
      if (p.system === true || p.bot === true) continue;
      const all = this.deps.allFacts(p.charId);
      if (!all) continue;
      for (const [cellKey, cell] of Object.entries(all)) {
        for (const [refKey, fact] of Object.entries(cell)) {
          if (fact.t !== 'forked' || this.forks.has(fact.id)) continue;
          this.deps.writeFacts([p.charId], cellKey, refKey, undefined);
          metrics.phaseForks.inc({ result: 'stale' });
          log('info', 'phase.fork_stale', { charId: p.charId, cellKey, refKey });
          n++;
        }
      }
    }
    return n;
  }

  /** Server shutdown / tests. The variants go with the peer's state; facts are swept on return. */
  clear(): void { this.forks.clear(); }
}

/** The default "who forks with the attacker" (P11's party phase replaces it through the same
 *  hook): the attacker, and each party member in or beside the cell who is licensed for the
 *  actor (a story actor) or present for party credit. */
export function defaultForkSharers(attacker: ForkPlayer, ctx: { cellKey: string; recordId?: string }, deps: {
  party(attacker: ForkPlayer): ForkPlayer[];
  near(p: ForkPlayer, cellKey: string): boolean;
  licensed(p: ForkPlayer, recordId: string): boolean;
  present(p: ForkPlayer): boolean;
}): string[] {
  const out = [attacker.charId];
  for (const m of deps.party(attacker)) {
    if (m.id === attacker.id || m.system === true || m.bot === true || !deps.near(m, ctx.cellKey)) continue;
    if ((ctx.recordId !== undefined && deps.licensed(m, ctx.recordId)) || deps.present(m)) out.push(m.charId);
  }
  return out;
}
