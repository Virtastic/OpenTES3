// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 641: A FREED SLAVE LEAVES THE ONE WHO FREED IT, NOT THE WORLD. slaveScript Disables
// the slave on the freeing character's next cell change. The client's report arrives beside its
// PlayerCellChange, when no sim peer holds the interior yet (or any more), so with the slave in no
// phase table it was written as the shared row: gone for everybody, for good. With the slave a
// phase ref (tools/scan-quests.mjs, talk-gate) it is that character's own fact.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const DOME = 'hlormaren, dome';
const REF = { __refnum: { index: 777, contentFile: 1 } };
type State = { cellKey: string; disabled?: string[] };

for (const listed of [true, false]) {
  test(`finding 641 wired: the freed slave is ${listed ? 'gone for its liberator only' : 'gone for its liberator only when the tables do not list it either (finding 651)'}`, async (t) => {
    const dir = join(tmpDataDir(), 'phase-tables');
    mkdirSync(dir, { recursive: true });
    const other = { 'c:900:0': { id: 'other', ops: ['disable'], stages: [] } };
    writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify({ [DOME]: { ...other, ...(listed ? { 'c:777:0': { id: "s'vandra", ops: ['aifollow', 'disable'], stages: [] } } : {}) } }));
    writeFileSync(join(dir, 'phase-ref-effects.json'), '{}');
    writeFileSync(join(dir, 'phase-quests.json'), '{}');
    const prev = process.env.OMW_PHASE_TABLES;
    process.env.OMW_PHASE_TABLES = dir;
    const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: 'peer-secret-641' }, time: { scale: 0 }, limits: { harness: true } } as never });
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
    t.after(() => server.close());
    server.config.simPeer.enabled = true;
    const peer = await TestClient.simPeer(server.port, 'peer-secret-641');
    t.after(() => peer.close());
    peer.sendCellChange('0,0', 0, 0, 0);
    await peer.waitEvent('ActorAuthorityGrant');
    const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const join1 = async (name: string, existing = false) => {
      const c = await TestClient.connect(server.port);
      t.after(() => c.close());
      if (existing) await c.joinExisting(name); else await c.joinAsNew(name);
      c.sendCellChange('0,0', 0, 0, 0);
      return c;
    };
    const enter = async (c: TestClient): Promise<string[]> => {
      c.inbox.events.length = 0;
      c.sendCellChange(DOME, 0, 0, 0);
      return ((await c.waitEvent('WorldCellState', (v) => (v as State).cellKey === DOME)).value as State).disabled ?? [];
    };
    const ann = await join1('Ann'), bob = await join1('Bob');
    await settle(300);
    // Ann freed the slave earlier; she walks back in: CellChanged, and slaveScript Disables it on that frame.
    ann.sendCellChange(DOME, 0, 0, 0);
    ann.sendEvent('ObjectEnabled', { ref: REF, cellKey: DOME, enabled: false, script: 'slaveScript' } as never);
    await settle(400);
    assert.deepEqual((await enter(bob)).includes('c:777:1'), false, 'Bob, who freed nobody');
    ann.close();
    await settle(300);
    const back = await join1('Ann', true);
    assert.ok((await enter(back)).includes('c:777:1'), 'Ann does not meet it again after a relog');
  });
}
