// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-386: PICKPOCKETING A PEER-OWNED NPC IS ROLLED BY THE PEER.
//
// A pickpocket is the Container window on a LIVE actor. The thief's engine rolls detection
// (mwmechanics/pickpocket.cpp) against its PUPPET of the NPC, whose stats are only a mirror, and a
// modified client simply never rolls: every take it reports is "undetected". Each take it does
// report is a ContainerOpRequest that objects.lua marks `pick = true` (the watch knows the window
// was a Container on a live actor, not a Barter). For those takes the server asks the HOLDER of
// the cell (the sim peer, which owns the real NPC and the thief's avatar) to roll the same formula
// with the authoritative stats:
//
//   server -> holder  PickpocketRoll    {ref|net, cellKey, vphase?, by = thief id, itemId, n, rollId}
//   holder -> server  PickpocketVerdict {rollId, detected = bool, chance = 0..100}  (or unrolled = true)
//
// scripts/mp/pickpocket.lua is the holder's half: thief = the reporter's avatar, victim = the
// actor, valueTerm = 10 * fPickPocketMod * value * n, exactly Pickpocket::pick.
//
// MODES ([limits] pickpocketCheck, docs/PLAYTEST-OPS.md "Checks"):
//   observe (default) -- the take goes through at once; the verdict is counted and logged
//                        (omwmp_pickpocket_checks_total). Two honest rolls disagree by chance, so
//                        read the per-character tally (`world.pickpocket_tally`: takes, detected,
//                        expected successes) rather than single lines.
//   enforce           -- the take waits for the verdict (at most TIMEOUT_MS) and is refused
//                        ('detected') when the peer's roll says the NPC noticed. No holder, a
//                        peer that cannot resolve the actor or avatar, or a timeout: the take
//                        goes through (counted 'unrolled') -- availability over strictness.
//   off               -- nothing is asked.
// The consequences of being noticed (bounty, hostility) stay the client's crime path for now; the
// refusal only keeps the item with the NPC.

import { str, type LTable, type JsLike } from '../proto/lser';
import { objRefToJs, type ObjRef } from '../proto/ref';
import { metrics } from '../metrics';
import { log } from '../log';
import type { Player } from './players';
import { guardedTimeout } from './beat';

export type PickpocketMode = 'off' | 'observe' | 'enforce';
export type PickVerdict = 'clear' | 'detected' | 'unrolled';

export interface PickpocketDeps {
  holderOf(cellKey: string): number | undefined;
  player(id: number): Player | undefined;
  /** OT3-271: the variant of the ref the thief's world reaches, if any. */
  variantRoute?(p: Player, cellKey: string, refKey: string): string | undefined;
  schedule?(fn: () => void, ms: number): { cancel(): void };
}

interface Pending {
  holderId: number;
  thief: string;
  charId: string;
  resolve: (v: PickVerdict) => void;
  cancel: () => void;
}

interface Tally { takes: number; detected: number; expected: number; loggedAt: number }

const MAX_RECORD_ID = 64;

export class PickpocketRolls {
  static TIMEOUT_MS = 1500;
  static MAX_PENDING = 256;
  /** OT3-585: one thief's rolls in flight at once (a real hand takes one item per click). */
  static MAX_PENDING_PER_THIEF = 8;
  /** Tally lines: one per character per this many verdicts. */
  static TALLY_EVERY = 10;

  mode: PickpocketMode = 'observe';
  private seq = 0;
  private readonly pending = new Map<number, Pending>();
  private readonly tallies = new Map<string, Tally>();

  constructor(private readonly deps: PickpocketDeps) {}

