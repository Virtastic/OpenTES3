// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 055 (docs/sp-with-friends/055-dialogue-npc-fights-never-happen.md): a dialogue result
// that sets one NPC on another (Ra'Zahr's "new clothes": Therana->StartCombat "Ra'Zahr") runs on
// the talker's client, where both are AI-off puppets of the sim peer's actors. Applied there it
// fought nowhere, and the client's combat claim speaks only of "this NPC fights ME", so the fight
// never happened in anyone's world. The engine now sends it as an order (mwmp dialogueOrdersFight),
// and the server admits only a line the content has (content-table.json dialogueFights) from a
// player in a conversation, whatever [sharing] scriptClasses says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-dlgfight';
const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const FIGHTS = [['ra\'zahr', 'therana', 'ra\'zahr'], ['tul', 'sterdecan', 'tul'], ['hlormar wine-sot', 'hlormar wine-sot', 'sosia caristiana']];
const THERANA = { __refnum: { index: 357797, contentFile: 1 } };
const RAZAHR = { __refnum: { index: 357795, contentFile: 1 } };

test('finding 055 scan: dialogueFightsOf reads the NPC-on-NPC StartCombat lines of a result, never a fight on the player', async () => {
  const { dialogueFightsOf } = await import('../tools/dialogue-fights.mjs' as string) as {
    dialogueFightsOf: (result: string, speaker: string) => [string, string, string][];
  };
  // Morrowind.esm INFO 2995477702150928555, word for word.
  assert.deepEqual(dialogueFightsOf('Journal HT_TheranaClothes 72\r\nPlayer->RemoveItem "Therana\'s Skirt" 1\r\nAddItem "Therana\'s Skirt" 1\r\nTherana->StartCombat "Ra\'Zahr"\r\nGoodbye', "ra'zahr"),
    [["ra'zahr", 'therana', "ra'zahr"]]);
  // INFO 1222775192271831727: the speaker's own fight on the player is not one; the bare id is.
  assert.deepEqual(dialogueFightsOf('StartCombat Player\r\nSterdecan->StartCombat Tul', 'tul'), [['tul', 'sterdecan', 'tul']]);
  // An implicit actor is the speaker (INFO 30647273571651030033); a comment is not a line.
  assert.deepEqual(dialogueFightsOf('Journal "MV_AbusedHealer" 60\r\nStartCombat "Sosia Caristiana" ; with the player', 'Hlormar Wine-Sot'),
    [['hlormar wine-sot', 'hlormar wine-sot', 'sosia caristiana']]);
  assert.deepEqual(dialogueFightsOf(';Therana->StartCombat "Ra\'Zahr"\r\n"Arsyn Salas"->StartCombat Player', 'athyn sarethi'), []);
  // No speaker and no actor named: nobody to order.
  assert.deepEqual(dialogueFightsOf('StartCombat "fargoth"', ''), []);
  assert.deepEqual(dialogueFightsOf('"x"->StartCombat "fargoth"', ''), [['*', 'x', 'fargoth']]);
});

test('finding 055: ContentTable.dialogueFightActors answers by speaker and target; absent = none', async () => {
  const dir = tmpDataDir();
  writeFileSync(pathJoin(dir, 'content-table.json'), JSON.stringify({ dialogueFights: [...FIGHTS, ['*', 'guard', 'thief'], ['bad', 1, 'x']] }));
  const t = await ContentTable.load(dir);
  assert.deepEqual(t.dialogueFightActors("Ra'Zahr", "Ra'Zahr"), ['therana']);
  assert.deepEqual(t.dialogueFightActors('fargoth', 'thief'), ['guard'], "'*' is any speaker");
  assert.deepEqual(t.dialogueFightActors("ra'zahr", 'fargoth'), []);
  assert.deepEqual(ContentTable.defaults().dialogueFightActors("ra'zahr", "ra'zahr"), []);
});

async function rig(t: test.TestContext) {
  const dataDir = tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'content-table.json'), JSON.stringify({ dialogueFights: FIGHTS }));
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
  return { peer, join };
}
const talk = async (c: TestClient, ref: typeof RAZAHR) => {
  c.sendEvent('DialogueLock', { ref, cellKey: '0,0', want: true });
  const r = await c.waitEvent('DialogueLockResult');
  assert.equal((r.value as { granted?: boolean }).granted, true, 'the conversation is granted');
};
const fight = (c: TestClient, args: Record<string, unknown>, script = "@dialogue:ra'zahr") =>
  c.sendEvent('ScriptEffect', { ref: THERANA, cellKey: '0,0', kind: 'combat', args: { on: true, target: "Ra'Zahr", order: true, ...args }, script });
const orders = (peer: TestClient) => peer.inbox.events.filter((e) => e.name === 'ScriptOrder');

test('finding 055: a dialogue result\'s NPC-on-NPC fight the content has reaches the holder, with the actors the line names (class table off)', async (t) => {
  const { peer, join } = await rig(t);
  const b = await join('Bera');
  await talk(b.c, RAZAHR);
  peer.inbox.events.length = 0;
  fight(b.c, { actors: ['fargoth'] }); // a client's own `actors` is never what the peer checks
  const got = await peer.waitEvent('ScriptOrder');
  assert.deepEqual(got.value, {
    ref: THERANA, cellKey: '0,0', kind: 'combat', args: { on: true, target: "Ra'Zahr", actors: ['therana'] }, by: b.id, script: "@dialogue:ra'zahr",
  });
});

