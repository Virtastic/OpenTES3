// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 635: CO_9 (Raven Rock's report): ColonyReportTimer rolls Carniusloc and moves Carnius
// Magius to one of three places; Constans Atrius then names the place the character's own global
// says. A friend credited with the stage runs the script too and rolls their own. Each move was
// written for both of them, so the last roll won and the first was sent to an empty place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PLACE = '0,0', CARNIUS = 'c:63:1';
const REF = { __refnum: { index: 63, contentFile: 1 } };
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));

/** Two friends on CO_9 10; each one's script moves Carnius. Where does each one's own world have him? */
async function twoRolls(t: test.TestContext, rolled: boolean) {
  const dir = tmpDataDir();
  const move = { op: 'move', cmd: 'positioncell', args: [], source: 'script:colonyreporttimer', site: 'script:colonyreporttimer:1', target: 'carnius magius',
    when: [{ quest: 'co_9', cmp: 'ge', value: 10 }] };
  const w = (f: string, v: unknown) => writeFileSync(pathJoin(dir, f), JSON.stringify(v));
  w('content-table.json', {});
  w('phase-refs.json', { [PLACE]: { 'c:63:0': { id: 'carnius magius', ops: ['move'], stages: ['co_9:10'] } } });
  w('phase-quests.json', { co_9: { name: 'Race Against the Clock', stages: [10, 50, 60, 100, 110] } });
  w('phase-ref-effects.json', { stages: { 'co_9:10': [move] }, unstaged: [] });
  w('script-classes.json', { colonyreporttimer: { run: 'client', analysis: { refWrites: ['positioncell'], ...(rolled ? { rolledPlace: true } : {}) } } });
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { harness: true }, time: { scale: 0 }, sharing: { scriptClasses: true } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(PLACE, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === PLACE), 'arrived');
    return { c, me: server.roster.inWorld().find((p) => p.name === name)! };
  };
  const a = await join('Avis'), b = await join('Brannoc');
  assert.equal(server.social.partyInvite(a.me, b.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(b.me, a.me.accountKey), 'ok');
  for (const w2 of [a, b]) w2.c.sendEvent('JournalEntry', { questId: 'co_9', index: 10 });
  await settle(400);
  for (const p of [a.me, b.me]) p.lastActivityAt = Date.now();
  const roll = (x: typeof a, at: number) => x.c.sendEvent('ScriptEffect', { ref: REF, cellKey: PLACE, kind: 'move', script: 'ColonyReportTimer',
    args: { x: at, y: 0, z: 0, rotZ: 0, destCellKey: PLACE } });
  const at = (x: typeof a) => {
    const f = server.world.viewerFacts?.(x.me.charId, PLACE)?.[CARNIUS];
    return f?.t === 'moved' ? f.pos[0] : undefined;
  };
  roll(a, 1000);
  await settle();
  const first = { a: at(a), b: at(b) };
  roll(b, 2000);
  await settle();
  return { first, then: { a: at(a), b: at(b) } };
}

test('finding 635: each friend\'s own roll places Carnius for that friend, whoever rolled last', async (t) => {
  assert.deepEqual(await twoRolls(t, true), { first: { a: 1000, b: undefined }, then: { a: 1000, b: 2000 } });
});

test('finding 635: a place the script does not roll is shared by the party as before', async (t) => {
  assert.deepEqual((await twoRolls(t, false)).first, { a: 1000, b: 1000 });
});

const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(pathJoin(d, f))));
test('finding 635, retail: ColonyReportTimer is the one script that rolls where somebody is', { skip: mw ? false : 'no retail ESMs under play/mwdata' }, async () => {
  // @ts-ignore -- plain .mjs tools, no types
  const scanner = await import('../tools/scan-quests.mjs');
  const t = scanner.scan(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => pathJoin(mw!, f)));
  const rows = Object.entries(t.scriptClasses as Record<string, { run: string; analysis?: { rolledPlace?: boolean } }>);
  assert.deepEqual(rows.filter(([, r]) => r.run === 'client' && r.analysis?.rolledPlace === true).map(([id]) => id), ['colonyreporttimer']);
});
