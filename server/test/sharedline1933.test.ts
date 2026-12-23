// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1933 (OT3-3071): on release night the game's own messages share our line with everybody's downloads. One ceiling for all of
// them together, fair between people, nobody silent for as long as the page's own limits allow, and nothing at all while it is 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { PassThrough, Readable, Writable } from 'node:stream';
import { randomBytes } from 'node:crypto';
import { brotliDecompressSync } from 'node:zlib';
import { mwDataRoutes } from '../src/net/mwdata-routes';
import { LEAST_MBIT_EACH, mwdataCeiling, MWDATA_MBIT_FILE, SharedLine } from '../src/net/sharedline';
import { recentLogs } from '../src/log';
import { loadConfig } from '../src/config';
import { CHUNK, line as slowLine, skip as noPage } from './streamfsline';
import { tmpDir } from './tmpdirs';

/** A clock that only moves when nothing else is left to do. */
function clock() {
  let now = 0; const due: { t: number; f: () => void }[] = [];
  return { now: () => now, after: (f: () => void, ms: number) => { due.push({ t: now + ms, f }); },
    async run(until: number) {
      for (;;) {
        for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
        due.sort((a, b) => a.t - b.t);
        const e = due.shift();
        if (!e || e.t > until) { if (e) due.push(e); now = until; return; }
        now = e.t; e.f();
      }
    } };
}
const forever = (): Readable => { const b = Buffer.alloc(65536); return new Readable({ read() { this.push(b); } }); };

for (const people of [60, 120, 256]) test(`finding 1933: ${people} people under 300 Mbit/s: the sum holds, all get the same, no request is silent`, async () => {
  const c = clock(), l = new SharedLine(() => 300, c), SEC = 8;
  const got = new Array<number>(people).fill(0); let quiet = 0;
  for (let p = 0; p < people; p++) for (let i = 0; i < (p === 0 ? 24 : 4); i++) { // the first one asks for six times as much at once
    let last = 0;
    forever().pipe(l.pace(`p${p}`)).pipe(new Writable({ highWaterMark: 1, write(b: Buffer, _e, done) { got[p]! += b.length; quiet = Math.max(quiet, c.now() - last); last = c.now(); done(); } }));
  }
  await c.run(SEC * 1000);
  const mbit = got.reduce((a, b) => a + b, 0) * 8 / 1e6 / SEC;
  assert.ok(mbit < 303 && mbit > 290, `${mbit.toFixed(1)} Mbit/s together`);
  assert.ok(Math.min(...got) > Math.max(...got) * 0.9, `${Math.min(...got)} to ${Math.max(...got)} bytes each`);
  assert.ok(quiet < 12_000 / 2, `${quiet} ms without a byte; the page gives up after 12000`);
});

test('finding 1933: who takes their bytes slowly, or has left, costs the others nothing', async () => {
  const c = clock(), l = new SharedLine(() => 80, c);
  let fast = 0;
  forever().pipe(l.pace('slow')).pipe(new Writable({ highWaterMark: 1, write() { /* never takes another */ } }));
  const left = l.pace('left'); forever().pipe(left).pipe(new PassThrough()); left.destroy();
  forever().pipe(l.pace('fast')).pipe(new Writable({ write(b: Buffer, _e, done) { fast += b.length; done(); } }));
  await c.run(4000);
  assert.ok(fast * 8 / 1e6 / 4 > 76, `${(fast * 8 / 1e6 / 4).toFixed(1)} of 80 Mbit/s`);
});

test('finding 1933: set back to 0 while people wait, everybody goes on at once', async () => {
  const c = clock(); let mbit = 1;
  const l = new SharedLine(() => mbit, c); let ended = 0;
  for (let i = 0; i < 10; i++) Readable.from([Buffer.alloc(4 << 20)]).pipe(l.pace(`p${i}`)).resume().on('end', () => { ended++; });
  await c.run(1000);
  assert.equal(ended, 0);
  mbit = 0;
  await c.run(1200);
  assert.equal(ended, 10);
});

test('finding 1933: the page\'s own limits hold down to the least share: every piece arrives, none is asked for twice', { skip: noPage }, async () => {
  for (const [ceiling, people] of [[LEAST_MBIT_EACH, 1], [300, 256], [300, 120], [300, 60]] as const) {
    const g = slowLine(ceiling / people, []);
    g.preload(Array.from({ length: 12 }, (_, i) => i * CHUNK));
    assert.ok(await g.run(() => g.said.some((m) => m.preload === 2 && m.end)), 'the preload ends');
    assert.equal(g.flags.subarray(0, 12).reduce((a, b) => a + b, 0), 12, `${ceiling}/${people}: pieces stored`);
    assert.equal(g.requests.reduce((a, r) => a + r.got, 0), 12 * CHUNK, `${ceiling}/${people}: bytes sent`);
  }
});