test('finding 055: refused without a conversation, for a line the content lacks, on the player, and for a client-class script with the class table off', async (t) => {
  const { peer, join } = await rig(t);
  const a = await join('Avis');
  peer.inbox.events.length = 0;
  fight(a.c, {}); // no conversation
  await settle();
  assert.equal(orders(peer).length, 0, 'an order from a player who talks to nobody');
  await talk(a.c, RAZAHR);
  peer.inbox.events.length = 0;
  fight(a.c, { target: 'fargoth' }); // Ra'Zahr's results set nobody on Fargoth
  fight(a.c, {}, '@dialogue:fargoth'); // Fargoth's results set nobody on Ra'Zahr
  fight(a.c, { target: 'player' }); // the talker's own fight is its combat claim, not an order
  fight(a.c, { on: false }); // StopCombat is no fight
  fight(a.c, {}, 'therananpcscript'); // not a dialogue result: OT3-561's rule stands
  await settle();
  assert.deepEqual(orders(peer).map((e) => e.value), []);
});

// Finding 1375 (docs/sp-with-friends/1375-the-paid-blessing-never-came.md): `Cast "Almalexia's Blessing"
// Player` in Mehra Helas's result stacked a cast on her AI-off copy: five gold gone, no blessing. The
// cast is an order now (mwmp dialogueOrdersCast), admitted for the lines the content has (dialogueCasts).
const CASTS = [['mehra helas', 'mehra helas', "almalexia's blessing"], ['tralas rendas', 'tralas rendas', 'shrine_maargan_npc_sp']];
const MEHRA = { __refnum: { index: 4711, contentFile: 2 } };
async function castRig(t: test.TestContext) {
  const dataDir = tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'content-table.json'), JSON.stringify({ dialogueCasts: CASTS }));
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } }, // scriptClasses off
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { playerId } = await c.joinAsNew('Cira');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  return { peer, c, id: playerId };
}
const bless = (c: TestClient, args: Record<string, unknown> = {}, script = '@dialogue:mehra helas') =>
  c.sendEvent('ScriptEffect', { ref: MEHRA, cellKey: '0,0', kind: 'cast', args: { spell: "Almalexia's Blessing", target: 'player', order: true, ...args }, script });

test('finding 1375 scan: dialogueCastsOf reads the spells a result has an actor cast at the player', async () => {
  const { dialogueCastsOf } = await import('../tools/dialogue-fights.mjs' as string) as {
    dialogueCastsOf: (result: string, speaker: string) => [string, string, string][];
  };
  // The retail results, word for word.
  assert.deepEqual(dialogueCastsOf('player->removeitem gold_001 5\r\nadditem gold_001 5\r\nCast "Almalexia\'s Blessing" Player', 'Mehra Helas'),
    [['mehra helas', 'mehra helas', "almalexia's blessing"]]);
  assert.deepEqual(dialogueCastsOf(';Lustidrike; CHOICE 1;\r\nCast Lustidrike_Cocktail Player\r\nGoodbye', 'lustidrike'),
    [['lustidrike', 'lustidrike', 'lustidrike_cocktail']]);
  assert.deepEqual(dialogueCastsOf('Cast "Cure Common Disease Other" Player\r\nCast "Cure Blight Disease" Player\r\nplayer->removespell corprus', 'divayth fyr'),
    [['divayth fyr', 'divayth fyr', 'cure common disease other'], ['divayth fyr', 'divayth fyr', 'cure blight disease']]);
  // Not at the player, a comment, the player's own selection, nobody to cast it.
  assert.deepEqual(dialogueCastsOf('Cast "fireball" "fargoth"\r\n;Cast "x" Player\r\nplayer->Cast "x" Player', 'a'), []);
  assert.deepEqual(dialogueCastsOf('Cast "x" Player', ''), []);
});

test('finding 1375: a blessing given in talk reaches the holder as an order to the speaker (class table off)', async (t) => {
  const { peer, c, id } = await castRig(t);
  await talk(c, MEHRA);
  peer.inbox.events.length = 0;
  bless(c, { actors: ['fargoth'] });
  const got = await peer.waitEvent('ScriptOrder');
  assert.deepEqual(got.value, {
    ref: MEHRA, cellKey: '0,0', kind: 'cast', args: { spell: "Almalexia's Blessing", target: 'player', actors: ['mehra helas'] },
    by: id, script: '@dialogue:mehra helas',
  });
});

test('finding 1375: refused without a conversation, for a spell the results do not cast, and at anybody but the player', async (t) => {
  const { peer, c } = await castRig(t);
  peer.inbox.events.length = 0;
  bless(c);
  await settle();
  assert.equal(orders(peer).length, 0, 'an order from a player who talks to nobody');
  await talk(c, MEHRA);
  peer.inbox.events.length = 0;
  bless(c, { spell: 'fireball' });
  bless(c, { spell: 'shrine_maargan_npc_sp' }); // Tralas Rendas's
  bless(c, { target: 'fargoth' });
  bless(c, { target: undefined });
  await settle();
  assert.deepEqual(orders(peer).map((e) => e.value), []);
});
