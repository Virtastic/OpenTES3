// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// REMOTE SIM PEERS (OT3-502, peer cluster Stage 3): a peer on another host dials this world over
// a configurable link and proves who it is with ITS OWN token, not the shared [server] password.
//
// A local peer is spawned by this process, dials loopback, and logs in with [server] password; the
// content list it reports at hello pins the world (connection.ts, OT3-30), which is only safe
// because nothing but this host can reach loopback. A remote peer gets none of that for free:
//  * CREDENTIAL. `[[simPeer.remotePeers]]` binds an account name to ONE peer key (a cluster slot
//    c0.., a region id, or 'world') and a token, stored as its sha256 (the token itself lives only
//    on the peer host, as OPENMW_MP_PASS). The token is checked in constant time and authenticates
//    that account only, so a leaked token runs one slot, not the world, and is revoked by deleting
//    one entry. The shared password is refused for a non-loopback peer while remote peers are
//    configured (a [server] peerAddresses peer keeps the old path when there are none).
//  * CONTENT PIN. A remote peer never DEFINES the world's content list. Its hello is admitted only
//    when the world already has an authoritative list (pinned by a local peer, or remembered from
//    an earlier one) and the peer's list matches it by name and order; after its token is checked
//    it may then mark that list as live-pinned (what a local peer's hello does). With no list yet
//    it is turned away retryably; a different list is BAD_CONTENT, without disabling the local
//    supervisor (a remote misconfiguration is not a reason to stop simulating here).
//  * LINK LOSS = PEER DEATH. A remote peer is a system player like any other: when its socket
//    drops its cells are released, and with [simPeer.cluster] its slot's clusters fail over to the
//    live peers after failoverGraceSec (peers/cluster.ts). The local supervisor never spawns or
//    promotes a spare into a slot bound to a remote peer.
// Off by default: no [[simPeer.remotePeers]] = no remote peer can authenticate, as before.

import { createHash, timingSafeEqual } from 'node:crypto';
import type { ManifestEntry } from '../proto/session';

export interface RemotePeerDef {
  /** The peer key this account serves: a cluster slot (c0 ..), a region id, or 'world'. */
  key: string;
  /** The account the peer logs in as (OPENMW_MP_NAME on its host). */
  account: string;
  /** sha256 (hex) of the peer's token (OPENMW_MP_PASS on its host). */
  tokenSha256: string;
}

const ACCOUNT = /^[A-Za-z0-9_-]{2,32}$/;
const HEX64 = /^[0-9a-f]{64}$/;

/** sha256 hex of a token: what goes into `tokenSha256` (`printf %s "$TOKEN" | sha256sum`). */
export function hashPeerToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Parse `[[simPeer.remotePeers]]` (key, account, tokenSha256). `keys` = the peer keys this world
 * runs (cluster slots, region ids or 'world'). Throws on a malformed entry so a bad config fails
 * at boot rather than leaving a slot unreachable or two peers on one key.
 */
export function parseRemotePeers(raw: unknown, keys: readonly string[]): RemotePeerDef[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('[[simPeer.remotePeers]] must be an array of tables');
  const accounts = new Set<string>();
  const bound = new Set<string>();
  return raw.map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const where = `[[simPeer.remotePeers]] #${i + 1}`;
    for (const k of Object.keys(o)) if (!['key', 'account', 'tokenSha256'].includes(k)) throw new Error(`${where} has no setting "${k}"`);
    if (typeof o.key !== 'string' || !keys.includes(o.key)) throw new Error(`${where} key must be one of this world's peer keys (${keys.join(', ')})`);
    if (typeof o.account !== 'string' || !ACCOUNT.test(o.account)) throw new Error(`${where} account must be 2-32 of A-Z a-z 0-9 _ -`);
    if (o.account.toLowerCase().startsWith('simpeer-')) throw new Error(`${where} account must not start with "simpeer-" (the names of locally spawned peers)`);
    const tok = typeof o.tokenSha256 === 'string' ? o.tokenSha256.toLowerCase() : '';
    if (!HEX64.test(tok)) throw new Error(`${where} tokenSha256 must be the 64-hex sha256 of the token (never the token itself)`);
    if (accounts.has(o.account.toLowerCase())) throw new Error(`${where} account "${o.account}" is listed twice`);
    if (bound.has(o.key)) throw new Error(`${where} key "${o.key}" is already bound to another remote peer`);
    accounts.add(o.account.toLowerCase());
    bound.add(o.key);
    return { key: o.key, account: o.account, tokenSha256: tok };
  });
}

