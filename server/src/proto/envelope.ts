// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Binary-frame envelope per PROTOCOL.md: [u16 type LE][u32 seq LE][payload].
// Event (0x0002) payload: [u8 nameLen][name ASCII][body: LSER blob].

import { log } from '../log';

export const MSG_EVENT = 0x0002;
// Reserved for later milestones; listed so the router can drop them knowingly.
export const MSG_PLAYER_MOVE = 0x0100; // M1
export const MSG_PLAYER_MOVE_BATCH = 0x0101; // M1
export const MSG_ACTOR_MOVE_BATCH = 0x0200; // M4

export class ProtoError extends Error {
  constructor(message: string) {
    super(`proto: ${message}`);
    this.name = 'ProtoError';
  }
}

interface Envelope {
  type: number;
  seq: number;
  payload: Buffer;
}

export function packEnvelope(type: number, seq: number, payload: Buffer): Buffer {
  // One allocation, not two + a concat: this is on the per-recipient broadcast path.
  const buf = Buffer.allocUnsafe(6 + payload.length);
  buf.writeUInt16LE(type, 0);
  buf.writeUInt32LE(seq >>> 0, 2);
  payload.copy(buf, 6);
  return buf;
}

// Sequence space for the LOSSY BINARY FAMILY (0x0101 PlayerMoveBatch + 0x0200
// ActorMoveBatch). The client keeps ONE stale-drop cursor shared by both types
// (netmanager.cpp mLastMoveSeqIn: `if (seq <= last) drop`), so the only property it needs
// is "strictly increasing on my socket" — it never requires density or per-connection
// numbering. A single server-global counter satisfies that on every socket at once, which
// is what lets ONE serialized frame be handed to N recipients instead of re-enveloping
// identical bytes per peer.
//
// Minted once per BROADCAST GROUP, not per send: a group emits at most one frame to any
// given recipient (one MoveBroadcaster tick = one batch each; one relayed ActorMoveBatch =
// one frame each), so sharing a seq inside a group keeps every socket strictly increasing
// while burning ~30 values/s per active cell instead of ~1000/s.
//
// Finding 2673: IT DOES COME ROUND. Every player's own correction and every step told on arrival take one as well: about 100 a second for each
// player online, so 2^32 are used up in 16 days with 30 of them and in 4 with 128. A page built before that finding takes all that follows for
// old, and nobody moves on it until it connects anew: with such pages about, restart the server before (docs/PLAYTEST-OPS.md, `net.pose_count`).
// The later ones go on (inbounddecode.hpp isStaleSeq).
let broadcastSeq = 0;

export function nextBroadcastSeq(): number {
  broadcastSeq = (broadcastSeq + 1) >>> 0;
  if ((broadcastSeq & 0x0fffffff) === 0) sayPoseCount((broadcastSeq >>> 28) || 16);
  return broadcastSeq;
}

/** One line for each sixteenth of the count, a warning from the half on. */
export function sayPoseCount(sixteenths: number): void {
  log(sixteenths >= 8 ? 'warn' : 'info', 'net.pose_count', { used: `${sixteenths}/16`, upDays: Math.round(process.uptime() / 8640) / 10 });
}

/** Finding 2673: what players press goes to the simulator, 30 times a second for each, and it does not look at the number of such a
 *  frame. They have a count of their own: with the poses' they used up nearly half of it. */
let inputSeq = 0;
export function nextInputSeq(): number {
  inputSeq = (inputSeq + 1) >>> 0;
  return inputSeq;
}

export function unpackEnvelope(buf: Buffer): Envelope {
  if (buf.length < 6) throw new ProtoError('frame shorter than 6-byte header');
  return { type: buf.readUInt16LE(0), seq: buf.readUInt32LE(2), payload: buf.subarray(6) };
}

const EVENT_NAME_RE = /^[A-Za-z0-9_]+$/;

export function packEvent(seq: number, name: string, body: Buffer): Buffer {
  if (!EVENT_NAME_RE.test(name) || name.length > 255) throw new ProtoError(`bad event name "${name}"`);
  const nameBuf = Buffer.from(name, 'ascii');
  return packEnvelope(MSG_EVENT, seq, Buffer.concat([Buffer.from([nameBuf.length]), nameBuf, body]));
}

export function unpackEvent(payload: Buffer): { name: string; body: Buffer } {
  if (payload.length < 1) throw new ProtoError('event payload missing nameLen');
  const nameLen = payload[0]!;
  if (nameLen === 0 || 1 + nameLen > payload.length) throw new ProtoError('event nameLen exceeds payload');
  const name = payload.subarray(1, 1 + nameLen).toString('ascii');
  if (!EVENT_NAME_RE.test(name)) throw new ProtoError('event name has invalid characters');
  return { name, body: payload.subarray(1 + nameLen) };
}
