// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2855 (finding 2585): WHO COMES TO THE ARENA PIT FOR A QUEST HAS NOT ASKED FOR A FIGHT WITH PLAYERS. With [rules] pvp on,
// standing in the pit is the yes to be struck by anybody there, and six quests end or go on in that pit. A stranger could wait there and
// kill whoever came for Bolvyn Venim. Off as we ship it (arenapit1795.test.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { PvpConsent } from '../src/core/pvp-consent';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const PIT = 'Vivec, Arena Pit', OUT = 'Vivec, Arena Hidden Area', PASS = 'peer-secret-pit';
type Pairs = Record<string, number[]>;
const pairsOf = (value: unknown): Pairs => Object.fromEntries(Object.entries(((value as { v?: object }).v ?? {}))
  .map(([k, l]) => [k, (Array.isArray(l) ? l : Object.values(l as object)).map(Number).sort((a, b) => a - b)]));

test('finding 2585: in the pit a quest\'s duellist is nobody\'s target and strikes nobody; the others, a duel and the flag are as before', () => {
  const p = (id: number, arenaQuest?: boolean) => ({ id, name: `P${id}`, charId: `p${id}`, accountKey: `p${id}`, cellKey: PIT, inWorld: true, arenaQuest }) as unknown as Player;
  const ps = [p(1, true), p(2), p(3)];
  const c = new PvpConsent({ findByName: (n) => ps.find((x) => x.name === n), byId: (id) => ps.find((x) => x.id === id), tell: () => {}, now: () => 1_000_000 });
  assert.deepEqual([c.consent(2, 1), c.consent(1, 2)], [undefined, undefined], 'no shield to strike from behind');
  assert.deepEqual([c.consent(2, 3), c.consent(3, 2)], ['arena', 'arena']);
  const key = c.stateKey(1);
  ps[0]!.arenaQuest = false;
  assert.notEqual(c.stateKey(1), key, 'the simulator\'s table is asked again when it changes');
  assert.equal(c.consent(2, 1), 'arena');
  ps[0]!.arenaQuest = true;
  for (const [a, b] of [[0, 1], [1, 0]] as const) c.handleEvent(ps[a]!, 'DuelRequest', new Map([['name', ps[b]!.name]]) as never);
  assert.equal(c.consent(2, 1), 'duel', 'they said yes to that one');
  for (const x of [ps[0]!, ps[2]!]) { x.cellKey = 'Vivec, Arena Fighters Quarters'; c.handleEvent(x, 'PvpFlag', new Map([['state', 'on']]) as never); x.cellKey = PIT; }
  assert.equal(c.consent(3, 1), 'flag', 'the pit is no way out of a flag');
});

test('finding 2585: read at the door and until they leave, with player fights switched on', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, rules: { pvp: true } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  const cs = [await TestClient.connect(server.port), await TestClient.connect(server.port), await TestClient.connect(server.port)];
  t.after(() => { for (const c of [...cs, peer]) c.close(); });
  const ids: number[] = [];
  for (const [i, c] of cs.entries()) ids.push((await c.joinAsNew(['PitQuest', 'PitBran', 'PitCarl'][i]!)).playerId);
  const [A, B, C] = ids as [number, number, number], a = cs[0]!;
  const journal = (id: number, q: string, i: number): void => { server.playerStore.update(server.roster.get(id)!.charId, (d) => { (d.journal ??= {})[q] = i; }); };
  const go = async (id: number, cell: string): Promise<void> => {
    cs[ids.indexOf(id)]!.sendCellChange(cell, 15, 640, -315);
    await a.waitUntil(() => server.roster.get(id)?.cellKey === cell, `${id} in ${cell}`);
  };
  const settled = async (want: Pairs, why: string): Promise<void> => {
    await new Promise((r) => setTimeout(r, 4_200)); // past the arrival grace (busy.ts, 3 s)
    peer.inbox.events.splice(0);
    const now = pairsOf((await peer.waitEvent('PvpPairs', () => true, 10_000)).value);
    assert.deepEqual(now, want, why);
  };
  journal(A, 'HR_Archmaster', 50); // Venim is challenged
  for (const id of ids) await go(id, PIT);
  await settled({ [B]: [C], [C]: [B] }, 'the two who came to fight may; the duellist is out of it, both ways');
  journal(A, 'HR_Archmaster', 70); // he has fallen: the body is there, the wounds too
  journal(B, 'MG_Guildmaster', 50); // got in the pit: no way out of a fight
  await settled({ [B]: [C], [C]: [B] }, 'nothing changes while they stand there');
  for (const id of [A, B]) await go(id, OUT);
  for (const id of [A, B]) await go(id, PIT);
  await settled({ [A]: [C], [C]: [A] }, 'the quest is behind A, who walks in as anybody does; B now comes for Trebonius');
});