export class RemotePeers {
  private readonly byName = new Map<string, RemotePeerDef>();
  private readonly keys = new Set<string>();

  constructor(defs: readonly RemotePeerDef[] = []) {
    for (const d of defs) { this.byName.set(d.account.toLowerCase(), d); this.keys.add(d.key); }
  }

  get size(): number { return this.byName.size; }
  list(): RemotePeerDef[] { return [...this.byName.values()]; }

  /** The configured entry for an account name, if it is a remote peer's. */
  of(account: string | undefined): RemotePeerDef | undefined {
    return account === undefined ? undefined : this.byName.get(account.toLowerCase());
  }

  /** Is this peer key served by a remote peer (the local supervisor must leave it alone)? */
  isRemoteKey(key: string): boolean { return this.keys.has(key); }

  /** The key the account may serve when `token` is its token; undefined otherwise. Constant time. */
  verify(account: string | undefined, token: string | undefined): string | undefined {
    const d = this.of(account);
    if (!d || typeof token !== 'string' || token.length === 0 || token.length > 1024) return undefined;
    const got = Buffer.from(hashPeerToken(token), 'hex');
    const want = Buffer.from(d.tokenSha256, 'hex');
    return got.length === want.length && timingSafeEqual(got, want) ? d.key : undefined;
  }
}

export type RemotePin =
  | { action: 'pin' }    // matches the authoritative list, nothing live-pinned it yet: pin it now
  | { action: 'match' }  // matches the live-pinned list
  | { action: 'wait'; detail: string }   // no authoritative list to match yet: retry later
  | { action: 'refuse'; detail: string }; // a different list

const key = (n: string): string => n.toLowerCase();

/** What a remote peer's reported content list may do (pinned-manifest match only). */
export function remotePinDecision(
  gate: { readonly isAuthoritative: boolean; readonly peerPinned: boolean; readonly sessionList: readonly ManifestEntry[] | null },
  manifest: readonly ManifestEntry[] | undefined,
): RemotePin {
  const want = gate.sessionList;
  if (!gate.isAuthoritative || !want || want.length === 0) {
    return { action: 'wait', detail: 'this world has no pinned content list yet (a local peer pins it first); retrying' };
  }
  const got = manifest ?? [];
  if (got.length !== want.length) {
    return { action: 'refuse', detail: `the remote peer loads ${got.length} content files, this world runs ${want.length}: ${want.map((e) => e.name).join(' + ')}` };
  }
  for (let i = 0; i < want.length; i++) {
    const w = want[i]!, g = got[i]!;
    if (key(w.name) !== key(g.name) || w.idx !== g.idx) {
      return { action: 'refuse', detail: `content differs at position ${i}: this world runs "${w.name}", the remote peer has "${g.name}"` };
    }
    if (w.size !== 0 && g.size !== 0 && w.size !== g.size) {
      return { action: 'refuse', detail: `"${w.name}" differs in size (${g.size}, this world ${w.size}): another edition` };
    }
    if (w.sha256 && g.sha256 && w.sha256.toLowerCase() !== g.sha256.toLowerCase()) {
      return { action: 'refuse', detail: `"${w.name}" differs in content (sha256): another edition` };
    }
  }
  return gate.peerPinned ? { action: 'match' } : { action: 'pin' };
}
