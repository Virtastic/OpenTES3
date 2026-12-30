// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 638: THE ACTORS A QUEST'S SCRIPT SETS ON EACH OTHER DIE A STORY DEATH. BM_SkaalAttack: each
// werewolf's script orders `StartCombat skaal_guard_A1` (to A4), Horski Tallowhand, Alvring Whitebeard.
// None of them is on a list that makes a death a story's, so the first player whose attack killed a
// guard took the guard from everybody for up to 72 game hours: finding 626 for scripts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0', PEER_PASS = 'peer-pass';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));

test('finding 638 wired: a guard the quest\'s werewolf was set on is a story death; a guard in a world script\'s brawl is not', async (t) => {
  const dir = tmpDataDir();
  const w = (f: string, v: unknown) => writeFileSync(pathJoin(dir, f), JSON.stringify(v));
  w('content-table.json', {}); w('phase-refs.json', {});
  w('script-classes.json', {
    skaalwere1script: { run: 'client', attachedTo: ['bm_werewolf_skaal1a3'], analysis: { refWrites: ['startcombat'], fights: ['skaal_guard_a1'] } },
    fightdomba: { run: 'world', attachedTo: ['domba'], analysis: { refWrites: ['startcombat'], fights: ['uresa omoril'] } },
  });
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
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    return { c, me: server.roster.inWorld().find((p) => p.name === name)! };
  };
  const a = await join('Avis'), b = await join('Brannoc'); // strangers
  // A's client: the werewolf's script orders the fight.
  a.c.sendEvent('ScriptEffect', { ref: R(80), cellKey: CELL, kind: 'combat', script: 'skaalwere1Script', args: { on: true, target: 'skaal_guard_a1', order: true } });
  await settle();
  const epoch = (grant.value as { epoch: number }).epoch;
  for (const [i, id] of [[81, 'skaal_guard_a1'], [82, 'uresa omoril'], [80, 'bm_werewolf_skaal1a3']] as const) {
    peer.sendEvent('ActorDeath', { ref: R(i), cellKey: CELL, epoch, deathNo: 1, killedRecordId: id });
  }
  await b.c.waitUntil(() => b.c.inbox.events.filter((e) => e.name === 'ActorDeath').length >= 3, 'deaths relayed');
  await settle(300);
  const d = (await (server.world as unknown as { cells: { get(k: string): Promise<{ actorDeaths: Record<string, { reset?: boolean; openWorld?: boolean }> }> } }).cells.get(CELL)).actorDeaths;
  assert.equal(d['c:81:1']!.reset, true, 'the guard stands again for the next player');
  assert.equal(d['c:80:1']!.reset, true, 'and so does the attacker');
  assert.equal(d['c:82:1']!.openWorld, true, 'a brawl the world runs is the world\'s');
  const fact = (x: typeof a) => server.world.viewerFacts?.(x.me.charId, CELL)?.['c:81:1']?.t;
  assert.deepEqual([fact(a), fact(b)], ['dead', undefined], 'dead for the character whose quest it was, and nobody else');
});

