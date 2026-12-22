// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: faction rank is client-declared (FactionUpdate). The server now checks it can be
// real: the faction exists in content, the rank is within its ranks, a rise is one step, and a
// join / promotion / reinstatement comes with a dialogue or a journal write. "observe" (the
// default) counts and stores but does not show the rank as a title; "enforce" refuses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';
import { topFaction } from '../src/core/titles';

const NPC_REF = { __refnum: { index: 300, contentFile: 0 } };
const settle = () => new Promise((r) => setTimeout(r, 200));

async function boot(t: { after(fn: () => unknown): void }, mode: 'observe' | 'enforce') {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ factions: { 'fighters guild': 10, 'mages guild': 10, hlaalu: 10 },
    factionSteps: { hlaalu: 2 } })); // finding 621: Vedam Dren's "camonna tong" result raises the rank twice
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { factionCheck: mode } } as never });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { welcome } = await c.joinAsNew('Guildie');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await settle();
  return { server, dataDir, c, charId: String(welcome['characterId']) };
}
type Doc = { factions?: Record<string, { rank: number; expelled?: boolean }>; factionsUnverified?: Record<string, number> };
const talk = async (c: TestClient) => {
  c.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: true });
  await c.waitEvent('DialogueLockResult');
};

test('enforce: an honest join and promotions in dialogue land; a jump, an invented faction and a raise with no cause do not', async (t) => {
  const { server, dataDir, c, charId } = await boot(t, 'enforce');
  c.sendEvent('FactionUpdate', { factionId: 'mages guild', rank: 1 }); // no dialogue, no journal write
  await settle();
  await talk(c);
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 1, reputation: 0 }); // PCJoinFaction
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 2, reputation: 5 }); // PCRaiseRank
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 9, reputation: 5 }); // +7: clamped to +1
  c.sendEvent('FactionUpdate', { factionId: 'made up guild', rank: 1 });
  c.sendEvent('FactionUpdate', { factionId: 'mages guild', rank: 11 }); // past its ranks
  await settle();
  // Expulsion and demotion need no cause (they only ever lose standing).
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 2, reputation: 5, expelled: true });
  await settle();
  await server.flush();
  const doc = readPlayerDoc(dataDir, charId) as Doc;
  assert.deepEqual(doc.factions?.['fighters guild'], { rank: 2, reputation: 5, expelled: true });
  assert.equal(doc.factions?.['made up guild'], undefined, 'an invented faction was stored');
  assert.equal(doc.factions?.['mages guild'], undefined, 'a join with no cause, or a rank past the faction, was stored');
});

test('observe (default): an implausible rank is stored for the owner but not shown as a title', async (t) => {
  const { server, dataDir, c, charId } = await boot(t, 'observe');
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 10 }); // Grandmaster, out of nowhere
  await settle();
  await server.flush();
  let doc = readPlayerDoc(dataDir, charId) as Doc;
  assert.equal(doc.factions?.['fighters guild']?.rank, 10, 'observe must not refuse');
  assert.deepEqual(doc.factionsUnverified, { 'fighters guild': 0 });
  assert.equal(topFaction(doc.factions, doc.factionsUnverified), undefined, 'the unverified rank is shown as a title');
  // A plausible path afterwards (talk, join at 1) clears the mark.
  await talk(c);
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 1 });
  await settle();
  await server.flush();
  doc = readPlayerDoc(dataDir, charId) as Doc;
  assert.equal(doc.factionsUnverified, undefined);
  assert.deepEqual(topFaction(doc.factions, doc.factionsUnverified), { faction: 'fighters guild', rank: 1 });
});

// Finding 621: retail results raise a rank more than once (HH_WinCamonna 100: Hlaalu 8 -> 10). The
// client reports one +2 change.
for (const mode of ['observe', 'enforce'] as const) {
  test(`finding 621: ${mode}: the two ranks one conversation gives are the player's, with the title; a third is not`, async (t) => {
    const { server, dataDir, c, charId } = await boot(t, mode);
    await talk(c);
    for (const rank of [1, 2, 4]) c.sendEvent('FactionUpdate', { factionId: 'hlaalu', rank });
    await settle();
    await server.flush();
    let doc = readPlayerDoc(dataDir, charId) as Doc;
    assert.equal(doc.factions?.['hlaalu']?.rank, 4);
    assert.equal(doc.factionsUnverified, undefined, 'the promotion was marked implausible');
    assert.deepEqual(topFaction(doc.factions, doc.factionsUnverified), { faction: 'hlaalu', rank: 4 });
    c.sendEvent('FactionUpdate', { factionId: 'hlaalu', rank: 7 });
    await settle();
    await server.flush();
    doc = readPlayerDoc(dataDir, charId) as Doc;
    if (mode === 'enforce') assert.equal(doc.factions?.['hlaalu']?.rank, 6, 'clamped to what one conversation can give');
    else assert.deepEqual(doc.factionsUnverified, { hlaalu: 4 });
  });
}

