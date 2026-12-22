// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 1383): WHAT THE SERVER TOOK OUT OF A SPELLBOOK, until the page has said so too. A friend's cure, or the
// cure of a stage they were credited with, can go into a line that is dead. The page that comes back keeps its own book over
// the record's (finding 556), so it named the disease as something new, and the record had it again. The record
// lists such ids (`spellsGone`, lower case); the page takes them off and its next book report ends the entry.
import type { PlayerDoc } from '../persist/playerstore';

const MAX_GONE = 64;

export function bookTaken(doc: PlayerDoc, ids: readonly string[]): void {
  if (ids.length > 0) doc.spellsGone = [...new Set([...(doc.spellsGone ?? []), ...ids.map((s) => s.toLowerCase())])].slice(-MAX_GONE);
}
/** Said by the page, or in the book again (caught once more). */
export function bookSettled(doc: PlayerDoc, ids: readonly string[]): void {
  if (!doc.spellsGone || ids.length === 0) return;
  const said = new Set(ids.map((s) => s.toLowerCase()));
  doc.spellsGone = doc.spellsGone.filter((s) => !said.has(s));
  if (doc.spellsGone.length === 0) delete doc.spellsGone;
}
