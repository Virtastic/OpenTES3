// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1162: A SCRIPT LOCAL FROM A CLOSED PAGE. The next page sends its stored tail right behind Ready,
// before it stands anywhere, and names the object by its place in the game files (`key`): an engine handle does not
// outlive a page. It is filed on that character; the "cell out of reach" rule would have refused it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, MANIFEST, tmpDataDir } from './helpers';

const OFFICE = 'raven rock, factor\'s office', KEY = 'c:11405:2';

test('finding 1162: a local the closed page set is filed on its character, before it stands in any cell', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { harness: true } } });
  t.after(() => server.close());
  server.world.contentRefCell = (k) => (k === KEY ? OFFICE : k === 'c:99:2' ? 'solstheim' : undefined);
  const first = await TestClient.connect(server.port);
  await first.joinAsNew('Factor');
  first.sendEvent('ChargenComplete', {});
  first.sendCellChange('0,0', 0, 0, 0);
  await first.waitUntil(() => server.roster.inWorld().some((p) => p.cellKey === '0,0'), 'arrived');
  first.close();
  await first.closed;
  await new Promise((r) => setTimeout(r, 300));

  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await c.waitJson('SessionHelloOk');
  c.login('Factor', 'hunter22');
  await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  c.sendEvent('MemberVarUpdate', { key: KEY, name: 'factorestate', value: 2, cellKey: OFFICE, oseq: 1 });
  c.sendEvent('MemberVarUpdate', { key: 'c:99:2', name: 'state', value: 7, cellKey: OFFICE, oseq: 2 }); // that object is not there
  c.sendEvent('MemberVarUpdate', { key: 'n:5', name: 'state', value: 7, cellKey: OFFICE, oseq: 3 }); // no place in the files
  await c.waitUntil(() => c.inbox.json.some((m) => m.t === 'Ack' && Number(m['seq']) >= 3), 'Ack');
  const me = server.roster.inWorld()[0]!;
  assert.deepEqual(server.playerStore.getCached(me.charId)?.memberVars, { [OFFICE]: { [KEY]: { factorestate: 2 } } });
  c.sendCellChange(OFFICE, 0, 0, 0);
  const st = (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === OFFICE)).value as { memberVars?: Record<string, Record<string, number>> };
  assert.equal(st.memberVars?.[KEY]?.factorestate, 2);
});

test('finding 1162: only right after a join', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { limits: { harness: true } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Factor');
  c.sendEvent('ChargenComplete', {});
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.cellKey === '0,0'), 'arrived');
  const me = server.roster.inWorld()[0]!;
  me.journalSyncAt = Date.now() - 120_000;
  c.sendEvent('MemberVarUpdate', { key: KEY, name: 'factorestate', value: 2, cellKey: OFFICE });
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(server.playerStore.getCached(me.charId)?.memberVars, undefined);
});
