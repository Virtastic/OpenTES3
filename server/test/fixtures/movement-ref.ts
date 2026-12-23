// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-525: the movement tick AS IT WAS before its allocation-free rewrite (src/core/movement.ts at
// 2dce67f1), kept verbatim (comments trimmed, and finding 2290's rule for the party added) as the reference test/movetick-equiv.test.ts compares
// the live MoveBroadcaster against, frame for frame. Not used by the server.
import { metrics } from '../../src/metrics';
import type { Player, Roster } from '../../src/core/players';
import { MSG_PLAYER_MOVE_BATCH, packEnvelope, nextBroadcastSeq } from '../../src/proto/envelope';
import { packMoveBatch, type BatchEntry } from '../../src/proto/movement';
import { MSG_PLAYER_STATE_BATCH, packPlayerStateBatch } from '../../src/proto/input';
import { PEER_POSE_FRESH_MS } from '../../src/core/players';
import { parseExterior, cellsVisible, lodStride, POSE_EDGE_BITS, RELAY_MIN_MS, BATCH_INTERVAL_MS, type InterestSettings } from '../../src/core/movement';

class CellIndex {
  private buckets = new Map<string, Player[]>();

  rebuild(inWorld: Player[]): void {
    for (const list of this.buckets.values()) list.length = 0;
    for (const p of inWorld) {
      if (p.cellKey === undefined) continue;
      let list = this.buckets.get(p.cellKey);
      if (!list) this.buckets.set(p.cellKey, (list = []));
      list.push(p);
    }
  }

  candidates(cellKey: string | undefined, out: Player[]): void {
    out.length = 0;
    if (cellKey === undefined) return;
    const own = this.buckets.get(cellKey);
    if (own) for (const p of own) out.push(p);
    const e = parseExterior(cellKey);
    if (!e) return; // interior: the cell rule stops at the same key
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue; // own bucket already added
        const list = this.buckets.get(`${e.x + dx},${e.y + dy}`);
        if (list) for (const p of list) out.push(p);
      }
    }
  }
}

interface View {
  version: number; // last poseVersion actually DELIVERED; -1 = none yet (force-include)
  seenTick: number; // last tick this pair was in the interest set (sweep marker)
  sent: boolean; // a pose landed -> the client spawned a puppet -> it needs a leave signal
  near: boolean; // near LOD tier as of the last tick: poses go out on arrival (relayNow)
}

export class RefMoveBroadcaster {
  private perRecipient = new Map<number, Map<number, View>>();
  private readonly watchers = new Map<number, Set<number>>();
  private timer?: NodeJS.Timeout;
  private tickNo = 0;
  private readonly s: InterestSettings;
  private readonly inSet: Player[] = [];
  private readonly inD2: number[] = [];
  private readonly outSet: Player[] = [];
  private readonly outD2: number[] = [];
  private readonly entries: BatchEntry[] = [];
  private readonly stagedViews: View[] = [];
  private readonly stagedVer: number[] = [];
  private readonly index = new CellIndex();
  private readonly cand: Player[] = [];
  private readonly relayedAt = new Map<number, number>(); // sender id -> last relayNow fan-out
  private readonly nearWatchers = new Map<number, number>();
  /** Poses relayNow left to the tick because the sender was in a crowd (OT3-280). */
  crowdDeferred = 0;
  pairsExamined = 0;
  /** Recipients relayNow looked at, ever: bounded by who watches the sender, not by the world. */
  relayExamined = 0;

  constructor(
    private readonly roster: Roster,
    private readonly intervalMs = BATCH_INTERVAL_MS,
    settings?: InterestSettings,
    /** Party mates are never cut by the display cap (OT3-197): the recipient's party, as account
     *  keys. Asked once per recipient per tick and only when the cap bites (OT3-527: a predicate
     *  per pair was two SQLite reads per pair per tick, the one-cell wall above 50 players). */
    private readonly partyOf?: (recipient: Player) => ReadonlySet<string> | undefined,
  ) {
    this.s = settings ?? {
      cull: false,
      enterR2: 0,
      exitR2: 0,
      minPeers: 0,
      maxVisible: 0,
      nearR2: Infinity,
      midR2: Infinity,
      nearStride: 1,
      midStride: 1,
      farStride: 1,
      relayCrowd: 0,
      actorCullR2: Infinity,
    };
  }

