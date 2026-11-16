// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-503 slice 7 (peer cluster Stage 4, OFF by default): HUB OVERFLOW COPIES with cell leases.
//
// With layers on, every layer is its own copy of the world and its cell docs are its own
// (world/world.db per layer). A HUB cell ([gateway.layers] hubCells: Balmora's exteriors, the
// Foreign Quarter) is instead ONE doc shared by every layer that has it loaded:
//
//   ORIGIN  the layer holding the cell's 'cell' lease (leases.db). The only writer of the shared
//           doc: every write of the cell also publishes it to <shared>/leases.db hub_cells,
//           fenced on the lease epoch in the same transaction. It loads the shared doc when one
//           exists (the previous holder's), its own row otherwise, and publishes at once so a
//           copy always has a base.
//   COPY    any other layer with the cell loaded while the lease is held. It loads the shared
//           doc READ-MOSTLY: what happens there (an NPC death, a door, a lock) lives in its
//           memory and is NEVER written, neither to the shared doc nor to its own world.db, and
//           is replaced by the origin's state when the cell next loads. A value moving between
//           the cell and a character (container take/put, merchant purse, pickup, drop) is
//           REFUSED there for humans (worldstate.ts cellCopy, reason 'hub_copy'): a take that
//           is not written would be an item faucet, and one written per copy would split the
//           shared doc. This is the conservative choice of the design note (section 6): no
//           write-back from a copy, no forwarding.
//
// A role is fixed for as long as the doc stays loaded: a copy is never promoted in place (its
// memory holds unwritten deltas); it becomes the origin, if the lease is free, at its next load.
// The origin renews the lease on the presence beat (a third of the TTL) and releases it when the
// cell is evicted or the world stops. An origin that stalled past its lease and lost it is fenced
// at its next publish (and its next renew) and turns into a copy: it writes nothing more.
//
// docs/PEER-CLUSTER-STAGE4.md section 6 "Hub overflow copies" and section 8 slice 7. Off (no
// hubCells, or layers off): nothing here is constructed and CellStore has no gate.

import type { LeaseStore } from '../persist/leasestore';
import { log } from '../log';

/** CellStore's hook (persist/cellstore.ts setCellGate). */
export interface CellGate {
  /** The JSON the cell loads from; `own` is this world's row (undefined = none). */
  load(cellKey: string, own: string | undefined): string | undefined;
  /** May this world write the cell (its own world.db row)? */
  mayWrite(cellKey: string): boolean;
  /** The cell was just written (or loaded) by a world that may write it: the full doc, lazily
   *  (only a hub cell's is ever serialised). */
  wrote(cellKey: string, fullJson: () => string): void;
  /** The cell left the cache. */
  evicted(cellKey: string): void;
}

/** Hub cell keys compare case-insensitively (interiors arrive as typed in the content files). */
export const hubKey = (cellKey: string): string => cellKey.trim().toLowerCase();

export interface HubGuardDeps {
  leases: LeaseStore;
  layer: string;
  hubCells: readonly string[];
  ttlMs: number;
  now?: () => number;
}

type Role = { role: 'origin'; epoch: number; renewedAt: number } | { role: 'copy'; holder: string | undefined };

export class HubCellGuard implements CellGate {
  private readonly hubs: Set<string>;
  private readonly roles = new Map<string, Role>();
  /** Origin cells whose publish failed (SQLITE_BUSY): retried on the beat, latest JSON only. */
  private readonly unpublished = new Map<string, string>();
  private readonly now: () => number;

  constructor(private readonly d: HubGuardDeps) {
    this.hubs = new Set(d.hubCells.map(hubKey));
    this.now = d.now ?? Date.now;
  }

  get layer(): string { return this.d.layer; }

  isHub(cellKey: string): boolean { return this.hubs.has(hubKey(cellKey)); }

  /** A hub cell this layer serves as a read-mostly copy (worldstate refuses value moves there). */
  isCopy(cellKey: string): boolean {
    return this.roles.get(hubKey(cellKey))?.role === 'copy';
  }

  /** Test/ops view. */
  roleOf(cellKey: string): 'origin' | 'copy' | undefined { return this.roles.get(hubKey(cellKey))?.role; }

