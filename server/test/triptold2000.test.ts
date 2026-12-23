// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2000: "I TRAVELLED" IS TOLD UNTIL IT IS HEARD. The leader's page says once that it took a strider,
// a boat or a guide, and the friends get their card from that. The line is cut at each place it can be cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { page, threeOnTheRoad } from './deadline';
import { GROUP_CELL, until } from './partygroup';
import { MANIFEST, TestClient } from './helpers';

const FAR = '6,-6';
async function back(port: number, token: string): Promise<{ c: TestClient; id: number; token: string }> {
  const c = await TestClient.connect(port);
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await c.waitJson('SessionHelloOk');
  c.sendJson({ t: 'SessionResume', token });
  const hi = await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  return { c, id: hi['playerId'] as number, token: hi['sessionToken'] as string };
}

for (const [cut, heardMove, heardTrip] of [
  ['before either is heard', false, false],
  ['after the move, before the trip', true, false],
  ['after both, before the answer', true, true],
] as const) {
  test(`2000: the line dies ${cut}: the friends get one card`, async (t) => {
    const { w, a, b } = await threeOnTheRoad(t, {});
    a.c.close();
    await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Avis'), 'the first page is gone');
    const token = (await page(w, a))['sessionToken'] as string;
    const cards = () => b.c.inbox.events.filter((e) => e.name === 'PartyFollowPrompt');
    const oseq = 1, trip = { state: GROUP_CELL, value: 14, hours: 5, oseq };
    const go = (c: TestClient) => c.sendCellChange(FAR, 53000, -45000, 10);
    if (heardMove) {
      go(a.c);
      await until(() => w.server.roster.get(a.id)?.cellKey === FAR, 'the move is heard');
    }
    if (heardTrip) {
      a.c.sendEvent('PartyTravel', trip);
      await until(() => cards().length === 1, 'the card, the first time');
    }
    a.c.close();
    await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Avis'), 'the line is dead');
    const p = await back(w.server.port, token);
    t.after(() => p.c.close());
    p.c.sendEvent('PartyTravel', trip); // the outbox, ahead of anything newer
    go(p.c);
    await until(() => w.server.roster.get(p.id)?.cellKey === FAR, 'the leader stands at the far end');
    await until(() => cards().length > 0, 'the card');
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(cards().length, 1);
    assert.equal((cards()[0]!.value as { fare?: number }).fare, 14);
  });
}

test('2000: a trip told by a page that did not make it, whose leader walks over the edge of the cell, is no trip', async (t) => {
  const { w, a, b } = await threeOnTheRoad(t, {});
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Avis'), 'the first page is gone');
  const token = (await page(w, a))['sessionToken'] as string;
  a.c.close(); // travelled on the dead line, then the page was reloaded: they stand at the port again
  await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Avis'), 'the line is dead');
  const p = await back(w.server.port, token);
  t.after(() => p.c.close());
  p.c.sendEvent('PartyTravel', { state: GROUP_CELL, value: 14, hours: 5, stored: true, oseq: 1 });
  p.c.sendCellChange('1,0', 8300, 4096, 0);
  await until(() => w.server.roster.get(p.id)?.cellKey === '1,0', 'on foot');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(b.c.inbox.events.filter((e) => e.name === 'PartyFollowPrompt').length, 0);
});
