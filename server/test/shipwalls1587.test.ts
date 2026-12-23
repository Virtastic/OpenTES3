// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1587: THE WALLS ROUND THE PRISON SHIP. "CharGenCollision - extra" keeps a new character on the deck and the
// plank. Its CharGenDisable takes it away once creation is over, and for the sim peer it always is: it boots in Seyda
// Neen, runs every script until the server's class table has reached it, and reports 22 walls gone on its first joined
// frame (live boot log of 2026-12-01). With script classes on nothing dropped that report.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1587';
const CELL = '-2,-9';
const WALL = 445161, SWITCH = 502, HIDER = 503;
const ref = (index: number) => ({ __refnum: { index, contentFile: 1 } });
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));

async function boot(t: test.TestContext, scriptClasses: boolean, dataDir = tmpDataDir()): Promise<RunningServer> {
  const tables = join(tmpDataDir(), 'phase-tables');
  mkdirSync(tables, { recursive: true });
  writeFileSync(join(tables, 'phase-refs.json'), JSON.stringify({}));
  writeFileSync(join(tables, 'client-local-refs.json'), JSON.stringify({ [CELL]: { [`c:${WALL}:1`]: 'chargendisable', [`c:${HIDER}:1`]: 'hiderscript' } }));
  writeFileSync(join(tables, 'script-classes.json'), JSON.stringify({
    chargendisable: { run: 'client', why: ['story-global'], attachedTo: ['chargencollision - extra'], analysis: { globalsRead: ['chargenstate'], refWrites: ['disable'] } },
    bmstartupscript: { run: 'client', why: ['reads-player'], attachedTo: [], analysis: { refWrites: ['disable'] } },
    hiderscript: { run: 'client', why: ['reads-player'], attachedTo: ['somebody'], analysis: { refWrites: ['disable'] } },
    gatescript: { run: 'world', why: ['world-only'], attachedTo: ['ex_gate'] },
  }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, sharing: { scriptClasses } } as never });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  return server;
}

/** A character in creation who has just stepped onto the deck: what their cell state says is gone. */
async function newcomer(t: test.TestContext, server: RunningServer): Promise<{ c: TestClient; gone: string[] }> {
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  c.hello();
  await c.waitJson('SessionHelloOk');
  c.register('Newcomer', 'hunter22', { characterId: 'c' + 'ab'.repeat(12) });
  await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  c.sendCellChange(CELL, -8481, -73626, 319);
  const state = await c.waitEvent('WorldCellState', (v) => (v as { cellKey?: string }).cellKey === CELL);
  assert.equal(server.roster.inWorld().find((p) => p.name === 'Newcomer')?.inChargen, true);
  return { c, gone: (state.value as { disabled: string[] }).disabled };
}

for (const classes of [true, false]) {
  test(`1587: the sim peer's first frames do not take the walls from a new character (script classes ${classes ? 'on' : 'off'})`, async (t) => {
    const server = await boot(t, classes);
    t.after(() => server.close());
    const peer = await TestClient.simPeer(server.port, PASS);
    t.after(() => peer.close());
    peer.sendCellChange(CELL, 0, 0, 0);
    peer.sendEvent('ObjectEnabled', { ref: ref(WALL), cellKey: CELL, enabled: false, script: 'CharGenDisable' });
    if (classes) peer.sendEvent('ObjectEnabled', { ref: ref(HIDER), cellKey: CELL, enabled: false, script: 'hiderScript' });
    peer.sendEvent('ObjectEnabled', { ref: ref(SWITCH), cellKey: CELL, enabled: false, script: 'gateScript' });
    await settle();
    const { c, gone } = await newcomer(t, server);
    assert.deepEqual(gone, [`c:${SWITCH}:1`], 'only what a script of the world has hidden');
    // ...nor when the simulator starts again while they stand there.
    peer.sendEvent('ObjectEnabled', { ref: ref(WALL), cellKey: CELL, enabled: false, script: 'CharGenDisable' });
    await settle();
    assert.equal(c.inbox.events.filter((e) => e.name === 'ObjectEnabled').length, 0);
  });
}

test('1587: walls an older version filed as gone for everybody stand again', async (t) => {
  const dataDir = tmpDataDir();
  const old = await boot(t, true, dataDir);
  old.world.setSharedEnabled(CELL, `c:${WALL}:1`, false);
  old.world.setSharedEnabled(CELL, `c:${SWITCH}:1`, false);
  await settle();
  assert.equal((await old.world.staffRefState(CELL, `c:${WALL}:1`)).enabled, false);
  await old.flush();
  await old.close();
  const server = await boot(t, true, dataDir);
  t.after(() => server.close());
  const { gone } = await newcomer(t, server);
  assert.deepEqual(gone, [`c:${SWITCH}:1`]);
  assert.equal((await server.world.staffRefState(CELL, `c:${WALL}:1`)).enabled, undefined, 'and the row is gone from the record');
});

test('1587: what the start-up scripts hide for the whole world stays hidden, though the table gives one to the clients', async (t) => {
  const server = await boot(t, true);
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  peer.sendEvent('ObjectEnabled', { ref: ref(SWITCH), cellKey: CELL, enabled: false, script: 'BMStartUpScript' });
  await settle();
  assert.deepEqual((await newcomer(t, server)).gone, [`c:${SWITCH}:1`]);
});

const TABLES = process.env.OMW_TEST_TABLES ?? process.env.OMW_PHASE_TABLES;
test('1587: the scanner files the walls under CharGenDisable, a client script', { skip: !TABLES || !existsSync(join(TABLES, 'client-local-refs.json')) ? 'no retail table set in OMW_TEST_TABLES' : false }, async () => {
  const { readFileSync } = await import('node:fs');
  const refs = JSON.parse(readFileSync(join(TABLES!, 'client-local-refs.json'), 'utf8')) as Record<string, Record<string, string>>;
  const n = Object.values(refs).flatMap((r) => Object.values(r)).filter((s) => s === 'chargendisable').length;
  assert.equal(n, 23);
  const cls = JSON.parse(readFileSync(join(TABLES!, 'script-classes.json'), 'utf8')) as Record<string, { run: string }>;
  assert.equal(cls.chargendisable?.run, 'client');
});
