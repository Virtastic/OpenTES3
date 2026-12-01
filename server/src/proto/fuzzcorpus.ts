// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-745: SEED INPUTS FOR THE ENGINE'S INBOUND-DECODE FUZZER (openmw/apps/mwmp_fuzz). The fuzz
// target decodes one frame the way NetManager::pumpInboundToLua does and deserializes the body
// it hands to Lua. Its input is
//
//   [u8 flags: bit0 = text frame][u32 LE stale-drop watermark][the frame as the socket gave it]
//
// fuzzInput wraps a frame that way. seedFrames builds the frames a peer and a client receive,
// with the server's own encoders: every event of the OT3-391 peerfuzz corpus
// (test/fixtures/peerfuzz-corpus.json) as an event-tier frame, plus seeded mutations of each
// (the same hostile values peerfuzz.test.ts uses), the four binary batch types, session JSON,
// and the envelope edge cases. Frames captured from a harness run (net/framecapture.ts) are
// already in the input format; tools/fuzz-corpus.ts copies them in beside these.
import { createHash } from 'node:crypto';
import { MSG_ACTOR_MOVE_BATCH, MSG_EVENT, MSG_PLAYER_MOVE, MSG_PLAYER_MOVE_BATCH, packEnvelope, packEvent } from './envelope';
import { MSG_PLAYER_INPUT, MSG_PLAYER_STATE_BATCH, packInput, packInputForward, packPlayerStateBatch } from './input';
import { jsToL, lserEncode, type JsLike } from './lser';
import { packActorMoveBatch, packMoveBatchFrame, type PlayerPose } from './movement';

export interface FuzzSeed { name: string; body: JsLike }

/** One fuzzer input: the flags byte, the watermark, then the frame. */
export function fuzzInput(frame: Buffer | string, watermark = 0): Buffer {
  const text = typeof frame === 'string';
  const bytes = text ? Buffer.from(frame, 'utf8') : frame;
  const head = Buffer.alloc(5);
  head.writeUInt8(text ? 1 : 0, 0);
  head.writeUInt32LE(watermark >>> 0, 1);
  return Buffer.concat([head, bytes]);
}

/** The libFuzzer corpus name of an input: the sha1 of its bytes. */
export function corpusName(input: Buffer): string {
  return createHash('sha1').update(input).digest('hex');
}

// mulberry32, as peerfuzz.test.ts: deterministic for a seed.
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nest(depth: number): JsLike {
  let v: JsLike = 'leaf';
  for (let i = 0; i < depth; i++) v = { n: v };
  return v;
}

// The hostile values of peerfuzz.test.ts. The engine decoder sees what the server relays, and a
// relayed body can carry any of them where the server's guards let a field through.
const NASTY: (() => JsLike)[] = [
  () => '', () => 'x'.repeat(65), () => 'x'.repeat(5000), () => 'bad\u0000id', () => 'line\nbreak',
  () => '\u{1F4A5}'.repeat(40), () => '../../etc/passwd', () => 'Generated:0x1', () => '$dynamic9',
  () => Number.NaN, () => Number.POSITIVE_INFINITY, () => -1, () => 1e308, () => 2 ** 31, () => -0, () => 0.5, () => 65_536,
  () => true, () => false, () => ({}), () => [], () => nest(14),
  () => Array.from({ length: 300 }, (_, i) => i), () => ({ __kv: [[1.5, 'a'], [-1, 'b'], [true, 'c']] }),
  () => ({ __refnum: { index: 1e9, contentFile: -5 } }), () => ['iron dagger', 7, { id: '' }],
];

type Path = (string | number)[];
function paths(v: JsLike, at: Path = [], out: Path[] = []): Path[] {
  out.push(at);
  if (v && typeof v === 'object' && !(v instanceof Map)) {
    if (Array.isArray(v)) v.forEach((x, i) => paths(x, [...at, i], out));
    else for (const [k, x] of Object.entries(v)) if (!k.startsWith('__')) paths(x as JsLike, [...at, k], out);
  }
  return out;
}

function mutate(body: JsLike, rnd: () => number): JsLike {
  let root = structuredClone(body) as JsLike;
  const n = 1 + Math.floor(rnd() * 3);
  for (let m = 0; m < n; m++) {
    const all = paths(root);
    const p = all[Math.floor(rnd() * all.length)]!;
    const value = NASTY[Math.floor(rnd() * NASTY.length)]!();
    if (p.length === 0) { root = rnd() < 0.8 && root && typeof root === 'object' ? root : value; continue; }
    let parent = root as Record<string | number, JsLike>;
    for (const k of p.slice(0, -1)) parent = parent[k] as Record<string | number, JsLike>;
    const key = p[p.length - 1]!;
    const op = rnd();
    if (op < 0.15 && !Array.isArray(parent)) delete parent[key];
    else if (op < 0.25 && !Array.isArray(parent)) parent[`k${Math.floor(rnd() * 1000)}`] = value;
    else parent[key] = value;
  }
  return root && typeof root === 'object' ? root : { v: root };
}

const pose = (i: number, stamped = false): PlayerPose => ({
  x: -12_000 + i * 37.5, y: 4_000 - i * 11.25, z: 120 + i, yaw: (i * 4099) & 0xffff, pitch: (i * 37) & 0xff,
  flags: i & 0x3f, animVel: (i * 29) & 0xff, counter: stamped ? 1 : 0,
});

