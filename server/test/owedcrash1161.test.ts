// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1161: WHAT THE SERVER GIVES IS OWED UNTIL THE PACK SHOWS IT, ALSO ACROSS A CRASH. The friend
// credited with B8_MeetVivec 50 has the stage and the "given" mark on disk at once; Wraithguard waited for their
// next pack declaration in memory (finding 098). A process that died in between came back without the debt.
// And the client reports the item the moment it is in the pack: counted beside the debt, it was there twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, MANIFEST, tmpDataDir } from './helpers';

type Json = Record<string, unknown>;
const tables = (): string => {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'phase-refs.json'), '{}');
  writeFileSync(join(dir, 'phase-ref-effects.json'), JSON.stringify({ stages: {} }));
  writeFileSync(join(dir, 'phase-quests.json'), JSON.stringify({ b8_meetvivec: { stages: [40, 50], items: { 50: { wraithguard: 1 } } },
    mg_joinus: { stages: [100], items: { 100: { p_restore_magicka_q: 2 } } } }));
  return dir;
};
const TABLES = tables();
async function boot(dataDir: string): Promise<RunningServer> {
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = TABLES;
  try {
    return await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { limits: { harness: true }, rules: { partyCredit: 'adjacent' } } as never });
  } finally { if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved; }
}
async function enter(port: number, account: string, mode: 'register' | 'login'): Promise<{ c: TestClient; w: Json }> {
  const c = await TestClient.connect(port);
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await c.waitJson('SessionHelloOk');
  if (mode === 'register') c.register(account, 'hunter22'); else c.login(account, 'hunter22');
  const w = await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  await c.waitEvent('JournalSync');
  return { c, w };
}
const count = (w: Json, id: string): number =>
  (((w['playerRecord'] as Json | undefined)?.['inventory'] ?? []) as { id: string; n: number }[]).filter((i) => i.id === id).reduce((s, i) => s + i.n, 0);

/** Ada and Bo in a party at B8_MeetVivec 40; Vivec hands Ada the glove (50), and Bo is credited beside her. */
async function credited(t: { after(fn: () => unknown): void }, before: (ada: TestClient) => void = () => undefined) {
  const dataDir = tmpDataDir(), server = await boot(dataDir);
  t.after(() => server.close());
  const all = [];
  for (const name of ['Ada', 'Bo']) {
    const { c } = await enter(server.port, name, 'register');
    t.after(() => c.close());
    c.sendEvent('ChargenComplete', {});
    c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'h', hair: 'x', isMale: true, class: 'nightblade', name });
    c.sendEvent('PlayerLevel', { level: 2 });
    c.sendCellChange('0,0', 0, 0, 0);
    c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }] });
    c.sendEvent('JournalEntry', { questId: 'b8_meetvivec', index: 40 });
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === '0,0'), `${name} arrived`);
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    await c.waitUntil(() => server.playerStore.getCached(me.charId)?.journal?.['b8_meetvivec'] === 40 && server.playerStore.getCached(me.charId)?.inventory?.[0]?.n === 5, `${name} at 40`);
    me.lastInputAt = Date.now(); // at the keyboard: party credit asks for it
    all.push({ c, me });
  }
  const [ada, bo] = all as [typeof all[0], typeof all[0]];
  assert.equal(server.social.partyInvite(ada.me, bo.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(bo.me, ada.me.accountKey), 'ok');
  before(ada.c);
  ada.c.sendEvent('JournalEntry', { questId: 'b8_meetvivec', index: 50 });
  await bo.c.waitEvent('AdminGive');
  return { dataDir, bo: bo.c, ada: ada.c };
}
/** Bo (or `who`) signs in to what the disk held at this instant. */
async function crash(t: { after(fn: () => unknown): void }, dataDir: string, who = 'Bo'): Promise<{ c: TestClient; w: Json; server: RunningServer; dir: string }> {
  const dir = tmpDataDir();
  cpSync(dataDir, dir, { recursive: true });
  const server = await boot(dir);
  t.after(() => server.close());
  const { c, w } = await enter(server.port, who, 'login');
  t.after(() => c.close());
  return { c, w, server, dir };
}

test('finding 1161: the credited item survives a crash before the friend\'s page has said anything', async (t) => {
  const { dataDir } = await credited(t);
  const { w } = await crash(t, dataDir);
  assert.equal(count(w, 'wraithguard'), 1);
  assert.equal(count(w, 'gold_001'), 5);
});

