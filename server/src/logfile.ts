// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-3495: THE LOG FILE, WRITTEN OFF THE EVENT LOOP. Every line was a writeSync on the thread that moves everybody. A
// plain write waits as long as the file system does (its journal, 4 s on a busy disk), and the world stood still with it.
// A line goes into a queue here now, and Node's thread pool writes the queue, one chunk at a time, in order; the rotation
// happens between two chunks, there too.
//
// - Each chunk is written AT A PLACE (pwrite), not at the end. So flushSync, at a crash or an exit, can write the chunk that
//   is under way once more, at the same place with the same bytes, and the rest behind it: nothing twice, nothing torn,
//   whether the thread's own write lands before it, after it or never.
// - A disk that does not take the lines never throws into the game: the chunk is tried again each RETRY_MS. The queue has a
//   limit; past it the oldest lines go, and the file says how many (log.lines_dropped).
// - Whoever reads the file of a running server may find the newest lines missing for a moment: settled() waits for them.
// - Lost with a process that is killed outright (SIGKILL, a crash of Node itself): the lines still in the queue. Also those
//   logged just before the loop hangs for good: the queue moves on only when the loop does. The journal has them (stdout).
// - ONE PROCESS PER FILE. Two that append may share one; two that write at a place write over each other. Each world and the
//   gateway have a data dir, and so a log, of their own: it must stay so.
import {
  close, closeSync, constants, fstat, fstatSync, open, openSync, rename, unlink, write, writeSync,
} from 'node:fs';
import { promisify } from 'node:util';
import { guardedTimeout } from './core/beat';

/** What the file needs of the disk. A test hands in a slow or a broken one. */
export interface LogDisk {
  open(path: string): Promise<number>;
  size(fd: number): Promise<number>;
  write(fd: number, buf: Buffer, from: number, at: number): Promise<number>; // resolves to the bytes written
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
  close(fd: number): Promise<void>;
  openSync(path: string): number;
  sizeSync(fd: number): number;
  writeSync(fd: number, buf: Buffer, from: number, at: number): number;
  closeSync(fd: number): void;
}

// Not 'a': with O_APPEND Linux writes at the end, whatever place it is given.
const FLAGS = constants.O_WRONLY | constants.O_CREAT;
const openP = promisify(open), fstatP = promisify(fstat), renameP = promisify(rename), unlinkP = promisify(unlink), closeP = promisify(close);
export const realDisk: LogDisk = {
  open: (path) => openP(path, FLAGS, 0o666),
  size: async (fd) => (await fstatP(fd)).size,
  write: (fd, buf, from, at) => new Promise((done, fail) => {
    write(fd, buf, from, buf.length - from, at, (err, n) => { if (err) fail(err); else done(n); });
  }),
  rename: (from, to) => renameP(from, to),
  unlink: (path) => unlinkP(path),
  close: (fd) => closeP(fd),
  openSync: (path) => openSync(path, FLAGS, 0o666),
  sizeSync: (fd) => fstatSync(fd).size,
  writeSync: (fd, buf, from, at) => writeSync(fd, buf, from, buf.length - from, at),
  closeSync: (fd) => closeSync(fd),
};

const CHUNK_BYTES = 256 * 1024;
const RETRY_MS = 1_000;
const NL = String.fromCharCode(10);
const gone = (err: unknown): boolean => (err as { code?: string }).code === 'ENOENT';

interface Chunk {
  buf: Buffer;
  at?: number; // its place in the file, once that is known
  saved?: boolean; // flushSync wrote it: what the thread pool still says about it does not matter
}

export interface LogFileOptions {
  maxBytes: number; // a file goes to .1 before it grows past this
  keep: number; // so many old files
  maxQueue: number; // bytes of lines waiting
  onError?: (err: unknown) => void;
  disk?: LogDisk;
}

export class LogFile {
  private readonly disk: LogDisk;
  private fd: number;
  private lines: string[] = [];
  private head = 0; // lines before it are gone: shift() moves the whole array
  private queued = 0; // bytes
  private dropped = 0;
  private chunk: Chunk | undefined; // under way, or waiting to be tried again
  private torn: { buf: Buffer; at: number } | undefined; // flushSync could not finish it: next, whole, at the same place
  private running = false; // the thread pool may hold this fd: nobody closes it meanwhile
  private shifted = false; // .1 and older have gone up one: a rotation tried again does not push them out
  private moved = false; // the full file is .1 already, and the new one is not open yet
  private retired = false;
  private retry: NodeJS.Timeout | undefined;
  private waiting: (() => void)[] = [];

  /** Opens the file, on this thread (boot). Throws when it cannot. */
  constructor(readonly path: string, private readonly o: LogFileOptions) {
    this.disk = o.disk ?? realDisk;
    this.fd = this.disk.openSync(path);
  }

  private get idle(): boolean { return !this.running && !this.chunk && this.empty; }
  private get empty(): boolean { return this.head >= this.lines.length && this.dropped === 0 && !this.torn; }

  /** One line, without its line end. Never waits for the disk and never throws. */
  add(line: string): void {
    this.lines.push(line);
    this.queued += Buffer.byteLength(line) + 1;
    while (this.queued > this.o.maxQueue && this.head < this.lines.length - 1) {
      this.queued -= Buffer.byteLength(this.lines[this.head]!) + 1;
      this.lines[this.head++] = ''; // or the array would hold it until compact()
      this.dropped++;
    }
    this.compact();
    if (!this.running && !this.retry) void this.pump();
  }

  /** Resolves when every line logged so far is in the file. With a disk that takes nothing it does not resolve: a caller
   *  that cannot wait puts its own limit beside it. */
  settled(): Promise<void> {
    return this.idle ? Promise.resolve() : new Promise((done) => { this.waiting.push(done); });
  }

