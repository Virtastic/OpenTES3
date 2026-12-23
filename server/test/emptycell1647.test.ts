// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1647: SHOWN WHILE NOBODY WAS THERE. Constans Atrius hides himself by his own script until CO_9 10. Who took that
// stage while his room was empty and unchanged was not given him: a cell without a document read as "he stands there", and the
// moment they came in the same cell read as "his script has hidden him".
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const ROOM = 'the shrine', AWAY = 'the colony', HIM = 'c:19424:1';
const row = (op: string, line: number, cmp: string) => ({ op, cmd: op, args: [], source: 'script:hisscript', site: `script:hisscript:${line}`, when: [{ quest: 'co_9', cmp, value: 10 }], implicit: true, target: 'constans' });

test('finding 1647: the stage that shows somebody who hides himself counts also when it is taken while his cell is empty', async (t) => {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  const put = (name: string, v: unknown) => writeFileSync(join(dir, name), JSON.stringify(v));
  put('phase-refs.json', { [ROOM]: { 'c:19424:0': { id: 'constans', ops: ['disable', 'enable'], stages: ['co_9:10'] } } });
  put('phase-ref-effects.json', { stages: { 'co_9:10': [row('enable', 18, 'ge')] }, unattributed: [row('disable', 10, 'lt')] });
  put('phase-quests.json', { co_9: { stages: [10, 20] } });
  put('script-classes.json', { hisscript: { run: 'client', attachedTo: ['constans'] } });
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'peer-pass' }, limits: { harness: true }, time: { scale: 0 } } as never });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, 'peer-pass');
  t.after(() => peer.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Avis');
  c.sendCellChange(AWAY, 0, 0, 0);
  const avis = () => server.roster.inWorld().find((p) => p.name === 'Avis' && p.cellKey === AWAY);
  await c.waitUntil(() => avis() !== undefined, 'arrived');
  const { charId } = avis()!;
  c.sendEvent('JournalEntry', { questId: 'CO_9', index: 10 });
  await c.waitUntil(() => server.playerStore.getCached(charId)?.journal?.['CO_9'] === 10, 'the stage');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(server.world.viewerFacts?.(charId, ROOM)?.[HIM]?.t, 'enabled');
});
