// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 2288 and 2289: a client keeps what it last knew of a player who went out of its view. Whoever is seen again
// is handed over as they are NOW: what they are under, also when that is nothing, and their bars, before the copy is built.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1', AWAY = "Arrille's Tradehouse";
type J = { id?: number; cellKey?: string; add?: unknown[]; resync?: boolean; hp?: { c: number } };
const bars = (hp: number) => ({ hp: { c: hp, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function two(t: { after(fn: () => unknown): void }) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, rules: { respawnDelaySeconds: 0 } as never },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name))['playerId'] as number;
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as J).id === c.playerId);
    return c;
  };
  const friend = await join('Friend'), viewer = await join('Viewer');
  let seq = 0;
  const driving = setInterval(() => friend.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(driving));
  const go = async (c: TestClient, cell: string) => {
    c.sendCellChange(cell, 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as J).id === c.playerId && (v as J).cellKey === cell);
    c.inbox.events.length = 0;
  };
  // What the viewer has heard of the friend, in order.
  const heard = () => viewer.inbox.events.filter((e) => (e.value as J)?.id === friend.playerId);
  return { peer, friend, viewer, go, heard };
}

for (const who of ['the friend', 'the viewer'] as const) {
  test(`2288: ${who} went away, the friend's Invisibility ended meanwhile: they are not left unseen`, async (t) => {
    const { friend, viewer, go, heard } = await two(t);
    friend.sendEvent('PlayerSpellbook', { add: ['invisibility'] });
    friend.sendEvent('PlayerActiveSpells', { add: [{ key: '9', id: 'invisibility', effects: [0] }], remove: [] });
    await viewer.waitEvent('AvatarActiveSpells', (v) => (v as J).id === friend.playerId && (v as J).add?.length === 1);
    const mover = who === 'the friend' ? friend : viewer;
    await go(mover, AWAY);
    await wait(200);
    viewer.inbox.events.length = 0;
    friend.sendEvent('PlayerActiveSpells', { add: [], remove: [{ key: '9', id: 'invisibility' }] });
    await wait(300);
    assert.equal(heard().filter((e) => e.name === 'AvatarActiveSpells').length, 0, 'told to nobody out of view (OT3-509)');
    mover.sendCellChange('0,0', 0, 0, 0);
    const got = (await viewer.waitEvent('AvatarActiveSpells', (v) => (v as J).id === friend.playerId)).value as J;
    assert.equal(got.resync, true);
    assert.equal(got.add?.length ?? 0, 0, 'under nothing any more');
  });

  test(`2289: ${who} went away after the friend died: seen again alive, not falling down dead`, async (t) => {
    const { peer, friend, viewer, go, heard } = await two(t);
    let hp = 40;
    const saying = setInterval(() => { peer.sendEvent('AvatarStatsBatch', { entries: [{ id: friend.playerId, ...bars(hp) }] }); }, 100);
    t.after(() => clearInterval(saying));
    await viewer.waitEvent('PlayerStatsDynamic', (v) => (v as J).id === friend.playerId && (v as J).hp?.c === 40);
    hp = 0;
    await viewer.waitEvent('PlayerStatsDynamic', (v) => (v as J).id === friend.playerId && (v as J).hp?.c === 0);
    const mover = who === 'the friend' ? friend : viewer;
    await go(mover, AWAY);
    hp = 90; // up again, out of the viewer's sight: the simulator says so, or their own game in a room nobody simulates
    const own = setInterval(() => friend.sendEvent('PlayerStatsDynamic', bars(hp)), 100);
    await wait(1_000);
    clearInterval(own);
    clearInterval(saying); // the simulator says nothing new for a while
    await wait(100);
    viewer.inbox.events.length = 0;
    mover.sendCellChange('0,0', 0, 0, 0);
    await wait(500); // not waitEvent: it takes the event out of the inbox
    const names = heard().map((e) => e.name), at = names.indexOf('PlayerStatsDynamic');
    assert.ok(at >= 0, `the bars come with the friend: ${names.join(' ')}`);
    assert.equal((heard()[at]!.value as J).hp?.c, 90);
    assert.ok(at < names.indexOf('PlayerCellChange'), 'before the copy is built');
  });
}

test('2289: a friend who lies dead is told as dead, before the copy is built', async (t) => {
  const { peer, friend, viewer, go, heard } = await two(t);
  await go(viewer, AWAY);
  const saying = setInterval(() => peer.sendEvent('AvatarStatsBatch', { entries: [{ id: friend.playerId, ...bars(0) }] }), 100);
  t.after(() => clearInterval(saying));
  await friend.waitEvent('SelfStats', (v) => (v as J).hp?.c === 0);
  viewer.sendCellChange('0,0', 0, 0, 0);
  await viewer.waitEvent('PlayerCellChange', (v) => (v as J).id === friend.playerId);
  const first = heard().find((e) => e.name === 'PlayerStatsDynamic');
  assert.equal((first?.value as J | undefined)?.hp?.c, 0);
});