  /** Everything still in memory, NOW, on this thread: a crash, an exit. In order, nothing twice. Never throws. */
  flushSync(): void {
    try {
      const c = this.chunk;
      let end: number | undefined;
      if (c && !c.saved) {
        c.at ??= this.disk.sizeSync(this.fd);
        this.putSync(c.buf, c.at);
        c.saved = true;
        end = c.at + c.buf.length;
      }
      for (;;) {
        if (!this.torn) {
          const buf = this.take();
          if (!buf) break;
          this.torn = { buf, at: end ?? this.disk.sizeSync(this.fd) };
        }
        const { buf, at } = this.torn;
        this.putSync(buf, at);
        this.torn = undefined;
        end = at + buf.length;
      }
    } catch (err) {
      this.report(err);
      if (!this.running) this.tryLater();
    }
  }

  /** Another file takes over (tests): what is left is written, and the fd goes once the thread pool is done with it. */
  retire(): void {
    if (this.retired) return;
    this.flushSync();
    this.retired = true;
    if (this.retry) { clearTimeout(this.retry); this.retry = undefined; }
    if (!this.running) this.closeNow();
  }

  private closeNow(): void { try { this.disk.closeSync(this.fd); } catch { /* closed already */ } }

  private report(err: unknown): void { try { this.o.onError?.(err); } catch { /* the reporter's own trouble */ } }

  private tryLater(): void {
    if (this.retired || this.retry) return;
    this.retry = guardedTimeout('logRetry', () => { this.retry = undefined; return this.pump(); }, RETRY_MS);
    this.retry.unref();
  }

  private compact(): void {
    if (this.head < 1024 || this.head * 2 < this.lines.length) return;
    this.lines = this.lines.slice(this.head);
    this.head = 0;
  }

  /** The next lines as one piece, or undefined. */
  private take(): Buffer | undefined {
    if (this.head >= this.lines.length && this.dropped === 0) return undefined;
    let text = '', bytes = 0;
    if (this.dropped > 0) {
      text = JSON.stringify({
        ts: new Date().toISOString(), level: 'warn', event: 'log.lines_dropped', lines: this.dropped,
        note: 'the disk did not take the log in time: the oldest waiting lines were left out here; stdout has them',
      }) + NL;
      this.dropped = 0;
    }
    while (this.head < this.lines.length) {
      const line = this.lines[this.head]!, n = Buffer.byteLength(line) + 1;
      if (bytes > 0 && bytes + n > Math.min(CHUNK_BYTES, this.o.maxBytes / 2)) break;
      text += line + NL;
      bytes += n;
      this.queued -= n;
      this.lines[this.head++] = '';
    }
    if (this.head >= this.lines.length) { this.lines = []; this.head = 0; } else this.compact();
    return Buffer.from(text);
  }

  private putSync(buf: Buffer, at: number): void {
    for (let n = 0; n < buf.length;) {
      const wrote = this.disk.writeSync(this.fd, buf, n, at + n);
      if (wrote <= 0) throw new Error('the disk took nothing');
      n += wrote;
    }
  }

  private async pump(): Promise<void> {
    if (this.running || this.retired) return;
    this.running = true;
    try {
      for (;;) {
        if (!this.chunk && this.torn) {
          this.chunk = { ...this.torn };
          this.torn = undefined;
        }
        if (!this.chunk) {
          const buf = this.take();
          if (!buf) break;
          this.chunk = { buf };
        }
        const c = this.chunk;
        if (c.at === undefined) {
          // Asked each time and not counted: somebody may have cut the file, or an older process may still write its last lines.
          let size = await this.disk.size(this.fd);
          if (!c.saved && (this.moved || (size > 0 && size + c.buf.length >= this.o.maxBytes))) size = await this.rotate(size, c);
          if (!c.saved) c.at ??= size;
        }
        for (let n = 0; n < c.buf.length && !c.saved;) {
          const wrote = await this.disk.write(this.fd, c.buf, n, c.at! + n);
          if (wrote <= 0) throw new Error('the disk took nothing');
          n += wrote;
        }
        this.chunk = undefined;
        if (this.retired) break;
      }
    } catch (err) {
      if (this.chunk?.saved) this.chunk = undefined;
      this.report(err);
      this.tryLater();
    } finally {
      this.running = false;
      if (this.retired) this.closeNow();
      if (this.idle || this.retired) for (const done of this.waiting.splice(0)) done();
    }
  }

  /** The full file to .1, and so on; the oldest goes. Returns the size of the file that is open then. It fails softly: the
   *  lines go on into the full file, and the next chunk tries again. */
  private async rotate(size: number, c: Chunk): Promise<number> {
    const { path, o, disk } = this;
    const old = this.fd;
    let next: number;
    try {
      if (!this.moved) {
        const ifThere = (err: unknown): void => { if (!gone(err)) throw err; };
        if (!this.shifted) {
          await disk.unlink(`${path}.${o.keep}`).catch(ifThere);
          for (let i = o.keep - 1; i > 0; i--) await disk.rename(`${path}.${i}`, `${path}.${i + 1}`).catch(ifThere);
          this.shifted = true;
        }
        await disk.rename(path, `${path}.1`).catch(ifThere);
        this.moved = true;
      }
      next = await disk.open(path);
    } catch (err) {
      this.report(err);
      return size;
    }
    if (this.torn || (c.at !== undefined && !c.saved)) { // flushSync got half of it into the old file: the rest belongs there
      await disk.close(next).catch(() => undefined);
      return size;
    }
    this.fd = next;
    this.moved = this.shifted = false;
    await disk.close(old).catch(() => undefined);
    return disk.size(next);
  }
}
