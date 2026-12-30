// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2502: a cast-on-strike weapon that is not full recharges by itself, so the page declares a new figure every two
// seconds. Each was stamped as the owner's change and written onto the body in the simulator: a strike it had not reported
// yet had cost nothing. The simulator is played here by its own rule: it takes a figure whose stamp is newer than its last.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import * as state from '../src/core/playerstate'; // (a namespace: on the code before the mend the fights still run)
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-2502', SWORD = 'sparksword';
type St = { n?: number; condition?: number; charge?: number };
type Av = { id: number; itemStates?: Record<string, St[]>; itemStatesV?: Record<string, number[]> };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fight(t: test.TestContext, charge: number) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, rules: { timeSkip: 'anyone' }, limits: { maxConnsPerIp: 16, probationHours: 0 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew('Sparks')).playerId;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  await wait(150);
  const page = { charge, seen: 0 }, body = { charge, applied: 0 };
  const declare = async (): Promise<void> => {
    peer.inbox.events.length = 0;
    a.sendEvent('PlayerInventory', { items: [{ id: SWORD, n: 1 }], itemStates: { [SWORD]: [{ n: 1, condition: 50, charge: page.charge }] }, statesSeen: page.seen });
    await wait(150);
    hear();
  };
  const hear = (): void => {
    for (const e of peer.inbox.events.filter((x) => x.name === 'AvatarState' && (x.value as Av).id === a.playerId)) {
      const av = e.value as Av, v = av.itemStatesV?.[SWORD]?.[0] ?? 0, c = av.itemStates?.[SWORD]?.[0]?.charge;
      if (v > body.applied && c !== undefined) { body.applied = v; body.charge = c; }
    }
  };
  const report = async (): Promise<void> => {
    a.inbox.events.length = 0; peer.inbox.events.length = 0;
    peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, vSeen: body.applied, itemStates: { [SWORD]: [{ n: 1, condition: 50, charge: body.charge }] } }] });
    const told = (await a.waitEvent('SelfItemStates')).value as { itemStates: Record<string, St[]>; seq: number };
    page.seen = told.seq;
    const c = told.itemStates[SWORD]?.[0]?.charge;
    if (c !== undefined) page.charge = c;
    await wait(50);
    hear();
  };
  await declare(); // the sword is picked up: a figure of the page's own
  assert.ok(body.applied > 0, 'the body has it');
  return { server, a, page, body, declare, report };
}

test('finding 2502: every strike costs its charge, also when the page declares its pack before the simulator reports the strike', async (t) => {
  const { page, body, declare, report } = await fight(t, 5);
  for (let strike = 1; strike <= 4; strike++) {
    body.charge -= 1;
    page.charge += 0.02; // it recharges meanwhile: the next declaration says a new figure
    await declare();
    await report();
    assert.ok(Math.abs(body.charge - (5 - strike)) < 0.2, `after ${strike} strikes the simulator's copy holds ${body.charge}`);
    assert.ok(Math.abs(page.charge - body.charge) < 0.2, `and the page ${page.charge}`);
  }
});

test('finding 2502: a rest and a soul gem still reach the body, and one that has fallen behind or run ahead is told', async (t) => {
  const { a, page, body, declare, report } = await fight(t, 2);
  a.sendEvent('WorldTimeRequest', { advanceHours: 1, reason: 'rest' });
  await a.waitEvent('TimeOffset');
  page.charge = 2.1; // less than what a slow second explains, but a rest was between
  await declare();
  assert.equal(body.charge, 2.1, 'after a rest the page knows, the body does not');
  body.charge = 1.8; // the simulator ran slower for a while: no strike
  await report();
  assert.equal(body.charge, 2.1, 'told again');
  assert.equal(page.charge, 2.1, 'and the page lost nothing');
  body.charge = 3; // it ran on while the page stood still
  await report();
  assert.equal(body.charge, 2.1, 'or its next strike would have been free');
  body.charge = 2.2;
  await report();
  assert.equal(body.charge, 2.2, 'a hair apart is left alone');
});

