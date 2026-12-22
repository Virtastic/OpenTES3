// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1063 findings 706 and 568: A TIMER MUST NOT END THE WORLD. A throw out of a timer callback is an
// uncaughtException (a rejected promise it left alone an unhandledRejection), and main.ts ends the process on
// either: one row one sweep did not expect sent everybody to the reconnect screen, and again after the
// restart, as the row is saved. Every timer of the server goes through here (timerguard.test.ts reads the
// source for one that does not). A pass that throws is counted, says so once a minute, and is tried again at
// its next beat; the others run.
//
// WHERE GOING ON IS WORSE THAN A RESTART. A few passes the world stands still without (movement, the
// simulator's anchors and its health): `vital`. One that has failed at every try for VITAL_MS is let
// through to main.ts, which saves and restarts. Not in a process younger than FRESH_MS: there the last
// restart did not cure it, and a world that restarts every half minute is worse than one with a dead pass.
// What is half-written on disk is not this file's: every write is a transaction, and a write that fails
// leaves its rows marked for the next sweep (persist/playerstore.ts stageOr, cellstore.ts writeKey).

import { log } from '../log';
import { metrics } from '../metrics';

const SAY_EVERY_MS = 60_000;
/** Test seams. */
export const guardTuning = { VITAL_MS: 30_000, FRESH_MS: 600_000, now: (): number => performance.now() };

const said = new Map<string, number>();

/** `fn` failed: counted, and logged once a minute per name. */
function failed(name: string, err: unknown): void {
  metrics.beatFailures.inc({ pass: name });
  const now = guardTuning.now();
  if (now - (said.get(name) ?? -Infinity) < SAY_EVERY_MS) return;
  said.set(name, now);
  log('error', 'server.beat_failed', { step: name, error: String(err), stack: (err as Error)?.stack });
}

/** A vital pass given up on: through every guard to main.ts. */
class DeadPass extends Error {
  constructor(name: string, err: unknown) {
    super(`${name}: ${String(err)}`);
    this.stack = (err as Error)?.stack ?? this.stack;
  }
}

/** `fn` that never throws, nor leaves a rejected promise behind. */
export function guarded<A extends unknown[]>(name: string, fn: (...a: A) => unknown, vital = false): (...a: A) => void {
  let since: number | undefined; // of the first failure of an unbroken row
  return (...a) => {
    try {
      const r = fn(...a);
      if (r instanceof Promise) r.catch((err: unknown) => failed(name, err));
      since = undefined;
    } catch (err) {
      if (err instanceof DeadPass) throw err;
      failed(name, err);
      const now = guardTuning.now();
      since ??= now;
      if (!vital || now - since < guardTuning.VITAL_MS || now < guardTuning.FRESH_MS) return;
      log('error', 'server.vital_pass_dead', { step: name, forMs: Math.round(now - since) });
      throw new DeadPass(name, err);
    }
  };
}

/** One timer, several passes: each stands alone. */
export function beat(passes: Readonly<Record<string, () => unknown>>, vital: readonly string[] = []): () => void {
  const runs = Object.entries(passes).map(([name, fn]) => guarded(name, fn, vital.includes(name)));
  return () => {
    let dead: { err: unknown } | undefined;
    for (const run of runs) try { run(); } catch (err) { dead ??= { err }; }
    if (dead) throw dead.err;
  };
}

export function guardedInterval(name: string, fn: () => unknown, ms: number, vital = false): NodeJS.Timeout {
  return setInterval(guarded(name, fn, vital), ms);
}
export function guardedTimeout(name: string, fn: () => unknown, ms: number): NodeJS.Timeout {
  return setTimeout(guarded(name, fn), ms);
}
export function guardedImmediate(name: string, fn: () => unknown): NodeJS.Immediate {
  return setImmediate(guarded(name, fn));
}
export function guardedMicrotask(name: string, fn: () => unknown): void {
  queueMicrotask(guarded(name, fn));
}
