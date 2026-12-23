// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 620 (docs/sp-with-friends/620-shishi-odirniran-allies-attack.md): a dialogue-started
// script calms NPCs in OTHER cells. Theldyn Virith (Vivec), Edryno Arethi (Vivec) and Aryon (Tel
// Vos) start ShishiOdirniranFights, which sets Fight on ten NPCs of Shishi and Odirniran: the ones
// of the player's own side stop attacking on sight. Finding 056 orders such a calm only on an actor
// in sight, so none of these ten ever became calm: Brerama Selas, whom HR_ShishiReport 30 sends the
// player to talk to, attacked them at the door (as did Remasa Othril and Milyn Faram, and most of
// the Ald Daedroth witches and Ordinators). The far calm is the character's own, kept on their
// record, and the sim peer hears who is calm toward which avatar (AvatarCalms); a party shares it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-farcalm';
const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const CALMS = [
  ['shishiodirniranfights', 'faves andas', 'fight', 30],
  ['shishiodirniranfights', 'brerama selas', 'fight', 40],
  ['shishiodirniranfights', 'remasa othril', 'fight', 40],
  ['@dialogue:eno hlaalu', 'carecalmo', 'fight', 30], // a result's own line, no script between
];
const THELDYN = { __refnum: { index: 41001, contentFile: 1 } };
const FAR = { __refnum: { index: 84588, contentFile: 1 } };
type Row = { id: number; fight: Record<string, number> };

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
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return { c, id: playerId };
  };
  return { server, peer, join };
}
const talk = async (c: TestClient) => {
  c.sendEvent('DialogueLock', { ref: THELDYN, cellKey: '0,0', want: true });
  assert.equal(((await c.waitEvent('DialogueLockResult')).value as { granted?: boolean }).granted, true, 'the conversation is granted');
};
const party = async (lead: TestClient, mate: TestClient, mateName: string) => {
  lead.sendEvent('PartyInvite', { name: mateName });
  const from = ((await mate.waitEvent('PartyInviteReceived')).value as { fromAcct: string }).fromAcct;
  mate.sendEvent('PartyAccept', { acct: from });
};
/** What the engine sends for `"<actor>"->SetFight <value>` on an actor of a cell it has not loaded. */
const far = (c: TestClient, actor: string, value: number, script = 'ShishiOdirniranFights') =>
  c.sendEvent('ScriptEffect', { ref: FAR, cellKey: 'shishi', kind: 'aisetting', args: { op: 'set', setting: 'fight', value, target: actor, order: true }, script });
const calms = (peer: TestClient): Row[] | undefined => {
  const last = peer.inbox.events.filter((e) => e.name === 'AvatarCalms').at(-1);
  return last && (last.value as { calms: Row[] }).calms;
};
const waitCalms = async (peer: TestClient, ok: (rows: Row[]) => boolean, what: string) => {
  for (let i = 0; i < 60; i++) { const r = calms(peer); if (r && ok(r)) return r; await settle(100); }
  assert.fail(`${what}: ${JSON.stringify(calms(peer))}`);
};

test('finding 620: a far calm reaches the sim peer as the character\'s own, a stranger has none, and it survives a relog', async (t) => {
  const { server, peer, join } = await rig(t);
  const a = await join('Redoran');
  const s = await join('Stranger');
  await talk(a.c);
  far(a.c, 'Brerama Selas', 40);
  far(a.c, 'remasa othril', 40);
  far(s.c, 'carecalmo', 30, '@dialogue:eno hlaalu'); // the stranger talks to nobody
  const rows = await waitCalms(peer, (r) => Object.keys(r[0]?.fight ?? {}).length === 2, 'both calms');
  assert.deepEqual(rows, [{ id: a.id, fight: { 'brerama selas': 40, 'remasa othril': 40 } }]);
  assert.ok(!rows.some((r) => r.id === s.id), 'the stranger is still an intruder there');
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ScriptOrder').length, 0, 'no shared NPC changed');

  a.c.close();
  await waitCalms(peer, (r) => r.length === 0, 'gone with the player');
  const again = await TestClient.connect(server.port);
  t.after(() => again.close());
  const w = await again.joinExisting('Redoran');
  assert.deepEqual(await waitCalms(peer, (r) => r.length === 1, 'back with the player'),
    [{ id: w['playerId'], fight: { 'brerama selas': 40, 'remasa othril': 40 } }]);
});

