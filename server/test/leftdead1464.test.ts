// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1464: PLAYED WITH SCRIPT CLASSES OFF, THEN SWITCHED ON. The Rite's innocent and the grove's spriggans died once and
// their scripts' only Resurrect was refused, so BM_WolfGiver stood at 110 and CO_10 at 20 for good. One data dir, the server
// started with the switch off, then on, then off again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { LeftDead } from '../src/core/leftdead';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-pass', GROVE = '-24,19', ALTAR = '-23,23';
const AT: Record<string, [number, number]> = { [GROVE]: [-192512, 159744], [ALTAR]: [-184320, 192512] };
const ops = ['disable', 'enable', 'resurrect', 'startcombat'];
const REFS = {
  [GROVE]: { 'c:1:0': { id: 'bm_spriggan_co1', ops }, 'c:2:0': { id: 'bm_spriggan_co2', ops }, 'c:9:0': { id: 'quest_bandit', ops: ['disable'] } },
  [ALTAR]: { 'c:5:0': { id: 'wolfgiver_f_nord', ops } },
};
const S1 = 'c:1:1', S2 = 'c:2:1', BANDIT = 'c:9:1', INNOCENT = 'c:5:1';
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
type Body = Record<string, unknown>;
const evs = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);

async function start(t: test.TestContext, dir: string, scriptClasses: boolean) {
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, sharing: { scriptClasses } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  let open = true;
  const stop = async () => { if (open) { open = false; await server.flush(); await server.close(); } };
  t.after(stop);
  const enter = async (cell: string, name: string, again: boolean) => {
    const [x, y] = AT[cell]!;
    const peer = await TestClient.connect(server.port);
    peer.system = true;
    peer.hello();
    await peer.waitJson('SessionHelloOk');
    peer.sendJson({ t: again ? 'SessionLoginRequest' : 'SessionRegister', account: 'simpeer-world', password: PEER_PASS, serverPassword: PEER_PASS });
    await peer.waitJson('SessionWelcome');
    peer.sendJson({ t: 'SessionReady' });
    peer.sendCellChange(cell, x, y, 0);
    const { epoch } = (await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === cell)).value as { epoch: number };
    const c = await TestClient.connect(server.port);
    t.after(() => { c.close(); peer.close(); });
    if (again) await c.joinExisting(name); else await c.joinAsNew(name);
    c.sendEvent('ChargenComplete', {}); // as every page past creation does (finding 1586)
    c.sendCellChange(cell, x, y, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === cell), 'arrived');
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    const fact = (key: string) => server.playerStore.getCached(me.charId)?.facts?.[cell]?.[key]?.t;
    let n = 100;
    const die = async (key: string, rec: string, others: number[] = []) => {
      const vphase = server.world.variantRouteFor(server.roster.get(me.id)!, cell, key), before = evs(c, 'ActorDeath').length;
      peer.sendEvent('ActorDeath', { ref: { __refnum: { index: Number(key.split(':')[1]), contentFile: 1 } }, cellKey: cell, epoch, deathNo: ++n, killedRecordId: rec,
        killerPlayerId: me.id, hitters: [me.id, ...others], ...(vphase ? { vphase } : {}) });
      await c.waitUntil(() => evs(c, 'ActorDeath').length > before, 'the death is shown');
      await settle(150);
    };
    return { c, peer, charId: me.charId, fact, die };
  };
  return { server, stop, enter };
}
function dataDir(): string {
  const dir = tmpDataDir();
  writeFileSync(pathJoin(dir, 'content-table.json'), JSON.stringify({}));
  writeFileSync(pathJoin(dir, 'phase-refs.json'), JSON.stringify(REFS));
  writeFileSync(pathJoin(dir, 'script-classes.json'), JSON.stringify({ colonyspriggan1: { run: 'client' }, ritualtransform: { run: 'client' } }));
  return dir;
}
const quick = (t: test.TestContext) => { const was = LeftDead.WAIT_MS; LeftDead.WAIT_MS = 500; t.after(() => { LeftDead.WAIT_MS = was; }); };

