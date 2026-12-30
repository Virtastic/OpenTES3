// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2688: WHAT A PLAYER ACROSS A CELL BORDER GETS OF A BATCH THAT IS THINNED FOR THEM. An ActorMoveBatch goes
// to the next cells only every third or fifteenth time, by the distance to the middle of its cell. A creature's bite
// stands in one batch alone (its use bit is up for one frame of the simulator), and the page plays a blow when the bit
// goes up and lets it go when it goes down: thinned, two of three bites were never drawn. So of a batch that is not
// due they still get, and nothing else: whoever's use bit CHANGED in it within BLOW_REACH, and whoever stands within
// FIGHT_REACH of them. What that costs with a crowd: bots/borderbites-bench.ts.
// Layout (PROTOCOL.md 0x0200): [u32 epoch][u8 count] + count x (8-byte ref + 20-byte pose).

const HEAD = 5, ENTRY = 28, X_AT = 8, Y_AT = 12, FLAGS_AT = 8 + 15, USE = 8;
/** Around a player, bodies on the other side of a border are sent every time: 10 m, whoever fights them or is about to. */
export const FIGHT_REACH = 700;
/** A blow is told as far as the near band goes, 58 m. Beyond it a bite is a few points high, and telling it to a whole town cost more than all the rest. */
export const BLOW_REACH = 4096;
/** A use bit last seen up this many batches ago says nothing any more: they left this stream with it and came back. */
const FORGET = 20;

/** The use bits of one stream (a cell, or one tag set of it), and what changed with each batch. */
export class UseChanges {
  private readonly up = new Map<number, number>(); // ref -> the batch it was last seen up in

  /** The entries of this batch whose use bit is not what the stream said last, by index; undefined: none. */
  of(payload: Buffer, batchNo: number): number[] | undefined {
    let out: number[] | undefined;
    const count = payload[4]!;
    for (let i = 0, off = HEAD; i < count; i++, off += ENTRY) {
      const using = (payload[off + FLAGS_AT]! & USE) !== 0;
      if (!using && this.up.size === 0) continue;
      const ref = payload.readInt32LE(off + 4) * 0x100000000 + payload.readUInt32LE(off);
      const last = this.up.get(ref);
      if (using) this.up.set(ref, batchNo); else if (last !== undefined) this.up.delete(ref);
      if (using !== (last !== undefined && batchNo - last <= FORGET)) (out ??= []).push(i);
    }
    return out;
  }
}

/** The batch with these entries only. */
export function cutBatch(payload: Buffer, entries: readonly number[]): Buffer {
  const out = Buffer.allocUnsafe(HEAD + entries.length * ENTRY);
  payload.copy(out, 0, 0, 4);
  out.writeUInt8(entries.length, 4);
  entries.forEach((i, j) => payload.copy(out, HEAD + j * ENTRY, HEAD + i * ENTRY, HEAD + (i + 1) * ENTRY));
  return out;
}

/** One batch, cut for everybody it is not due for: the places in it are read once, not once for each of them. */
export class BatchParts {
  private readonly x: Float64Array;
  private readonly y: Float64Array;
  private x0 = Infinity;
  private x1 = -Infinity;
  private y0 = Infinity;
  private y1 = -Infinity;

  constructor(payload: Buffer, private readonly changed: number[] | undefined) {
    const n = payload[4]!, x = (this.x = new Float64Array(n)), y = (this.y = new Float64Array(n));
    const at = new DataView(payload.buffer, payload.byteOffset, payload.length);
    for (let i = 0, off = HEAD; i < n; i++, off += ENTRY) {
      const px = (x[i] = at.getFloat32(off + X_AT, true)), py = (y[i] = at.getFloat32(off + Y_AT, true));
      if (px < this.x0) this.x0 = px;
      if (px > this.x1) this.x1 = px;
      if (py < this.y0) this.y0 = py;
      if (py > this.y1) this.y1 = py;
    }
  }

  /** The entries somebody at this place gets: those within FIGHT_REACH and, of `changed`, those within BLOW_REACH; `changed`
   *  itself when that is all, so that its frame can be shared; undefined: none. */
  at(px: number, py: number): number[] | undefined {
    const { x, y, changed } = this;
    if (changed === undefined && this.apart(px, py, FIGHT_REACH) || this.apart(px, py, BLOW_REACH)) return undefined;
    const close = !this.apart(px, py, FIGHT_REACH);
    let out: number[] | undefined;
    let next = 0; // of `changed`
    let same = changed !== undefined;
    for (let i = 0, n = x.length; i < n; i++) {
      const blow = changed !== undefined && changed[next] === i;
      if (blow) next++; else if (!close) continue;
      const dx = x[i]! - px, dy = y[i]! - py, r = blow ? BLOW_REACH : FIGHT_REACH, within = dx * dx + dy * dy <= r * r;
      if (within !== blow) same = false;
      if (within) (out ??= []).push(i);
    }
    return same ? changed : out;
  }

  /** Farther than `r` from every body of the batch, on one axis at least. */
  private apart(px: number, py: number, r: number): boolean {
    return px < this.x0 - r || px > this.x1 + r || py < this.y0 - r || py > this.y1 + r;
  }
}