async function serve(t: { after(fn: () => void): void }, dir: string, line?: SharedLine): Promise<number> {
  const route = mwDataRoutes({ gameDataDir: dir, mayServe: () => true, packAtStart: true, line });
  const srv = createServer((q, r) => { void route(q, r, new URL(q.url!, 'http://x')); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.close(); srv.closeAllConnections(); });
  return (srv.address() as { port: number }).port;
}
const get = (port: number, path: string, headers: Record<string, string> = {}): Promise<IncomingMessage> =>
  new Promise((ok, no) => { request({ port, path, headers, agent: false }, ok).on('error', no).end(); });
const body = async (r: IncomingMessage): Promise<Buffer> => { const all: Buffer[] = []; for await (const b of r) all.push(b as Buffer); return Buffer.concat(all); };

test('finding 1933: at the door: every kind of answer whole and under the ceiling; 0 does not touch a download; changed while it runs', async (t) => {
  const dir = tmpDir('line-'), shared = tmpDir('line-shared-'), bsa = randomBytes(3 << 20), esm = Buffer.from(randomBytes(1 << 20).toString('hex'));
  writeFileSync(join(dir, 'Morrowind.bsa'), bsa); writeFileSync(join(dir, 'Morrowind.esm'), esm);
  let at = 0; const l = new SharedLine(mwdataCeiling(0, shared, () => at)); let paced = 0;
  const pace = l.pace.bind(l); l.pace = (who) => { paced++; return pace(who); };
  const port = await serve(t, dir, l);
  const all = async (): Promise<number> => {
    const t0 = performance.now();
    const [a, b, c] = await Promise.all([get(port, '/mwdata/Morrowind.bsa'), get(port, '/mwdata/Morrowind.bsa', { range: 'bytes=1000-2000999' }),
      get(port, '/mwdata/Morrowind.esm?z=1', { 'accept-encoding': 'br' })].map(async (r) => body(await r)));
    assert.ok(a!.equals(bsa) && b!.equals(bsa.subarray(1000, 2001000)) && brotliDecompressSync(c!).equals(esm), 'the right bytes');
    return (a!.length + b!.length + c!.length) * 8 / 1000 / (performance.now() - t0);
  };
  await all();
  assert.equal(paced, 0, 'no ceiling: nothing in the way');
  writeFileSync(join(shared, MWDATA_MBIT_FILE), '80\n'); at = 2000;
  const mbit = await all();
  assert.equal(paced, 3); assert.ok(mbit < 88, `${mbit.toFixed(0)} Mbit/s under a ceiling of 80`);
  (await get(port, '/mwdata/Morrowind.bsa')).destroy();
  for (let i = 0; i < 100 && (l as unknown as { people: Map<string, number> }).people.size; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal((l as unknown as { people: Map<string, number> }).people.size, 0, 'a page that went away is forgotten');
  rmSync(join(shared, MWDATA_MBIT_FILE)); at = 4000;
  await all();
  assert.equal(paced, 4, 'the file gone: none again');
});

test('finding 1933: the setting: none by default, a bad value named, the live file read once a second, nonsense in it ignored and logged', () => {
  const dir = tmpDir('line-');
  assert.equal(loadConfig(dir).limits.mwdataMbit, 0);
  writeFileSync(join(dir, 'config.toml'), '[limits]\nmwdataMbit = 900\n');
  assert.equal(loadConfig(dir).limits.mwdataMbit, 900);
  writeFileSync(join(dir, 'config.toml'), '[limits]\nmwdataMbit = -1\n');
  assert.throws(() => loadConfig(dir), /mwdataMbit/);
  let at = 0; const v = mwdataCeiling(900, dir, () => at), file = join(dir, MWDATA_MBIT_FILE);
  const then = (text: string) => { writeFileSync(file, text); at += 1000; return v(); };
  assert.equal(v(), 900);
  writeFileSync(file, '500'); at += 500; assert.equal(v(), 900, 'not looked at again yet');
  assert.equal(then('500'), 500);
  assert.equal(then('600 Mbit'), 500);
  assert.ok(JSON.stringify(recentLogs(50)).includes('mwdata.ceiling_unreadable'));
  assert.equal(then(''), 500);
  assert.equal(then('0\n'), 0);
  rmSync(file); at += 1000; assert.equal(v(), 900);
});
