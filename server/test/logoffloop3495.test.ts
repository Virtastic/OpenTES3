// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3495: the log file is written off the event loop (src/logfile.ts). A disk that did not take a line for seconds stopped
// the world for as long.
// WHAT THIS DOES NOT COVER: SQLite's commits are still made on the loop. A disk that holds one of those still stops the world;
// slowcommit3495.test.ts is about its name in the log, not about the stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { LogFile, realDisk, type LogDisk } from '../src/logfile';
import { srcMatch } from './srcassert';
import { tmpDataDir } from './helpers';
import { slowRun, writeWait } from './writewait';

const KEEP = 5;
/** What the files hold, oldest first. */
function rows(path: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (let i = KEEP; i >= 0; i--) {
    const f = i === 0 ? path : `${path}.${i}`;
    if (existsSync(f)) for (const l of readFileSync(f, 'utf8').split('\n')) if (l !== '') out.push(JSON.parse(l) as Record<string, unknown>);
  }
  return out;
}
/** The first place where `i` does not go on by one from `from`, or undefined. */
function firstGap(got: Record<string, unknown>[], from: number, n: number): string | undefined {
  const is = got.filter((e) => typeof e.i === 'number').map((e) => e.i as number);
  const at = is.findIndex((v, k) => v !== from + k);
  if (at >= 0) return `line ${at} is ${is[at]}, not ${from + at}`;
  return is.length === n ? undefined : `${is.length} lines, not ${n}`;
}
const row = (i: number, pad = ''): string => JSON.stringify({ ts: '2026-12-25T00:00:00.000Z', event: 'test.line', i, pad });
const turn = (): Promise<void> => new Promise((r) => setImmediate(r));
const file = (t: { after(fn: () => unknown): void }): string => join(tmpDataDir(t), 'server.log');
/** A disk whose next write waits until it is let go. */
function heldDisk(over: Partial<LogDisk> = {}): { disk: LogDisk; hold(): void; letGo(): void; under(): boolean } {
  let gate: Promise<void> | undefined, open: (() => void) | undefined, under = false;
  return {
    hold() { gate = new Promise((r) => { open = r; }); },
    letGo() { gate = undefined; open?.(); },
    under: () => under,
    disk: { ...realDisk, write: async (fd, buf, from, at) => { if (gate) { under = true; await gate; under = false; } return realDisk.write(fd, buf, from, at); }, ...over },
  };
}

test('OT3-3495: the loop goes on while the disk holds a log line for 5 s, and every line is there afterwards', { skip: writeWait.why ?? false }, (t) => {
  const dir = tmpDataDir(t);
  const r = slowRun('stall', dir, 'server.log', 5_000);
  assert.ok(r.result, `the child reported (status ${r.status}): ${r.err}`);
  assert.ok(!existsSync(join(dir, 'arm')), 'a write was held at all');
  assert.ok((r.result.worst as number) < 1_000, `the loop was at most 1 s late (was ${String(r.result.worst)} ms)`);
  assert.equal(firstGap(rows(join(dir, 'logs', 'server.log')), 0, r.result.lines as number), undefined);
});

// Lines: 1 at the start, 1 that is held, 300 behind it, and the handler's own where there is one.
for (const [mode, status, lines] of [['exit', 0, 302], ['throw', 1, 302], ['reject', 1, 303], ['sigterm', 0, 303]] as const) {
  const under = writeWait.so ? 'the chunk under way is not there twice' : `(${writeWait.why}: nothing was held under way)`;
  test(`OT3-3495: ${mode}: what waits is written at the end, in order; ${under}`, (t) => {
    const dir = tmpDataDir(t);
    const r = slowRun(mode, dir, 'server.log', 3_000);
    assert.equal(r.status, status, r.err);
    if (writeWait.so) assert.ok(!existsSync(join(dir, 'arm')), 'a write was held at all');
    assert.equal(firstGap(rows(join(dir, 'logs', 'server.log')), 0, lines), undefined);
  });
}

test('OT3-3495: order and rotation under load: nothing missing, nothing twice, no file past its size', async (t) => {
  const path = file(t), log = new LogFile(path, { maxBytes: 64 * 1024, keep: KEEP, maxQueue: 1 << 24 });
  const n = 2_000; // about 300 KB: four files
  for (let i = 0; i < n; i++) { log.add(row(i, 'x'.repeat(80))); if (i % 40 === 0) await turn(); }
  await log.settled();
  assert.ok(existsSync(`${path}.3`), 'it rotated');
  for (let i = 0; i <= KEEP; i++) {
    const f = i === 0 ? path : `${path}.${i}`;
    if (existsSync(f)) assert.ok(statSync(f).size <= 64 * 1024, `${i}: ${statSync(f).size} bytes`);
  }
  assert.equal(firstGap(rows(path), 0, n), undefined);
  log.retire();
});

test('OT3-3495: flushSync beside a held write: the same place, so nothing twice, also when the held one lands later', async (t) => {
  const path = file(t), d = heldDisk(), log = new LogFile(path, { maxBytes: 1 << 20, keep: KEEP, maxQueue: 1 << 20, disk: d.disk });
  d.hold();
  for (let i = 0; i < 10; i++) log.add(row(i));
  while (!d.under()) await turn();
  log.flushSync();
  assert.equal(firstGap(rows(path), 0, 10), undefined, 'all there at once');
  for (let i = 10; i < 15; i++) log.add(row(i)); // the crash's own save goes on for up to 5 s, and logs
  d.letGo();
  await log.settled();
  assert.equal(firstGap(rows(path), 0, 15), undefined);
  log.retire();
});