  load(cellKey: string, own: string | undefined): string | undefined {
    const k = hubKey(cellKey);
    if (!this.hubs.has(k)) return own;
    let shared: string | undefined;
    try {
      shared = this.d.leases.sharedCell(k)?.doc;
      const got = this.d.leases.acquire('cell', k, this.d.layer, this.d.ttlMs);
      if (got.ok) {
        this.roles.set(k, { role: 'origin', epoch: got.lease.epoch, renewedAt: this.now() });
        log('info', 'hubs.origin', { cellKey: k, layer: this.d.layer, epoch: got.lease.epoch, from: shared !== undefined ? 'shared' : 'own' });
      } else {
        this.roles.set(k, { role: 'copy', holder: got.held.owner });
        log('info', 'hubs.copy', { cellKey: k, layer: this.d.layer, origin: got.held.owner });
      }
    } catch (err) {
      // The shared store is busy: serve it as a copy (writes nothing) rather than risk a second
      // writer. It is retried at the cell's next load.
      this.roles.set(k, { role: 'copy', holder: undefined });
      log('warn', 'hubs.claim_failed', { cellKey: k, layer: this.d.layer, error: String(err) });
    }
    // The shared doc is the newest whenever there is one: every origin publishes on load and on
    // every write, so this layer's own row (if it was ever the origin) is at most as new.
    return shared ?? own;
  }

  mayWrite(cellKey: string): boolean {
    const r = this.roles.get(hubKey(cellKey));
    return r === undefined || r.role === 'origin';
  }

  wrote(cellKey: string, fullJson: () => string): void {
    const k = hubKey(cellKey);
    const r = this.roles.get(k);
    if (r?.role !== 'origin') return;
    this.publish(k, r, fullJson());
  }

  private publish(k: string, r: Extract<Role, { role: 'origin' }>, json: string): void {
    try {
      if (this.d.leases.publishCell(k, this.d.layer, r.epoch, json)) {
        this.unpublished.delete(k);
        return;
      }
      this.lost(k, 'hubs.write_fenced');
    } catch (err) {
      this.unpublished.set(k, json);
      log('warn', 'hubs.publish_failed', { cellKey: k, layer: this.d.layer, error: String(err) });
    }
  }

  private lost(k: string, event: string): void {
    this.unpublished.delete(k);
    let holder: string | undefined;
    try { holder = this.d.leases.holder('cell', k)?.owner; } catch { /* unknown */ }
    this.roles.set(k, { role: 'copy', holder });
    log('warn', event, { cellKey: k, layer: this.d.layer, holder: holder ?? null });
  }

  evicted(cellKey: string): void {
    const k = hubKey(cellKey);
    const r = this.roles.get(k);
    this.roles.delete(k);
    this.unpublished.delete(k);
    if (r?.role === 'origin') {
      try { this.d.leases.release('cell', k, this.d.layer, r.epoch); } catch (err) { log('warn', 'hubs.release_failed', { cellKey: k, error: String(err) }); }
    }
  }

  /** The presence beat: renew the origin leases (a third of the TTL), retry a failed publish,
   *  and report this layer's players per hub cell for the gateway's placement. `cells` = the
   *  cell of every human here. Returns the hub cells whose lease was lost. */
  beat(cells: Iterable<string | undefined>): string[] {
    const now = this.now();
    const lost: string[] = [];
    for (const [k, r] of this.roles) {
      if (r.role !== 'origin') continue;
      try {
        if (now - r.renewedAt >= this.d.ttlMs / 3) {
          if (this.d.leases.renew('cell', k, this.d.layer, r.epoch, this.d.ttlMs)) r.renewedAt = now;
          else { this.lost(k, 'hubs.lease_lost'); lost.push(k); continue; }
        }
        const pending = this.unpublished.get(k);
        if (pending !== undefined) this.publish(k, r, pending);
      } catch (err) {
        log('warn', 'hubs.renew_failed', { cellKey: k, error: String(err) });
      }
    }
    const counts: Record<string, number> = {};
    for (const c of cells) {
      if (c === undefined) continue;
      const k = hubKey(c);
      if (this.hubs.has(k)) counts[k] = (counts[k] ?? 0) + 1;
    }
    try { this.d.leases.reportHubLoad(this.d.layer, counts); } catch (err) { log('warn', 'hubs.load_report_failed', { error: String(err) }); }
    return lost;
  }

  /** The world stops: hand every origin lease back (the docs were flushed before this). */
  close(): void {
    for (const k of [...this.roles.keys()]) this.evicted(k);
  }
}
