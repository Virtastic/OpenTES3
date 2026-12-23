// OT3-163: PvP by consent. Nobody hurts another player unless both said yes:
//   - a DUEL: DuelRequest{name} challenges someone in your cell; the same request back within
//     30 s starts it (one button on the Players row does both). It ends on a death, a
//     disconnect or after 10 minutes.
//   - the FLAG (WoW War Mode): PvpFlag{state on|off|toggle}, only inside a temple or a town
//     building, at most once per 5 minutes per character. Two flagged players may fight
//     wherever the operator's pvpZone allows. A relog drops the flag but not the cooldown.
//   - the ARENA: both standing in the Vivec Arena pit. Walking in is the opt-in.
// The pvp builtin asks `consent()`; respawn asks `diedInDuel()` to waive the OT3-175 debuff.
// ponytail: in memory on purpose (a duel or flag means "right now"); a restart clears both.

import { msg, type Msg } from '../l10n';
import type { Player } from './players';
import type { LValue } from '../proto/lser';
import { log } from '../log';
import { standTogether } from './trade'; // finding 103
import { AskPatience } from './askpatience';

export const DUEL_ASK_MS = 30_000;
export const DUEL_MAX_MS = 10 * 60_000;
export const FLAG_COOLDOWN_MS = 5 * 60_000;
const DUEL_DEATH_MS = 2 * 60_000; // a duel death still counts when the respawn lands later
export const DUEL_DOUBLE_MS = 3_000; // finding 975: the winner's own death this soon after is of the same exchange