function withStamp(frame: Buffer, entryStart: number, entrySize: number, poseOffset: number, count: number): Buffer {
  // packActorMoveBatch writes bytes 17-19 of each pose from `counter` only; put a sample time in
  // the stamped ones (writeMove leaves 18-19 zero).
  for (let i = 0; i < count; i++) {
    const at = entryStart + i * entrySize + poseOffset;
    if ((frame[at + 17]! & 1) !== 0) frame.writeUInt16LE((i * 997) & 0xffff, at + 18);
  }
  return frame;
}

export interface SeedOptions { mutationsPerSeed?: number; seed?: number }

/** Every seed frame, named (the name says what it is; the corpus file is named by its hash). */
export function seedFrames(corpus: readonly FuzzSeed[], o: SeedOptions = {}): { what: string; input: Buffer }[] {
  const out: { what: string; input: Buffer }[] = [];
  const add = (what: string, frame: Buffer | string, watermark = 0) => out.push({ what, input: fuzzInput(frame, watermark) });
  let seq = 1;

  // Event tier: the server's encoder, so the body is well formed LSER the engine must accept.
  const rnd = prng(o.seed ?? 0x5eed745);
  const per = o.mutationsPerSeed ?? 8;
  for (const s of corpus) {
    add(`event ${s.name}`, packEvent(seq++, s.name, lserEncode(jsToL(s.body))));
    for (let i = 0; i < per; i++) {
      let body: Buffer;
      try { body = lserEncode(jsToL(mutate(s.body, rnd))); } catch { continue; } // the encoder refused it: so would the server
      add(`event ${s.name} mutation ${i}`, packEvent(seq++, s.name, body));
    }
  }
  add('event with an empty body (nil)', packEvent(seq++, 'Ping', Buffer.alloc(0)));
  add('event with a 255-byte name', packEvent(seq++, 'N'.repeat(255), lserEncode(jsToL({ a: 1 }))));

  // Movement family.
  for (const n of [0, 1, 7, 255]) {
    add(`PlayerMoveBatch x${n}`, packMoveBatchFrame(MSG_PLAYER_MOVE_BATCH, seq++,
      Array.from({ length: n }, (_, i) => ({ id: i + 1, pose: pose(i) }))));
  }
  for (const n of [0, 1, 9, 255]) {
    const entries = Array.from({ length: n }, (_, i) => ({
      // contentFile -2 is a net-addressed actor (netmanager: lserKV "net"); others a RefNum.
      ref: { index: 1000 + i, contentFile: i % 3 === 0 ? -2 : i % 3 === 1 ? 0 : 2 },
      pose: pose(i, i % 2 === 0),
    }));
    const frame = packEnvelope(MSG_ACTOR_MOVE_BATCH, seq++, packActorMoveBatch(77, entries));
    add(`ActorMoveBatch x${n}`, withStamp(frame, 11, 28, 8, n));
  }
  for (const n of [0, 1, 12]) {
    add(`PlayerStateBatch x${n}`, packEnvelope(MSG_PLAYER_STATE_BATCH, seq++,
      packPlayerStateBatch(Array.from({ length: n }, (_, i) => ({ id: i + 1, lastInputSeq: 40_000 + i, pose: pose(i) })))));
  }
  const input = packInput({ seq: 123_456, move: 1, side: -1, yaw: 0x4000, pitch: 128, flags: 0x15 });
  input.writeUInt16LE(33, 10); // simMs (netmanager reads bytes 10-11 as the simulated ms)
  add('PlayerInput forward (peer only)', packEnvelope(MSG_PLAYER_INPUT, seq++, packInputForward(7, input)));
  add('a stale PlayerMoveBatch (seq at the watermark)', packMoveBatchFrame(MSG_PLAYER_MOVE_BATCH, 500, [{ id: 1, pose: pose(1) }]), 500);

  // Session tier (text frames, handed on as one LSER string; long form from 32 bytes).
  add('session json short', '{"t":"pong"}');
  add('session json long', JSON.stringify({ t: 'welcome', world: 'vvardenfell', characters: [{ id: 'c1', name: 'Nerevar' }] }));
  add('session json empty', '');

  // Envelope edge cases: each is dropped and counted (malformed) or stale.
  const raw = (what: string, bytes: number[]) => add(what, Buffer.from(bytes));
  raw('frame shorter than the header', [0x02, 0x00, 0x01]);
  raw('event without a name length', [0x02, 0x00, 0x01, 0, 0, 0]);
  raw('event with a zero name length', [0x02, 0x00, 0x01, 0, 0, 0, 0]);
  raw('event name longer than the frame', [0x02, 0x00, 0x01, 0, 0, 0, 9, 0x41]);
  raw('event name with a space', [0x02, 0x00, 0x01, 0, 0, 0, 2, 0x41, 0x20]);
  raw('client-only PlayerMove type', [MSG_PLAYER_MOVE & 0xff, MSG_PLAYER_MOVE >> 8, 2, 0, 0, 0, ...new Array<number>(20).fill(0)]);
  raw('reserved type', [0xff, 0xff, 3, 0, 0, 0, 0]);
  raw('PlayerMoveBatch count larger than the frame', [MSG_PLAYER_MOVE_BATCH & 0xff, MSG_PLAYER_MOVE_BATCH >> 8, 9, 0, 0, 0, 5, 1, 2]);
  raw('ActorMoveBatch header only', [MSG_ACTOR_MOVE_BATCH & 0xff, MSG_ACTOR_MOVE_BATCH >> 8, 10, 0, 0, 0, 1, 2, 3]);
  raw('event body with a bad format version', [MSG_EVENT, 0, 11, 0, 0, 0, 1, 0x41, 0x07, 0x00]);
  return out;
}
