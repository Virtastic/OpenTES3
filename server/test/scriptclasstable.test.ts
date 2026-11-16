// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-282: the server ships the script-class table (phase-tables/script-classes.json) to every
// engine at join, first, when [sharing] scriptClasses is on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContentTable } from '../src/core/content-table';
import { Quests, SCRIPT_CLASSES_PER_FRAME } from '../src/core/quests';
import { startServer } from '../src/server';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const SCAN = {
  doorlock: { run: 'world', why: ['ref-writes'], classes: ['local'] },
  Sleepers: { run: 'client', why: ['reads-player'], classes: ['global'] },
  main: { run: 'both', why: [] },
  oddrow: { classes: ['local'] }, // an older scanner row with no `run`: not classified
};

function phaseDir(table: unknown = SCAN): string {
  const dir = mkdtempSync(join(tmpdir(), 'pt-'));
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify(table));
  return dir;
}

test('the loader reduces script-classes.json to three lowercased id lists', async () => {
  const t = await ContentTable.load(mkdtempSync(join(tmpdir(), 'ct-')), phaseDir());
  assert.deepEqual(t.scriptClasses, { world: ['doorlock'], client: ['sleepers'], both: ['main'] });
});

test('no script-classes.json (or one with no run fields): no table', async () => {
  const none = await ContentTable.load(mkdtempSync(join(tmpdir(), 'ct-')), mkdtempSync(join(tmpdir(), 'pt-')));
  assert.equal(none.scriptClasses, undefined);
  const noPhase = await ContentTable.load(mkdtempSync(join(tmpdir(), 'ct-')));
  assert.equal(noPhase.scriptClasses, undefined);
  const old = await ContentTable.load(mkdtempSync(join(tmpdir(), 'ct-')), phaseDir({ a: { classes: ['global'] } }));
  assert.equal(old.scriptClasses, undefined);
});

test('a table past one frame is sent in parts, every id once, each frame inside the LSER budget', () => {
  const world = Array.from({ length: SCRIPT_CLASSES_PER_FRAME + 5 }, (_, i) => `w${i}`);
  const sent: { name: string; body: { world: string[]; client: string[]; both: string[]; part: number; parts: number } }[] = [];
  const player = { peer: { sendEvent: (name: string, body: never) => sent.push({ name, body }) } } as unknown as Player;
  const q = new Quests({ scriptClasses: () => ({ world, client: ['c'], both: [] }) } as unknown as ConstructorParameters<typeof Quests>[0]);
  q.sendScriptClasses(player);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent.map((s) => [s.body.part, s.body.parts]), [[1, 2], [2, 2]]);
  assert.deepEqual(sent.flatMap((s) => s.body.world), world);
  assert.deepEqual(sent.flatMap((s) => s.body.client), ['c']);
  for (const s of sent) assert.ok(s.body.world.length + s.body.client.length + s.body.both.length <= SCRIPT_CLASSES_PER_FRAME);
  const silent = new Quests({ scriptClasses: () => undefined } as unknown as ConstructorParameters<typeof Quests>[0]);
  sent.length = 0;
  silent.sendScriptClasses(player);
  assert.equal(sent.length, 0);
});

async function boot(t: { after(fn: () => unknown): void }, on: boolean, dir: string | undefined) {
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir ?? mkdtempSync(join(tmpdir(), 'pt-empty-'));
  try {
    const server = await startServer({
      requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, sharing: { scriptClasses: on } },
    });
    t.after(() => server.close());
    return server;
  } finally {
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v : Object.values((v ?? {}) as object)) as string[];

test('join: the table goes to a human and to the sim peer, ahead of the journal and script syncs', async (t) => {
  const server = await boot(t, true, phaseDir());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const pv = (await peer.waitEvent('ScriptClasses')).value as Record<string, unknown>;
  assert.deepEqual(list(pv['world']), ['doorlock']);
  assert.deepEqual(list(pv['client']), ['sleepers']);
  assert.equal(pv['parts'], 1);

  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Alice');
  await a.waitEvent('JournalSync'); // (waitEvent takes it out of the inbox)
  const names = a.inbox.events.map((e) => e.name);
  const at = names.indexOf('ScriptClasses');
  assert.equal(at, 0, `the first event of the join: ${names.join(',')}`);
  assert.deepEqual(list((a.inbox.events[at]!.value as Record<string, unknown>)['both']), ['main']);
});

test('switch off: no ScriptClasses even with a table', async (t) => {
  const server = await boot(t, false, phaseDir());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Alice');
  await a.waitEvent('JournalSync');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(a.inbox.events.filter((e) => e.name === 'ScriptClasses').length, 0);
});