for (const [how, dropped] of [['the line drops', true], ['the page is back before the server has noticed', false]] as const) {
  test(`finding 2585: ${how} in the pit: a quest's duellist is still one, also after the win; who came to look on is not made one`, async (t) => {
    const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { rules: { pvp: true } } });
    t.after(() => server.close());
    const cs: TestClient[] = [];
    t.after(() => { for (const c of cs) c.close(); });
    const enter = async (name: string, stage: number): Promise<{ c: TestClient; id: number; token: unknown }> => {
      const c = await TestClient.connect(server.port);
      cs.push(c);
      const { playerId: id, welcome } = await c.joinAsNew(name);
      await c.waitEvent('PlayerList');
      server.playerStore.update(server.roster.get(id)!.charId, (d) => { (d.journal ??= {})['HR_Archmaster'] = stage; });
      c.sendCellChange(PIT, 15, 640, -315);
      await c.waitUntil(() => server.roster.get(id)?.cellKey === PIT, `${name} in the pit`);
      return { c, id, token: welcome['sessionToken'] };
    };
    const again = async (was: { c: TestClient; id: number; token: unknown }): Promise<boolean> => {
      if (dropped) { was.c.close(); await was.c.closed; }
      const c = await TestClient.connect(server.port);
      cs.push(c);
      c.hello();
      await c.waitJson('SessionHelloOk');
      c.sendJson({ t: 'SessionResume', token: was.token });
      const id = (await c.waitJson('SessionWelcome'))['playerId'] as number;
      c.sendJson({ t: 'SessionReady' });
      await c.waitEvent('PlayerList');
      c.sendCellChange(PIT, 15, 640, -315); // the page names the cell it stands in again
      await c.waitUntil(() => server.roster.get(id)?.lastDeclared !== undefined, 'said where it stands');
      assert.equal(server.roster.get(id)?.cellKey, PIT);
      return server.roster.get(id)!.arenaQuest === true;
    };
    const duellist = await enter('PitQuest', 50), visitor = await enter('PitBran', 40);
    for (const [who, stage] of [[duellist, 70], [visitor, 50]] as const) {
      server.playerStore.update(server.roster.get(who.id)!.charId, (d) => { (d.journal ??= {})['HR_Archmaster'] = stage; });
    }
    assert.equal(await again(duellist), true, 'Venim is dead, the wounds are there: still nobody\'s target');
    assert.equal(await again(visitor), false, 'control: a reconnect is no way out of a fight');
  });
}

const MW = process.env.OMW_MWDATA;
test('finding 2585 on the retail masters: the steps are the ones the arena\'s script asks for', { skip: MW && existsSync(join(MW, 'Morrowind.esm')) ? false : 'no retail masters (OMW_MWDATA)' }, async () => {
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<{ type: string }>; sub: (r: unknown, t: string) => Buffer | undefined; zstr: (b: Buffer | undefined) => string };
  const { ARENA_STAGES } = await import('../src/core/quests');
  let text = '';
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    if (r.type !== 'SCPT') continue;
    const s = zstr(sub(r, 'SCTX'));
    if (/^\s*begin\s+vivecArenaScript\b/i.test(s)) text = s;
  }
  const asked = [...text.replace(/;[^\n]*/g, '').matchAll(/GetJournalIndex\s+(\w+)\s*==\s*(\d+)/gi)].map((m) => [m[1]!.toLowerCase(), Number(m[2])]);
  assert.deepEqual(Object.fromEntries(asked), ARENA_STAGES);
});