test('finding 621 scan: the most ranks one dialogue result gives, by faction (the speaker\'s when none is named)', async () => {
  const { rankRaisesOf } = await import('../tools/dialogue-fights.mjs' as string) as { rankRaisesOf: (result: string, own: string) => Record<string, number> };
  assert.deepEqual(rankRaisesOf('Journal HH_WinCamonna 100\r\nPCRaiseRank "Hlaalu"\r\nPCRaiseRank "Hlaalu"\r\nPlayer->ModReputation 1', 'imperial legion'), { hlaalu: 2 });
  assert.deepEqual(rankRaisesOf('PCRaiseRank\r\n  pcraiserank ; again\r\n;PCRaiseRank\r\nPCRaiseRank Redoran', 'telvanni'), { telvanni: 2, redoran: 1 });
  assert.deepEqual(rankRaisesOf('PCRaiseRank', ''), {});
});

// Finding 1281: expelledMG, on a ring in each hall of the Mages Guild, readmits after 30 days. Nobody talks.
test('finding 1281: enforce: the Mages Guild takes a player back in its own hall, and nowhere else', async (t) => {
  const dataDir = tmpDataDir(), phaseDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ factions: { 'mages guild': 10 } }));
  writeFileSync(join(phaseDir, 'script-classes.json'), JSON.stringify({
    expelledmg: { run: 'client', why: ['reads-player'], attachedTo: ['common_ring_01_mge'], analysis: { refWrites: ['pcclearexpelled'] } } }));
  writeFileSync(join(phaseDir, 'client-local-refs.json'), JSON.stringify({ 'vivec, guild of mages': { 'c:391126:0': 'expelledmg' } }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = phaseDir;
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { factionCheck: 'enforce' } } as never })
    .finally(() => { if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev; });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { welcome } = await c.joinAsNew('Outcast');
  const charId = String(welcome['characterId']);
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await settle();
  await talk(c);
  c.sendEvent('FactionUpdate', { factionId: 'mages guild', rank: 1, reputation: 4 });
  c.sendEvent('FactionUpdate', { factionId: 'mages guild', rank: 1, reputation: 4, expelled: true });
  c.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: false });
  await settle();
  const q = (server as unknown as { quests: { factionCause(p: unknown): boolean } }).quests;
  q.factionCause = () => false; // the conversation is long over
  const expelled = async () => { await settle(); await server.flush(); return (readPlayerDoc(dataDir, charId) as Doc).factions?.['mages guild']; };
  c.sendEvent('FactionUpdate', { factionId: 'mages guild', rank: 1, reputation: 4, expelled: false });
  assert.equal((await expelled())?.expelled, true, 'taken back in the open, by nobody');
  c.sendCellChange('Vivec, Guild of Mages', 0, 0, 0);
  await settle();
  c.sendEvent('FactionUpdate', { factionId: 'mages guild', rank: 2, reputation: 4, expelled: false });
  assert.equal((await expelled())?.rank, 1, 'the ring gives no rank');
  c.sendEvent('FactionUpdate', { factionId: 'mages guild', rank: 1, reputation: 4, expelled: false });
  assert.deepEqual(await expelled(), { rank: 1, reputation: 4, expelled: false }, 'the guild took the player back and the server refused it');
});

// Finding 1282: a rank a friend's step gave, then the member's own report from a moment before it, then the sum.
test('finding 1282: enforce: a rank party credit gave is not refused when the member says it again', async (t) => {
  const { server, dataDir, c, charId } = await boot(t, 'enforce');
  await talk(c);
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 1, reputation: 20 });
  await settle();
  const quests = (server as unknown as { quests: Record<string, unknown> }).quests;
  const ctx = quests['ctx'] as Record<string, unknown>;
  ctx['stageStanding'] = () => ({ rep: { 'fighters guild': 10 }, raise: ['fighters guild'] });
  const me = server.roster.inWorld().find((p) => p.charId === charId);
  assert.ok(me, 'the member is not in the world');
  (quests['creditStanding'] as (m: unknown, q: string, i: number) => void).call(quests, me, 'fg_x', 100);
  (quests as { factionCause: () => boolean }).factionCause = () => false; // nobody is talking to them
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 1, reputation: 25 }); // sent before the credit reached them
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 2, reputation: 35 });
  await settle();
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 3, reputation: 35 }); // one more is a claim again
  await settle();
  await server.flush();
  assert.deepEqual((readPlayerDoc(dataDir, charId) as Doc).factions?.['fighters guild'], { rank: 2, reputation: 35 });
});

test('topFaction caps a marked faction at its verified rank', () => {
  assert.deepEqual(topFaction({ a: { rank: 9 }, b: { rank: 4 } }, { a: 3 }), { faction: 'b', rank: 4 });
  assert.deepEqual(topFaction({ a: { rank: 9 }, b: { rank: 2 } }, { a: 3 }), { faction: 'a', rank: 3 });
});
