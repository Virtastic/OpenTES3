// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1497: a tab of the version live since 2026-12-09 (8093645c) does not reload itself when it is refused as an old
// engine; it does, once, when it is refused for its content list. The server tells it the word it acts on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const NEW = 'a1b2c3d4e5f6';
const LIVE = '541aa95e601e';

async function refusedWith(port: number, engineHash: string): Promise<{ code?: string; detail?: string }> {
  const c = await TestClient.connect(port);
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash, lserVersion: 0, manifest: [] });
  const bye = await c.waitJson('SessionDisconnect');
  c.close();
  return bye as { code?: string; detail?: string };
}

test('1497: a tab of the version before this one is told the word that makes it reload; every other build is told what it is', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { engine: { enforce: 'refuse', pin: NEW } },
  });
  t.after(() => server.close());
  const live = await refusedWith(server.port, LIVE);
  assert.equal(live.code, 'BAD_CONTENT');
  assert.match(live.detail ?? '', /updated/);
  assert.equal((await refusedWith(server.port, '000000000000')).code, 'BAD_ENGINE');
  assert.equal((await refusedWith(server.port, '')).code, 'BAD_ENGINE');
});

test('1497: put back as it was, the server takes that version in', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { engine: { enforce: 'refuse', pin: LIVE } },
  });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: LIVE, lserVersion: 0, manifest: [] });
  assert.ok(await c.waitJson('SessionHelloOk'));
  c.close();
});

// The live page's own code, out of the git history: what it does with each of the two words.
let livePage = '';
try {
  livePage = execFileSync('git', ['show', '8093645c:play/index.html'], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
} catch { /* no history here (the server image) */ }

test('1497: the page of 8093645c reloads by itself on that word, once, and stands in a box on the other', { skip: livePage ? false : 'needs the git history' }, () => {
  const from = livePage.indexOf('var handled = false;\n               var wasJoined');
  const to = livePage.indexOf('}, 1000);', from);
  assert.ok(from > 0 && to > from, 'the watcher of the live page');
  const stored = new Map<string, string>();
  const load = (lastError: string) => { // one page load that is refused
    const seen = { reloads: 0, boxes: [] as { msg: string; opts?: { reload?: boolean } }[] };
    let tick = (): void => {};
    const win = { omw: { state: { state: 'Reconnecting', lastError: '' } } } as Record<string, unknown> & { omw: { state: Record<string, string> } };
    new Function('window', 'sessionStorage', 'location', 'console', 'setInterval', 'T', 'mpErrorCode', 'netfailText', 'friendlyMpError', 'mpErrorModal',
      'omwEngineWatch', 'BAD_CONTENT_RELOADED', 'BAD_CONTENT_REMEDY', `${livePage.slice(from, to)}}, 1000);`)(
      win,
      { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v), removeItem: (k: string) => stored.delete(k) },
      { reload: () => { seen.reloads++; } }, { log() {} }, (f: () => void) => { tick = f; }, (c: string) => c,
      (raw: string) => String(raw || '').split(' ')[0], () => '', (raw: string) => raw,
      (_title: string, msg: string, opts?: { reload?: boolean }) => seen.boxes.push({ msg, opts }), () => {}, 'k', 'remedy');
    tick();
    Object.assign(win.omw.state, { state: 'Failed', lastError });
    tick(); tick();
    return seen;
  };
  const engine = load('BAD_ENGINE x');
  assert.deepEqual([engine.reloads, engine.boxes.length, engine.boxes[0]?.opts?.reload], [0, 1, undefined], 'a box without even a Reload button');
  assert.deepEqual([load('BAD_CONTENT x').reloads, stored.get('k')], [1, '1']);
  const again = load('BAD_CONTENT x');
  assert.deepEqual([again.reloads, again.boxes.length, again.boxes[0]?.opts?.reload], [0, 1, true], 'still the old page after it: no loop, a box with Reload');
});