test('finding 1464: the innocent of the Rite, dead once with the switch off, rises as the werewolf when it is on, and her second death stays', async (t) => {
  quick(t);
  const dir = dataDir();
  const off = await start(t, dir, false);
  const was = await off.enter(ALTAR, 'Avis', false);
  await was.die(INNOCENT, 'wolfgiver_f_nord');
  off.server.playerStore.update(was.charId, (d) => { d.journal = { ...d.journal, bm_wolfgiver: 110 }; d.scripts = ['ritualtransform']; d.scriptVars = { ritualtransform: { disabling: 2 } }; });
  await settle(5_000);
  assert.equal(was.fact(INNOCENT), 'dead', 'with the switch off she stays dead');
  await off.stop();

  const on = await start(t, dir, true);
  const a = await on.enter(ALTAR, 'Avis', true);
  assert.equal(a.fact(INNOCENT), 'dead');
  await a.c.waitUntil(() => a.fact(INNOCENT) === 'forked', 'she rises for them', 8_000);
  await a.peer.waitUntil(() => evs(a.peer, 'ScriptOrder').some((o) => o['kind'] === 'combat'), 'the orders after it', 5_000);
  assert.deepEqual(evs(a.peer, 'ScriptOrder').map((o) => o['kind']), ['stat', 'werewolf', 'combat']);
  await a.die(INNOCENT, 'wolfgiver_f_nord');
  assert.equal(Math.max(...evs(a.c, 'WorldKillCount').filter((v) => v['refId'] === 'wolfgiver_f_nord').map((v) => Number(v['count']))), 2, 'GetDeadCount > 1: her script writes 120');
  await settle(5_000);
  assert.equal(a.fact(INNOCENT), 'dead', 'dead for the last time, also while 120 is still on its way');
});

test('finding 1464: a spriggan of the grove rises until her third death; nobody else does, and not before or after the quest', async (t) => {
  quick(t);
  const dir = dataDir();
  const off = await start(t, dir, false);
  const was = await off.enter(GROVE, 'Avis', false);
  for (const [k, r] of [[S1, 'bm_spriggan_co1'], [S2, 'bm_spriggan_co2'], [BANDIT, 'quest_bandit']] as const) await was.die(k, r);
  // Of the second one the third death is filed.
  off.server.playerStore.update(was.charId, (d) => { d.journal = { ...d.journal, co_10: 30 }; d.memberVars = { [GROVE]: { [S2]: { deathVar: 3 } } }; });
  await off.stop();

  const on = await start(t, dir, true);
  const a = await on.enter(GROVE, 'Avis', true);
  await settle(5_000);
  assert.deepEqual([S1, S2, BANDIT].map(a.fact), ['dead', 'dead', 'dead'], 'the grove is done at 30: nobody rises');
  on.server.playerStore.update(a.charId, (d) => { d.journal!['co_10'] = 20; });
  await a.c.waitUntil(() => a.fact(S1) === 'forked', 'the first one rises', 8_000);
  assert.deepEqual([S2, BANDIT].map(a.fact), ['dead', 'dead'], 'not her who died three times, nor an actor no script raises');
});

test('finding 2666: behind an open window nobody rises by the server; the time starts when it is closed', async (t) => {
  quick(t);
  const s = await start(t, dataDir(), true);
  const a = await s.enter(GROVE, 'Avis', false);
  s.server.playerStore.update(a.charId, (d) => { d.journal = { ...d.journal, co_10: 20 }; });
  a.c.sendEvent('UiBusy', { busy: true });
  await a.die(S1, 'bm_spriggan_co1');
  await settle(6_000);
  assert.equal(a.fact(S1), 'dead', 'her script has not read the death yet');
  a.c.sendEvent('UiBusy', { busy: false });
  await a.c.waitUntil(() => a.fact(S1) === 'forked', 'she rises once the window is closed', 8_000);
});

