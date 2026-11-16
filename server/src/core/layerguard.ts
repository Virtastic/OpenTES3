// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-503 slice 2 (peer cluster Stage 4, OFF by default): the WORLD side of the account lease.
//
// The gateway places an account in a layer and writes the 'account' lease (gateway/layers.ts).
// That alone keeps nothing safe: a client can dial any /w/<layer> it likes, a stale tab can hold
// a socket open in the old layer, and a world process that stalls past its lease (GC, a blocked
// loop, SIGSTOP) wakes up still believing it owns its roster. So each layer, on its own:
//
//   ADMITS a session only when it can take or extend the account's lease (one layer per
//     character; another layer's live lease refuses the join and names that layer);
//   RENEWS the lease of everyone it holds on the presence beat (well before expiry, so nobody
//     else can take it while the player is here), and drops a session whose lease moved;
//   FENCES every character write (PlayerStore: the doc, its fact rows, inventory, snapshots):
//     the write lands only while the lease row still names this layer at the epoch it was
//     admitted under. A stalled world that lost the account writes nothing for it.
//
// docs/PEER-CLUSTER-STAGE4.md sections 3-4 and 8. With [gateway.layers] off none of this is
// constructed and PlayerStore has no fence: the default path is the one-world path, unchanged.
//
// The fence is a read of leases.db just before the players.db transaction, not one transaction
// across both files (SQLite WAL cannot commit across files atomically, persist/atomic.ts). The
// window it leaves is a takeover landing between that read and the commit, which needs the
// lease to have EXPIRED first: the beat renews at a third of the TTL, so it takes a stall of
// two thirds of leaseSec (600 s by default) that ends inside a millisecond-wide window.

import type { LeaseStore } from '../persist/leasestore';
import { log } from '../log';

export interface LayerGuardDeps {
  leases: LeaseStore;
  /** This world's id, which is its layer id (gateway/layers.ts layerId). */
  layer: string;
  ttlMs: number;
  /** The account that owns a character slot (AccountStore.characterOwner); undefined = unknown. */
  accountOfChar: (charId: string) => string | undefined;
  now?: () => number;
}

export class LayerGuard {
  /** account -> the epoch this layer was admitted under. Kept after the player leaves until the
   *  lease is gone, so the leave flush still passes the fence. */
  private readonly held = new Map<string, { epoch: number; renewedAt: number }>();
  private readonly now: () => number;
  /** Accounts whose fenced write was already logged (one line per loss, not per flush). */
  private readonly fencedLogged = new Set<string>();

  constructor(private readonly d: LayerGuardDeps) {
    this.now = d.now ?? Date.now;
  }

  get layer(): string { return this.d.layer; }

  /** A session of `account` wants in. undefined = admitted (this layer holds the lease now);
   *  otherwise the layer whose live lease it is. */
  admit(account: string): string | undefined {
    const got = this.d.leases.acquire('account', account, this.d.layer, this.d.ttlMs);
    if (!got.ok) {
      log('info', 'layers.admit_refused', { account, layer: this.d.layer, heldBy: got.held.owner });
      return got.held.owner;
    }
    const prev = this.held.get(account);
    if (prev && prev.epoch !== got.lease.epoch) log('info', 'layers.readmitted', { account, layer: this.d.layer, from: prev.epoch, epoch: got.lease.epoch });
    this.held.set(account, { epoch: got.lease.epoch, renewedAt: this.now() });
    this.fencedLogged.delete(account);
    return undefined;
  }

  /** The presence beat. `online` = the accounts with a session here. Renews each one's lease
   *  once a third of the TTL has gone by; returns those whose lease moved to another holder
   *  (their sessions must go). Offline accounts are forgotten once their lease is no longer
   *  this layer's. A contended write (SQLITE_BUSY) skips one account for one beat. */
  renew(online: Iterable<string>): string[] {
    const now = this.now();
    const here = new Set(online);
    const lost: string[] = [];
    for (const [account, h] of this.held) {
      try {
        if (!here.has(account)) {
          if (!this.d.leases.owns('account', account, this.d.layer, h.epoch)) this.held.delete(account);
          continue;
        }
        if (now - h.renewedAt < this.d.ttlMs / 3) continue;
        if (this.d.leases.renew('account', account, this.d.layer, h.epoch, this.d.ttlMs)) {
          h.renewedAt = now;
        } else {
          this.held.delete(account);
          lost.push(account);
          log('warn', 'layers.lease_lost', { account, layer: this.d.layer, epoch: h.epoch, now: this.d.leases.holder('account', account)?.owner ?? null });
        }
      } catch (err) {
        log('warn', 'layers.renew_failed', { account, error: String(err) });
      }
    }
    return lost;
  }

  /** The fence (PlayerStore.setWriteFence). True = this layer may write the character now.
   *  A character this layer admitted writes while its lease row still names this layer at that
   *  epoch. One it never admitted (an offline edit, a settle for someone who left long ago)
   *  writes unless another layer holds the account live. Throws on a store error: the caller
   *  keeps the doc dirty and tries again at the next flush. */
  mayWrite(charId: string): boolean {
    const account = this.accountOf(charId);
    const h = this.held.get(account);
    let ok: boolean;
    if (h) {
      ok = this.d.leases.owns('account', account, this.d.layer, h.epoch);
    } else {
      const holder = this.d.leases.holder('account', account);
      ok = !holder || holder.owner === this.d.layer;
    }
    if (!ok && !this.fencedLogged.has(account)) {
      this.fencedLogged.add(account);
      log('warn', 'layers.write_fenced', { account, charId, layer: this.d.layer, epoch: h?.epoch ?? null, holder: this.d.leases.holder('account', account)?.owner ?? null });
    }
    return ok;
  }

  /** A slot never changes account: cached (bounded), so a flush asks the account store once. */
  private readonly owners = new Map<string, string>();
  private accountOf(charId: string): string {
    const hit = this.owners.get(charId);
    if (hit !== undefined) return hit;
    const found = this.d.accountOfChar(charId);
    if (found === undefined) return charId; // a system peer's key, or a slot not on disk yet
    if (this.owners.size >= 10_000) this.owners.clear();
    this.owners.set(charId, found);
    return found;
  }

  /** Slice 3: hand the account to `target` (its docs must already be flushed). The lease moves
   *  in one step: released here, taken for the target at the next epoch, so this layer's
   *  writes for it are fenced from now on and the target admits it as the holder's extension.
   *  False when the target could not take it (someone else holds it: never while we did). */
  handOff(account: string, target: string): boolean {
    const h = this.held.get(account);
    if (h) this.d.leases.release('account', account, this.d.layer, h.epoch);
    this.held.delete(account);
    const got = this.d.leases.acquire('account', account, target, this.d.ttlMs);
    if (!got.ok) log('warn', 'layers.handoff_lease_held', { account, from: this.d.layer, to: target, heldBy: got.held.owner });
    else log('info', 'layers.handoff', { account, from: this.d.layer, to: target, epoch: got.lease.epoch });
    return got.ok;
  }

  /** Test/ops view: the accounts this layer holds. */
  heldAccounts(): string[] { return [...this.held.keys()]; }
}
