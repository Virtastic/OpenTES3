// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-91: helping must pay. When a partied player reaches a quest stage and a co-present
// partner gets nothing from the party quest credit (not on that quest at all: another
// faction's; or already past the stage), that partner is a HELPER and is paid gold from the
// server instead. A higher-level mentor helping a sprout gets a small bonus on top. Every
// payout is a row in the item ledger (trades.db) so "who was paid what" is answerable, and a
// per-character daily cap keeps two alts from farming it.
// Skill gain while partied (Morrowind has no kill XP) is the client's: social.lua scales the
// engine's skill-gain by PARTY_SKILL_GAIN while in a party of two or more.
// ponytail: flat amounts, not scaled by quest value; tune HELPER_GOLD once there is data.

import { msg, type Msg } from '../l10n';
import type { Player } from './players';
import type { LedgerEntry } from './trade';
import { GOLD_ID } from './economy';
import { MENTOR_MIN_LEVEL, NOVICE_MAX_LEVEL } from './chat';
import { log } from '../log';

export const HELPER_GOLD = 40;
export const MENTOR_BONUS_GOLD = 20;
export const HELPER_DAILY_CAP = 600;
export const PARTY_SKILL_GAIN = 1.15; // mirrored in social.lua
const DAY_MS = 24 * 60 * 60_000;
/** OT3-294: a hold revive pays half a helped stage, once per pair per 10 minutes. */
export const REVIVE_GOLD = 20;
export const REVIVE_CREDIT_MS = 10 * 60_000;
/** Finding 1797: a step several of a party reach within this time is one step helped with. */
export const STEP_TOGETHER_MS = 10 * 60_000;

export interface HelperDeps {
  now(): number;
  levelOf(p: Player): number;
  /** false for a staff-revoked mentor. */
  mentorOk(p: Player): boolean;
  /** Put gold on the helper (AdminGive-style client add) with a line the player reads. */
  give(p: Player, gold: number, note: Msg): void; // OT3-721: a coded line
  ledger(e: LedgerEntry): void;
  /** Ledger rows of server:helper payouts since `ts`. The paid set, revive pairs and daily
   *  caps were in memory only, so every restart reset the 600/day cap; they are rebuilt from
   *  the ledger at construction. Absent = start empty (tests). */
  history?(ts: number): LedgerEntry[];
  /** Finding 1797 ([rules] helperGold = "step"): a step is paid once, not once for every friend who reaches it. */
  oncePerStep?(): boolean;
}

export class HelperRewards {
  private readonly paid = new Set<string>();
  private readonly revived = new Map<string, number>();
  private readonly daily = new Map<string, { since: number; gold: number }>();
  /** Finding 1797: helper:quest:stage -> when it was paid last. */
  private readonly steps = new Map<string, number>();
  private seq = 0;

  constructor(private readonly d: HelperDeps) {
    const now = d.now();
    for (const e of d.history?.(now - DAY_MS) ?? []) {
      if (e.a.char !== 'server:helper') continue;
      const gold = e.a.gave.find((g) => g.id === GOLD_ID)?.n ?? 0;
      const day = this.daily.get(e.b.char);
      if (!day) this.daily.set(e.b.char, { since: e.ts, gold });
      else day.gold += gold;
      if (e.key?.startsWith('revive:')) this.revived.set(e.key.slice(7), e.ts);
      else if (e.key) { this.paid.add(e.key); this.steps.set(e.key.slice(e.key.indexOf('>') + 1).toLowerCase(), e.ts); }
    }
  }

  /** Returns the gold paid (0 = nothing: repeat, capped). */
  reward(writer: Player, helper: Player, questId: string, idx: number): number {
    const key = `${writer.charId}>${helper.charId}:${questId}:${idx}`;
    if (this.paid.has(key)) return 0;
    const now = this.d.now(), step = `${helper.charId}:${questId}:${idx}`.toLowerCase();
    if (this.d.oncePerStep?.() === true && now - (this.steps.get(step) ?? -Infinity) < STEP_TOGETHER_MS) return 0;
    let gold = HELPER_GOLD;
    const mentor = this.d.levelOf(helper) >= MENTOR_MIN_LEVEL && this.d.levelOf(writer) < NOVICE_MAX_LEVEL
      && this.d.mentorOk(helper);
    if (mentor) gold += MENTOR_BONUS_GOLD;
    let day = this.daily.get(helper.charId);
    if (!day || now - day.since >= DAY_MS) { day = { since: now, gold: 0 }; this.daily.set(helper.charId, day); }
    if (day.gold + gold > HELPER_DAILY_CAP) return 0;
    day.gold += gold;
    // ponytail: one entry per helped stage ever; prune when it passes 20k (a restart also clears it).
    if (this.paid.size > 20_000) this.paid.clear();
    this.paid.add(key);
    if (this.steps.size > 20_000) this.steps.clear();
    this.steps.set(step, now);
    this.d.ledger({
      id: 0, ts: now, reason: `helper reward: ${questId}@${idx}${mentor ? ' +mentor' : ''}`, key,
      a: { char: 'server:helper', name: 'helper reward', gave: [{ id: GOLD_ID, n: gold }] },
      b: { char: helper.charId, name: helper.name, gave: [] },
    });
    this.d.give(helper, gold, msg(mentor ? 'srv.helper.stage_mentor' : 'srv.helper.stage', { name: writer.name, gold }));
    this.seq++;
    log('info', 'party.helper_reward', { helper: helper.name, writer: writer.name, questId, index: idx, gold, mentor });
    return gold;
  }

  /** OT3-294: a completed hold revive. Once per (rescuer, rescued) pair per REVIVE_CREDIT_MS,
   *  under the same daily cap and ledger as the quest helper reward. Returns the gold paid. */
  reviveReward(rescued: Player, helper: Player): number {
    const now = this.d.now();
    const key = `${helper.charId}>${rescued.charId}`;
    const last = this.revived.get(key);
    if (last !== undefined && now - last < REVIVE_CREDIT_MS) return 0;
    let day = this.daily.get(helper.charId);
    if (!day || now - day.since >= DAY_MS) { day = { since: now, gold: 0 }; this.daily.set(helper.charId, day); }
    if (day.gold + REVIVE_GOLD > HELPER_DAILY_CAP) return 0;
    day.gold += REVIVE_GOLD;
    if (this.revived.size > 20_000) this.revived.clear();
    this.revived.set(key, now);
    this.d.ledger({
      id: 0, ts: now, reason: `helper reward: revived ${rescued.name}`, key: `revive:${key}`,
      a: { char: 'server:helper', name: 'helper reward', gave: [{ id: GOLD_ID, n: REVIVE_GOLD }] },
      b: { char: helper.charId, name: helper.name, gave: [] },
    });
    this.d.give(helper, REVIVE_GOLD, msg('srv.helper.revived', { name: rescued.name, gold: REVIVE_GOLD }));
    this.seq++;
    log('info', 'party.revive_reward', { helper: helper.name, rescued: rescued.name, gold: REVIVE_GOLD });
    return REVIVE_GOLD;
  }

  /** Test seam. */
  count(): number { return this.seq; }
}
