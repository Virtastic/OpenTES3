// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1648: SEVERAL OF A KIND THAT SHOW THEMSELVES. The five liches of the Shrine of the Dead are one record, and each hides
// and shows itself by its own script (TR_ShrineDead 20). The server gave a character such an object with the stage only when the
// record stands once in the world. A friend beside the party's leader sees the leader's five, so their own page shows none and
// reports none: in their own world the liches were still hidden, and not one of the deaths they helped with was theirs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { buildEffectTables } from '../src/phase/effectcheck';
import { gatedEnableRefs } from '../src/phase/stageenable';
import { TestClient, tmpDataDir } from './helpers';

const ROOM = 'the shrine', LICHES = ['c:21616:0', 'c:21617:0', 'c:21618:0'];
const own = (op: string, line: number, cmp: string, target = 'lich', script = 'profanescript') => ({ op, cmd: op, args: [], source: `script:${script}`, site: `script:${script}:${line}`,
  when: [{ quest: 'tr_shrinedead', cmp, value: 20 }], implicit: true, target });
const EFFECTS = {
  stages: { 'tr_shrinedead:20': [own('enable', 13, 'ge'), own('enable', 5, 'ge', 'walker', 'walks'),
    { op: 'enable', cmd: 'enable', args: [], source: 'script:marker', site: 'script:marker:4', when: [{ quest: 'tr_shrinedead', cmp: 'ge', value: 20 }], target: 'lamp' }] },
  unattributed: [own('disable', 8, 'lt'), own('disable', 3, 'lt', 'walker', 'walks')],
};
const st = ['tr_shrinedead:20'];
const REFS = {
  [ROOM]: Object.fromEntries([...LICHES.map((k) => [k, { id: 'lich', ops: ['disable', 'enable'], stages: st }]),
    ['c:1:0', { id: 'lamp', ops: ['enable'], stages: st }], ['c:2:0', { id: 'lamp', ops: ['enable'], stages: st }],
    ['c:3:0', { id: 'walker', ops: ['disable', 'enable', 'move'], stages: st }]]),
  'the bar': { 'c:3:0': { id: 'walker', ops: ['disable', 'enable', 'move'], stages: st, home: ROOM } },
};

test('finding 1648 pure: each copy of a record that shows itself by its own script; of what another script shows, still only the one', () => {
  const t = buildEffectTables(EFFECTS as never);
  const refs = (id: string) => Object.entries(REFS).flatMap(([cellKey, rows]) => Object.entries(rows as Record<string, { id: string; stages: string[]; home?: string }>)
    .filter(([, r]) => r.id === id).map(([refKey, r]) => ({ cellKey, refKey, stages: r.stages, ...(r.home ? { home: r.home } : {}) })));
  const got = (j: number) => gatedEnableRefs(t, refs, () => true, 'TR_ShrineDead', { tr_shrinedead: j }).map((r) => `${r.cellKey}|${r.refKey}`).sort();
  assert.deepEqual(got(20), [...LICHES, 'c:3:0'].map((k) => `${ROOM}|${k}`).sort(), 'the three, and the walker once, at home');
  assert.deepEqual(got(10), []);
});

test('finding 1648: a friend at the same stage has all of them in their own world without having seen them alone, and a dead one stays dead', async (t) => {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  const put = (name: string, v: unknown) => writeFileSync(join(dir, name), JSON.stringify(v));
  put('phase-refs.json', REFS);
  put('phase-ref-effects.json', EFFECTS);
  put('phase-quests.json', { tr_shrinedead: { stages: [10, 20, 30, 50] } });
  put('script-classes.json', { profanescript: { run: 'client', attachedTo: ['lich'] }, walks: { run: 'client', attachedTo: ['walker'] }, marker: { run: 'client', attachedTo: ['marker'] } });
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'peer-pass' }, limits: { harness: true }, time: { scale: 0 } } as never });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, 'peer-pass');
  t.after(() => peer.close());
  const [a, b] = [await TestClient.connect(server.port), await TestClient.connect(server.port)];
  t.after(() => { a.close(); b.close(); });
  await a.joinAsNew('Avis');
  await b.joinAsNew('Bela');
  for (const c of [a, b]) c.sendCellChange('the square', 0, 0, 0);
  await a.waitUntil(() => server.roster.inWorld().filter((p) => p.name === 'Avis' || p.name === 'Bela').length === 2, 'both arrived');
  const who = (name: string) => server.roster.inWorld().find((p) => p.name === name)!;
  assert.equal(server.social.partyInvite(who('Avis'), who('Bela').accountKey), 'ok');
  assert.equal(server.social.partyAccept(who('Bela'), who('Avis').accountKey), 'ok');
  for (const c of [a, b]) {
    c.sendEvent('JournalEntry', { questId: 'TR_ShrineDead', index: 20 });
    c.sendCellChange(ROOM, 0, 0, 0);
  }
  const facts = (name: string) => server.world.viewerFacts?.(who(name).charId, ROOM);
  for (const [c, name] of [[a, 'Avis'], [b, 'Bela']] as const) {
    await c.waitUntil(() => who(name).cellKey === ROOM && server.playerStore.getCached(who(name).charId)?.journal?.['TR_ShrineDead'] === 20, `${name} is there at the stage`);
  }
  await new Promise((r) => setTimeout(r, 300));
  // Avis leads. Nobody's page has reported one shown. `ownWorldAgrees` decides whether a death is a friend's too (finding 066).
  const here = LICHES.map((k) => k.replace(/0$/, '1')); // the peer's content list has one file before these
  for (const k of here) assert.deepEqual([facts('Avis')?.[k]?.t, facts('Bela')?.[k]?.t, server.world.ownWorldAgrees(who('Bela'), ROOM, k)], ['enabled', 'enabled', true], k);
  assert.equal(facts('Bela')?.['c:1:1'], undefined, 'two lamps another script shows: which one is not known');
  assert.equal(server.phaseFacts.set(who('Bela').charId, ROOM, here[0]!, { t: 'dead' }), true);
  b.sendEvent('JournalEntry', { questId: 'TR_ShrineDead', index: 30 });
  await b.waitUntil(() => server.playerStore.getCached(who('Bela').charId)?.journal?.['TR_ShrineDead'] === 30, 'the next stage');
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(here.map((k) => facts('Bela')?.[k]?.t), ['dead', 'enabled', 'enabled'], 'the next stage raises nobody');
});
