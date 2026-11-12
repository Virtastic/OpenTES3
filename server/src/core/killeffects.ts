// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-292: A KILL'S SCRIPT CONSEQUENCES ARE THE KILLER'S (with [sharing] scriptClasses OFF).
//
// With the class table off every engine runs every MWScript. An NPC dies on the sim peer and
// every client that sees its puppet die runs that NPC's local script, where `OnDeath` reads 1:
// each bystander's own engine writes the journal stage / story global the death reaches, for a
// kill they did not make (the ON-mode grant in mwscript OpOnDeath is skipped for a script that
// is not Client-class, and with the table off none is). No engine change fixes that for Monday,
// so the server judges what a client reports:
//
//   A client's JournalEntry (quest, index) or story GlobalVarUpdate is KILL-REACHED when an
//   actor whose death the game data links to it (story-kills.json for stages; an OnDeath script
//   attached to the actor writing that global, script-classes.json) died within WINDOW_MS in a
//   cell the reporter can see. It is the reporter's own when the death names no killer (a guard,
//   a fall: the witness rule worldstate actorDeath already applies to the kill tally), when the
//   reporter is the killer, or a party member of the killer the OT3-90 party-credit rule would
//   credit (quests.ts creditEligible: online, co-present, at the keyboard). Anyone else is a
//   BYSTANDER.
//
// [sharing] killEffectCheck: off | observe (default: count + log, apply anyway) | enforce (the
// bystander's report is not applied to their character). Observe first: the killer is the
// finishing blow's avatar, so a co-fighter outside the killer's party is a bystander here.
import { log } from '../log';
import { metrics } from '../metrics';
import { cellsVisible } from './movement';
import type { Player } from './players';

export type KillEffectMode = 'off' | 'observe' | 'enforce';

export interface KillEffectsCtx {
  mode(): KillEffectMode;
  isKillStage(actor: string, quest: string, index: number): boolean;
  isKillGlobal(actor: string, name: string): boolean;
  /** OT3-319: does an OnDeath script on `actor` give the player an item / faction / topic effect? */
  isKillEffect?(actor: string, kind: 'item' | 'faction' | 'topic'): boolean;
  /** OT3-319: is this player in a conversation, or just out of one? Its effects are its own. */
  talking?(p: Player): boolean;
  /** The killer's party members this reporter shares the kill with (OT3-90 rule). */
  sharesKill(killerId: number, reporter: Player): boolean;
  /** OT3-319: is this id an online human (not the sim peer, not a bot)? ActorDeath's
   *  killerPlayerId is the reporting HOLDER (actors.lua ownIdFn), so a peer-held NPC's death
   *  names the peer: that is no killer at all. Unset (tests) = every id is a human. */
  isHuman?(id: number): boolean;
}

interface Death { recordId: string; cellKey: string; killerId?: number; at: number }

export class KillEffects {
  static WINDOW_MS = 15_000;
  private static readonly MAX = 256;
  private deaths: Death[] = [];

  constructor(private readonly ctx: KillEffectsCtx) {}

  /** worldstate onKill: one call per death (shared or a variant's). */
  noteKill(kill: { recordId: string; cellKey: string; killerId?: number }, now = Date.now()): void {
    if (this.ctx.mode() === 'off') return;
    this.prune(now);
    this.deaths.push({ recordId: kill.recordId.toLowerCase(), cellKey: kill.cellKey, ...(kill.killerId !== undefined ? { killerId: kill.killerId } : {}), at: now });
    if (this.deaths.length > KillEffects.MAX) this.deaths.splice(0, this.deaths.length - KillEffects.MAX);
  }

  /** The recent death this kill-linked report belongs to, attributed to someone else; undefined = the reporter's own. */
  private foreignKill(reporter: Player, linked: (actor: string) => boolean, now: number): Death | undefined {
    this.prune(now);
    let own = false, foreign: Death | undefined;
    for (const d of this.deaths) {
      if (!linked(d.recordId) || !cellsVisible(reporter.cellKey, d.cellKey)) continue;
      if (d.killerId === undefined || d.killerId === reporter.id || this.ctx.sharesKill(d.killerId, reporter)) own = true;
      else foreign ??= d;
    }
    return own ? undefined : foreign;
  }

