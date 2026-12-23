// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1472: A STRANGER RUNS FROM A FIGHT AND THE ENEMY AFTER THEM, OVER THE BORDER. The stranger goes on, nobody loads that
// place any more, and the enemy stands there: whoever's quest sends them to its home finds nobody.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, PEER_PASS, R, evs, questWorld, settle, type Body } from './questmpworld';
import { TestClient } from './helpers';
import { WorldState } from '../src/core/worldstate';

const N = 72, FAR = '3,0';
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;

/** `b`, a stranger, has drawn N from its home CELL three cells east; `a` has not been there. `how`: what N was doing at the border. */
async function drawn(t: test.TestContext, how: 'fight' | 'follow' | 'walk' | 'command') {
  const was = WorldState.DRAWN_OFF_MS;
  WorldState.DRAWN_OFF_MS = 300;
  t.after(() => { WorldState.DRAWN_OFF_MS = was; });
  const w = await questWorld(t, { [N]: 'bandit_boss' }, { tables: { 'actor-homes.json': { [CELL]: { [`c:${N}:0`]: 1 } } } });
  const a = await w.join('Ana'), b = await w.join('Bo');
  const go = async (p: Who, to: string): Promise<void> => { const x = Number(to.split(',')[0]); p.c.sendCellChange(to, x * 8192 + 100, 100, 0); await settle(300); };
  await go(a, '60,60');
  const east = await TestClient.simPeer(w.server.port, PEER_PASS, 'PeerEast');
  t.after(() => east.close());
  east.sendCellChange(FAR, 3 * 8192 + 300, 100, 0);
  const { epoch } = (await east.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === FAR)).value as { epoch: number };
  const here = { ref: R(N), cellKey: CELL, epoch: w.epoch };
  if (how === 'fight') w.peer.sendEvent('ActorAI', { ...here, combat: b.id });
  if (how === 'follow') { b.c.sendEvent('ActorAI', { ref: R(N), cellKey: CELL, follow: b.id }); await settle(200); }
  await go(b, FAR);
  w.peer.sendEvent('ActorCellChange', { ...here, toCellKey: FAR, x: 3 * 8192 + 200, y: 100, z: 0, rotZ: 0, ...(how === 'command' ? { led: true } : {}) });
  await settle(300);
  /** The home cell as `p` is told of it on arriving: 'away' or 'home'. */
  const home = async (p: Who): Promise<string> => {
    p.c.inbox.events.length = 0;
    await go(p, CELL);
    const s = evs(p.c, 'WorldCellState').filter((v) => v['cellKey'] === CELL).at(-1);
    assert.ok(s, `${p.name} is sent the home cell`);
    return (s['away'] as Body | undefined)?.[K(N)] === undefined ? 'home' : 'away';
  };
  const told = (): number => [w.peer, east].filter((p) => evs(p, 'ActorGoHome').some((v) => (v['ref'] as { __refnum?: { index: number } }).__refnum?.index === N)).length;
  return { ...w, a, b, east, epoch, go, home, told };
}

test('finding 1472: an enemy a stranger drew three cells away is at home for the next who comes, once nobody is near it', async (t) => {
  const w = await drawn(t, 'fight');
  assert.equal(await w.home(w.a), 'away', 'while the stranger is there with it, it stays there');
  assert.equal(w.told(), 0);
  await w.go(w.a, '60,60');
  await w.go(w.b, '40,40');
  await settle(400);
  assert.equal(await w.home(w.a), 'home', 'the stranger is gone');
  assert.equal(w.told(), 2, 'every simulator takes it home');
  w.east.inbox.events.length = 0;
  w.east.sendEvent('ResyncRequest', { cellKey: FAR });
  await settle(300);
  assert.equal((evs(w.east, 'WorldCellState').at(-1)?.['visitors'] as Body | undefined)?.[K(N)], undefined, 'and it is not in the far cell as well');
});

test('finding 1472: who comes to the far cell first finds it gone home too', async (t) => {
  const w = await drawn(t, 'fight');
  await w.go(w.b, '40,40');
  await settle(400);
  w.a.c.inbox.events.length = 0;
  await w.go(w.a, FAR);
  assert.equal((evs(w.a.c, 'WorldCellState').filter((v) => v['cellKey'] === FAR).at(-1)?.['visitors'] as Body | undefined)?.[K(N)], undefined);
  assert.equal(w.told(), 2);
});

test('finding 1472: the runner who goes on with it behind them keeps it behind them', async (t) => {
  const w = await drawn(t, 'fight');
  await settle(400);
  await w.go(w.b, '4,0');
  assert.equal(w.told(), 0);
});

for (const how of ['follow', 'walk'] as const) test(`finding 1472: one who went there by a ${how}, not in a fight, stays where they are`, async (t) => {
  const w = await drawn(t, how);
  await w.go(w.b, '40,40');
  await settle(400);
  assert.equal(await w.home(w.a), 'away');
  assert.equal(w.told(), 0);
});

test('finding 2422: a quest\'s creature a stranger led away with a Command spell is at home for the next who comes, once the stranger is gone', async (t) => {
  const w = await drawn(t, 'command');
  assert.equal(await w.home(w.a), 'away', 'while the stranger is there with it, it stays there');
  await w.go(w.a, '60,60');
  await w.go(w.b, '40,40');
  await settle(400);
  assert.equal(await w.home(w.a), 'home', 'the stranger is gone');
  assert.equal(w.told(), 2, 'every simulator takes it home');
});
