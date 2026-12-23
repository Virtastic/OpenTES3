// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1933 (OT3-3071): A CEILING FOR ALL GAME FILE DOWNLOADS TOGETHER. A newcomer takes about 330 MB in the first minutes, as fast as
// their line goes, and the game's own messages leave by the same line of ours. With a ceiling below that line's speed the messages always
// find room. 0 = no ceiling, the default: then nothing here touches a download (mwdata-routes.ts asks `on()` once per request).
//
// FAIR BETWEEN PEOPLE, not between requests: a page has up to eight open. Whoever has a piece waiting gets one in turn, and within one
// person their requests take turns, so none falls silent (the page gives a request up after 12 s without a byte). A browser that takes
// its bytes slowly has nothing waiting here, and its share goes to the others.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { guardedTimeout } from '../core/beat';
import { log } from '../log';

/** The live setting: a file in the shared dir with a number in it (Mbit/s, 0 = no ceiling). While it exists it counts instead of
 *  `[limits] mwdataMbit`; written, changed or removed it takes effect within CHECK_MS, without a restart. */
export const MWDATA_MBIT_FILE = 'mwdata-mbit';
const CHECK_MS = 1000;
/** One turn: what the ceiling carries in a second, divided by the downloads open, between these two. So nobody waits much longer than a
 *  second for the next one, and where there is room a turn is a whole piece as the disk gives it (each turn costs processor time). */
const TURN = 16 << 10, TURN_MOST = 64 << 10;
/** Unused line kept for a timer that comes late. */
const SLACK_MS = 20;
/** Under this for each person downloading, a piece of 2 MB comes near the page's own limit for it (48 s). */
export const LEAST_MBIT_EACH = 1;

/** The ceiling in force, in Mbit/s. */
export function mwdataCeiling(configured: number, dir: string, now: () => number = Date.now): () => number {
  const file = join(dir, MWDATA_MBIT_FILE);
  let at = -Infinity, value = configured, told: string | undefined;
  return () => {
    if (now() - at < CHECK_MS) return value;
    at = now();
    let raw: string | undefined;
    try { raw = readFileSync(file, 'utf8').trim(); } catch { /* no file: the configured one */ }
    const n = Number(raw);
    const good = raw === undefined || (raw !== '' && Number.isFinite(n) && n >= 0);
    // Something else in the file (half written, a unit behind the number): what was in force stays.
    if (good) value = raw === undefined ? configured : n;
    const say = good ? `${value}` : `bad:${raw}`;
    if (say !== told && (told !== undefined || value > 0 || !good)) {
      log(good ? 'info' : 'warn', good ? 'mwdata.ceiling' : 'mwdata.ceiling_unreadable', { mbit: value, live: raw !== undefined, file });
    }
    told = say;
    return value;
  };
}

interface Turn { bytes: number; go: () => void }
interface Clock { now(): number; after(f: () => void, ms: number): void }

export class SharedLine {
  private readonly queues = new Map<string, Turn[]>(); // who -> their waiting pieces, oldest first; the first key's turn is next
  private readonly people = new Map<string, number>(); // who -> downloads open
  private downloads = 0;
  private freeAt = 0; // when the line has carried what was let through
  private busy = false; // run() is on, or its timer is set
  private saidTight = -Infinity;

  constructor(private readonly mbit: () => number,
    private readonly clock: Clock = { now: () => performance.now(), after: (f, ms) => { guardedTimeout('mwdata_line', f, ms); } }) {}

  on(): boolean { return this.mbit() > 0; }

  /** Goes between a download's source and its response. */
  pace(who: string): Transform {
    this.people.set(who, (this.people.get(who) ?? 0) + 1);
    this.downloads++;
    let mine: Turn | undefined, gone = false;
    const t: Transform = new Transform({
      transform: (chunk: Buffer, _enc, done) => {
        const next = (at: number): void => {
          if (gone || at >= chunk.length) { done(); return; }
          const piece = chunk.subarray(at, at + Math.max(TURN, Math.min(TURN_MOST, Math.floor(this.mbit() * 125_000 / this.downloads))));
          mine = { bytes: piece.length, go: () => { mine = undefined; t.push(piece); next(at + piece.length); } };
          this.ask(who, mine);
        };
        next(0);
      },
      destroy: (err, cb) => {
        if (!gone) {
          gone = true;
          this.downloads--;
          const n = this.people.get(who)! - 1;
          if (n > 0) this.people.set(who, n); else this.people.delete(who);
          const q = this.queues.get(who), i = mine && q ? q.indexOf(mine) : -1;
          if (i >= 0) { q!.splice(i, 1); if (!q!.length) this.queues.delete(who); }
        }
        cb(err);
      },
    });
    return t;
  }

  private ask(who: string, t: Turn): void {
    const q = this.queues.get(who);
    if (q) q.push(t); else this.queues.set(who, [t]);
    if (!this.busy) this.run();
  }

  private run(): void {
    this.busy = true;
    const mbit = this.mbit(), now = this.clock.now();
    this.freeAt = Math.max(this.freeAt, now - SLACK_MS);
    if (mbit > 0 && mbit < this.people.size * LEAST_MBIT_EACH && now - this.saidTight > 60_000) {
      this.saidTight = now;
      log('warn', 'mwdata.ceiling_tight', { mbit, people: this.people.size });
    }
    while (this.queues.size && (this.freeAt <= now || mbit <= 0)) { // 0 again: whoever waits goes
      const [who, q] = this.queues.entries().next().value!;
      const t = q.shift()!;
      this.queues.delete(who);
      if (q.length) this.queues.set(who, q); // behind everybody else
      if (mbit > 0) this.freeAt += t.bytes * 8 / (mbit * 1000);
      t.go();
    }
    if (this.queues.size) this.clock.after(() => this.run(), Math.max(1, Math.ceil(this.freeAt - now)));
    else this.busy = false;
  }
}
