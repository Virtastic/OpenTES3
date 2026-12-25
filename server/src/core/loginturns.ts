// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// ONE LOGIN PER PASS OF THE LOOP (OT3-1063 finding 1634). A login is up to a tenth of a second of work in one piece (the
// character read, judged, repaired, sent). After a restart everybody comes back at once, and all the logins that had
// arrived ran one behind the other before a single other message was read: 200 of them stopped the world for whoever was
// inside for 4 to 16 s. They take turns now, in the order they came; between two of them the loop serves everybody else.
// The whole crowd is in no later. A login on its own waits for nothing but the end of the current pass.
import { guardedImmediate } from './beat';

const waiting: (() => void)[] = [];
let going = false;

function next(): void {
  waiting.shift()?.();
  if (waiting.length > 0) guardedImmediate('loginTurn', next); else going = false;
}

/** Resolves when it is this login's turn. */
export function loginTurn(): Promise<void> {
  return new Promise((ok) => {
    waiting.push(ok);
    if (!going) { going = true; guardedImmediate('loginTurn', next); }
  });
}