  /** Ask the holder of `cellKey` to roll the thief's take of `n` x `itemId` from `ref`. */
  roll(thief: Player, ref: ObjRef, cellKey: string, itemId: string, n: number): Promise<PickVerdict> {
    if (this.mode === 'off') return Promise.resolve('unrolled');
    const holderId = this.deps.holderOf(cellKey);
    const holder = holderId === undefined ? undefined : this.deps.player(holderId);
    // OT3-585: one thief's flood fills only their own share of the pending table, so it cannot
    // make everyone else's rolls 'unrolled'. Their own takes past it count as seen.
    let mine = 0;
    for (const p of this.pending.values()) if (p.charId === thief.charId) mine++;
    if (mine >= PickpocketRolls.MAX_PENDING_PER_THIEF) {
      metrics.pickpocketChecks.inc({ result: 'flood' });
      log('info', 'world.pickpocket_flood', { thief: thief.name, cellKey, key: ref.key, itemId, pending: mine });
      return Promise.resolve('detected');
    }
    if (!holder || holder.system !== true || holderId === thief.id || this.pending.size >= PickpocketRolls.MAX_PENDING) {
      metrics.pickpocketChecks.inc({ result: 'unrolled' });
      log('info', 'world.pickpocket_unrolled', { thief: thief.name, cellKey, key: ref.key, itemId, why: holder ? 'busy' : 'no_holder' });
      return Promise.resolve('unrolled');
    }
    const rollId = ++this.seq;
    const vphase = this.deps.variantRoute?.(thief, cellKey, ref.key);
    return new Promise<PickVerdict>((resolve) => {
      const timeout = (): void => {
        if (!this.pending.delete(rollId)) return;
        metrics.pickpocketChecks.inc({ result: 'unrolled' });
        log('warn', 'world.pickpocket_unrolled', { thief: thief.name, cellKey, key: ref.key, itemId, why: 'timeout' });
        resolve('unrolled');
      };
      const timer = this.deps.schedule ? this.deps.schedule(timeout, PickpocketRolls.TIMEOUT_MS) : (() => {
        const t = guardedTimeout('pickpocket', timeout, PickpocketRolls.TIMEOUT_MS);
        (t as { unref?: () => void }).unref?.();
        return { cancel: () => clearTimeout(t) };
      })();
      this.pending.set(rollId, { holderId: holder.id, thief: thief.name, charId: thief.charId, resolve, cancel: () => timer.cancel() });
      const body: Record<string, JsLike> = { ...objRefToJs(ref), cellKey, by: thief.id, itemId, n, rollId };
      if (vphase !== undefined) body.vphase = vphase;
      holder.peer.sendEvent('PickpocketRoll', body);
    });
  }

  /** PickpocketVerdict from the holder. True when the body was one of ours (even if stale). */
  onVerdict(from: Player, body: LTable): boolean {
    const rollId = body.get('rollId');
    if (typeof rollId !== 'number') return false;
    const p = this.pending.get(rollId);
    if (!p || from.system !== true || from.id !== p.holderId) return false;
    this.pending.delete(rollId);
    p.cancel();
    if (body.get('unrolled') === true) {
      metrics.pickpocketChecks.inc({ result: 'unrolled' });
      log('info', 'world.pickpocket_unrolled', { thief: p.thief, why: str(body.get('why'), MAX_RECORD_ID) ?? 'peer' });
      p.resolve('unrolled');
      return true;
    }
    const detected = body.get('detected') === true;
    const c = body.get('chance');
    const chance = typeof c === 'number' && Number.isFinite(c) ? Math.max(0, Math.min(100, c)) : undefined;
    this.tally(p, detected, chance);
    p.resolve(detected ? 'detected' : 'clear');
    return true;
  }

  /** Count a verdict as it is used: `refused` = the take was refused for it (enforce). */
  noteOutcome(v: PickVerdict, refused: boolean): void {
    if (v === 'clear') metrics.pickpocketChecks.inc({ result: 'clear' });
    else if (v === 'detected') metrics.pickpocketChecks.inc({ result: refused ? 'detected_refused' : 'detected_observed' });
  }

  private tally(p: Pending, detected: boolean, chance: number | undefined): void {
    if (!p.charId) return;
    let t = this.tallies.get(p.charId);
    if (!t) {
      if (this.tallies.size >= 4096) this.tallies.clear();
      t = { takes: 0, detected: 0, expected: 0, loggedAt: 0 };
      this.tallies.set(p.charId, t);
    }
    t.takes++;
    if (detected) t.detected++;
    if (chance !== undefined) t.expected += chance / 100;
    log(detected ? 'info' : 'debug', 'world.pickpocket_roll', { thief: p.thief, detected, chance: chance ?? null, mode: this.mode });
    // Every reported take was undetected on the thief's own engine; the peer's expected
    // success count says how many of them an honest roll would have allowed.
    if (t.takes - t.loggedAt >= PickpocketRolls.TALLY_EVERY) {
      t.loggedAt = t.takes;
      log('info', 'world.pickpocket_tally', { thief: p.thief, charId: p.charId, takes: t.takes, detected: t.detected, expected: Math.round(t.expected * 10) / 10 });
    }
  }

  /** Pending rolls (tests, /status). */
  get pendingCount(): number { return this.pending.size; }
}