  start(): void {
    this.timer = setInterval(() => this.tick(), this.intervalMs);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  tick(): void {
    const nowMs = Date.now();
    for (const p of this.roster.inWorld()) {
      if (p.system === true || p.bot === true) continue;
      if (p.inChargen === true) continue;
      if (p.peerPoseAt === undefined || nowMs - p.peerPoseAt > PEER_POSE_FRESH_MS) continue;
      if (!p.pose || p.lastInputSeq === undefined) continue;
      const payload = packPlayerStateBatch([{ id: p.id, lastInputSeq: p.lastInputSeq, pose: p.statePose ?? p.pose }]);
      if (p.stateSent?.equals(payload)) continue;
      if (p.peer.sendBinaryFrame(MSG_PLAYER_STATE_BATCH, packEnvelope(MSG_PLAYER_STATE_BATCH, nextBroadcastSeq(), payload))) {
        p.stateSent = payload;
      }
    }

    const inWorld = this.roster.inWorld();
    const tickNo = ++this.tickNo;
    const seq = nextBroadcastSeq();
    const liveIds = new Set<number>();
    for (const p of inWorld) liveIds.add(p.id);
    for (const [id, views] of this.perRecipient) {
      if (liveIds.has(id)) continue;
      for (const sid of views.keys()) this.unwatch(sid, id);
      this.perRecipient.delete(id);
    }
    for (const id of this.watchers.keys()) if (!liveIds.has(id)) this.watchers.delete(id);
    for (const id of this.relayedAt.keys()) if (!liveIds.has(id)) this.relayedAt.delete(id);
    this.index.rebuild(inWorld.filter((p) => p.system !== true));
    this.pairsExamined = 0;
    this.nearWatchers.clear();

    for (const recipient of inWorld) {
      let views = this.perRecipient.get(recipient.id);
      if (!views) {
        views = new Map();
        this.perRecipient.set(recipient.id, views);
      }
      this.index.candidates(recipient.cellKey, this.cand);
      this.selectPeers(recipient, this.cand, views);
      this.buildBatch(recipient, views, tickNo);
      this.sweep(recipient, views, tickNo);
      this.flush(recipient, seq, tickNo);
    }
    for (const p of inWorld) p.poseSentVersion = p.poseVersion; // acceptPeerPose: the edge bits went out
  }

  private selectPeers(recipient: Player, candidates: Player[], views: Map<number, View>): void {
    const s = this.s;
    this.inSet.length = 0;
    this.inD2.length = 0;
    this.outSet.length = 0;
    this.outD2.length = 0;
    const rPose = recipient.cellKey !== undefined && parseExterior(recipient.cellKey) ? recipient.pose : undefined;

    this.pairsExamined += candidates.length;
    metrics.relayChecks.inc({}, candidates.length);
    for (const sender of candidates) {
      if (sender.id === recipient.id) continue;
      let d2 = -1;
      if (rPose && sender.pose) {
        const dx = sender.pose.x - rPose.x;
        const dy = sender.pose.y - rPose.y;
        const dz = sender.pose.z - rPose.z;
        d2 = dx * dx + dy * dy + dz * dz;
        if (s.cull && d2 > (views.has(sender.id) ? s.exitR2 : s.enterR2)) {
          this.outSet.push(sender);
          this.outD2.push(d2);
          continue;
        }
      }
      this.inSet.push(sender);
      this.inD2.push(d2);
    }

    // Finding 2290, the one rule added since: the party is in view whatever the radius says (before the floor, in candidate order).
    const mates = this.outSet.length + this.inSet.length > s.minPeers ? this.partyOf?.(recipient) : undefined;
    if (mates) {
      const far = this.outSet.map((p, i) => ({ p, d2: this.outD2[i]! }));
      for (const f of far.filter((x) => mates.has(x.p.accountKey))) { this.inSet.push(f.p); this.inD2.push(f.d2); }
      const rest = far.filter((x) => !mates.has(x.p.accountKey));
      this.outSet.splice(0, Infinity, ...rest.map((x) => x.p));
      this.outD2.splice(0, Infinity, ...rest.map((x) => x.d2));
    }
    const need = Math.min(s.minPeers - this.inSet.length, this.outSet.length);
    if (need > 0) {
      const order = this.outSet.map((_, i) => i).sort((a, b) => this.outD2[a]! - this.outD2[b]!);
      for (let i = 0; i < need; i++) {
        const j = order[i]!;
        this.inSet.push(this.outSet[j]!);
        this.inD2.push(this.outD2[j]!);
      }
    }
    const cap = s.maxVisible;
    if (cap > 0 && this.inSet.length > cap) {
      const n = this.inSet.length;
      const order = this.inSet.map((_, i) => i);
      const party = this.partyOf?.(recipient);
      const mate = (i: number): boolean => party?.has(this.inSet[i]!.accountKey) === true;
      const rank = new Map<number, boolean>();
      for (const i of order) rank.set(i, mate(i));
      order.sort((a, b) => (rank.get(b)! ? 1 : 0) - (rank.get(a)! ? 1 : 0) || this.inD2[a]! - this.inD2[b]!);
      const keepIdx = order.slice(0, Math.max(cap, order.filter((i) => rank.get(i)).length));
      const keepSet = keepIdx.map((i) => this.inSet[i]!);
      const keepD2 = keepIdx.map((i) => this.inD2[i]!);
      this.inSet.length = 0; this.inD2.length = 0;
      for (let i = 0; i < keepSet.length; i++) { this.inSet.push(keepSet[i]!); this.inD2.push(keepD2[i]!); }
      metrics.displayCapped.inc({}, n - keepSet.length);
    }
  }

  private buildBatch(recipient: Player, views: Map<number, View>, tickNo: number): void {
    const s = this.s;
    this.entries.length = 0;
    this.stagedViews.length = 0;
    this.stagedVer.length = 0;
    for (let i = 0; i < this.inSet.length; i++) {
      const sender = this.inSet[i]!;
      let view = views.get(sender.id);
      if (!view) {
        view = { version: -1, seenTick: tickNo, sent: false, near: false };
        views.set(sender.id, view);
        let w = this.watchers.get(sender.id);
        if (!w) { w = new Set(); this.watchers.set(sender.id, w); }
        w.add(recipient.id);
      } else {
        view.seenTick = tickNo; // mark BEFORE any skip: skipped != out of view
      }
      const st = lodStride(this.inD2[i]!, s);
      view.near = st === 1;
      if (view.near) this.nearWatchers.set(sender.id, (this.nearWatchers.get(sender.id) ?? 0) + 1);
      if (!sender.pose) continue; // nothing to relay yet
      if (view.version === sender.poseVersion) continue; // unchanged since last batch
      if (view.version >= 0 && st > 1 && (tickNo + sender.id) % st !== 0) continue;
      if (this.entries.length >= 255) break;
      this.entries.push({ id: sender.id, pose: sender.pose });
      this.stagedViews.push(view);
      this.stagedVer.push(sender.poseVersion);
    }
  }

  relayNow(sender: Player): void {
    if (sender.system === true || !sender.pose) return;
    const crowd = this.s.relayCrowd ?? 0;
    if (crowd > 0 && (sender.pose.flags & POSE_EDGE_BITS) === 0 && (this.nearWatchers.get(sender.id) ?? 0) > crowd) {
      this.crowdDeferred++;
      metrics.moveCrowdDeferred.inc();
      return;
    }
    const now = Date.now();
    if ((sender.pose.flags & POSE_EDGE_BITS) === 0 && now - (this.relayedAt.get(sender.id) ?? -Infinity) < RELAY_MIN_MS) return;
    this.relayedAt.set(sender.id, now);
    let frame: Buffer | undefined;
    const watching = this.watchers.get(sender.id);
    if (!watching) return;
    let relayed = false;
    for (const rid of watching) {
      this.relayExamined++;
      const view = this.perRecipient.get(rid)?.get(sender.id);
      if (!view || !view.near || view.version < 0 || view.version === sender.poseVersion) continue;
      const recipient = this.roster.get(rid);
      if (!recipient || !recipient.inWorld || recipient.system === true) continue;
      if (!cellsVisible(recipient.cellKey, sender.cellKey)) continue;
      frame ??= packEnvelope(MSG_PLAYER_MOVE_BATCH, nextBroadcastSeq(), packMoveBatch([{ id: sender.id, pose: sender.pose }]));
      if (!recipient.peer.sendBinaryFrame(MSG_PLAYER_MOVE_BATCH, frame)) continue;
      view.version = sender.poseVersion;
      view.sent = true;
      relayed = true;
    }
    if (relayed) metrics.moveRelayNow.inc();
  }

  private sweep(recipient: Player, views: Map<number, View>, tickNo: number): void {
    for (const [id, view] of views) {
      if (view.seenTick === tickNo) continue;
      views.delete(id);
      this.unwatch(id, recipient.id);
      if (view.sent) recipient.peer.sendEvent('PlayerLeaveView', { id });
    }
  }

  private unwatch(senderId: number, recipientId: number): void {
    const w = this.watchers.get(senderId);
    if (!w) return;
    w.delete(recipientId);
    if (w.size === 0) this.watchers.delete(senderId);
  }

  private flush(recipient: Player, seq: number, tickNo: number): void {
    if (this.entries.length === 0) return;
    const frame = packEnvelope(MSG_PLAYER_MOVE_BATCH, seq, packMoveBatch(this.entries));
    if (!recipient.peer.sendBinaryFrame(MSG_PLAYER_MOVE_BATCH, frame)) return;
    metrics.moveBatchFrames.inc();
    for (let i = 0; i < this.stagedViews.length; i++) {
      const view = this.stagedViews[i]!;
      view.version = this.stagedVer[i]!;
      view.seenTick = tickNo;
      view.sent = true;
    }
  }
}