  /** true = apply the report; false = enforce refused it. Humans only (the peer has its own rule). */
  allowJournal(reporter: Player, quest: string, index: number, now = Date.now()): boolean {
    if (reporter.system === true || this.ctx.mode() === 'off' || this.deaths.length === 0) return true;
    const d = this.foreignKill(reporter, (a) => this.ctx.isKillStage(a, quest, index), now);
    return d === undefined || this.flag(reporter, 'journal', `${quest}:${index}`, d);
  }

  allowGlobal(reporter: Player, name: string, now = Date.now()): boolean {
    if (reporter.system === true || this.ctx.mode() === 'off' || this.deaths.length === 0) return true;
    const d = this.foreignKill(reporter, (a) => this.ctx.isKillGlobal(a, name), now);
    return d === undefined || this.flag(reporter, 'global', name, d);
  }

  /** OT3-319: an item grant (ItemGain why="script"), faction change or topic a bystander's own
   *  engine reports inside the window of a death whose OnDeath script gives that kind of effect.
   *  Not while the reporter is talking (a dialogue result is theirs). true = apply; items are
   *  only ever counted (nothing can be taken back server-side). */
  allowEffect(reporter: Player, kind: 'item' | 'faction' | 'topic', what: string, now = Date.now()): boolean {
    if (reporter.system === true || this.ctx.mode() === 'off' || this.deaths.length === 0 || !this.ctx.isKillEffect) return true;
    if (this.ctx.talking?.(reporter) === true) return true;
    const d = this.foreignKill(reporter, (a) => this.ctx.isKillEffect!(a, kind), now);
    return d === undefined || this.flag(reporter, kind, what, d);
  }

  /** OT3-319: does witness `p`'s own kill tally (GetDeadCount, Dead filters) count this death?
   *  Yes for a death no human is named for (a guard, a fall: every witness, as before), the
   *  killer, a party member sharing the kill and an assist; a bystander is counted (observe) or
   *  not credited (enforce). Off: every witness. */
  tallyCredit(p: Player, kill: { recordId: string; cellKey: string; killerId?: number }): boolean {
    const mode = this.ctx.mode();
    if (mode === 'off' || p.system === true || kill.killerId === undefined || kill.killerId === p.id) return true;
    if (this.ctx.isHuman && !this.ctx.isHuman(kill.killerId)) return true; // the holder, not a killer
    if (this.ctx.sharesKill(kill.killerId, p)) return true;
    return this.flag(p, 'tally', kill.recordId, { ...kill, at: Date.now() });
  }

  /** The killer of a recent death linked to this stage (the peer's unattributed journal). */
  killerOfStage(quest: string, index: number, now = Date.now()): { found: boolean; killerId?: number; cellKey?: string } {
    this.prune(now);
    for (let i = this.deaths.length - 1; i >= 0; i--) {
      const d = this.deaths[i]!;
      if (this.ctx.isKillStage(d.recordId, quest, index)) return { found: true, cellKey: d.cellKey, ...(d.killerId !== undefined ? { killerId: d.killerId } : {}) };
    }
    return { found: false };
  }

  private flag(reporter: Player, kind: 'journal' | 'global' | 'item' | 'faction' | 'topic' | 'tally', what: string, d: Death): boolean {
    const mode = this.ctx.mode();
    metrics.killEffectBystander.inc({ kind, mode });
    log('info', 'quest.kill_effect_bystander', { from: reporter.name, kind, what, actor: d.recordId, cellKey: d.cellKey, killerId: d.killerId, mode });
    return mode !== 'enforce';
  }

  private prune(now: number): void {
    let i = 0;
    while (i < this.deaths.length && now - this.deaths[i]!.at > KillEffects.WINDOW_MS) i++;
    if (i > 0) this.deaths.splice(0, i);
  }
}
