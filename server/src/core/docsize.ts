// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
//
// OT3-278 (state F10): HOW BIG A CHARACTER RECORD IS, AND WHICH PART. The caps per field allow a
// worst case of ~15 MB of JSON (facts 512 x 256, journalLog 5000, explored 8192 ...) with no
// total cap, and the whole doc is rewritten on each flush. This measures it per top-level
// section, feeds a histogram, and past a soft cap logs a warning and notes a moderation anomaly
// (`doc_size`, staff-visible) -- an alarm, never a refusal: the durability work owns the hard
// structure (facts in their own table).
import type { PlayerDoc } from '../persist/playerstore';
import { metrics } from '../metrics';
import { log } from '../log';

export interface DocSize { total: number; sections: Record<string, number> }

export function measureDoc(doc: PlayerDoc): DocSize {
  const sections: Record<string, number> = {};
  let total = 2;
  for (const [k, v] of Object.entries(doc)) {
    if (v === undefined) continue;
    const n = Buffer.byteLength(JSON.stringify(v) ?? '', 'utf8');
    sections[k] = n;
    total += n + k.length + 4;
  }
  return { total, sections };
}

/** Measures, records the metric, and warns past `softBytes` (0 = no warning). Returns the size. */
export function checkDocSize(doc: PlayerDoc, who: { charId: string; name: string; accountKey: string },
  softBytes: number, noteAnomaly?: (accountKey: string, kind: string) => void): DocSize {
  const size = measureDoc(doc);
  metrics.playerDocBytes.observe({ section: 'total' }, size.total);
  for (const [k, n] of Object.entries(size.sections)) metrics.playerDocBytes.observe({ section: k }, n);
  if (softBytes > 0 && size.total > softBytes) {
    const top = Object.entries(size.sections).sort((a, b) => b[1] - a[1]).slice(0, 4);
    log('warn', 'player.doc_large', { charId: who.charId, player: who.name, bytes: size.total, softBytes,
      largest: Object.fromEntries(top) });
    noteAnomaly?.(who.accountKey, 'doc_size');
  }
  return size;
}
