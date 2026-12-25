// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1552: A COUNTED KILL WITH SCRIPT CLASSES OFF. The dead one's own script counts it (`trollsdead`,
// `huntercount`) on each player's page, from the OnDeath that page sees. With the classes on the server says whose
// page may (ActorOnDeath); with them off nobody did: a friend who had struck no blow at that one was still held from
// its script (OT3-718) and never counted a kill that was theirs, and who had helped with a friend's hunter counted it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { evs, questWorld } from './questmpworld';

const CELL = '0,0', PEER_PASS = 'peer-pass';
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });

for (const classes of [false, true]) test(`finding 1552 wired, script classes ${classes ? 'on: the grant says it, as before' : 'off: who counts a kill'}`, async (t) => {
  const dir = tmpDataDir();
  const w = (f: string, v: unknown) => writeFileSync(pathJoin(dir, f), JSON.stringify(v));
  w('content-table.json', {}); w('phase-refs.json', {});
  const counts = (g: string, a: string) => ({ run: 'client', attachedTo: [a], analysis: { onDeath: true, globalsRead: [g], globalsWritten: [g] } });
  w('script-classes.json', { trollscript: counts('trollsdead', 'troll'), hunter2script: counts('huntercount', 'skaal_hunter'),
    banditscript: { run: 'client', attachedTo: ['bandit'], analysis: { onDeath: true, globalsRead: [], globalsWritten: [] } } });
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, sharing: { scriptClasses: classes, killEffectCheck: 'observe' } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    return { c, me: server.roster.inWorld().find((p) => p.name === name)! };
  };
  const a = await join('Avis'), b = await join('Brannoc'), c = await join('Cyra');
  type Who = typeof a;
  assert.equal(server.social.partyInvite(a.me, b.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(b.me, a.me.accountKey), 'ok');
  await settle(400);
  for (const p of [a.me, b.me, c.me]) p.lastActivityAt = Date.now();

  /** What a page does with the death (actors.lua): held -> its script does not run; muted -> it reads 0. */
  const reads = (x: Who, from: number, key: object): boolean => {
    let held = false, seen: boolean | undefined;
    for (const e of x.c.inbox.events.slice(from)) {
      const v = e.value as { mine?: boolean; mute?: boolean; ref?: unknown; net?: number };
      if (JSON.stringify(v.ref ?? v.net) !== JSON.stringify((key as { ref?: unknown }).ref ?? (key as { net?: number }).net)) continue;
      if (e.name === 'ForcedGreeting') { if (seen !== undefined && held && v.mine === true) seen = false; held = v.mine !== true; }
      if (e.name === 'ActorDeath') seen = v.mute !== true;
      if (e.name === 'ActorOnDeath') held = false;
    }
    return seen === true && !held;
  };
  const kill = async (key: object, recordId: string, by: Who[]): Promise<boolean[]> => {
    const from = [a, b, c].map((x) => x.c.inbox.events.length);
    for (const x of by) peer.sendEvent('ActorFought', { ...key, cellKey: CELL, by: x.me.id, script: 'x' });
    await settle(100);
    peer.sendEvent('ActorDeath', { ...key, cellKey: CELL, epoch: (grant.value as { epoch: number }).epoch, deathNo: 1, killedRecordId: recordId, killerPlayerId: by[0]!.me.id, hitters: by.map((x) => x.me.id) });
    await settle(300);
    return [a, b, c].map((x, i) => (classes
      ? x.c.inbox.events.slice(from[i]).some((e) => e.name === 'ActorOnDeath') : reads(x, from[i]!, key)));
  };
  let temp = 1;
  const place = async (x: Who, recordId: string): Promise<number> => {
    const rows = async () => Object.values((await (server.world as unknown as { cells: { get(k: string): Promise<{ placed: Record<string, { netId: number }> }> } }).cells.get(CELL)).placed).map((p) => p.netId);
    const had = new Set(await rows());
    x.c.sendEvent('ObjectSpawnRequest', { tempId: temp, recordId, cellKey: CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: 1, actor: true });
    await settle(120);
    peer.sendEvent('ObjectSpawnRequest', { tempId: 100 + temp++, recordId, cellKey: CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: 1, actor: true, forId: x.me.id });
    await settle(120);
    return (await rows()).find((n) => !had.has(n))!;
  };

  assert.deepEqual(await kill({ ref: R(70) }, 'troll', [a]), [true, true, false], 'A\'s troll is B\'s too, who struck another one; not a stranger\'s');
  assert.deepEqual(await kill({ ref: R(71) }, 'troll', [b]), [true, true, false], 'and the other way round');
  assert.deepEqual(await kill({ ref: R(72) }, 'troll', [c]), [false, false, true], 'a stranger\'s is theirs');
  const ofA = await place(a, 'skaal_hunter'), ofB = await place(b, 'skaal_hunter');
  assert.ok(ofA !== undefined && ofB !== undefined);
  assert.deepEqual((await kill({ net: ofA }, 'skaal_hunter', [a, b])).slice(0, 2), [true, false], 'the hunter A\'s script placed comes off A\'s count alone');
  assert.deepEqual((await kill({ net: ofB }, 'skaal_hunter', [a])).slice(0, 2), [false, true], 'and B\'s off B\'s, though only A struck it');
  if (!classes) assert.deepEqual(await kill({ ref: R(73) }, 'bandit', [a]), [true, true, false], 'and any other script of a friend\'s kill');
});

test('finding 1552, script classes off: the same in a private fight (the five smugglers of Fort Frostmoth)', async (t) => {
  const w = await questWorld(t, { 80: 'smuggler' }, { config: { sharing: { scriptClasses: false, killEffectCheck: 'observe' } },
    tables: { 'script-classes.json': { smugscript: { run: 'client', attachedTo: ['smuggler'], analysis: { onDeath: true, globalsRead: ['smugdead'], globalsWritten: ['smugdead'] } } } } });
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  for (const p of w.server.roster.inWorld()) p.lastActivityAt = Date.now();
  assert.equal(await w.blow(a, 80), 'forked');
  const vphase = w.server.world.avatarPhaseKey(w.server.roster.get(a.id)!, CELL);
  w.peer.sendEvent('ActorFought', { ref: R(80), cellKey: CELL, by: a.id, vphase, script: 'smugscript' });
  await settle();
  assert.equal(evs(b.c, 'ForcedGreeting').at(-1)?.['mine'], false, 'held while they fight');
  w.peer.sendEvent('ActorDeath', { ref: R(80), cellKey: CELL, epoch: w.epoch, vphase, deathNo: 1, killedRecordId: 'smuggler', killerPlayerId: a.id, hitters: [a.id] });
  await settle(300);
  const told = b.c.inbox.events.filter((e) => e.name === 'ForcedGreeting' || e.name === 'ActorDeath').map((e) => [e.name, (e.value as { mine?: boolean }).mine, (e.value as { mute?: boolean }).mute]);
  assert.deepEqual(told.slice(-2), [['ForcedGreeting', true, undefined], ['ActorDeath', undefined, undefined]], 'theirs, before the fall');
});
