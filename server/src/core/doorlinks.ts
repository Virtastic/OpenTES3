// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-388 (decision OT3-426): which cell a load door leads to, so an interior entry can be checked.
//
// door-links.json (tools/door-links.mjs, part of every table set: tools/build-tables.sh) lists,
// for each cell, the cells its doors lead to, plus the cells a travel service can drop you in.
// A cell change is judged against it in OBSERVE mode ([limits] doorLinkCheck): a change from a
// cell to one it has no door to, with no cast, conversation, respawn or staff move behind it, is
// counted (omwmp_refused_total{check="door_link"}) and let through. Enforcing waits for one
// playtest's counters to show no false refusals. A cell the table does not know (mod content,
// or no table at all) is never judged.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { log } from '../log';

export const DOOR_LINKS_FILE = 'door-links.json';

export type DoorVerdict = 'linked' | 'travel' | 'unlisted' | 'unlinked';

export class DoorLinks {
  private readonly links = new Map<string, Set<string>>();
  private readonly travel = new Set<string>();
  private readonly known = new Set<string>();

  constructor(doc: { links?: Record<string, string[]>; travel?: string[] }) {
    for (const [from, tos] of Object.entries(doc.links ?? {})) {
      if (!Array.isArray(tos)) continue;
      const set = new Set(tos.filter((t): t is string => typeof t === 'string').map((t) => t.toLowerCase()));
      this.links.set(from.toLowerCase(), set);
      this.known.add(from.toLowerCase());
      for (const t of set) this.known.add(t);
    }
    for (const t of doc.travel ?? []) if (typeof t === 'string') { this.travel.add(t.toLowerCase()); this.known.add(t.toLowerCase()); }
  }

  get size(): number { return this.links.size; }

  /** The table in `dir`, or undefined (absent or unreadable: the check then judges nothing). */
  static load(dir: string): DoorLinks | undefined {
    const p = join(dir, DOOR_LINKS_FILE);
    if (!existsSync(p)) return undefined;
    try {
      const t = new DoorLinks(JSON.parse(readFileSync(p, 'utf8')) as { links?: Record<string, string[]>; travel?: string[] });
      log('info', 'content_table.door_links', { cells: t.size, travel: t.travel.size });
      return t;
    } catch (err) {
      log('error', 'content_table.bad_door_links', { file: p, error: String(err) });
      return undefined;
    }
  }

  /** How a change from `from` to `to` stands against the door table. */
  verdict(from: string, to: string): DoorVerdict {
    const f = from.toLowerCase(), t = to.toLowerCase();
    if (!this.known.has(f) || !this.known.has(t)) return 'unlisted';
    if (this.links.get(f)?.has(t)) return 'linked';
    if (this.travel.has(t)) return 'travel';
    return 'unlinked';
  }
}
