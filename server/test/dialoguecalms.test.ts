// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 056 (docs/sp-with-friends/056-ministry-guards-stay-hostile.md): a global script a
// dialogue result starts (PrisonSafe, the Temple's pass into the Ministry of Truth prison;
// CorprusBeastSafe; fightStopOrdinators; fightStopWitches ...) calms NPCs with "<actor>"->StopCombat
// and ->SetFight 10, then stops itself on its first frame. With [sharing] scriptClasses off (the
// live config) it ran on the talker's client only, where the guards are AI-off puppets: the peer's
// three Fight 90 guards still attacked the player. The engine now orders those lines (mwmp
// globalScriptOrdersPuppet) and the server admits only a calming line the content has
// (content-table.json dialogueCalms) from a player in a conversation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-dlgcalm';
const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const CALMS = [
  ['prisonsafe', 'ervas aradil', 'stopcombat', 0], ['prisonsafe', 'ervas aradil', 'fight', 10],
  ['prisonsafe', 'favas nilem', 'stopcombat', 0], ['prisonsafe', 'favas nilem', 'fight', 10],
  ['shishiodirniranfights', 'faves andas', 'fight', 30],
];
const SAREN = { __refnum: { index: 41001, contentFile: 1 } };
const ERVAS = { __refnum: { index: 41002, contentFile: 1 } };

test('finding 056 scan: the scripts a result starts and the calming lines of a script (never a hostile Fight, never the player)', async () => {
  const { scriptsStartedBy, calmLinesOf } = await import('../tools/dialogue-fights.mjs' as string) as {
    scriptsStartedBy: (result: string) => string[];
    calmLinesOf: (text: string) => [string, string, number][];
  };
  assert.deepEqual(scriptsStartedBy('Journal A2_4_MiloPrisonSafe 100\r\nStartScript PrisonSafe\r\n;StartScript Other\r\nStartScript, "fightStopWitches"'),
    ['prisonsafe', 'fightstopwitches']);
  // Morrowind.esm PrisonSafe (abridged), and ShishiOdirniranFights' two branches.
  const prison = 'if ( GetJournalIndex A2_4_MiloPrisonSafe = 100 )\r\n\tif ( getdeadcount "ervas aradil" == 0 )\r\n\t\t"ervas aradil"->stopcombat\r\n\t\t"ervas aradil"->setfight 10\r\n\t\t"ervas aradil"->setdisposition 30\r\n\tendif\r\nendif\r\nStopScript PrisonSafe';
  assert.deepEqual(calmLinesOf(prison), [['ervas aradil', 'stopcombat', 0], ['ervas aradil', 'fight', 10]]);
  assert.deepEqual(calmLinesOf('"faves andas"->SetFight 30\r\n"brerama selas"->SetFight 90 ; hates you\r\nPlayer->StopCombat\r\n"x"->SetFight 80'),
    [['faves andas', 'fight', 30]]);
});

test('finding 056: ContentTable.dialogueCalmActors answers by script, line kind and value; absent = none', async () => {
  const dir = tmpDataDir();
  writeFileSync(pathJoin(dir, 'content-table.json'), JSON.stringify({ dialogueCalms: [...CALMS, ['bad', 1, 'fight', 10]] }));
  const t = await ContentTable.load(dir);
  assert.deepEqual(t.dialogueCalmActors('PrisonSafe', 'fight', 10), ['ervas aradil', 'favas nilem']);
  assert.deepEqual(t.dialogueCalmActors('prisonsafe', 'stopcombat'), ['ervas aradil', 'favas nilem']);
  assert.deepEqual(t.dialogueCalmActors('prisonsafe', 'fight', 0), [], 'only the value the line sets');
  assert.deepEqual(t.dialogueCalmActors('fargothscript', 'fight', 10), []);
  assert.deepEqual(ContentTable.defaults().dialogueCalmActors('prisonsafe', 'fight', 10), []);
});

async function rig(t: test.TestContext) {
  const dataDir = tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'content-table.json'), JSON.stringify({ dialogueCalms: CALMS }));
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } }, // scriptClasses off: the shipping default
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { playerId } = await c.joinAsNew('Mehra');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  return { peer, c, id: playerId };
}
const talk = async (c: TestClient) => {
  c.sendEvent('DialogueLock', { ref: SAREN, cellKey: '0,0', want: true });
  const r = await c.waitEvent('DialogueLockResult');
  assert.equal((r.value as { granted?: boolean }).granted, true, 'the conversation is granted');
};
const order = (c: TestClient, kind: string, args: Record<string, unknown>, script = 'PrisonSafe') =>
  c.sendEvent('ScriptEffect', { ref: ERVAS, cellKey: '0,0', kind, args: { ...args, order: true }, script });
const orders = (peer: TestClient) => peer.inbox.events.filter((e) => e.name === 'ScriptOrder');

test('finding 056: PrisonSafe\'s StopCombat and SetFight 10 reach the holder with the line\'s actors (class table off)', async (t) => {
  const { peer, c, id } = await rig(t);
  await talk(c);
  peer.inbox.events.length = 0;
  order(c, 'combat', { on: false, actors: ['fargoth'] }); // a client's own `actors` is never what the peer checks
  order(c, 'aisetting', { op: 'set', setting: 'fight', value: 10 });
  await settle();
  assert.deepEqual(orders(peer).map((e) => e.value), [
    { ref: ERVAS, cellKey: '0,0', kind: 'combat', args: { on: false, actors: ['ervas aradil', 'favas nilem'] }, by: id, script: 'PrisonSafe' },
    { ref: ERVAS, cellKey: '0,0', kind: 'aisetting', args: { op: 'set', setting: 'fight', value: 10, actors: ['ervas aradil', 'favas nilem'] }, by: id, script: 'PrisonSafe' },
  ]);
});

test('finding 056: refused without a conversation, for a value or script the content lacks, and for anything but a calm', async (t) => {
  const { peer, c } = await rig(t);
  peer.inbox.events.length = 0;
  order(c, 'aisetting', { op: 'set', setting: 'fight', value: 10 }); // no conversation
  await settle();
  assert.equal(orders(peer).length, 0, 'an order from a player who talks to nobody');
  await talk(c);
  peer.inbox.events.length = 0;
  order(c, 'aisetting', { op: 'set', setting: 'fight', value: 0 }); // PrisonSafe sets 10, never 0
  order(c, 'aisetting', { op: 'mod', setting: 'fight', value: -80 }); // not a line
  order(c, 'aisetting', { op: 'set', setting: 'alarm', value: 10 });
  order(c, 'aisetting', { op: 'set', setting: 'fight', value: 10 }, 'fargothscript'); // no such script line
  order(c, 'combat', { on: true, target: 'player' }); // a fight is no calm
  order(c, 'aisetting', { op: 'set', setting: 'fight', value: 10 }, "@dialogue:duldrar saren"); // a result's own line: OT3-561 stands
  await settle();
  assert.deepEqual(orders(peer).map((e) => e.value), []);
});
