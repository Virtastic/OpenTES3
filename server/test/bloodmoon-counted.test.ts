// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 632: creatures a quest counts only through a global their own OnDeath adds to
// (Aesliip's ten frost atronachs, Karstaag's eight ice trolls), and refs a script shows by another
// ref's local (Raven Rock's second and third spriggan), belong to each character's own quest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'pw', CELL = '0,0';
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });

test('finding 632 wired: a creature whose OnDeath counts a character\'s global resets after 2 h, an ordinary one keeps the open-world rule', async (t) => {
  const dir = tmpDataDir();
  writeFileSync(pathJoin(dir, 'content-table.json'), JSON.stringify({}));
  writeFileSync(pathJoin(dir, 'phase-refs.json'), JSON.stringify({}));
  writeFileSync(pathJoin(dir, 'script-classes.json'), JSON.stringify({
    bmfrostdaedrascript: { run: 'client', attachedTo: ['atronach_frost_bm'], analysis: { onDeath: true, globalsRead: ['deaddaedra'], globalsWritten: ['deaddaedra'] } },
    worldtally: { run: 'world', attachedTo: ['arena_rat'], analysis: { onDeath: true, globalsRead: [], globalsWritten: ['ratsinthepit'] } },
  }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, sharing: { scriptClasses: true } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Avis');
  a.sendCellChange(CELL, 4096, 4096, 0);
  await a.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Avis' && p.cellKey === CELL), 'arrived');
  const me = server.roster.inWorld().find((p) => p.name === 'Avis')!;
  for (const [i, id] of [[70, 'atronach_frost_bm'], [71, 'mudcrab'], [72, 'arena_rat']] as const)
    peer.sendEvent('ActorDeath', { ref: R(i), cellKey: CELL, epoch, deathNo: 1, killedRecordId: id, killerPlayerId: me.id, hitters: [me.id] });
  await a.waitUntil(() => a.inbox.events.filter((e) => e.name === 'ActorDeath').length >= 3, 'deaths relayed');
  await settle(300);
  const d = (await (server.world as unknown as { cells: { get(k: string): Promise<{ actorDeaths: Record<string, { reset?: boolean; openWorld?: boolean }> }> } }).cells.get(CELL)).actorDeaths;
  assert.equal(d['c:70:1']!.reset, true, 'counted by the character\'s quest: it stands again for the next player');
  assert.equal(d['c:71:1']!.openWorld, true, 'an ordinary mudcrab: open world');
  assert.equal(d['c:72:1']!.openWorld, true, 'a tally the world keeps is nobody\'s quest');
});

const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(pathJoin(d, f))));

test('finding 632, retail: every placed creature a Solstheim quest counts, and every ref it shows in turn, is a story\'s', { skip: mw ? false : 'no retail ESMs under play/mwdata' }, async () => {
  // @ts-ignore -- plain .mjs tools, no types
  const scanner = await import('../tools/scan-quests.mjs');
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => pathJoin(mw!, f));
  const t = scanner.scan(files);
  const db = scanner.load(files);
  const table = await ContentTable.load(tmpDataDir());
  table.setStoryKills(t.storyKills);
  table.setPhaseRefs(t.refs);
  table.setScriptClasses(t.scriptClasses);
  const count = (id: string): string => {
    const refs = db.refsById.get(id) ?? [];
    return `${refs.filter((r: { cell: string; refKey: string }) => table.storyRelevant(r.cell, r.refKey, id)).length}/${refs.length}`;
  };
  assert.deepEqual(['atronach_frost_bm', 'bm_icetroll_fg_uni', 'bm_spriggan_co1', 'bm_spriggan_co2', 'bm_spriggan_co3', 'bm_spriggan_co4'].map(count),
    ['10/10', '8/8', '1/1', '1/1', '1/1', '1/1']);
  // The two in the middle are shown and hidden by their own script: that must be the character's, not everyone's.
  const ops = (id: string): string[] => Object.values(t.refs as Record<string, Record<string, { id: string; ops: string[] }>>).flatMap((c) => Object.values(c)).filter((r) => r.id === id).flatMap((r) => r.ops);
  for (const id of ['bm_spriggan_co2', 'bm_spriggan_co3']) assert.ok(['enable', 'disable', 'resurrect'].every((o) => ops(id).includes(o)), `${id}: ${ops(id).join(' ')}`);
  assert.equal(table.storyRelevant('0,0', 'c:1:0', 'mudcrab'), false, 'and an ordinary creature is not');
});
