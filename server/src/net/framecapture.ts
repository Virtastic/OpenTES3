// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-745: CAPTURE THE FRAMES THE SERVER SENDS THE SIM PEER, as seeds for the engine's
// inbound-decode fuzzer (openmw/apps/mwmp_fuzz). Off unless OMW_PEER_FRAME_CAPTURE names a
// directory: a harness or dev run only, never production (the frames carry players' state).
// Each distinct frame is written once, in the fuzzer's input format (proto/fuzzcorpus.ts
// fuzzInput) and named by its sha1, up to OMW_PEER_FRAME_CAPTURE_MAX files (default 5000).
// Movement batches repeat with new poses every tick, so at most 200 of each binary type are kept.
// A write error turns the capture off; it never reaches the connection.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { corpusName, fuzzInput } from '../proto/fuzzcorpus';
import { log } from '../log';

const PER_BINARY_TYPE = 200;

export class FrameCapture {
  private seen = new Set<string>();
  private perType = new Map<number, number>();
  private written = 0;
  private dead = false;

  constructor(readonly dir: string, readonly max = 5000) {
    mkdirSync(dir, { recursive: true });
  }

  get count(): number { return this.written; }

  record(frame: string | Buffer): void {
    if (this.dead || this.written >= this.max) return;
    if (typeof frame !== 'string' && frame.length >= 2) {
      const type = frame.readUInt16LE(0);
      if (type !== 0x0002) {
        const n = this.perType.get(type) ?? 0;
        if (n >= PER_BINARY_TYPE) return;
        this.perType.set(type, n + 1);
      }
    }
    const input = fuzzInput(frame);
    const name = corpusName(input);
    if (this.seen.has(name)) return;
    this.seen.add(name);
    try {
      writeFileSync(join(this.dir, name), input);
      this.written++;
    } catch (e) {
      this.dead = true;
      log('warn', 'framecapture.off', { dir: this.dir, error: String(e) });
    }
  }
}

function fromEnv(): FrameCapture | undefined {
  const dir = process.env.OMW_PEER_FRAME_CAPTURE;
  if (!dir) return undefined;
  const max = Number(process.env.OMW_PEER_FRAME_CAPTURE_MAX ?? 5000);
  try {
    const c = new FrameCapture(dir, Number.isFinite(max) && max > 0 ? max : 5000);
    log('info', 'framecapture.on', { dir, max: c.max });
    return c;
  } catch (e) {
    log('warn', 'framecapture.off', { dir, error: String(e) });
    return undefined;
  }
}

/** The process's capture, or undefined (the default: one null check per peer frame). */
export const peerFrameCapture: FrameCapture | undefined = fromEnv();
