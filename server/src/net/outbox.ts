// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: the server half of the client's one-shot outbox (PROTOCOL.md "One-shot outbox").
//
// A one-shot progress event (a journal stage, a story global, a container take...) is sent once.
// A WebSocket that died without closing swallowed it, and the rejoin's sync then rolled the
// client back to the server's older state. The client now stamps each such event with `oseq`,
// a per-character counter, keeps it until acknowledged, and replays the un-acknowledged ones
// in order after any reconnect. The server applies each seq once, in order, and acks.
import type { PlayerDoc } from '../persist/playerstore';

export const OSEQ_KEY = 'oseq';

/** apply: the next one (or later, see gap). dup: already applied (a replay whose ack was lost).
 *  gap: later than the next one -- the client dropped events from a full outbox, or replayed out
 *  of order; applied anyway (the newest state is still the best one) and logged. */
export type OseqVerdict = 'apply' | 'dup' | 'gap';

export function admitOseq(applied: number, seq: number): OseqVerdict {
  if (seq <= applied) return 'dup';
  return seq === applied + 1 ? 'apply' : 'gap';
}

/** A usable stamp: a positive integer in the safe range. Anything else is ignored (the event is
 *  applied unstamped, as from an older client). */
export function validOseq(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
}

const MAX_INV_SRV = 512;

/** The server changed these record ids' counts in the doc itself (not from a declaration). */
export function markServerInv(doc: PlayerDoc, ids: Iterable<string>): void {
  const set = new Set(doc.invSrv ?? []);
  for (const id of ids) if (set.size < MAX_INV_SRV) set.add(id.toLowerCase());
  doc.invSrv = [...set];
}