test('switch on but no table in the image: nothing is sent, the join is as before', async (t) => {
  const server = await boot(t, true, undefined);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Alice');
  await a.waitEvent('JournalSync');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(a.inbox.events.filter((e) => e.name === 'ScriptClasses').length, 0);
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ScriptClasses').length, 0);
});

// OT3-285: a client's StartScript of a world-class script still lists it as running there; the
// character must not keep it, and a join must not start it on the client again.
async function scriptsRoundTrip(t: { after(fn: () => unknown): void }, on: boolean): Promise<string[]> {
  const server = await boot(t, on, phaseDir());
  const a = await TestClient.connect(server.port);
  await a.joinAsNew('Alice');
  await a.waitEvent('JournalSync');
  a.sendEvent('GlobalScriptsUpdate', { started: ['Sleepers', 'DoorLock'] });
  a.sendEvent('GlobalScriptsUpdate', { started: ['doorlock', 'MoveMehra'] });
  a.sendEvent('ChatSend', { text: 'fence', channel: 'global' });
  await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence');
  await server.flush();
  a.close();
  await a.closed;
  const again = await TestClient.connect(server.port);
  t.after(() => again.close());
  await again.joinExisting('Alice');
  const sync = (await again.waitEvent('GlobalScriptsSync')).value as { running: unknown };
  return list(sync.running).sort();
}

test('a human\'s world-class global script is refused, so the next join does not restart it', async (t) => {
  assert.deepEqual(await scriptsRoundTrip(t, true), ['movemehra', 'sleepers']);
});

test('no table shipped: a human\'s scripts are kept as today, world-class or not', async (t) => {
  assert.deepEqual(await scriptsRoundTrip(t, false), ['doorlock', 'movemehra', 'sleepers']);
});

test('a character doc written before the table never sends its world-class ids; the peer still gets them', () => {
  const sent: { to: string; name: string; body: { running: string[] } }[] = [];
  const mk = (id: number, system: boolean) => ({ id, charId: `c${id}`, system, peer: { sendEvent: (name: string, body: never) => sent.push({ to: `c${id}`, name, body }) } }) as unknown as Player;
  const human = mk(1, false), peer = mk(2, true);
  const docs: Record<string, { scripts: string[] }> = { c1: { scripts: ['doorlock', 'sleepers'] } };
  const q = new Quests({
    scriptClasses: () => ({ world: ['doorlock'], client: ['sleepers'], both: [] }),
    players: { getCached: (id: string) => docs[id] },
    cells: { worldShared: () => ({ scripts: ['doorlock'], setupRan: ['startup', 'marktrstartscript', 'bmstartupscript'] }) }, // OT3-541/543: this world already ran its new game
    roster: { humansInWorld: () => [human] },
  } as unknown as ConstructorParameters<typeof Quests>[0]);
  q.sendScriptsSync(human);
  q.sendScriptsSync(peer);
  assert.deepEqual(sent.find((s) => s.to === 'c1')!.body.running, ['sleepers']);
  assert.deepEqual([...sent.find((s) => s.to === 'c2')!.body.running].sort(), ['doorlock', 'sleepers']);
});

// OT3-153: with the switch off a human gets no table, so it cannot tell which scripts are its own;
// [sharing] ownLocalScripts (default pub_*, the inn publicans) names the client-class ones whose
// NPC locals it files outside a conversation. Never to the peer, never a world-class id, and not
// with the switch on (the table's client list does it).
test('switch off: a human is told its own rent scripts (OwnScripts); the peer is not', async (t) => {
  const table = { ...SCAN, Pub_Balmora_Eight: { run: 'client', why: ['story-global'] }, pub_worldish: { run: 'world', why: [] } };
  const server = await boot(t, false, phaseDir(table));
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Alice');
  const own = (await a.waitEvent('OwnScripts', undefined, 5000)).value as { ids: unknown };
  assert.deepEqual(list(own.ids), ['pub_balmora_eight']);
  await a.waitEvent('JournalSync');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(peer.inbox.events.filter((e) => e.name === 'OwnScripts').length, 0);
});

test('switch on: no OwnScripts, the class table carries the client list', async (t) => {
  const server = await boot(t, true, phaseDir({ ...SCAN, pub_balmora_eight: { run: 'client', why: [] } }));
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Alice');
  await a.waitEvent('JournalSync');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(a.inbox.events.filter((e) => e.name === 'OwnScripts').length, 0);
});