test('finding 1464: two friends in a party: what has died for the last time for both stays dead, whoever struck and whoever has the locals', async (t) => {
  quick(t);
  for (const [cell, key, rec, quest, stage, script, lives] of [[GROVE, S1, 'bm_spriggan_co1', 'co_10', 20, 'colonyspriggan1', 3], [ALTAR, INNOCENT, 'wolfgiver_f_nord', 'bm_wolfgiver', 110, 'ritualtransform', 2]] as const) {
    const s = await start(t, dataDir(), true);
    const a = await s.enter(cell, 'Avis', false);
    const c = await TestClient.connect(s.server.port);
    t.after(() => c.close());
    await c.joinAsNew('Brannoc');
    c.sendCellChange(cell, AT[cell]![0], AT[cell]![1], 0);
    await c.waitUntil(() => s.server.roster.inWorld().some((p) => p.name === 'Brannoc' && p.cellKey === cell), 'arrived');
    const [pa, pb] = ['Avis', 'Brannoc'].map((n) => s.server.roster.inWorld().find((p) => p.name === n)!) as [Player, Player];
    assert.equal(s.server.social.partyInvite(pa, pb.accountKey), 'ok');
    assert.equal(s.server.social.partyAccept(pb, pa.accountKey), 'ok');
    for (const p of [pa, pb]) p.lastActivityAt = Date.now();
    await settle(400);
    const docs = () => [pa, pb].map((p) => s.server.playerStore.getCached(p.charId)!);
    const facts = () => docs().map((d) => d.facts?.[cell]?.[key]?.t);
    for (const p of [pa, pb]) s.server.playerStore.update(p.charId, (d) => { d.journal = { ...d.journal, [quest]: stage }; });
    for (let life = 1; life <= lives; life++) {
      if (life > 1) { a.c.sendEvent('ScriptEffect', { ref: { __refnum: { index: Number(key.split(':')[1]), contentFile: 1 } }, cellKey: cell, kind: 'resurrect', args: { order: true }, script }); await settle(300); }
      assert.notDeepEqual(facts(), ['dead', 'dead'], `${rec}: life ${life}`);
      await a.die(key, rec, [pb.id]);
      assert.deepEqual(facts(), ['dead', 'dead'], `${rec}: death ${life} is both friends'`);
    }
    // Only the leader's page has filed the script's own count.
    if (quest === 'co_10') s.server.playerStore.update(pa.charId, (d) => { d.memberVars = { ...d.memberVars, [cell]: { [key]: { deathvar: 3 } } }; });
    assert.deepEqual(docs().map((d) => d.kills?.[rec]), [lives, lives], `${rec}: the deaths are counted for both`);
    const from = a.c.inbox.events.length;
    await settle(7_000);
    assert.deepEqual(facts(), ['dead', 'dead'], `${rec}: after the last death nobody rises, for neither of them`);
    assert.equal(a.c.inbox.events.slice(from).filter((e) => e.name === 'ObjectEnabled' && (e.value as Body)['revive'] === true).length, 0);
    // The friend missed one: they were elsewhere, and the leader struck. Beside the leader nobody rises, or the leader's would too.
    s.server.playerStore.update(pb.charId, (d) => { d.kills = { ...d.kills, [rec]: lives - 1 }; });
    await settle(5_000);
    assert.deepEqual(facts(), ['dead', 'dead'], `${rec}: not while the leader, who is done with her, stands there`);
    a.c.sendCellChange('0,0', 4096, 4096, 0);
    await c.waitUntil(() => facts()[1] === 'forked', `${rec}: she rises for the friend alone`, 8_000);
    assert.equal(facts()[0], 'dead', `${rec}: and not for the leader`);
    // Dead again, and still not counted: once for each visit.
    s.server.playerStore.update(pb.charId, (d) => { d.facts![cell]![key] = { t: 'dead' }; d.kills = { ...d.kills, [rec]: lives - 1 }; });
    await settle(5_000);
    assert.equal(facts()[1], 'dead', `${rec}: one late rise for each visit`);
    await s.stop();
  }
});

test('switched on and off again: the character\'s record is the same', async (t) => {
  const dir = dataDir();
  let was: string | undefined;
  for (const [i, sw] of [false, true, false].entries()) {
    const s = await start(t, dir, sw);
    const a = await s.enter(GROVE, 'Avis', i > 0);
    if (i === 0) {
      await a.die(BANDIT, 'quest_bandit');
      s.server.playerStore.update(a.charId, (d) => { d.journal = { co_10: 20, bm_wolfgiver: 110 }; d.scripts = ['ritualtransform']; d.scriptVars = { ritualtransform: { disabling: 2 } };
        d.memberVars = { [GROVE]: { [S2]: { deathvar: 1 } } }; d.globals = { colonyside: 1 }; });
    }
    await settle(2_500);
    const d = s.server.playerStore.getCached(a.charId)!;
    const now = JSON.stringify({ journal: d.journal, scripts: d.scripts, scriptVars: d.scriptVars, memberVars: d.memberVars, globals: d.globals, facts: d.facts, kills: d.kills, calledOut: d.calledOut });
    assert.equal(now, was ??= now, `start ${i + 1}, script classes ${sw ? 'on' : 'off'}`);
    await s.stop();
  }
});
