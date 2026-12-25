// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2256 (finding 1021): ONE CHUNK PER TURN AND SOCKET. The writes of a loop turn already left in one
// system call (OT3-525), but as a list of some ten chunks: `ws` hands the socket a new four-byte header and the
// message for every frame, and each chunk pays for its own place in the stream's queue, its own callback and
// its own entry in the call. At 100 players that is 40,000 chunks a second, a third of the server.
//
// Here the frames of the turn are put behind each other in one buffer, header and message, and the socket gets
// that. The bytes on the wire are the ones `ws` would have written, in the same order (test/turnwriter.test.ts).
//
// Only what `ws` would pass straight through is taken: an uncompressed binary message on a sender that is not busy
// compressing an earlier one. Everything else goes the old way, after `flush()`, so the order holds.
import * as wsModule from 'ws';
import type { WebSocket } from 'ws';
import type { Socket } from 'node:net';

/** Longer messages are not copied: `ws` writes them as they are. */
export const COPY_MAX = 16 * 1024;

interface Inner {
  _socket?: Socket | null;
  _sender?: { _state?: number; _firstFragment?: boolean; _queue?: unknown[];
    _extensions?: Record<string, { params?: Record<string, unknown>; _threshold?: number } | undefined> } | null;
}

/** The length of the header a server puts before a message of `n` bytes (RFC 6455, never masked). */
export const headerLength = (n: number): number => (n < 126 ? 2 : n < 65536 ? 4 : 10);

/** Does this version of `ws` still look the way `ready` reads it? If not, nothing is taken over. */
export const wsShapeKnown: boolean = (() => {
  try {
    const { Sender } = wsModule as unknown as { Sender: new (socket: unknown) => { _state?: unknown; _firstFragment?: unknown; _queue?: unknown; _extensions?: unknown } };
    const s = new Sender({});
    return s._state === 0 && s._firstFragment === true && Array.isArray(s._queue) && typeof s._extensions === 'object';
  } catch { return false; }
})();

export class TurnWriter {
  private frames: Buffer[] = [];
  private done: (() => void)[] = [];
  /** What `flush` will write, headers included. */
  bytes = 0;

  constructor(private readonly ws: WebSocket) {}

  /** Would `ws` write this binary message now, uncompressed and unqueued? */
  private ready(length: number, compress: boolean): boolean {
    if (!wsShapeKnown || length > COPY_MAX) return false;
    const { _sender: s, _socket: sock } = this.ws as unknown as Inner;
    if (!s || !sock || s._state !== 0 || s._firstFragment !== true || s._queue!.length > 0) return false;
    if (!compress) return true;
    const deflate = s._extensions!['permessage-deflate'];
    return !deflate || (deflate.params?.server_no_context_takeover === true && length < (deflate._threshold ?? 0));
  }

  /** Is an earlier message still being compressed? It goes to the socket when it is ready, in some later turn. */
  get compressing(): boolean {
    const s = (this.ws as unknown as Inner)._sender;
    return !wsShapeKnown || !s || s._state !== 0 || s._queue!.length > 0;
  }

  /** Takes the message for this turn's chunk; false = the caller must `flush()` and send it through `ws`.
   *  `done` runs when the chunk has been written, as the callback of `ws.send` does. */
  add(frame: Buffer, compress: boolean, done?: () => void): boolean {
    if (!this.ready(frame.length, compress)) return false;
    this.frames.push(frame);
    this.bytes += headerLength(frame.length) + frame.length;
    if (done) this.done.push(done);
    return true;
  }

  /** Writes the turn's chunk. Must run before anything else writes to the socket. */
  flush(): void {
    if (this.frames.length === 0) return;
    const { frames, done, bytes } = this;
    this.frames = [];
    this.done = [];
    this.bytes = 0;
    const sock = (this.ws as unknown as Inner)._socket;
    if (!sock || sock.destroyed || sock.writableEnded || this.ws.readyState !== this.ws.OPEN) return; // closing: nobody reads it
    const out = Buffer.allocUnsafe(bytes);
    let at = 0;
    for (const f of frames) {
      const n = f.length;
      out[at++] = 0x82; // the whole message, binary
      if (n < 126) out[at++] = n;
      else { out[at++] = 126; out[at++] = n >>> 8; out[at++] = n & 0xff; } // COPY_MAX keeps it under 64 KiB
      out.set(f, at);
      at += n;
    }
    if (done.length === 0) sock.write(out);
    else sock.write(out, () => { for (const d of done) d(); });
  }
}
