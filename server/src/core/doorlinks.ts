// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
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

/** OT3-578: exterior cells beyond the outermost door the content has that a player may still
 *  stand in (open sea, the edge of the map). */
export const EXTERIOR_MARGIN = 10;

const EXTERIOR_KEY = /^-?\d+,-?\d+$/;

export type DoorVerdict = 'linked' | 'travel' | 'unlisted' | 'unlinked';

export class DoorLinks {
  private readonly links = new Map<string, Set<string>>();
  private readonly travel = new Set<string>();
  private readonly known = new Set<string>();
  /** OT3-578: the span of the exterior grid keys the table names (doors in or out). */
  private grid: { minX: number; maxX: number; minY: number; maxY: number } | undefined;

  constructor(doc: { links?: Record<string, string[]>; travel?: string[] }) {
    for (const [from, tos] of Object.entries(doc.links ?? {})) {
      if (!Array.isArray(tos)) continue;
      const set = new Set(tos.filter((t): t is string => typeof t === 'string').map((t) => t.toLowerCase()));
      this.links.set(from.toLowerCase(), set);
      this.known.add(from.toLowerCase());
      for (const t of set) this.known.add(t);
    }
    for (const t of doc.travel ?? []) if (typeof t === 'string') { this.travel.add(t.toLowerCase()); this.known.add(t.toLowerCase()); }
    for (const k of this.known) {
      const m = /^(-?\d+),(-?\d+)$/.exec(k);
      if (!m) continue;
      const x = parseInt(m[1]!, 10), y = parseInt(m[2]!, 10);
      const g = this.grid ??= { minX: x, maxX: x, minY: y, maxY: y };
      g.minX = Math.min(g.minX, x); g.maxX = Math.max(g.maxX, x);
      g.minY = Math.min(g.minY, y); g.maxY = Math.max(g.maxY, y);
    }
  }

  /** OT3-578: a cell the table names (any door to or from it, or a travel stop). */
  knows(cellKey: string): boolean { return this.known.has(cellKey.toLowerCase()); }

  /** OT3-578: may an exterior at grid (x, y) exist? Inside the table's exterior span plus
   *  `margin` cells (the coast and the sea around the last door). undefined = the table names no
   *  exterior, so nothing can be said. */
  exteriorInRange(x: number, y: number, margin = EXTERIOR_MARGIN): boolean | undefined {
    const g = this.grid;
    if (!g) return undefined;
    return x >= g.minX - margin && x <= g.maxX + margin && y >= g.minY - margin && y <= g.maxY + margin;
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

  /**
   * OT3-501: the exterior cell an interior is entered from, by the content's own doors: the
   * nearest exterior over the door graph (either direction, at most `maxDepth` doors: a cellar
   * under a shop under a town), the smallest key among equals so the answer never changes.
   * undefined = an exterior, a cell the table does not know, or an interior with no way out in
   * reach (a travel-only cell).
   */
  exteriorOf(cellKey: string, maxDepth = 4): string | undefined {
    const start = cellKey.toLowerCase();
    if (EXTERIOR_KEY.test(start) || !this.known.has(start)) return undefined;
    this.into ??= this.reverse();
    const seen = new Set([start]);
    let frontier = [start];
    for (let depth = 0; depth < maxDepth && frontier.length > 0; depth++) {
      const next = new Set<string>();
      for (const c of frontier) {
        for (const n of this.links.get(c) ?? []) if (!seen.has(n)) next.add(n);
        for (const n of this.into.get(c) ?? []) if (!seen.has(n)) next.add(n);
      }
      const out = [...next].filter((n) => EXTERIOR_KEY.test(n)).sort();
      if (out.length > 0) return out[0];
      for (const n of next) seen.add(n);
      frontier = [...next];
    }
    return undefined;
  }
  private into: Map<string, Set<string>> | undefined;
  private reverse(): Map<string, Set<string>> {
    const into = new Map<string, Set<string>>();
    for (const [from, tos] of this.links) {
      for (const t of tos) {
        let set = into.get(t);
        if (!set) into.set(t, (set = new Set()));
        set.add(from);
      }
    }
    return into;
  }

  /**
   * OT3-2072 (finding 801): does a door in exterior `cellKey`, or in a cell beside it (a door is
   * used from up to a few steps off, over a border too), lead into an interior `want` accepts?
   * undefined = the table knows no such interior (mod content), so nothing can be said.
   */
  leadsInto(cellKey: string, want: (interior: string) => boolean): boolean | undefined {
    const m = /^(-?\d+),(-?\d+)$/.exec(cellKey);
    if (!m) return undefined;
    const x = parseInt(m[1]!, 10), y = parseInt(m[2]!, 10);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const t of this.links.get(`${x + dx},${y + dy}`) ?? []) if (!EXTERIOR_KEY.test(t) && want(t)) return true;
    }
    for (const k of this.known) if (!EXTERIOR_KEY.test(k) && want(k)) return false;
    return undefined;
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
