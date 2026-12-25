// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 985 (OT3-2196): THE CLAN WAR'S VAMPIRES STAND AGAIN FOR THE NEXT PLAYER AFTER 2 GAME HOURS. Each clan's line
// ends with twelve rival vampires dead, counted by their own OnDeath (VampKills). They carry the Respawn flag, and that
// alone sent their death down the ordinary road: gone for everybody for 12 to 72 game hours. An Ordinator's stays there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'pw', CELL = '0,0', VAMPIRE = 'c:70:1', GUARD = 'c:71:1', SECOND = 'c:72:1', NEXT = '1,0';
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });

test('finding 985 wired: a counted vampire is back after 2 h for the next player, after 72 h for the killer; a guard keeps the ordinary respawn', async (t) => {
  const dir = tmpDataDir();
  writeFileSync(pathJoin(dir, 'content-table.json'), JSON.stringify({}));
  writeFileSync(pathJoin(dir, 'phase-refs.json'), JSON.stringify({}));
  writeFileSync(pathJoin(dir, 'script-classes.json'), JSON.stringify({
    vampire_quarra: { run: 'client', attachedTo: ['quarra vampire 1', 'quarra vampire 2'], analysis: { onDeath: true, globalsRead: ['vampclan'], globalsWritten: ['vampkills'] } },
  }));
  writeFileSync(pathJoin(dir, 'actor-homes.json'), JSON.stringify({ [NEXT]: { 'c:72:0': 1 } }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, sharing: { scriptClasses: true } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { epoch: number }).epoch;
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, id: me.id, charId: me.charId };
  };
  const a = await join('Avis'), b = await join('Brannoc');
  const deaths = async () => (await (server.world as unknown as { cells: { get(k: string): Promise<{ actorDeaths?: Record<string, { reset?: true; respawns?: true }> }> } })
    .cells.get(CELL)).actorDeaths ?? {};
  const fact = (charId: string, key: string) => server.playerStore.getCached(charId)?.facts?.[CELL]?.[key]?.t;
  const away = (who: { c: TestClient }) => who.c.sendCellChange('40,40', 40 * 8192 + 4096, 40 * 8192 + 4096, 0);
  /** The dead B is told of on walking in. */
  const seenByB = async (): Promise<string[]> => {
    away(b);
    await settle(300);
    b.c.inbox.events.length = 0;
    b.c.sendCellChange(CELL, 4096, 4096, 0);
    const st = await b.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    return (st.value as { deaths: string[] }).deaths;
  };

  // Finding 2230: the second one lives next door. A friend killed it there, A only looked on (a lent death, still running), and had given it a thing.
  const given = { t: 'invDelta', items: { key_boss: 1 } } as const, atHome = () => server.playerStore.getCached(a.charId)?.facts?.[NEXT]?.[SECOND];
  server.playerStore.update(a.charId, (doc) => {
    ((doc.facts ??= {})[NEXT] ??= {})[SECOND] = { t: 'dead' };
    (doc.respawnDue ??= {})[SECOND] = { cell: NEXT, atH: 0, was: given };
  });
  for (const [i, id] of [[70, 'quarra vampire 1'], [71, 'ordinator wander'], [72, 'quarra vampire 2']] as const)
    peer.sendEvent('ActorDeath', { ref: R(i), cellKey: CELL, epoch, deathNo: 1, killedRecordId: id, killerPlayerId: a.id, hitters: [a.id], respawns: true });
  await b.c.waitUntil(() => b.c.inbox.events.filter((e) => e.name === 'ActorDeath').length >= 3, 'B sees the shared deaths');
  await settle(300);
  assert.equal((await deaths())[VAMPIRE]?.reset, true, 'a kill the clan war counts resets for the others');
  assert.equal((await deaths())[GUARD]?.reset, undefined, 'a guard\'s does not');
  assert.equal(fact(a.charId, VAMPIRE), 'dead', 'the killer keeps the vampire dead');
  assert.equal(fact(b.charId, VAMPIRE), undefined, 'the stranger does not');
  assert.deepEqual([fact(a.charId, SECOND), atHome()?.t], ['dead', 'dead'], 'killed by A as well, here: dead in both cells');
  assert.equal(fact(a.charId, GUARD), undefined, 'no character keeps a guard dead');

  server.api.world.advanceTime(2.5);
  const seen = await seenByB();
  assert.equal(seen.includes(VAMPIRE), false, 'after 2 h it stands again for the stranger');
  assert.equal(seen.includes(GUARD), true, 'the guard is still dead');
  assert.equal(fact(a.charId, VAMPIRE), 'dead', 'and the killer has not got it back to kill again');

  server.api.world.advanceTime(71);
  away(a);
  for (let i = 0; i < 40 && fact(a.charId, VAMPIRE) !== undefined; i++) await settle(200);
  assert.equal(fact(a.charId, VAMPIRE), undefined, 'after 72 h it is back for its killer too, as in single player');
  assert.deepEqual([fact(a.charId, SECOND), atHome()], [undefined, given], 'finding 2230: the one killed in two cells too, and at home as A\'s quest had left it');
});

const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(pathJoin(d, f))));

test('finding 985, retail: the 43 placed vampires of the clan war are counted, and no Ordinator is', { skip: mw ? false : 'no retail ESMs under play/mwdata' }, async () => {
  // @ts-ignore -- plain .mjs tools, no types
  const scanner = await import('../tools/scan-quests.mjs');
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => pathJoin(mw!, f));
  const table = await ContentTable.load(tmpDataDir());
  const tables = scanner.scan(files);
  table.setPhaseRefs(tables.refs);
  table.setScriptClasses(tables.scriptClasses);
  const placed = scanner.load(files).refsById as Map<string, unknown[]>;
  const n = (clan: string) => [1, 2, 3, 4, 5].map((i) => `${clan} vampire ${i}`).filter((id) => table.countsForCharacter(id)).reduce((sum, id) => sum + (placed.get(id) ?? []).length, 0);
  assert.deepEqual([n('berne'), n('quarra'), n('aundae')], [12, 16, 15]);
  for (const id of ['ordinator wander', 'ordinator_high fane']) assert.equal(table.countsForCharacter(id), false, id);
});