test('finding 2502: the simulator stood still for twenty seconds: that is no strike, and the weapon keeps what it recharged; a strike right after it costs its charge', async (t) => {
  const { server, page, body, report } = await fight(t, 3);
  await report();
  // What 24 seconds of declarations bring to the record while nothing recharges on the body.
  const sparks = server.roster.inWorld().find((p) => p.name === 'Sparks')!;
  server.playerStore.update(sparks.charId, (d) => { d.itemStates![SWORD]![0]!.charge = 4.2; });
  sparks.statesDeclared = { [SWORD]: [{ n: 1, condition: 50, charge: 4.2 }] }; // ...and what the page said last (finding 1700)
  page.charge = 4.2;
  await report();
  assert.ok(Math.abs(page.charge - 4.2) < 0.05, `the page keeps it: ${page.charge}`);
  assert.ok(Math.abs(body.charge - 4.2) < 0.05, `and the body is told: ${body.charge}`);
  body.charge -= 1;
  await report();
  assert.ok(Math.abs(page.charge - 3.2) < 0.05, `a strike: ${page.charge}`);
});

test('finding 2502: slow, or struck', () => {
  const at = 1_000_000, was = (charge: number, v?: number): Player => ({ itemStateStamps: new Map([['k', { v: 7 }]]), bodyCharges: new Map([['k', { charge, v: v ?? 7, at }]]) }) as unknown as Player;
  const slow = (p: Player, charge: number, behind: number, s: number): boolean => state.bodyWasSlow(p, 'k', charge, behind, at + s * 1000);
  assert.equal(slow(was(3), 3, 1.2, 24), true, 'it stood still');
  assert.equal(slow(was(3), 3.4, 0.8, 24), true, 'or was slow');
  assert.equal(slow(was(3), 2.1, 1, 2), false, 'its figure fell: a strike');
  assert.equal(slow(was(9, 6), 3, 0.7, 8), true, 'the page has had a word since: by the time gone by');
  assert.equal(slow(was(9, 6), 3, 0.7, 2), false);
  assert.equal(slow(was(9, 6), 3, 1, 60), false, 'a point is a strike');
  const p = {} as Player;
  assert.equal(slow(p, 3, 0.6, 0), false, 'the first report');
  assert.equal(slow(p, 3, 0.8, 5), true);
});

test('finding 2502: what counts as recharged by itself', () => {
  const now = 1_000_000, p = { itemStatesAt: now - 2000, restHoursTotal: 5, itemStatesRestMark: 5 } as Player;
  assert.ok(Math.abs(state.selfRecharge(p, now) - 0.25) < 1e-9);
  assert.equal(state.selfRecharge({ ...p, restHoursTotal: 6 } as Player, now), 0, 'a rest');
  assert.equal(state.selfRecharge({} as Player, now), 0, 'the first declaration of a session');
  const stamped = (was: St, is: St): boolean => {
    const q = {} as Player;
    state.stampItemStates(q, { [SWORD]: [was] }, { [SWORD]: [is] }, 'v', 0.25);
    return (q.itemStateSeq ?? 0) > 0;
  };
  assert.equal(stamped({ condition: 50, charge: 5 }, { condition: 50, charge: 5.2 }), false);
  assert.equal(stamped({ condition: 50, charge: 5 }, { condition: 50, charge: 5.3 }), true, 'more than that: a soul gem');
  assert.equal(stamped({ condition: 50, charge: 5 }, { condition: 50, charge: 4.9 }), true, 'less: a cast');
  assert.equal(stamped({ condition: 50, charge: 5 }, { condition: 60, charge: 5.1 }), true, 'a repair too');
  assert.equal(stamped({ condition: 50, charge: 9.9 }, { condition: 50 }), true, 'full again');
});
