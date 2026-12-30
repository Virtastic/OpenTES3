// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-323: a staff restart WITH a warning (/restart <minutes> -- <reason>). One countdown at a
// time: it broadcasts at the start and at fixed marks (10, 5, 3, 2, 1 min, 30 s, 10 s), refuses
// new joins in the last 30 s with the retryable SHUTDOWN the sim-outage path uses, then runs the
// existing graceful path (server.ts `restart` = SIGTERM -> close(): disconnect SHUTDOWN, which
// parks resume tickets and downs, then the stores flush and resume.json / downed.json are
// written). The process exits 0; what brings it back is the supervisor: Docker's restart policy
// (unless-stopped) for a standalone world, the gateway's next dial for a gateway world
// (gateway/worlds.ts: a clean exit is not a crash, the next dial revives it). Either way the
// clients' SHUTDOWN redial lands them back in place.

import { msg, type Msg } from '../l10n';
import { log } from '../log';

export const RESTART_MARKS_MS = [10 * 60_000, 5 * 60_000, 3 * 60_000, 2 * 60_000, 60_000, 30_000, 10_000];
export const RESTART_REFUSE_JOINS_MS = 30_000;
export const MAX_RESTART_MINUTES = 120;

export interface RestartDeps {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(t: unknown): void;
  broadcast(m: Msg): void; // OT3-721: a coded server line
  /** The graceful path (server.ts restart -> SIGTERM -> close()). */
  restart(reason: string): void;
  /** OT3-3767: what could not be saved and a stop would lose, in words; undefined = nothing. */
  unsaved?(): string | undefined;
}

/** OT3-3767: "3 characters and 1 place", or undefined. */
export function unsavedWords(n: { characters: number; places: number } | undefined): string | undefined {
  const w = [[n?.characters ?? 0, 'character'], [n?.places ?? 0, 'place']].filter(([k]) => Number(k) > 0).map(([k, what]) => `${k} ${what}${k === 1 ? '' : 's'}`);
  return w.length ? w.join(' and ') : undefined;
}

export interface RestartPlan { at: number; reason: string; by: string; force?: boolean }

const span = (ms: number): Msg => (ms >= 60_000 ? msg('srv.time.min', { n: Math.round(ms / 60_000) }) : msg('srv.time.s', { n: Math.round(ms / 1000) }));

export class RestartCountdown {
  private plan: RestartPlan | undefined;
  private timers: unknown[] = [];

  constructor(private readonly deps: RestartDeps) {}

  get pending(): RestartPlan | undefined { return this.plan ? { ...this.plan } : undefined; }

  /** Start a countdown. False when one is already running (cancel it first). */
  start(ms: number, reason: string, by: string, force = false): boolean {
    if (this.plan) return false;
    const at = this.deps.now() + ms;
    this.plan = { at, reason, by, ...(force ? { force } : {}) };
    this.say(ms);
    for (const mark of RESTART_MARKS_MS) {
      if (mark >= ms) continue; // the start already announced this far out
      this.timers.push(this.deps.setTimer(() => this.say(mark), ms - mark));
    }
    this.timers.push(this.deps.setTimer(() => this.fire(), ms));
    return true;
  }

  cancel(): RestartPlan | undefined {
    const was = this.plan;
    if (!was) return undefined;
    for (const t of this.timers) this.deps.clearTimer(t);
    this.timers = [];
    this.plan = undefined;
    this.deps.broadcast(msg('srv.restart.cancelled', { by: 'the server' }) /* finding 2039: never who */);
    return was;
  }

  /** Server close(): drop the timers silently (the shutdown is already happening). */
  stop(): void {
    for (const t of this.timers) this.deps.clearTimer(t);
    this.timers = [];
  }

  /** The SHUTDOWN detail for a joiner in the last 30 s (retryable), else undefined. */
  refusal(): string | undefined {
    if (!this.plan || this.plan.at - this.deps.now() > RESTART_REFUSE_JOINS_MS) return undefined;
    return 'the server is restarting; you will be let in automatically in a minute';
  }

  private say(left: number): void {
    if (!this.plan) return;
    this.deps.broadcast(msg('srv.restart.in', { in: span(left), reason: this.plan.reason }));
  }

  private fire(): void {
    const p = this.plan;
    if (!p) return;
    // OT3-3767: saves began to fail while it counted. Not now: nobody has said that this may be lost.
    const lost = p.force ? undefined : this.deps.unsaved?.();
    if (lost) {
      log('error', 'server.restart_held', { unsaved: lost, by: p.by });
      this.cancel();
      return;
    }
    this.timers = [];
    this.deps.broadcast(msg('srv.restart.now'));
    this.deps.restart(`/restart by ${p.by}: ${p.reason}`);
  }
}