test('finding 620: a dialogue result\'s own calm on a far actor counts too (Eno Hlaalu, Carecalmo); another speaker\'s does not', async (t) => {
  const { peer, join } = await rig(t);
  const a = await join('Assassin');
  await talk(a.c);
  far(a.c, 'carecalmo', 30, '@dialogue:fargoth');
  far(a.c, 'carecalmo', 30, '@dialogue:Eno Hlaalu');
  assert.deepEqual(await waitCalms(peer, (r) => r.length === 1, 'the calm'), [{ id: a.id, fight: { carecalmo: 30 } }]);
});

test('finding 620: a party of two houses shares both calms; leaving it ends the borrowed one', async (t) => {
  const { peer, join } = await rig(t);
  const a = await join('Redoran');
  const b = await join('Telvanni');
  await party(a.c, b.c, 'Telvanni');
  await talk(a.c);
  far(a.c, 'brerama selas', 40);
  await settle();
  a.c.sendEvent('DialogueLock', { ref: THELDYN, cellKey: '0,0', want: false });
  await settle();
  await talk(b.c);
  far(b.c, 'faves andas', 30);
  const both = { 'brerama selas': 40, 'faves andas': 30 };
  const rows = await waitCalms(peer, (r) => r.length === 2 && r.every((x) => Object.keys(x.fight).length === 2), 'both, for both');
  assert.deepEqual(new Map(rows.map((r) => [r.id, r.fight])), new Map([[a.id, both], [b.id, both]]));
  b.c.sendEvent('PartyLeave', {});
  const after = await waitCalms(peer, (r) => r.length === 2 && r.every((x) => Object.keys(x.fight).length === 1), 'each their own');
  assert.deepEqual(new Map(after.map((r) => [r.id, r.fight])), new Map([[a.id, { 'brerama selas': 40 }], [b.id, { 'faves andas': 30 }]]));
});

test('finding 620: refused for a hostile line, an actor or script the content lacks, and without a conversation', async (t) => {
  const { peer, join } = await rig(t);
  const a = await join('Cheat');
  far(a.c, 'brerama selas', 40); // talks to nobody
  await settle();
  await talk(a.c);
  far(a.c, 'faves andas', 90); // the rival's hostile line stays what the content already says
  far(a.c, 'dagoth_ur_1', 40);
  far(a.c, 'brerama selas', 0);
  far(a.c, 'brerama selas', 40, 'fargothscript');
  await settle(2_500);
  assert.deepEqual(calms(peer) ?? [], []);
});

const ENG = pathJoin(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
test('finding 620: the engine notes a far calm with the actor\'s record, and the sim peer reads a calm per avatar',
  { skip: existsSync(ENG) ? false : 'openmw/ is not part of the server image' }, () => {
    const src = (p: string) => readFileSync(pathJoin(ENG, p), 'utf8').replace(/\s+/g, ' ');
    const ai = src('mwscript/aiextensions.cpp');
    assert.match(ai, /const bool far = MWMP::scriptCalmsFarActor\(ptr\);/);
    assert.match(ai, /if \(far\) note\.mTarget = /);
    assert.match(src('mwmp/puppets.cpp'), /if \(script\.rfind\("@dialogue:", 0\) == 0\) return true;/);
    const fight = src('mwmechanics/combat.cpp');
    assert.match(fight, /MWMP::avatarCalm\(calmer\.getCellRef\(\)\.getRefNum\(\), actor\.getCellRef\(\)\.getRefId\(\)\)/);
  });
