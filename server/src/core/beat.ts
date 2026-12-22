// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1063 finding 706: THE TWO-SECOND BEAT, PASS BY PASS. A throw out of a timer callback is an
// uncaughtException, and main.ts ends the process on it: one row one sweep did not expect sent everybody
// to the reconnect screen, and again two seconds after the restart, as the row is saved. Each pass
// stands alone: the others run, the next beat tries it again, and a pass that keeps failing says so
// once a minute.

import { log } from '../log';
import { metrics } from '../metrics';

const SAY_EVERY_MS = 60_000;

export function beat(passes: Readonly<Record<string, () => void>>): () => void {
  const said = new Map<string, number>();
  return () => {
    for (const [pass, run] of Object.entries(passes)) {
      try { run(); } catch (err) {
        metrics.beatFailures.inc({ pass });
        const now = Date.now();
        if (now - (said.get(pass) ?? -Infinity) < SAY_EVERY_MS) continue;
        said.set(pass, now);
        log('error', 'server.beat_failed', { step: pass, error: String(err), stack: (err as Error)?.stack });
      }
    }
  };
}