test('OT3-3436: a guard with the Respawn flag that a quest\'s script was set on: back after 2 h for the next player, after 72 h for whose fight it was; another guard is not', async (t) => {
  const dir = tmpDataDir(), GUARD = 'c:81:1', OTHER = 'c:82:1';
  const w = (f: string, v: unknown) => writeFileSync(pathJoin(dir, f), JSON.stringify(v));
  w('content-table.json', {}); w('phase-refs.json', {});
  w('script-classes.json', { fab_attack_2: { run: 'client', attachedTo: ['fabricant_verm_attack'], analysis: { refWrites: ['startcombat'], fights: ['guard_helseth_attack'] } } });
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
    return { c, charId: server.roster.inWorld().find((p) => p.name === name)!.charId, id: server.roster.inWorld().find((p) => p.name === name)!.id };
  };
  const a = await join('Avis'), b = await join('Brannoc'); // strangers
  const away = (who: { c: TestClient }) => who.c.sendCellChange('40,40', 40 * 8192 + 4096, 40 * 8192 + 4096, 0);
  const fact = (who: { charId: string }, key: string) => server.playerStore.getCached(who.charId)?.facts?.[CELL]?.[key]?.t;
  for (const [i, id] of [[81, 'guard_helseth_attack'], [82, 'helseth guard']] as const)
    peer.sendEvent('ActorDeath', { ref: R(i), cellKey: CELL, epoch, deathNo: 1, killedRecordId: id, killerPlayerId: a.id, hitters: [a.id], respawns: true });
  await b.c.waitUntil(() => b.c.inbox.events.filter((e) => e.name === 'ActorDeath').length >= 2, 'both fell');
  await settle(300);
  assert.deepEqual([fact(a, GUARD), fact(b, GUARD), fact(a, OTHER)], ['dead', undefined, undefined]);
  server.api.world.advanceTime(2.5);
  away(b);
  await settle(300);
  b.c.inbox.events.length = 0;
  b.c.sendCellChange(CELL, 4096, 4096, 0);
  const seen = ((await b.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { deaths: string[] }).deaths;
  assert.deepEqual([seen.includes(GUARD), seen.includes(OTHER)], [false, true], 'he stands again for the stranger; the other one does not yet');
  assert.equal(fact(a, GUARD), 'dead');
  server.api.world.advanceTime(71);
  away(a);
  for (let i = 0; i < 40 && fact(a, GUARD) !== undefined; i++) await settle(200);
  assert.equal(fact(a, GUARD), undefined, 'and after 72 h for whose fight it was, as in single player');
});

const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(pathJoin(d, f))));

test('finding 638, retail: every placed actor a quest\'s script sets on another, or another on it, is a story\'s', { skip: mw ? false : 'no retail ESMs under play/mwdata' }, async () => {
  // @ts-ignore -- plain .mjs tools, no types
  const scanner = await import('../tools/scan-quests.mjs');
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => pathJoin(mw!, f));
  const t = scanner.scan(files), db = scanner.load(files);
  const table = await ContentTable.load(tmpDataDir());
  table.setStoryKills(t.storyKills);
  table.setPhaseRefs(t.refs);
  table.setScriptClasses(t.scriptClasses);
  // Read here from the script texts, not from the scanner's own list.
  const rows = t.scriptClasses as Record<string, { run: string; attachedTo?: string[] }>;
  const clean = (x: string) => x.toLowerCase().replace(/"/g, '').trim();
  const fighters = new Set<string>();
  for (const [id, text] of db.scripts as Map<string, string>) {
    if (rows[id]?.run !== 'client') continue;
    for (const l of text.split(/\r?\n/)) {
      const m = /^(?:("[^"]+"|[\w'-]+)\s*->\s*)?startcombat\s*[, ]\s*("[^"]+"|[\w'-]+)/i.exec(l.replace(/;.*/, '').trim());
      if (!m || clean(m[2]!) === 'player' || clean(m[1] ?? '') === 'player') continue;
      for (const x of [clean(m[2]!), ...(m[1] ? [clean(m[1])] : (rows[id]!.attachedTo ?? []).map(clean))]) fighters.add(x);
    }
  }
  const missing: string[] = [];
  for (const id of fighters) for (const p of db.refsById.get(id) ?? []) if (!table.storyRelevant(p.cell, p.refKey, id)) missing.push(id);
  assert.deepEqual([...new Set(missing)].sort(), []);
  for (const id of ['skaal_guard_a1', 'skaal_guard_a2', 'skaal_guard_a3', 'skaal_guard_a4', 'alvring whitebeard', 'horski tallowhand', 'baslod', 'tirvel balen']) assert.ok(fighters.has(id), id);
  assert.equal(table.storyRelevant('0,0', 'c:1:0', 'uresa omoril'), false, 'the brawls the world runs (Ald Daedroth) stay the world\'s');
  for (const [id, is] of [['guard_helseth_attack', true], ['guard_highord_attack', true], ['ordinator wander', false], ['uresa omoril', false]] as const) assert.equal(table.setOnByScript(id), is, id);
});
