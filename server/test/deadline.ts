// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Three friends, one of them on a line that dies (findings 1381 and 1383). A test helper, not a test.
import type { TestContext } from 'node:test';
import { groupWorld, until, GROUP_CELL, type Friend, type GroupWorld } from './partygroup';
import { MANIFEST, TestClient } from './helpers';

export type Json = Record<string, unknown>;
export const GOLD = 'gold_001';
/** A page as the game's: with the outbox, and a token to come back on the same page. */
export async function page(w: GroupWorld, f: Friend, token?: string): Promise<Json> {
  const c = await TestClient.connect(w.server.port);
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await c.waitJson('SessionHelloOk');
  if (token) c.sendJson({ t: 'SessionResume', token }); else c.login(f.name, 'hunter22');
  const hi = await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  c.sendCellChange(GROUP_CELL, 4096, 4096, 0);
  await until(() => w.server.roster.inWorld().some((p) => p.id === hi['playerId'] && p.cellKey === GROUP_CELL), `${f.name} is back`);
  f.c = c; f.id = hi['playerId'] as number;
  f.me = w.server.roster.inWorld().find((p) => p.id === f.id)!;
  w.awake(f);
  return hi;
}
/** Avis, Brannoc and Cael in one party; Cael on the page whose line dies. */
export async function threeOnTheRoad(t: TestContext, tables: Record<string, unknown>): Promise<{ w: GroupWorld; a: Friend; b: Friend; c: Friend; token: string }> {
  const w = await groupWorld(t, { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 600 } }, undefined, tables);
  const [a, b, c] = [await w.join('Avis'), await w.join('Brannoc'), await w.join('Cael')];
  c.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Cael'), 'the first page is gone');
  const hi = await page(w, c);
  t.after(() => c.c.close());
  w.party(a, b, c);
  for (const f of [a, b, c]) {
    f.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 500 }] });
    f.c.sendEvent('PlayerSkills', { mercantile: 30, axe: 20 });
    f.c.sendEvent('PlayerLevel', { level: 1, reputation: 10 });
    await until(() => held(w, f, GOLD) === 500 && rec(w, f).stats?.reputation === 10 && rec(w, f).stats?.skills?.['mercantile'] === 30, `${f.name}'s record`);
  }
  return { w, a, b, c, token: hi['sessionToken'] as string };
}
export const rec = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)!;
export const held = (w: GroupWorld, f: Friend, id: string): number => (rec(w, f)?.inventory ?? []).reduce((n, i) => n + (i.id === id ? i.n : 0), 0);
export const stage = async (w: GroupWorld, f: Friend, questId: string, index: number): Promise<void> => {
  w.awake(f);
  f.c.sendEvent('JournalEntry', { questId, index });
  await until(() => rec(w, f).journal?.[questId] === index, `${f.name}: ${questId} ${index}`);
};