test('OT3-3495: flushSync in the middle of a rotation: in order across the files', async (t) => {
  const path = file(t);
  let open: (() => void) | undefined, in1 = false;
  const gate = new Promise<void>((r) => { open = r; });
  const d = heldDisk({ rename: async (a, b) => { await realDisk.rename(a, b); if (b.endsWith('.1')) { in1 = true; await gate; } } });
  const log = new LogFile(path, { maxBytes: 4_096, keep: KEEP, maxQueue: 1 << 20, disk: d.disk });
  let i = 0;
  while (!in1) { log.add(row(i++)); await turn(); }
  log.flushSync();
  open!();
  for (let k = 0; k < 5; k++) log.add(row(i++));
  await log.settled();
  assert.equal(firstGap(rows(path), 0, i), undefined);
  log.retire();
});

test('OT3-3495: the disk fills up in the middle of a flushSync: the piece is finished later at its place, no line lost, torn or twice', async (t) => {
  const path = file(t);
  let calls = 0, half = true;
  const d = heldDisk({ writeSync: (fd, buf, from, at) => {
    if (++calls === 1 || !half) return realDisk.writeSync(fd, buf, from, at); // the chunk under way fits
    if (calls === 2) return realDisk.writeSync(fd, buf.subarray(0, from + 100), from, at); // the next piece half
    throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  } });
  const log = new LogFile(path, { maxBytes: 1 << 20, keep: KEEP, maxQueue: 1 << 20, disk: d.disk });
  d.hold();
  for (let i = 0; i < 10; i++) log.add(row(i));
  while (!d.under()) await turn();
  log.flushSync();
  assert.ok(calls >= 3, 'it was cut off in the middle');
  half = false;
  d.letGo();
  for (let i = 10; i < 15; i++) log.add(row(i));
  await log.settled();
  assert.equal(firstGap(rows(path), 0, 15), undefined);
  log.retire();
});

for (const [cut, what] of [[1, 'the chunk under way'], [2, 'the piece behind it']] as const) test(`OT3-3495: the same during a rotation, ${what} cut off: it is finished in the old file, not at that place in the new one`, async (t) => {
  const path = file(t);
  let open: (() => void) | undefined, in1 = false, calls = 0;
  const gate = new Promise<void>((r) => { open = r; });
  const disk: LogDisk = { ...realDisk,
    rename: async (a, b) => { await realDisk.rename(a, b); if (b.endsWith('.1')) { in1 = true; await gate; } },
    writeSync: (fd, buf, from, at) => {
      if (++calls < cut) return realDisk.writeSync(fd, buf, from, at);
      if (calls === cut) return realDisk.writeSync(fd, buf.subarray(0, from + 20), from, at);
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    } };
  const log = new LogFile(path, { maxBytes: 4_096, keep: KEEP, maxQueue: 1 << 20, disk });
  let i = 0;
  while (!in1) { log.add(row(i++)); await turn(); }
  for (let k = 0; k < 3; k++) log.add(row(i++)); // so that there is a piece behind it
  log.flushSync();
  assert.equal(calls, cut + 1);
  open!();
  for (let k = 0; k < 5; k++) log.add(row(i++));
  await log.settled();
  assert.equal(firstGap(rows(path), 0, i), undefined);
  log.retire();
});

test('OT3-3495: a full queue drops the oldest lines and the file says how many', async (t) => {
  const path = file(t), d = heldDisk(), log = new LogFile(path, { maxBytes: 1 << 20, keep: KEEP, maxQueue: 2_000, disk: d.disk });
  d.hold();
  for (let i = 0; i < 100; i++) log.add(row(i));
  d.letGo();
  await log.settled();
  const got = rows(path), said = got.findIndex((e) => e.event === 'log.lines_dropped');
  assert.equal(said, 1, 'after the line that was under way, before the newer ones');
  const lost = got[said]!.lines as number;
  assert.ok(lost > 50, `${lost} dropped`);
  assert.equal(firstGap(got.slice(2), 1 + lost, 99 - lost), undefined, 'the newest are kept');
  log.retire();
});

test('OT3-3495: a disk that refuses never throws at whoever logs, is reported, and gets the lines later', async (t) => {
  const path = file(t), said: string[] = [];
  let full = true;
  const no = (): never => { throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }); };
  const disk: LogDisk = { ...realDisk,
    write: async (fd, buf, from, at) => (full ? no() : realDisk.write(fd, buf, from, at)),
    writeSync: (fd, buf, from, at) => (full ? no() : realDisk.writeSync(fd, buf, from, at)) };
  const log = new LogFile(path, { maxBytes: 1 << 20, keep: KEEP, maxQueue: 1 << 20, disk, onError: (e) => { said.push(String(e)); throw new Error('the reporter fails too'); } });
  for (let i = 0; i < 5; i++) { log.add(row(i)); await turn(); }
  while (said.length === 0) await turn();
  log.flushSync(); // neither does this
  assert.match(said[0]!, /ENOSPC/);
  full = false;
  const limit = setTimeout(() => undefined, 10_000); // keeps the process here: the log's own timer does not
  await log.settled(); // tried again each second
  clearTimeout(limit);
  assert.equal(firstGap(rows(path), 0, 5), undefined);
  log.retire();
});

test('OT3-3495: a crash is in the file before anything else is tried, in the world and in the gateway', () => {
  const src = (f: string): string => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  srcMatch(src('main.ts'), /'server\.crash', [^\n]*\n\s*flushLogSync\(\);/);
  srcMatch(src('gateway/main.ts'), /'gateway\.crash', [^\n]*\n\s*flushLogSync\(\);/);
});
