// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1441, the server's half: a page that went through a door, or took the strider, on a dead line comes back
// on its token and names the place it stands in now. Nothing refuses that, and the record has it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { threeOnTheRoad, rec } from './deadline';
import { until } from './partygroup';
import { MANIFEST, TestClient } from './helpers';

const back = async (port: number, token: string): Promise<{ c: TestClient; id: number; token: string }> => {
  const c = await TestClient.connect(port);
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await c.waitJson('SessionHelloOk');
  c.sendJson({ t: 'SessionResume', token });
  const hi = await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  return { c, id: hi['playerId'] as number, token: hi['sessionToken'] as string };
};

test('1441: the place a page went to on the dead line is taken from it', async (t) => {
  const { w, c, token } = await threeOnTheRoad(t, {});
  let at = token;
  for (const [cellKey, x, y] of [['balmora, council club', 100, 50], ['-3,-2', -20000, -12000], ['6,-6', 53000, -45000]] as const) {
    const p = await back(w.server.port, at);
    t.after(() => p.c.close());
    p.c.sendCellChange(cellKey, x, y, 10);
    await until(() => w.server.roster.get(p.id)?.cellKey === cellKey, cellKey);
    assert.equal(w.server.roster.get(p.id)?.pose?.x, x);
    await until(() => rec(w, c).position?.cellKey === cellKey, `${cellKey} on the record`);
    assert.deepEqual(p.c.inbox.events.filter((e) => e.name === 'Refused'), []);
    at = p.token;
  }
});