test('finding 1161: reported by the page and not yet declared: once after a crash, once after a closed tab', async (t) => {
  const { dataDir, bo } = await credited(t);
  bo.sendEvent('PlayerItemAcquired', { id: 'wraithguard', n: 1, oseq: 1 });
  await bo.waitUntil(() => bo.inbox.json.some((m) => m.t === 'Ack' && Number(m['seq']) >= 1), 'Ack');
  assert.equal(count((await crash(t, dataDir)).w, 'wraithguard'), 1, 'a crash');
  bo.close();
  await bo.closed;
  await new Promise((r) => setTimeout(r, 300)); // the logout's own write
  assert.equal(count((await crash(t, dataDir)).w, 'wraithguard'), 1, 'a closed tab');
});

test('finding 1161: declared: once, and the debt is off the disk with it', async (t) => {
  const { dataDir, bo } = await credited(t);
  bo.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: 'wraithguard', n: 1 }] });
  bo.sendEvent('JournalEntry', { questId: 'a1_1_findspymaster', index: 1, oseq: 1 });
  await bo.waitUntil(() => bo.inbox.json.some((m) => m.t === 'Ack' && Number(m['seq']) >= 1), 'Ack');
  assert.equal(count((await crash(t, dataDir)).w, 'wraithguard'), 1);
});

test('finding 1161: the same page outlives the crash and says again that it has the item: still once', async (t) => {
  const { dataDir } = await credited(t);
  const { c, dir } = await crash(t, dataDir);
  c.sendEvent('PlayerItemAcquired', { id: 'wraithguard', n: 1, oseq: 1 });
  await c.waitUntil(() => c.inbox.json.some((m) => m.t === 'Ack' && Number(m['seq']) >= 1), 'Ack');
  assert.equal(count((await crash(t, dir)).w, 'wraithguard'), 1);
});

test('finding 1161 with 737: the one who talked has the item of the line after a crash, before their page has shown it: once', async (t) => {
  const { dataDir } = await credited(t);
  const { w } = await crash(t, dataDir, 'Ada');
  assert.equal(count(w, 'wraithguard'), 1);
});

test('finding 1161 with 737: the pack came first and the stage after it, and the server is killed much later: once', async (t) => {
  const { dataDir, ada } = await credited(t, (c) => c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: 'wraithguard', n: 1 }] }));
  await new Promise((r) => setTimeout(r, 5_500));
  ada.sendEvent('PlayerLevel', { level: 2, reputation: 3 }); // the page is heard, with nothing new in its pack
  await new Promise((r) => setTimeout(r, 2_500));
  assert.equal(count((await crash(t, dataDir, 'Ada')).w, 'wraithguard'), 1);
});

// Four lines of Ranis Athrys write MG_JoinUs 100: two give 2 potions, two give 4. The table can only say 2.
for (const script of [true, false]) test(`finding 1161 with 1381: a line that gives more than the table says, and the server is killed right after it: all of it, once (${script ? 'a script\'s gain' : 'a plain gain'})`, async (t) => {
  const POTION = 'p_restore_magicka_q';
  const { dataDir, ada } = await credited(t);
  ada.sendEvent('JournalEntry', { questId: 'mg_joinus', index: 100, oseq: 1 });
  await ada.waitUntil(() => ada.inbox.json.some((m) => m.t === 'Ack' && Number(m['seq']) >= 1), 'Ack');
  const first = await crash(t, dataDir, 'Ada');
  assert.equal(count(first.w, POTION), 2, 'what the table knows');
  first.c.sendEvent('PlayerItemAcquired', { id: POTION, n: 4, oseq: 2, ...(script ? { script } : {}) }); // the page says again what nobody heard
  await first.c.waitUntil(() => first.c.inbox.json.some((m) => m.t === 'Ack' && Number(m['seq']) >= 2), 'Ack');
  assert.equal(count((await crash(t, first.dir, 'Ada')).w, POTION), 4, 'killed again');
  first.c.close();
  await first.c.closed;
  await new Promise((r) => setTimeout(r, 300)); // the logout's own write
  assert.equal(count((await crash(t, first.dir, 'Ada')).w, POTION), 4, 'a closed tab');
});
