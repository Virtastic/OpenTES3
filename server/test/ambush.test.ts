// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 643 (OT3-1997): WHO SPRINGS AN AMBUSH MEETS IT. Taking Audenian Valius's client list
// (EB_Clients) Enables a Hunger that attacks; opening the Sandas tomb chest raises two skeletons. The
// script runs on the opener's client, and the interior is held by the sim peer, so the server took the
// Enable for a stale copy of the peer's and dropped it: the peer never stood the actor up. As a phase ref
// (tools/scan-quests.mjs, ambush) it is the opener's own `enabled` fact, and nobody else's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const SHOP = 'vivec, telvanni enchanter';
const REF = { __refnum: { index: 778, contentFile: 1 } };
const KEY = 'c:778:1';
type State = { cellKey: string; disabled?: string[]; phases?: unknown };

for (const listed of [true, false]) {
  test(`finding 643 wired: a client's Enable of an ambusher in a peer-held cell ${listed ? 'is that character\'s fact' : 'is lost when the tables do not list it (the old tables)'}`, async (t) => {
    const dir = join(tmpDataDir(), 'phase-tables');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify({ [SHOP]: { 'c:900:0': { id: 'other', ops: ['disable'], stages: [] },
      ...(listed ? { 'c:778:0': { id: 'hunger_audenian', ops: ['enable', 'startcombat'], stages: [] } } : {}) } }));
    writeFileSync(join(dir, 'phase-ref-effects.json'), '{}');
    writeFileSync(join(dir, 'phase-quests.json'), '{}');
    const prev = process.env.OMW_PHASE_TABLES;
    process.env.OMW_PHASE_TABLES = dir;
    const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: 'peer-secret-643' }, time: { scale: 0 }, limits: { harness: true } } as never });
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
    t.after(() => server.close());
    server.config.simPeer.enabled = true;
    const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const peer = await TestClient.simPeer(server.port, 'peer-secret-643');
    t.after(() => peer.close());
    peer.sendCellChange('0,0', 0, 0, 0);
    await peer.waitEvent('ActorAuthorityGrant');
    peer.sendEvent('ObjectEnabled', { ref: REF, cellKey: SHOP, enabled: false, script: 'startup' } as never);
    const enter = async (name: string) => {
      const c = await TestClient.connect(server.port);
      t.after(() => c.close());
      await c.joinAsNew(name);
      c.sendCellChange(SHOP, 0, 0, 0);
      const st = (await c.waitEvent('WorldCellState', (v) => (v as State).cellKey === SHOP)).value as State;
      assert.ok(st.disabled?.includes(KEY), 'hidden at first, as Startup leaves it');
      return { c, charId: server.roster.inWorld().find((p) => p.name === name)!.charId };
    };
    const ann = await enter('Ann'), bob = await enter('Bob');
    await peer.waitEvent('ActorAuthorityGrant', (v) => (v as State).cellKey === SHOP);
    await settle(300);
    ann.c.sendEvent('ObjectEnabled', { ref: REF, cellKey: SHOP, enabled: true, script: 'clientScript' } as never);
    await settle(500);
    const fact = (charId: string) => server.playerStore.getCached(charId)?.facts?.[SHOP]?.[KEY]?.t;
    assert.equal(fact(ann.charId), listed ? 'enabled' : undefined);
    assert.equal(fact(bob.charId), undefined, 'Bob sprang nothing');
    const own = Object.values(server.phases.overlays(SHOP) ?? {}).some((o) => o.enabled?.includes(KEY));
    assert.equal(own, listed, "the peer is told to stand one up in Ann's phase");
  });
}
