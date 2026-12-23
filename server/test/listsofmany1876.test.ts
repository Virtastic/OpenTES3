// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (sp-with-friends 1876): THE LISTS OF PLAYERS KEPT FOR ONE ACTOR. Who knocked it out, whom it is alarmed about and
// for whom it is calm were cut at 32 or 64 names, from a time of 30 players: the others got no quest line, were no criminals
// to the guard who saw them, or calmed him for the whole world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { Quests } from '../src/core/quests';
import type { Player, Roster } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';
import { tmpDir } from './tmpdirs';

const PASS = 'peer-secret-1876';
const REF = { __refnum: { index: 11, contentFile: 0 } };
const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));

test('100 players who fought him all get the OnKnockout', () => {
  const told = new Set<number>();
  const players = new Map<number, Player>();
  const add = (id: number, system = false) => players.set(id, { id, name: `p${id}`, system, inWorld: true, cellKey: '0,0', charId: `c${id}`, accountKey: `a${id}`,
    peer: { sendEvent: (n: string) => { if (n === 'ActorOnKnockout') told.add(id); } } } as unknown as Player);
  for (let id = 1; id <= 100; id++) add(id);
  add(999, true);
  const roster = { get: (id: number) => players.get(id), inWorld: () => [...players.values()] } as unknown as Roster;
  const q = new Quests({ roster, scriptClasses: () => ({ world: [], client: ['ondresneranoscript'], both: [] }) } as unknown as ConstructorParameters<typeof Quests>[0]);
  const hitters = new Map(Array.from({ length: 100 }, (_x, i) => [i + 1, i + 1]));
  q.handleEvent(players.get(999)!, 'PeerKnockout', new Map(Object.entries({ ref: REF, cellKey: '0,0', hitters, recordId: 'ondres nerano' })) as never);
  assert.equal(told.size, 100);
});

test('on the wire: a guard alarmed about 100 is that for each of them; calmed by the 101st, he is calm for that one only', async (t) => {
  const dir = tmpDir('f1876-', t);
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify({
    karrodfightstopscript: { run: 'client', why: ['story-global'], attachedTo: ['royal guard_tienius'], analysis: { globalsRead: ['karrodFightStart', 'KarrodBeaten'] } } }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  let server: Awaited<ReturnType<typeof startServer>>;
  try {
    server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 }, sharing: { scriptClasses: true } } });
  } finally { if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev; }
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant')).value as { epoch: number }).epoch;
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Last');
  await a.waitEvent('JournalSync');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === '0,0');

  peer.sendEvent('ActorDisposition', { ref: REF, cellKey: '0,0', epoch, ai: { fight: 40, flee: 0, alarm: 100 },
    cm: { fh: 0, att: false, al: true, alp: Array.from({ length: 100 }, (_x, i) => i + 1) } });
  const d = await a.waitEvent('ActorDisposition', (v) => (v as { cm?: unknown }).cm !== undefined);
  assert.equal((d.value as { cm: { alp: number[] } }).cm.alp.length, 100, 'all who are wanted are named');

  const views = (server.world as unknown as { privateAi: Map<string, Map<number, Record<string, number>>> }).privateAi;
  views.set('c:11:0', new Map(Array.from({ length: 100 }, (_x, i) => [10_000 + i, { fight: 0 }])));
  a.sendEvent('ScriptEffect', { ref: REF, cellKey: '0,0', kind: 'aisetting', args: { op: 'set', setting: 'fight', value: 0, order: true }, script: 'karrodfightstopScript' });
  await pause(300);
  assert.equal(views.get('c:11:0')?.size, 101);
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ScriptOrder' && (e.value as { kind: string }).kind === 'aisetting').length, 0, 'the shared guard was calmed');
});
