// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The first hour after a release, at the door that hands out the game files.
// Finding 1630: a page closed in the middle of a download left the file open on the server for good, and a file
// that could not be opened ended the gateway for everybody. Finding 1631: from the third newcomer at the same
// moment on, people got the three big files uncompressed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readdirSync, readlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { brotliDecompressSync } from 'node:zlib';
import { mwDataRoutes } from '../src/net/mwdata-routes';
import { recentLogs } from '../src/log';
import { tmpDir } from './tmpdirs';

async function serve(t: { after(fn: () => void): void }, dir: string, packAtStart = false): Promise<number> {
  const route = mwDataRoutes({ gameDataDir: dir, mayServe: () => true, packAtStart });
  const srv = createServer((q, r) => { void route(q, r, new URL(q.url!, 'http://x')); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.close(); srv.closeAllConnections(); });
  return (srv.address() as { port: number }).port;
}
const get = (port: number, path: string, headers: Record<string, string>): Promise<IncomingMessage> =>
  new Promise((ok, no) => { request({ port, path, headers, agent: false }, ok).on('error', no).end(); });

/** The copy prepared at start is there (`n` bytes of file): not a matter of how busy this machine is. */
async function packed(n: number): Promise<void> {
  for (let i = 0; i < 1200; i++) {
    if (JSON.stringify(recentLogs(500)).includes(`"raw":${n}`)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail('nothing was prepared at start');
}

test('finding 1630: a page that goes away in the middle leaves no file open', { skip: !existsSync('/proc/self/fd') && 'no /proc' }, async (t) => {
  const dir = tmpDir('rush-');
  const file = join(dir, 'Morrowind.bsa');
  writeFileSync(file, ''); truncateSync(file, 32 << 20); // sparse: no space used
  const port = await serve(t, dir);
  const open = (): number => readdirSync('/proc/self/fd').filter((n) => { try { return readlinkSync(`/proc/self/fd/${n}`) === file; } catch { return false; } }).length;
  for (const headers of [{ range: 'bytes=0-20971519' }, {}] as Record<string, string>[]) {
    for (let i = 0; i < 10; i++) {
      const r = await get(port, '/mwdata/Morrowind.bsa', headers);
      await new Promise((ok) => r.once('data', ok));
      r.destroy();
    }
  }
  for (let i = 0; i < 50 && open() > 0; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(open(), 0, 'files still open after 20 closed pages');
});

test('finding 1630: a file that cannot be read costs that request, not the server', { skip: process.getuid?.() === 0 && 'root reads everything' }, async (t) => {
  const dir = tmpDir('rush-');
  writeFileSync(join(dir, 'Morrowind.bsa'), 'ABCDEFGHIJ'); writeFileSync(join(dir, 'Tribunal.bsa'), 'KLMNO');
  chmodSync(join(dir, 'Morrowind.bsa'), 0);
  const port = await serve(t, dir);
  for (const headers of [{ range: 'bytes=0-3' }, {}] as Record<string, string>[]) await assert.rejects(get(port, '/mwdata/Morrowind.bsa', headers));
  assert.equal((await get(port, '/mwdata/Tribunal.bsa', {})).statusCode, 200, 'the next one is served');
});

test('finding 1631: however many newcomers read slowly at once, everybody gets the compressed file', async (t) => {
  const dir = tmpDir('rush-');
  const raw = randomBytes(6 << 20).toString('hex'); // 12 MB that do not fit into the socket buffers when compressed
  writeFileSync(join(dir, 'Morrowind.esm'), raw);
  const port = await serve(t, dir, true); // as the gateway does
  await packed(raw.length);
  const all = await Promise.all(Array.from({ length: 20 }, () => get(port, '/mwdata/Morrowind.esm?z=1', { 'accept-encoding': 'br' })));
  assert.deepEqual(all.map((r) => r.headers['content-encoding'] ?? 'raw').filter((e) => e !== 'br'), [], 'answers sent raw');
  const parts: Buffer[] = [];
  for await (const b of all[19]!) parts.push(b as Buffer);
  assert.ok(brotliDecompressSync(Buffer.concat(parts)).toString() === raw, 'and it is the file');
  for (const r of all) r.destroy();
  // A new version of the file is not answered with the old one.
  writeFileSync(join(dir, 'Morrowind.esm'), 'another version');
  const again: Buffer[] = [];
  for await (const b of await get(port, '/mwdata/Morrowind.esm?z=1', { 'accept-encoding': 'br' })) again.push(b as Buffer);
  assert.equal(brotliDecompressSync(Buffer.concat(again)).toString(), 'another version');
});

test('finding 1631: the gateway has the copy ready before anybody asks', async (t) => {
  const dir = tmpDir('rush-');
  writeFileSync(join(dir, 'Tribunal.esm'), 'x'.repeat(1 << 20));
  const port = await serve(t, dir, true);
  await packed(1 << 20);
  chmodSync(join(dir, 'Tribunal.esm'), 0); // from here on only the copy can answer (root reads it anyway)
  const parts: Buffer[] = [];
  for await (const b of await get(port, '/mwdata/Tribunal.esm?z=1', { 'accept-encoding': 'br' })) parts.push(b as Buffer);
  assert.equal(brotliDecompressSync(Buffer.concat(parts)).length, 1 << 20);
});
