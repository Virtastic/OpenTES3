// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 694: THE IMPERFECT'S DOOR NEVER OPENED FOR THE NEXT PLAYER. In the Clockwork City
// "The door does not budge. Not while the Imperfect lives" asks GetDeadCount "Imperfect", which on a
// character's own engine is their own count. The Imperfect fights in the shared world (its script
// sets Fight 100) and nothing named its death a story's, so a stranger's kill left a corpse for 72
// game hours: nothing to kill, a shut door, and no other way on or out. The Dreugh of Koal Cave is
// the other one: the shrine gives the Dreugh Cuirass only to a pilgrim who killed it, and only once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { TestClient, tmpDataDir } from './helpers';
import { MW, factsOf } from './esmfacts';
import { groupWorld, settle, until, eventsOf, GROUP_CELL, type Friend } from './partygroup';

const PASS = 'peer-pass';
const CELL = 'Sotha Sil, Dome of the Imperfect';
const DOOR = 'begin SothaImperfectDoor\nif ( Onactivate == 1 )\n\tif ( getDeadCount "Imperfect" == 0 )\n\t\tMessageBox "The door does not budge."\n\telse\n\t\tactivate\n\tendif\nendif\nend';
// An arena brawler's script asks a count too, only to leave a dead opponent alone: nobody uses anything.
const BRAWL = 'begin FightKardryn\nif ( GetDeadCount "Kardryn" == 0 )\n\tStartCombat "Kardryn"\nendif\nend';
interface Analysis { onActivate: boolean; onDeath: boolean; deadCounts?: string[] }
const analyze = async (text: string): Promise<Analysis> =>
  (await import(pathJoin(import.meta.dirname, '..', 'tools', 'scan-quests.mjs')) as { analyzeScript(t: string, g: Set<string>): Analysis }).analyzeScript(text, new Set());
const classes = async () => ({
  sothaimperfectdoor: { run: 'client', why: ['reads-player'], attachedTo: ['door_sotha_imp_door'], analysis: await analyze(DOOR) },
  fightkardryn: { run: 'world', why: ['world-only'], attachedTo: ['brelda quintella'], analysis: await analyze(BRAWL) },
});

test('finding 694: the scanner names the deaths a script counts, and an actor an object\'s use asks for has a story death', async () => {
  assert.deepEqual((await analyze(DOOR)).deadCounts, ['imperfect']);
  const table = await ContentTable.load(tmpDataDir());
  table.setScriptClasses(await classes() as never);
  assert.equal(table.hasDeathStory('Imperfect'), true);
  assert.equal(table.hasDeathStory('kardryn'), false, 'a brawler counted by another brawler is nobody\'s gate');
});

test('finding 694 wired: a stranger\'s kill leaves the Imperfect standing for the next character after 2 game hours', async (t) => {
  const dataDir = tmpDataDir();
  for (const [f, doc] of [['content-table.json', {}], ['phase-refs.json', {}], ['story-kills.json', {}], ['script-classes.json', await classes()]] as const) writeFileSync(pathJoin(dataDir, f), JSON.stringify(doc));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dataDir;
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { harness: true }, time: { scale: 0 } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4126, 4853, 12290);
  const { epoch } = (await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { epoch: number };
  const enter = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 3900, 3300, 12290);
    const st = (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { deaths?: string[]; disabled?: string[] };
    return { c, id: server.roster.inWorld().find((p) => p.name === name)!.id, gone: [...(st.deaths ?? []), ...(st.disabled ?? [])] };
  };
  const a = await enter('Avis');
  peer.sendEvent('ActorDeath', { ref: { __refnum: { index: 21662, contentFile: 1 } }, cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'imperfect', hitters: [a.id] });
  await a.c.waitEvent('ActorDeath');
  await new Promise((r) => setTimeout(r, 300));
  server.api.world.advanceTime(2.5);
  assert.equal((await enter('Brannoc')).gone.includes('c:21662:1'), false, 'it stands: the count that opens the door is there to be had');
});

test('finding 694: retail: the door and the shrine are what the rule reads', { skip: MW === undefined || !existsSync(pathJoin(MW, 'Tribunal.esm')) }, async () => {
  const door = await analyze((await factsOf(pathJoin(MW!, 'Tribunal.esm'))).scripts.get('sothaimperfectdoor')!);
  assert.deepEqual([door.onActivate, door.deadCounts], [true, ['imperfect']]);
  const shrine = await analyze((await factsOf(pathJoin(MW!, 'Morrowind.esm'))).scripts.get('shrinekoalcave')!);
  assert.deepEqual([shrine.onActivate, shrine.deadCounts], [true, ['dreugh_koal']]);
});

// Finding 2625: struck before he is awake (Fight 0) he falls in a private fight. The world has lost nobody, so the world's count stays
// where it is; the door has to ask the characters' own, on their pages.
test('finding 2625 wired: he falls in a private fight: the killer and the friend beside them have the count the door asks for, now and after a relog; a stranger has him standing', async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, undefined, { 'script-classes.json': await classes(), 'story-kills.json': {} });
  let a = await w.join('Avis');
  const b = await w.join('Brannoc'), c = await w.join('Cyra');
  w.party(a, b);
  const count = (f: { c: TestClient }) => eventsOf(f.c, 'WorldKillCount').filter((e) => e['refId'] === 'imperfect').pop()?.['count'];
  const lists = (f: { c: TestClient }, k: string) => eventsOf(f.c, 'ScriptClasses').flatMap((e) => (Array.isArray(e[k]) ? e[k] as string[] : []));
  assert.deepEqual([lists(a, 'client').includes('sothaimperfectdoor'), lists(a, 'worldOnActivate').includes('sothaimperfectdoor')], [true, false], 'the page runs the door');
  w.blow(a, 50, 'imperfect');
  const live = () => w.server.world.variants.inCell(GROUP_CELL).find((v) => v.refKey === 'c:50:1' && v.state === 'live');
  await until(() => live() !== undefined, 'the private fight');
  await settle(300);
  w.copyDies(live()!.phase, 50, a, 'imperfect');
  await until(() => count(a) === 1 && count(b) === 1, 'counted for both');
  assert.equal(eventsOf(w.peer, 'WorldKillCount').filter((e) => e['refId'] === 'imperfect').pop()?.['count'], 0, 'the world\'s count, which the door read before');
  const fact = (f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[GROUP_CELL]?.['c:50:1']?.t;
  await until(() => fact(a) === 'dead', 'dead for the killer');
  assert.deepEqual([count(c), fact(c)], [undefined, undefined], 'he stands for the stranger, whose kill is still to come');
  a.c.ws.terminate();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'gone');
  a = await w.join('Avis', true);
  await until(() => count(a) === 1, 'the count is there after a relog: who was stuck at the door is let through');
});

test('finding 2625: retail: the rule finds the Imperfect\'s door and nothing else', { skip: MW !== undefined && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(pathJoin(MW!, f))) ? false : 'no retail data' }, async () => {
  const { deadCountGate } = await import(pathJoin(import.meta.dirname, '..', 'tools', 'scan-quests.mjs')) as { deadCountGate(t: string): string[] | null };
  const found: string[] = [];
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) {
    for (const [id, text] of (await factsOf(pathJoin(MW!, f))).scripts) if (deadCountGate(text)) found.push(`${id}: ${deadCountGate(text)!.join()}`);
  }
  assert.deepEqual([...new Set(found)], ['sothaimperfectdoor: imperfect']);
});