const ARENA = /^vivec, arena pit$/i;
// Interiors only: an exterior key is "x,y" and says nothing about whether it is a town.
// ponytail: town exteriors need a coordinate table; add one if players ask to flag in the street.
const FLAG_PLACE = /^(balmora|vivec|ald'ruhn|sadrith mora|ebonheart|caldera|pelagiad|suran|gnisis|maar gan|molag mar|tel branora|tel aruhn|tel mora|tel vos|khuul|dagon fel|gnaar mok|hla oad|ald velothi|seyda neen|ghostgate)\b|\btemple\b/i;

export type Consent = 'duel' | 'flag' | 'arena';

export interface ConsentDeps {
  findByName(name: string): Player | undefined;
  byId(id: number): Player | undefined;
  tell(p: Player, m: Msg): void; // OT3-721: a coded server line
  now(): number;
  /** A duel or a flag changed: the peers' PvpPairs table is stale (pvp-pairs.ts). */
  changed?(): void;
  /** OT3-278: the player is busy (window, away, arriving): no duel can be asked of them. */
  busy?(id: number): boolean;
  /** Finding 1707: down, or dead and waiting for the respawn. */
  dead?(id: number): boolean;
  /** OT3-571: either has blocked the other (social.ts): no challenge is delivered. */
  blocked?(a: Player, b: Player): boolean;
  /** Finding 1836: friends, or in one party or fellowship: their challenges are not counted. */
  friends?(a: string, b: string): boolean;
}

export class PvpConsent {
  private readonly patience = new AskPatience(); // finding 1836
  private readonly asks = new Map<string, number>(); // `${from}>${to}` -> at
  private readonly duels = new Map<number, { with: number; until: number }>();
  private readonly flagged = new Set<number>();
  private readonly flagChangedAt = new Map<string, number>(); // character name, lowercase
  /** By character (finding 1708): the session a page reload ends is not the one that respawns. */
  private readonly duelDeaths = new Map<string, number>();
  private readonly wonAt = new Map<number, number>(); // finding 975: id -> when their opponent fell

  constructor(private readonly d: ConsentDeps) {}

  handleEvent(p: Player, name: string, value: LValue | undefined): boolean {
    const body = value instanceof Map ? value : undefined;
    const str = (k: string): string => { const v = body?.get(k); return typeof v === 'string' ? v : ''; };
    switch (name) {
      case 'DuelRequest': this.duel(p, str('name')); return true;
      case 'PvpFlag': this.flag(p, str('state')); return true;
      default: return false;
    }
  }

  consent(attackerId: number, victimId: number): Consent | undefined {
    const duel = this.duels.get(attackerId);
    if (duel && duel.with === victimId && this.d.now() < duel.until) return 'duel';
    const a = this.d.byId(attackerId), v = this.d.byId(victimId);
    if (a && v && ARENA.test(a.cellKey ?? '') && ARENA.test(v.cellKey ?? '')) return 'arena';
    if (this.flagged.has(attackerId) && this.flagged.has(victimId)) return 'flag';
    return undefined;
  }

  /** OT3-647: in a duel that is still running (/stuck is refused: no leaving a fight you agreed to). */
  inDuel(id: number): boolean {
    const duel = this.duels.get(id);
    return duel !== undefined && this.d.now() < duel.until;
  }

  /** Finding 2290: whom they are in a running duel with. */
  duelWith(id: number): number | undefined { return this.inDuel(id) ? this.duels.get(id)!.with : undefined; }

  /** OT3-525: everything consent() reads about `id` besides the two cells (the Arena): the duel
   *  partner and whether it is still running now, and the flag. pvp-pairs.ts re-asks a player's
   *  pairs when this changes, so it must change whenever consent() could answer differently. */
  stateKey(id: number): string {
    const duel = this.duels.get(id);
    return `${this.flagged.has(id) ? 'f' : ''}${duel ? `d${duel.with}${this.d.now() < duel.until ? '+' : '-'}` : ''}`;
  }

  /** Finding 969: take `id`'s duel off the books, and the partner's side of the same one. A duel that ran
   *  out stays here until then, and by now the partner may be in the next one: that is not ours. */
  private drop(id: number): { with: number; until: number } | undefined {
    const duel = this.duels.get(id);
    if (!duel) return undefined;
    this.duels.delete(id);
    if (this.duels.get(duel.with)?.with === id) this.duels.delete(duel.with);
    return duel;
  }

  private markDeath(id: number, now: number): void {
    for (const [k, at] of this.duelDeaths) if (now - at >= DUEL_DEATH_MS) this.duelDeaths.delete(k); // finding 350: bounded
    const charId = this.d.byId(id)?.charId;
    if (charId) this.duelDeaths.set(charId, now);
  }

  /** Idempotent: the pvp builtin calls it on PlayerDeath, respawn again when it resurrects. */
  diedInDuel(id: number): boolean {
    const now = this.d.now();
    const duel = this.drop(id);
    if (duel) {
      const me = this.d.byId(id), them = this.d.byId(duel.with);
      this.d.changed?.();
      if (now < duel.until) {
        this.markDeath(id, now);
        this.wonAt.set(duel.with, now);
        const text = msg('srv.pvp.duel_won', { winner: them?.name ?? msg('srv.who.someone'), loser: me?.name ?? msg('srv.who.someone_lc') });
        for (const p of [me, them]) if (p) this.d.tell(p, text);
        log('info', 'pvp.duel_won', { winner: them?.name, loser: me?.name });
      }
    }
    // Finding 975: the first death ends the duel, so a winner who fell to the same exchange (an arrow in the
    // air, a blow of the same moment) died an ordinary death, with its penalty.
    const won = this.wonAt.get(id);
    this.wonAt.delete(id);
    if (!duel && won !== undefined && now - won <= DUEL_DOUBLE_MS) {
      this.markDeath(id, now);
      log('info', 'pvp.duel_both_fell', { name: this.d.byId(id)?.name });
    }
    const at = this.duelDeaths.get(this.d.byId(id)?.charId ?? '');
    if (at !== undefined && now - at < DUEL_DEATH_MS) return true;
    return ARENA.test(this.d.byId(id)?.cellKey ?? '');
  }

  /** Leaving ends a duel (no winner) and drops the flag; the flag cooldown stays. */
  end(p: Player): void {
    const duel = this.drop(p.id);
    if (duel && this.d.now() < duel.until) {
      const them = this.d.byId(duel.with);
      if (them) this.d.tell(them, msg('srv.pvp.duel_left', { name: p.name }));
    }
    const was = duel !== undefined || this.flagged.has(p.id);
    this.flagged.delete(p.id);
    this.wonAt.delete(p.id); // finding 350: the session id is recycled
    if (was) this.d.changed?.();
    for (const k of this.asks.keys()) if (k.startsWith(`${p.id}>`) || k.endsWith(`>${p.id}`)) this.asks.delete(k);
  }

  /** OT3-159 staff: end their duel and drop their flag now; the flag cooldown restarts, so it
   *  cannot be turned back on for 5 minutes. What was ended, for the reply. */
  staffEnd(p: Player): { duel: boolean; flag: boolean } {
    const r = { duel: this.duels.has(p.id), flag: this.flagged.has(p.id) };
    this.end(p);
    this.flagChangedAt.set(p.name.toLowerCase(), this.d.now());
    if (r.duel || r.flag) this.d.tell(p, msg('srv.pvp.staff_end'));
    log('info', 'pvp.staff_end', { name: p.name, ...r });
    return r;
  }

  /** OT3-775: a refused challenge is a notice on the challenger's screen only; the server said
   *  nothing, so a harness FAIL could not tell a busy target (s873: both players in an open
   *  Social panel) from a lost request. Logged with why. */
  private refuse(p: Player, reason: string, line: Msg, target?: Player): void {
    log('info', 'pvp.duel_refused', { from: p.name, target: target?.name ?? null, reason });
    this.d.tell(p, line);
  }

  private duel(p: Player, name: string): void {
    const t = this.d.findByName(name);
    if (!t || t.id === p.id || !t.inWorld) return this.refuse(p, !t ? 'nobody' : t.id === p.id ? 'self' : 'offline', msg('srv.pvp.nobody'), t);
    if (!standTogether(p, t)) return this.refuse(p, 'too_far', msg('srv.pvp.too_far', { name: t.name }), t);
    // Finding 1707: a body waiting for its respawn fights nobody, and a duel begun over it ended at the
    // respawn: an ordinary death went into the books as one that was agreed to, without its penalty.
    if (this.d.dead?.(p.id) || this.d.dead?.(t.id)) return this.refuse(p, 'dead', msg('srv.pvp.busy', { name: t.name }), t);
    const now = this.d.now();
    // Finding 1706: an answer is not an ask. The challenger pressed Duel in the Social panel and still has it
    // open, which is what "busy" means: every quick yes was refused. The shield holds until they close it.
    const asked = this.asks.get(`${t.id}>${p.id}`);
    const answer = asked !== undefined && now - asked < DUEL_ASK_MS;
    if (!answer && this.d.busy?.(t.id)) return this.refuse(p, 'busy', msg('srv.pvp.busy', { name: t.name }), t);
    for (const x of [p, t]) {
      const busy = this.duels.get(x.id);
      if (busy && now < busy.until) {
        return x.id === p.id ? this.refuse(p, 'you_in_duel', msg('srv.pvp.you_in_duel'), t)
          : this.refuse(p, 'they_in_duel', msg('srv.pvp.they_in_duel', { name: t.name }), t);
      }
    }
    // OT3-571: a blocked pair, and a repeat challenge while one is pending, deliver nothing: each
    // ask was a "challenges you" line on the target's screen at the message rate. Same answer as
    // nobody-here, so a block is not announced (the log says blocked; it is the server's own).
    if (this.d.blocked?.(p, t)) return this.refuse(p, 'blocked', msg('srv.pvp.nobody'), t);
    const mine = this.asks.get(`${p.id}>${t.id}`);
    if (mine !== undefined && now - mine < DUEL_ASK_MS) return this.refuse(p, 'already_asked', msg('srv.pvp.already_asked', { name: t.name }), t);
    if (answer) {
      this.patience.answered(p.accountKey, t.accountKey);
      this.asks.delete(`${t.id}>${p.id}`);
      const until = now + DUEL_MAX_MS;
      this.duels.set(p.id, { with: t.id, until });
      this.duels.set(t.id, { with: p.id, until });
      for (const x of [p, t]) this.d.tell(x, msg('srv.pvp.duel_begins', { a: t.name, b: p.name }));
      log('info', 'pvp.duel_start', { a: t.name, b: p.name });
      this.d.changed?.();
      return;
    }
    if (this.d.friends?.(p.accountKey, t.accountKey) !== true) {
      if (this.patience.spent(p.accountKey, t.accountKey, now)) return this.refuse(p, 'unanswered', msg('srv.pvp.already_asked', { name: t.name }), t);
      this.patience.asked(p.accountKey, t.accountKey, now);
    }
    this.asks.set(`${p.id}>${t.id}`, now);
    this.d.tell(t, msg('srv.pvp.challenged_by', { name: p.name }));
    this.d.tell(p, msg('srv.pvp.challenged', { name: t.name }));
  }

  private flag(p: Player, state: string): void {
    const on = state === 'toggle' ? !this.flagged.has(p.id) : state === 'on';
    if (on === this.flagged.has(p.id)) return this.d.tell(p, msg(on ? 'srv.pvp.flag_already_on' : 'srv.pvp.flag_already_off'));
    if (!FLAG_PLACE.test(p.cellKey ?? '') || /^-?\d+,-?\d+$/.test(p.cellKey ?? '')) {
      return this.d.tell(p, msg('srv.pvp.flag_place'));
    }
    const key = p.name.toLowerCase();
    const now = this.d.now();
    const last = this.flagChangedAt.get(key);
    if (last !== undefined && now - last < FLAG_COOLDOWN_MS) {
      return this.d.tell(p, msg('srv.pvp.flag_cooldown', { min: Math.ceil((FLAG_COOLDOWN_MS - (now - last)) / 60_000) }));
    }
    this.flagChangedAt.set(key, now);
    if (on) this.flagged.add(p.id); else this.flagged.delete(p.id);
    this.d.changed?.();
    this.d.tell(p, msg(on ? 'srv.pvp.flag_on' : 'srv.pvp.flag_off'));
    log('info', 'pvp.flag', { name: p.name, on });
  }
}
