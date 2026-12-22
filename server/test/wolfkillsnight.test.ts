// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 590: A WEREWOLF FEEDS EVERY NIGHT. Bloodmoon's WereChangeScript takes the hunger
// off as soon as GetWerewolfKills is not 0, and the engine counts from 0 at every change of form
// (NpcStats::setWerewolf). The server kept the highest count it had ever seen for the character and
// handed it back with every bar report, so after one kill, ever, every later night began fed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const LOOK = { race: 'nord', head: 'h1', hair: 'r1', class: 'warrior', name: 'Wolfgar', isMale: true };
const bars = { hp: { c: 42, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } };
type Stats = { wk?: number };

async function world(t: { after(fn: () => unknown): void }) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew('Wolfgar'))['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const input = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(input));
  // The avatar's own count, as avatars.lua reports it: absent while it is 0.
  const avatar = { wk: 0 };
  const report = (): void => { peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId, ...bars, ...(avatar.wk > 0 ? { wk: avatar.wk } : {}) }] }); };
  const reporter = setInterval(report, 50);
  t.after(() => clearInterval(reporter));
  const look = (wolf: boolean): void => { a.sendEvent('PlayerAppearance', { ...LOOK, ...(wolf ? { isWerewolf: true } : {}) }); };
  /** The counts the owner is told in the next `ms`. */
  const told = async (ms: number): Promise<number[]> => {
    const from = a.inbox.events.length;
    await new Promise((r) => setTimeout(r, ms));
    return a.inbox.events.slice(from).filter((e) => e.name === 'SelfStats').map((e) => (e.value as Stats | undefined)?.wk ?? 0);
  };
  return { server, a, peer, avatar, look, told };
}

test('finding 590: a kill feeds the wolf that night, and the next night begins hungry', async (t) => {
  const { a, avatar, look, told } = await world(t);
  look(false);
  // Night 1: the change, then a kill.
  look(true);
  assert.deepEqual([...new Set(await told(400))], [0], 'nothing killed yet');
  avatar.wk = 1;
  assert.ok(await a.waitEvent('SelfStats', (v) => (v as Stats)?.wk === 1), 'the kill reaches the owner the same night');
  // Dawn: a man again. The avatar keeps its count until its next change, as the engine does.
  look(false);
  await told(200);
  // Night 2: the owner's engine starts at 0 at once; the peer's body changes a moment later.
  look(true);
  const late = await told(300);
  avatar.wk = 0;
  const night2 = [...late, ...(await told(400))];
  assert.ok(night2.length >= 5, `bar reports kept coming (${night2.length})`);
  assert.deepEqual([...new Set(night2)], [0], "last night's kill is not handed to the new night");
  // ...and tonight's prey counts.
  avatar.wk = 1;
  assert.ok((await told(400)).includes(1), "tonight's kill reaches the owner");
});

test('finding 590: a relog during the night keeps the kill of that night', async (t) => {
  const { a, avatar, look, told } = await world(t);
  look(true);
  await told(200);
  avatar.wk = 2;
  assert.ok(await a.waitEvent('SelfStats', (v) => (v as Stats)?.wk === 2));
  // The new avatar body starts from 0 and the restored look is the wolf's again: the same night.
  avatar.wk = 0;
  look(true);
  assert.deepEqual([...new Set(await told(400))], [2]);
});
