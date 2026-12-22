// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-745: the seed corpus and the harness frame capture for the engine's inbound-decode fuzzer
// (openmw/apps/mwmp_fuzz). The inputs must be in the target's layout ([u8 flags][u32 watermark]
// [frame]), cover every frame type the decoder branches on, and the event bodies must be LSER the
// server itself decodes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { corpusName, fuzzInput, seedFrames, type FuzzSeed } from '../src/proto/fuzzcorpus';
import { unpackEnvelope, unpackEvent } from '../src/proto/envelope';
import { lserDecode } from '../src/proto/lser';
import { FrameCapture } from '../src/net/framecapture';

const corpus = (JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'peerfuzz-corpus.json'), 'utf8')) as { seeds: FuzzSeed[] }).seeds;

test('fuzzInput: flags, watermark, then the frame', () => {
  const bin = fuzzInput(Buffer.from([2, 0, 9, 0, 0, 0]), 0x01020304);
  assert.deepEqual([...bin], [0, 4, 3, 2, 1, 2, 0, 9, 0, 0, 0]);
  const text = fuzzInput('{}');
  assert.equal(text[0], 1);
  assert.equal(text.subarray(5).toString(), '{}');
  srcMatch(corpusName(text), /^[0-9a-f]{40}$/);
});

test('seedFrames: deterministic, every decoder branch, event bodies the server decodes', () => {
  const a = seedFrames(corpus);
  const b = seedFrames(corpus);
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) if (!a[i]!.input.equals(b[i]!.input)) assert.fail(`seed ${i} (${a[i]!.what}) differs between runs`);
  assert.ok(a.length > corpus.length * 5, `only ${a.length} inputs`);

  const types = new Map<number, number>();
  let text = 0, plainEvents = 0, netActor = 0, stamped = 0;
  for (const { what, input } of a) {
    assert.ok(input.length >= 5, what);
    if (input[0] === 1) { text++; continue; }
    const frame = input.subarray(5);
    if (frame.length < 6) continue;
    const env = unpackEnvelope(frame);
    types.set(env.type, (types.get(env.type) ?? 0) + 1);
    if (env.type === 0x0002 && corpus.some((s) => what === `event ${s.name}`)) {
      const ev = unpackEvent(env.payload);
      assert.equal(`event ${ev.name}`, what);
      assert.doesNotThrow(() => lserDecode(ev.body), what);
      plainEvents++;
    }
    if (env.type === 0x0200 && env.payload.length > 5) {
      const n = env.payload[4]!;
      for (let i = 0; i < n; i++) {
        const e = env.payload.subarray(5 + i * 28, 5 + (i + 1) * 28);
        if (e.readInt32LE(4) === -2) netActor++;
        if ((e[8 + 17]! & 1) === 1 && e.readUInt16LE(8 + 18) !== 0) stamped++;
      }
    }
    if (env.type === 0x0102) assert.equal(frame.length, 20, 'PlayerInput forward is exactly 6 + 2 + 12');
  }
  assert.equal(plainEvents, corpus.length, 'every peerfuzz seed as an event frame');
  for (const t of [0x0002, 0x0101, 0x0102, 0x0103, 0x0200]) assert.ok((types.get(t) ?? 0) > 0, `type 0x${t.toString(16)} missing`);
  assert.ok((types.get(0x0002) ?? 0) > corpus.length * 4, 'mutations of the event seeds');
  assert.ok(text >= 2, 'session JSON frames');
  assert.ok(netActor > 0 && stamped > 0, 'net-addressed actors and stamped poses');
  assert.ok(a.some((s) => s.what.startsWith('a stale') && s.input.readUInt32LE(1) === 500), 'a stale frame with its watermark');
});

test('FrameCapture: one file per distinct frame, in the input format; movement capped per type; a max', () => {
  const dir = mkdtempSync(join(tmpdir(), 'framecap-'));
  try {
    const cap = new FrameCapture(dir, 260);
    const ev = Buffer.from([2, 0, 1, 0, 0, 0, 1, 0x41, 0]);
    cap.record(ev);
    cap.record(ev);
    cap.record('{"t":"pong"}');
    assert.equal(cap.count, 2, 'a repeated frame is written once');
    const files = readdirSync(dir);
    const one = readFileSync(join(dir, files.find((f) => f === corpusName(fuzzInput(ev)))!));
    assert.ok(one.equals(fuzzInput(ev)));
    for (let i = 0; i < 300; i++) {
      const f = Buffer.alloc(7); f.writeUInt16LE(0x0101, 0); f.writeUInt32LE(i + 1, 2);
      cap.record(f);
    }
    assert.equal(cap.count, 202, 'at most 200 movement frames of one type');
    for (let i = 0; i < 100; i++) cap.record(Buffer.from([2, 0, i, 0, 0, 0, 1, 0x42, 0]));
    assert.equal(cap.count, 260, 'stops at the max');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the connection captures only what goes to the sim peer, and only when the capture is on', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'src', 'net', 'connection.ts'), 'utf8');
  const hook = 'if (peerFrameCapture && this.player?.system === true) peerFrameCapture.record(frame);';
  assert.equal(src.split(hook).length - 1, 2, 'wsSend and sendLossy');
  const cap = readFileSync(join(import.meta.dirname, '..', 'src', 'net', 'framecapture.ts'), 'utf8');
  srcMatch(cap, /const dir = process\.env\.OMW_PEER_FRAME_CAPTURE;\n\s*if \(!dir\) return undefined;/);
});
