// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2245: NO MONEY OUT OF A CRASH. A friend who helps with a quest stage that gives them nothing is paid 40 gold by
// the server (core/helperrewards.ts). The stage, the ledger row that says "paid" and the coins are three writes, the
// coins only once the friend's game has shown them. The process dies between any two of them: never paid twice.
// Nor lost: coins on the wire when it dies stay owed (core/owedgives.ts, findings 1381 and 1384) and are on the record at the
// next sign-in, whether the friend's page is still there to report them or not.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync } from 'node:fs';
import { startServer, type RunningServer } from '../src/server';
import { HELPER_GOLD } from '../src/core/helperrewards';
import { TestClient, MANIFEST, tmpDataDir } from './helpers';
import { until } from './partygroup';

type Json = Record<string, unknown>;
const GOLD = 'gold_001', QUEST = 'a1_1_findspymaster';

async function boot(t: TestContext, dataDir: string): Promise<RunningServer> {
  const s = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => s.close());
  return s;
}
interface Pal { c: TestClient; w: Json; gold: () => number }
async function enter(t: TestContext, s: RunningServer, name: string, fresh: boolean): Promise<Pal> {
  const c = await TestClient.connect(s.port);
  t.after(() => c.close());
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await c.waitJson('SessionHelloOk');
  if (fresh) c.register(name, 'hunter22'); else c.login(name, 'hunter22');
  const w = await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  await c.waitEvent('JournalSync');
  if (fresh) {
    c.sendEvent('ChargenComplete', {});
    c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'h', hair: 'x', isMale: true, class: 'nightblade', name });
    c.sendEvent('PlayerLevel', { level: 2 });
    c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 100 }] });
  }
  c.sendCellChange('0,0', 0, 0, 0);
  await until(() => me(s, name)?.cellKey === '0,0', `${name} stands there`);
  const p = me(s, name)!;
  p.lastInputAt = p.lastActivityAt = Date.now();
  return { c, w, gold: () => coins((w['playerRecord'] as Json | undefined)?.['inventory']) };
}
const me = (s: RunningServer, name: string) => s.roster.inWorld().find((p) => p.name === name);
const coins = (inv: unknown): number => ((inv ?? []) as { id: string; n: number }[]).filter((i) => i.id === GOLD).reduce((a, i) => a + i.n, 0);
const paid = (s: RunningServer, name: string): number => coins(s.playerStore.getCached(me(s, name)!.charId)?.inventory);
/** The files as a process killed now would leave them, under a new one. */
async function crash(t: TestContext, dataDir: string): Promise<{ s: RunningServer; dir: string }> {
  const dir = tmpDataDir();
  cpSync(dataDir, dir, { recursive: true });
  return { s: await boot(t, dir), dir };
}

/** Ada writes a stage, Bo beside them is not on the quest: Bo is paid. */
async function helped(t: TestContext) {
  const dataDir = tmpDataDir();
  const s = await boot(t, dataDir);
  const ada = await enter(t, s, 'Ada', true), bo = await enter(t, s, 'Bo', true);
  await until(() => paid(s, 'Bo') === 100, 'the pack is on the record');
  assert.equal(s.social.partyInvite(me(s, 'Ada')!, me(s, 'Bo')!.accountKey), 'ok');
  assert.equal(s.social.partyAccept(me(s, 'Bo')!, me(s, 'Ada')!.accountKey), 'ok');
  ada.c.sendEvent('JournalEntry', { questId: QUEST, index: 14, oseq: 1 });
  const give = (await bo.c.waitEvent('AdminGive')).value as Json;
  assert.deepEqual([give['recordId'], give['count']], [GOLD, HELPER_GOLD]);
  await ada.c.waitUntil(() => ada.c.inbox.json.some((m) => m.t === 'Ack' && Number(m['seq']) >= 1), 'the stage is acknowledged');
  return { dataDir, s, ada, bo };
}
const report = (b: Pal): void => b.c.sendEvent('PlayerItemAcquired', { id: GOLD, n: HELPER_GOLD, oseq: 1 });

/** After the crash: both are back, Ada's game says the stage again, Bo's says again what it had not heard an answer to. */
async function again(t: TestContext, s: RunningServer, resend: boolean): Promise<number> {
  const ada = await enter(t, s, 'Ada', false), bo = await enter(t, s, 'Bo', false);
  if (resend) report(bo);
  ada.c.sendEvent('JournalEntry', { questId: QUEST, index: 14, oseq: 1 });
  await ada.c.waitUntil(() => ada.c.inbox.json.some((m) => m.t === 'Ack' && Number(m['seq']) >= 1), 'the stage again');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(bo.c.inbox.events.filter((e) => e.name === 'AdminGive').length, 0, 'not paid a second time');
  bo.c.close();
  await until(() => me(s, 'Bo') === undefined, 'Bo is gone');
  await s.flush();
  const back = await enter(t, s, 'Bo', false);
  return back.gold();
}

for (const [when, resend, act] of [
  ['as the coins are on their way and the page closes too', false, async () => {}],
  ['as the coins are on their way, and the game reports them after it', true, async () => {}],
  ['after the report', true, async (b: Pal) => {
    report(b);
    await b.c.waitUntil(() => b.c.inbox.json.some((m) => m.t === 'Ack' && Number(m['seq']) >= 1), 'the report is acknowledged');
  }],
  ['after the pack was declared', true, async (b: Pal, s: RunningServer) => {
    report(b);
    b.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 100 + HELPER_GOLD }] });
    await until(() => paid(s, 'Bo') === 100 + HELPER_GOLD, 'declared');
    await s.flush();
  }],
] as [string, boolean, (b: Pal, s: RunningServer) => Promise<void>][]) {
  test(`a crash ${when}: a helper's 40 gold is there once`, async (t) => {
    const w = await helped(t);
    await act(w.bo, w.s);
    const { s } = await crash(t, w.dataDir);
    assert.equal(await again(t, s, resend), 100 + HELPER_GOLD);
  });
}
