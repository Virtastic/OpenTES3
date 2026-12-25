// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 982 (docs/sp-with-friends/982-clan-outcast-is-not-attacked.md): a vampire who kills the clan's
// cattle "will no longer be welcome, and will be attacked on sight" (VA_VampHunter 110, VA_VampCountess
// 70, VA_VampAmulet 50): Vampire_<Clan> sets Fight 100. On the sim peer a clan spares every avatar with
// its Specials (OT3-1454), so the outcast walked through the lair. The peer hears it with AvatarCalms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { srcMatch } from './srcassert';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-clanout';
type Row = { id: number; fight: Record<string, number> };

test('finding 982: the peer hears which clan has cast a character out, for that character only', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    c.sendCellChange('0,0', 0, 0, 0);
    return { c, id: playerId };
  };
  const a = await join('Outcast');
  const b = await join('Friend');
  a.c.sendEvent('PartyInvite', { name: 'Friend' });
  b.c.sendEvent('PartyAccept', { acct: ((await b.c.waitEvent('PartyInviteReceived')).value as { fromAcct: string }).fromAcct });
  a.c.sendEvent('JournalEntry', { questId: 'VA_VampHunter', index: 100 });
  b.c.sendEvent('JournalEntry', { questId: 'VA_VampAmulet', index: 40 });
  const last = () => (peer.inbox.events.filter((e) => e.name === 'AvatarCalms').at(-1)?.value as { calms: Row[] } | undefined)?.calms;
  await new Promise((r) => setTimeout(r, 2_500));
  assert.deepEqual(last() ?? [], [], 'the clan\'s friends are nobody\'s enemy');
  a.c.sendEvent('JournalEntry', { questId: 'VA_VampHunter', index: 110 });
  for (let i = 0; i < 60 && !last()?.length; i++) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(last(), [{ id: a.id, fight: { vampire_aundae: 100 } }]);
});

const ENG = pathJoin(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
test('finding 982: on the peer an outcast\'s clan fights at 100 and spares them no more',
  { skip: existsSync(ENG) ? false : 'openmw/ is not part of the server image' }, () => {
    const cc = readFileSync(pathJoin(ENG, 'mwmechanics', 'combat.cpp'), 'utf8');
    srcMatch(cc, /const std::optional<int> clan = MWMP::avatarCalm\(target\.getCellRef\(\)\.getRefNum\(\), script\);/);
    srcMatch(cc, /if \(clan && \*clan >= 100\)\s*return true;/);
  });
