// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-275 / OT3-209: SYNTHETIC FACTS FOR A SOAK. TEST ONLY.
//
// The capacity soak (bots/soak.ts) drives protocol bots that never advance a quest, so no cell
// would ever be phased. With [phases] soakVariantsPerCell = N (> 0; refused at boot unless
// [login] allowHarnessAuth = true), every online character gets ONE synthetic fact in the cell
// it stands in: `disabled` on that cell's variant-th quest-disabled ref from the image's
// phase-tables/phase-refs.json (a real NPC the peer then holds once per phase), or on a
// placeholder ref when the cell has fewer such refs (the key and the tags still cost the peer
// a mask bit and a batch split; the ref itself does not exist). variant = hash(charId) mod N,
// so with k players in a cell about min(k, N) phases are active there.
//
// Nothing is written: the fact is merged into what the phase index and the viewer frames read,
// so stopping the server with the setting off leaves every character exactly as it was.
import { createHash } from 'node:crypto';
import { log } from '../log';
import type { CellFacts } from './facts';

/** Refs a quest turns off, per cell (lowercased cell key -> refKeys), from phase-refs.json. */
export function disabledRefsByCell(table: Record<string, Record<string, { ops?: string[] }>>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [cell, refs] of Object.entries(table)) {
    const keys = Object.keys(refs).filter((r) => (Array.isArray(refs[r]!.ops) ? refs[r]!.ops : []).some((o) => o === 'disable' || o === 'kill')).sort();
    if (keys.length) out.set(cell.toLowerCase(), keys);
  }
  return out;
}

export function soakVariant(charId: string, variants: number): number {
  return createHash('sha256').update(charId).digest().readUInt32BE(0) % variants;
}

/** The facts source wrapper: (charId, real facts) -> real facts plus the synthetic one.
 *  OT3-265: `table` is phase-refs.json IN THE WIRE'S KEY SPACE (ContentTable.phaseRefRows, re-keyed
 *  once the world's content list is adopted): read from disk, its keys name the scanner's file
 *  index (Morrowind.esm = 0, the wire's 1) and every synthetic fact landed on no real ref. Read
 *  per call (cached by identity), since the re-key comes after boot. */
export function soakFactsSource(variants: number, cellOf: (charId: string) => string | undefined,
  table: () => Record<string, Record<string, { ops?: unknown }>> | undefined):
  (charId: string, real: Record<string, CellFacts> | undefined) => Record<string, CellFacts> | undefined {
  let seen: unknown = null;
  let refs = new Map<string, string[]>();
  const current = (): Map<string, string[]> => {
    const t = table();
    if (t !== seen) {
      seen = t;
      refs = t ? disabledRefsByCell(t as Record<string, Record<string, { ops?: string[] }>>) : new Map();
      if (!t || refs.size === 0) log('warn', 'phase.soak_facts_no_table', { effect: 'placeholder refs only' });
    }
    return refs;
  };
  return (charId, real) => {
    const cell = cellOf(charId);
    if (cell === undefined) return real;
    const v = soakVariant(charId, variants);
    const list = current().get(cell.toLowerCase()) ?? [];
    const ref = v < list.length ? list[v]! : `c:${16_000_000 + v}:0`;
    return { ...real, [cell]: { ...real?.[cell], [ref]: { t: 'disabled' } } };
  };
}
