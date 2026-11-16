// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-452: ENCODE ONCE, SEND TO MANY. A relayed event (a chat line, an avatar's active spells,
// a cell change to everyone in the 3x3) went through jsToL + lserEncode + packEvent once per
// RECIPIENT, though every recipient gets the same body. A fan-out site runs its loop inside
// fanOut(body, ...); Connection.sendEvent then encodes `[u8 nameLen][name][LSER body]` once and only
// prefixes each recipient's own 6-byte envelope (its per-connection seq). The bytes on the wire
// are exactly what packEvent produced (test/encodeonce.test.ts).
//
// THE CONTRACT: inside fanOut(body, run) the body is not mutated. The encoding is cached only
// while `run` runs, so a body kept and changed LATER (even in the same turn) is encoded afresh.
// Only wrap a loop that hands the same body unchanged to every recipient; a per-recipient body
// (a reward only one of them gets, a field stripped for some) stays outside it.
import { ProtoError } from './envelope';
import { lserEncode, jsToL, type JsLike } from './lser';

const EVENT_NAME_RE = /^[A-Za-z0-9_]+$/;
const cache = new Map<object, { name: string; payload: Buffer } | undefined>();

/** Runs `run(body)` with body's encoding shared by every sendEvent inside it. */
export function fanOut<T extends JsLike>(body: T, run: (body: T) => void): void {
  if (body === null || typeof body !== 'object' || cache.has(body)) { run(body); return; }
  cache.set(body, undefined);
  try { run(body); } finally { cache.delete(body); }
}

// OT3-452: A PINNED BODY is never mutated again for as long as it lives (worldstate.ts keeps the
// shared base of a cell's WorldCellState this way), so its encoding is kept with it, across
// turns, until the body is collected. Pin only a body nobody will change.
const pinned = new WeakMap<object, { name: string; payload: Buffer } | null>();

/** Marks `body` immutable for life: every later sendEvent of it reuses one encoding. */
export function pinPayload(body: object): void {
  if (!pinned.has(body)) pinned.set(body, null);
}

/** Encode-once hits, for the benchmark and the tests. */
export const fanoutStats = { encoded: 0, reused: 0 };

function encode(name: string, body: JsLike): Buffer {
  if (!EVENT_NAME_RE.test(name) || name.length > 255) throw new ProtoError(`bad event name "${name}"`);
  const lser = lserEncode(jsToL(body));
  const out = Buffer.allocUnsafe(1 + name.length + lser.length);
  out[0] = name.length;
  out.write(name, 1, 'ascii');
  lser.copy(out, 1 + name.length);
  fanoutStats.encoded++;
  return out;
}

/** The event payload `[u8 nameLen][name][LSER body]`, encoded once per fanOut for its body. */
export function eventPayload(name: string, body: JsLike): Buffer {
  if (body !== null && typeof body === 'object' && pinned.has(body)) {
    const pin = pinned.get(body);
    if (pin && pin.name === name) { fanoutStats.reused++; return pin.payload; }
    const payload = encode(name, body);
    pinned.set(body, { name, payload });
    return payload;
  }
  if (body === null || typeof body !== 'object' || !cache.has(body)) return encode(name, body);
  const hit = cache.get(body);
  if (hit && hit.name === name) { fanoutStats.reused++; return hit.payload; }
  const payload = encode(name, body);
  cache.set(body, { name, payload });
  return payload;
}
