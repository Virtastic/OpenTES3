// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1262: A CLAN'S CATTLE HOLD STILL FOR THE VAMPIRE WHO MAY FEED ON THEM. cattleScript, once the player who earned
// it strikes one (OnPCHitMe): SetFight 0, SetFlee 0, StopCombat Player. On the sim peer PCVampire is never 1, so with
// script classes off they ran from or fought every vampire. With classes on the page's copy of the script orders it, and
// SetFight 0 was kept as that player's private view whenever it came before the peer's word that the fight had begun.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import type { TestContext } from 'node:test';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'pw', CELL = '0,0', COW = { __refnum: { index: 80, contentFile: 1 } };
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const CLANS = [['Aundae', 1, 'VA_VampHunter', 100, 110], ['Berne', 2, 'VA_VampCountess', 60, 70], ['Quarra', 3, 'VA_VampAmulet', 40, 50]] as const;
const SUBMIT = ['fight 0', 'flee 0', 'stop'];

async function world(t: TestContext, scriptClasses: boolean) {
  const dir = tmpDataDir();
  for (const f of ['content-table.json', 'phase-refs.json']) writeFileSync(pathJoin(dir, f), '{}');
  writeFileSync(pathJoin(dir, 'script-classes.json'), JSON.stringify({
    cattlescript: { run: 'client', why: ['story-global'], attachedTo: ['cattle_dun_m01'], analysis: { globalsRead: ['pcvampire', 'vampclan'] } },
  }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, sharing: { scriptClasses } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { epoch: number }).epoch;
  // The cattle as the peer has it after the first frame of its script.
  const beat = () => peer.sendEvent('ActorDisposition', { ref: COW, cellKey: CELL, epoch, ai: { fight: 20, flee: 100, alarm: 0 } });
  beat();
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    const is = (clan: number, quest: string, stage: number, vampire = 1) => server.playerStore.update(me.charId, (d) => {
      d.globals = { ...d.globals, PCVampire: vampire, VampClan: clan };
      d.journal = { [quest]: stage };
    });
    return { c, id: me.id, is };
  };
  /** What the peer's cattle was told since the last look, per player. */
  const told = async () => {
    await settle();
    const out = peer.inbox.events.filter((e) => e.name === 'ScriptOrder').map((e) => e.value as { kind: string; by: number; vphase?: string; args: { on?: boolean; setting?: string; value?: number } });
    peer.inbox.events.length = 0;
    return out.map((o) => ({ by: o.by, vphase: o.vphase, what: o.kind === 'combat' ? (o.args.on ? 'start' : 'stop') : `${o.args.setting} ${o.args.value}` }));
  };
  const struck = (by: number, script = 'cattleScript', extra = {}) =>
    peer.sendEvent('ActorFought', { ref: COW, cellKey: CELL, by, ...(script ? { script } : {}), ...extra });
  return { server, peer, beat, join, told, struck };
}

for (const classes of [false, true]) {
  test(`finding 1262: script classes ${classes ? 'on' : 'off'}: the cattle holds still for the vampire who earned it, and for nobody else`, async (t) => {
    const w = await world(t, classes), a = await w.join('Avis');
    await w.told();
    w.struck(a.id);
    assert.deepEqual(await w.told(), [], 'no vampire');
    for (const [name, clan, quest, may, out] of CLANS) {
      for (const [why, c, q, stage, vampire] of [['not earned yet', clan, quest, may - 10, 1], ['cast out', clan, quest, out, 1], ['cured', clan, quest, may, -1], ['another clan', clan % 3 + 1, quest, may, 1]] as const) {
        a.is(c, q, stage, vampire);
        w.struck(a.id);
        assert.deepEqual(await w.told(), [], `${name}: ${why}`);
      }
      a.is(clan, quest, may);
      w.struck(a.id, '');
      w.struck(a.id, 'dandrasScript');
      assert.deepEqual(await w.told(), [], `${name}: only cattle`);
      w.struck(a.id);
      const got = await w.told();
      assert.deepEqual(got.map((o) => o.what).sort(), SUBMIT, `${name}: the cattle holds still`);
      assert.ok(got.every((o) => o.by === a.id), 'the fight it leaves is the feeder\'s');
    }
  });
}

test('finding 1262: a private copy of the cattle is told, not the shared one', async (t) => {
  const w = await world(t, false), a = await w.join('Avis');
  a.is(1, 'VA_VampHunter', 100);
  await w.told();
  w.struck(a.id, 'cattleScript', { vphase: 'fk1' });
  assert.deepEqual((await w.told()).map((o) => o.vphase), ['fk1', 'fk1', 'fk1']);
});

test('finding 1262: script classes on: the page\'s own order reaches the cattle although no fight was reported yet', async (t) => {
  const w = await world(t, true), a = await w.join('Avis');
  a.is(1, 'VA_VampHunter', 100);
  await w.told();
  const order = (kind: string, args: object) => a.c.sendEvent('ScriptEffect', { ref: COW, cellKey: CELL, kind, args: { ...args, order: true }, script: 'cattleScript' });
  order('aisetting', { op: 'set', setting: 'fight', value: 0 });
  order('aisetting', { op: 'set', setting: 'flee', value: 0 });
  order('combat', { on: false });
  assert.deepEqual((await w.told()).map((o) => o.what).sort(), SUBMIT);
});

test('finding 1262: script classes off: the page orders nothing, so the server must', async (t) => {
  const w = await world(t, false), a = await w.join('Avis');
  a.is(1, 'VA_VampHunter', 100);
  await w.told();
  a.c.sendEvent('ScriptEffect', { ref: COW, cellKey: CELL, kind: 'aisetting', args: { op: 'set', setting: 'fight', value: 0, order: true }, script: 'cattleScript' });
  assert.deepEqual(await w.told(), []);
});
