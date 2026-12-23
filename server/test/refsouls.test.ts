// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-974: a filled soul gem the content files place (a CELL ref's XSOL: thirty in the retail data,
// eight on the Balmora Mages Guild's shelves) reached the picker's record EMPTY. A content take
// named no soul the server knew, and the client's own word on a soul is never taken (the peer's
// while it reports the avatar; a pickup credit's otherwise, OT3-968), so the record, the avatar's
// copy, a later trade and the relog all held an empty gem -- and the honest pickup counted as an
// anomaly on the stale path. The scanner now writes ref-souls.json, the content table loads it,
// and a content take credits the soul like a dropped gem's (OT3-961).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { startServer, type RunningServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-974';
const GEM = 'misc_soulgem_grand';
type States = Record<string, { n?: number; condition?: number; charge?: number; soul?: string }[]>;

test('scan: ref-souls.json lists each placed object the content fills with a soul (OT3-974)', async () => {
  const { refSouls } = await import('../tools/scan-quests.mjs' as string) as {
    refSouls: (placed: Map<string, { id: string; cell?: string; soul?: string }>) => Record<string, Record<string, { id: string; soul: string }>>;
  };
  const placed = new Map([
    ['c:10:0', { id: 'misc_soulgem_grand', cell: 'balmora, guild of mages', soul: 'winged twilight' }],
    ['c:11:0', { id: 'misc_soulgem_petty', cell: 'balmora, guild of mages' }],
    ['c:12:1', { id: 'misc_soulgem_common', cell: '3,4', soul: 'scamp' }],
  ]);
  assert.deepEqual(refSouls(placed), {
    'balmora, guild of mages': { 'c:10:0': { id: 'misc_soulgem_grand', soul: 'winged twilight' } },
    '3,4': { 'c:12:1': { id: 'misc_soulgem_common', soul: 'scamp' } },
  });
});

test('content table: refSoul by the world\'s ref key, re-keyed into the content list (OT3-974)', () => {
  const t = ContentTable.defaults();
  assert.equal(t.refSoul('c:10:0'), undefined, 'no table: none');
  t.setRefSouls({ 'balmora, guild of mages': { 'c:10:0': { id: 'Misc_SoulGem_Grand', soul: 'Winged Twilight' }, 'c:11:0': { id: 'x' } } });
  assert.deepEqual(t.refSoul('c:10:0'), { id: 'misc_soulgem_grand', soul: 'winged twilight' });
  assert.equal(t.refSoul('c:11:0'), undefined, 'a malformed row is skipped');
  assert.equal(t.refSoulCount, 1);
});

// The retail data really holds them (skipped without play/mwdata, as the peer image build has none).
const MW = join(process.env.OMW_MWDATA ?? join(import.meta.dirname, '..', '..', 'play', 'mwdata'), 'Morrowind.esm');
test('scan: the retail Morrowind.esm places filled gems on the Balmora Mages Guild\'s shelves (OT3-974)', { skip: !existsSync(MW) && 'no play/mwdata' }, async () => {
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; sub: (r: unknown, k: string) => Buffer | undefined; zstr: (b?: Buffer) => string;
  };
  let guild = 0;
  for (const rec of readRecords(MW)) {
    if (rec.type !== 'CELL' || zstr(sub(rec, 'NAME')).toLowerCase() !== 'balmora, guild of mages') continue;
    guild += rec.subs.filter(([k]) => k === 'XSOL').length;
  }
  assert.ok(guild >= 8, `filled gems in the guild (got ${guild})`);
});

// ----------------------------------------------------------------------- end to end

async function world(t: { after(fn: () => unknown): void }) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, metrics: { enabled: true, token: 'tok' } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const welcome = await a.joinAsNew(`Collector${Math.floor(Math.random() * 1e6)}`);
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('WorldCellState');
  // The content table's row for a placed gem (ref 4242 of the first content file).
  server.world.contentRefSoul = (refKey) => (refKey === 'c:4242:0' ? { id: GEM, soul: 'winged twilight' } : undefined);
  const charId = server.roster.get(a.playerId)!.charId;
  const scrape = async (name: string, result: string): Promise<number> => {
    const text = await (await fetch(`http://127.0.0.1:${server.port}/metrics`, { headers: { authorization: 'Bearer tok' } })).text();
    const m = new RegExp(`${name}\\{result="${result}"\\}\\s+(\\d+)`).exec(text);
    return m ? Number(m[1]) : 0;
  };
  return { server, peer, a, charId, scrape };
}

let op = 0;
async function takeContent(a: TestClient, index: number): Promise<void> {
  const opId = ++op;
  a.sendEvent('ObjectTakeRequest', { opId, ref: { __refnum: { index, contentFile: 0 } }, cellKey: '0,0', itemId: GEM, n: 1 });
  const r = (await a.waitEvent('ObjectTakeResult', (v) => (v as { opId?: number }).opId === opId)).value as { ok: boolean; reason?: string };
  assert.equal(r.ok, true, `the take was refused: ${r.reason}`);
}

async function declare(server: RunningServer, peer: TestClient, a: TestClient, charId: string, items: { id: string; n: number }[], itemStates: States): Promise<States> {
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items, itemStates });
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  return structuredClone(server.playerStore.getCached(charId)?.itemStates ?? {});
}

for (const path of ['stale', 'fresh'] as const) {
  test(`an honest pickup of a content-placed filled gem keeps its soul on the record (${path} peer report, OT3-974)`, async (t) => {
    const { server, peer, a, charId, scrape } = await world(t);
    a.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 1 }] });
    await new Promise((r) => setTimeout(r, 150));
    if (path === 'fresh') {
      let seq = 0;
      const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
      t.after(() => clearInterval(timer));
      a.sendInput({ move: 1 }, ++seq);
      await new Promise((r) => setTimeout(r, 50));
      peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: { iron_dagger: [{ n: 1, condition: 30 }] } }] });
      await a.waitEvent('SelfItemStates');
    }
    const staleKept = await scrape('opentes3_item_state_stale_total', 'kept_soul');
    await takeContent(a, 4242);
    if (path === 'fresh') server.roster.get(a.playerId)!.peerItemStatesAt = Date.now();
    const got = await declare(server, peer, a, charId, [{ id: 'iron_dagger', n: 1 }, { id: GEM, n: 1 }], { [GEM]: [{ n: 1, soul: 'Winged Twilight' }] });
    assert.equal(got[GEM]?.[0]?.soul?.toLowerCase(), 'winged twilight', 'the content gem\'s soul is on the picker\'s record');
    assert.equal(await scrape('opentes3_item_state_stale_total', 'kept_soul'), staleKept, 'and the honest pickup is no anomaly');
    // A gem with no content soul (another ref) is taken empty: no credit for a claimed soul.
    await takeContent(a, 4243);
    if (path === 'fresh') server.roster.get(a.playerId)!.peerItemStatesAt = Date.now();
    const two = await declare(server, peer, a, charId, [{ id: 'iron_dagger', n: 1 }, { id: GEM, n: 2 }],
      { [GEM]: [{ n: 1, soul: 'winged twilight' }, { n: 1, soul: 'golden saint' }] });
    assert.deepEqual(two[GEM]?.map((s) => s.soul?.toLowerCase()), ['winged twilight', undefined], 'a soul the content did not place is not credited');
  });
}
