// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-667: A PARTY TAKES THE SILT STRIDER, AS A REAL CLIENT SENDS IT. Release sweep 5 failed the
// gate scenario s407 with "the member was never offered to follow the leader's trip", next to a
// refused fare (world.merchant_gold_refused not_talking). The question that mattered: can real
// players take a strider, a boat or a guild guide (pay the fare, arrive), is their party offered
// to follow, and can a member accept and land?
//
// These drive the server over a real socket under the production rules (no [limits] harness:
// merchantGoldCheck and sameCellJump enforce, the door-link and budget checks as shipped), with
// the messages in the order the engine produces them:
//   - the Travel window is opened FROM the dialogue window: the player holds the NPC's
//     conversation (DialogueLock), for as long as they read the destination list;
//   - the click moves the player during the engine's input update. player.lua's onFrame runs
//     before the engine refreshes the player's cell for Lua, so the first report is a SAME-CELL
//     JUMP (the departure cell's key, the destination's position); the travel watch fires on it
//     (PartyTravel); the cell change itself follows one frame later (both runs of the sweep:
//     player.cell_change -2,-9 at .743, -3,-3 at .855). OT3-579 believed a PartyTravel only AFTER
//     the cell change, so every real trip's offer was dropped;
//   - the window's close releases the conversation and sends the fare (the NPC's purse delta),
//     naming the cell the player has just left;
//   - a member's yes: the server takes the fare (TradeApply), sends PartyFollowGo, and the member's
//     client teleports (a Lua teleport: one report, the new cell and the leader's spot).
// Every step must be accepted: no Refused event, nothing new in the account's refusal list (which
// also holds what the observe-mode checks would have refused), no warning in the log. Every
// travel NPC in Morrowind.esm starts with 0 barter gold, so the fare is a purse rise beyond the
// starting purse that no BarterDone paid for: it is excused because the pack's declared gold fell
// by as much (OT3-668, feepair.ts), and noted on the moderation ledger otherwise.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { onLog } from '../src/log';
import { refusals } from '../src/core/refusals';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const NPC = { __refnum: { index: 191, contentFile: 1 } }; // the caravaner / the guild guide
const GOLD = 'gold_001';
const PURSE = 200;
const FARE = 15;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Spot = { cellKey: string; x: number; y: number; z: number };
// Seyda Neen's strider port and Balmora's (exterior cells 8192 u wide).
const SEYDA: Spot = { cellKey: '-2,-9', x: -11000, y: -71000, z: 300 };
const BALMORA: Spot = { cellKey: '-3,-3', x: -21300, y: -17600, z: 1200 };
// A guild guide: interior to interior.
const GUILD_A: Spot = { cellKey: 'balmora, guild of mages', x: 250, y: -400, z: -500 };
const GUILD_B: Spot = { cellKey: 'ald-ruhn, guild of mages', x: 2500, y: 900, z: 60 };

type Who = Awaited<ReturnType<typeof enter>>;
async function enter(t: TestContext, server: Awaited<ReturnType<typeof startServer>>, name: string, at: Spot) {
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { playerId } = await c.joinAsNew(name);
  await c.waitEvent('PlayerList');
  c.sendCellChange(at.cellKey, at.x, at.y, at.z);
  await c.waitEvent('PlayerCellChange', (v) => (v as { id: number }).id === playerId);
  const me = () => server.roster.get(playerId)!;
  // The purse, as the client declares its pack.
  c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: PURSE }] });
  return { c, name, playerId, me, acct: me().accountKey, charId: me().charId };
}

async function boot(t: TestContext, from: Spot) {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  assert.equal(server.config.limits.harness, false, 'production rules: no harness exemptions');
  assert.equal(server.config.limits.sameCellJump, 'enforce');
  assert.equal(server.config.economy.merchantGoldCheck, 'enforce');
  const lead = await enter(t, server, 'Lena', from);
  const mate = await enter(t, server, 'Fen', from);
  const idle = await enter(t, server, 'Mira', from);
  for (const m of [mate, idle]) {
    lead.c.sendEvent('PartyInvite', { acct: m.acct });
    await lead.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyInvite');
    m.c.sendEvent('PartyAccept', { acct: lead.acct });
    const r = (await m.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyAccept')).value as { ok: boolean; detail: string };
    assert.equal(r.ok, true, `${m.name} joined the party (${r.detail})`);
  }
  // The server's copy of the pack (what a fare is charged against), once it shows `want`; then
  // what is on disk.
  const gold = async (w: Who, want: number) => {
    const held = () => (server.playerStore.getCached(w.charId)?.inventory ?? [])
      .filter((i) => i.id.toLowerCase() === GOLD).reduce((n, i) => n + i.n, 0);
    for (let i = 0; i < 300 && held() !== want; i++) await sleep(10);
    await server.flush();
    const doc = readPlayerDoc(dataDir, w.charId) as { inventory?: { id: string; n: number }[] } | undefined;
    return (doc?.inventory ?? []).filter((i) => i.id.toLowerCase() === GOLD).reduce((n, i) => n + i.n, 0);
  };
  for (const w of [lead, mate, idle]) assert.equal(await gold(w, PURSE), PURSE, `${w.name}'s purse is on the server's copy of the pack`);
  // Not fresh arrivals: the join's own 15 s grace explains any jump, and would hide a refusal.
  for (const w of [lead, mate, idle]) w.me().joinedWorldAt = Date.now() - 60_000;
  // From here on nothing may be refused, held back, or warned about.
  const warned: string[] = [];
  t.after(onLog((e) => {
    if (e.level === 'warn' || e.level === 'error') warned.push(JSON.stringify(e));
  }));
  const refused0 = new Map([lead, mate, idle].map((w) => [w.acct, refusals.recent(w.acct).length]));
  const clean = (what: string) => {
    for (const w of [lead, mate, idle]) {
      const mine = refusals.recent(w.acct).slice(refused0.get(w.acct));
      assert.equal(mine.length, 0, `${what}: ${w.name} was refused (or would have been, in observe mode): ${JSON.stringify(mine)}`);
      const told = w.c.inbox.events.filter((e) => e.name === 'Refused');
      assert.equal(told.length, 0, `${what}: ${w.name}'s client was sent Refused: ${JSON.stringify(told.map((e) => e.value))}`);
    }
    assert.equal(warned.length, 0, `${what}: the server warned:\n${warned.join('\n')}`);
  };
  return { server, lead, mate, idle, gold, clean };
}

let opSeq = 0;
/** The talk, the Travel window, the click. `order`: how the client's reports of the click arrive. */
async function leaderTravels(lead: Who, from: Spot, to: Spot, order: 'jump-first' | 'fare-before-cell' | 'cell-first', hours?: number) {
  // The conversation the Travel window is opened from, and the purse the window mirrors.
  lead.c.sendEvent('DialogueLock', { ref: NPC, cellKey: from.cellKey, want: true });
  const lock = (await lead.c.waitEvent('DialogueLockResult')).value as { granted: boolean };
  assert.equal(lock.granted, true, 'the travel NPC is talked to');
  lead.c.sendEvent('ContainerOpen', { ref: NPC, cellKey: from.cellKey, contents: [], gold: 0 }); // retail: 0
  await lead.c.waitEvent('ContainerState');
  // The player reads the list for longer than any "recent conversation" grace.
  lead.me().lastDialogueAt = Date.now() - 120_000;

  const opId = ++opSeq;
  const jump = () => lead.c.sendCellChange(from.cellKey, to.x, to.y, to.z); // the old key, the new spot
  const cell = () => lead.c.sendCellChange(to.cellKey, to.x, to.y, to.z);
  const closed = () => lead.c.sendEvent('DialogueLock', { ref: NPC, cellKey: from.cellKey, want: false });
  const claim = () => lead.c.sendEvent('PartyTravel', { state: from.cellKey, value: FARE, ...(hours !== undefined ? { hours } : {}) });
  const fare = () => lead.c.sendEvent('ContainerOpRequest', { ref: NPC, cellKey: from.cellKey, opId, op: 'gold', goldDelta: FARE });
  if (order === 'jump-first') { jump(); closed(); claim(); cell(); fare(); }
  else if (order === 'fare-before-cell') { jump(); closed(); fare(); claim(); cell(); }
  else { cell(); closed(); claim(); fare(); }
  lead.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: PURSE - FARE }] }); // the fare left the pack
  const paid = (await lead.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
  assert.deepEqual([paid.ok, paid.reason], [true, undefined], 'the fare reached the travel NPC\'s purse');
  await lead.c.waitUntil(() => lead.me().cellKey === to.cellKey, 'the leader\'s cell change was accepted');
  // OT3-668: the fare is paired with the pack's fall, so nothing is owed (and nothing is noted
  // when its window passes).
  await lead.c.waitUntil(() => lead.me().feeOwed === undefined, 'the fare was paired with the pack\'s fall');
  const pose = lead.me().pose!;
  assert.deepEqual([pose.x, pose.y, pose.z], [to.x, to.y, to.z], 'the leader stands where the trip ended');
}

type Prompt = { leaderAcct: string; leaderName: string; fare: number };
/** The offer reaches the member; a yes is charged, sent and lands. */
async function memberFollows(mate: Who, lead: Who, to: Spot) {
  const prompt = (await mate.c.waitEvent('PartyFollowPrompt')).value as Prompt;
  assert.deepEqual([prompt.leaderName, prompt.fare], [lead.name, FARE], 'the offer names the leader and the leader\'s fare');
  mate.c.sendEvent('PartyFollow', { acct: prompt.leaderAcct });
  const go = (await Promise.race([
    mate.c.waitEvent('PartyFollowGo'),
    mate.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyFollow').then((e) => {
      throw new Error(`the follow was refused: ${JSON.stringify(e.value)}`);
    }),
  ])).value as Spot & { fare: number; paid?: number };
  assert.deepEqual([go.cellKey, go.x, go.y, go.z, go.fare, go.paid], [to.cellKey, to.x, to.y, to.z, 0, FARE], 'sent to the leader\'s spot, the fare taken by the server');
  const apply = (await mate.c.waitEvent('TradeApply')).value as { id: number; remove: { id: string; n: number }[] };
  assert.deepEqual(apply.remove.map((i) => [i.id, i.n]), [[GOLD, FARE]], 'the member\'s own fare leaves the member\'s pack');
  // The client: removes the gold, acks, declares its pack, teleports (one report: a Lua teleport).
  mate.c.sendEvent('TradeApplied', {});
  mate.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: PURSE - FARE }] });
  mate.c.sendCellChange(go.cellKey, go.x, go.y, go.z);
  await mate.c.waitUntil(() => mate.me().cellKey === to.cellKey, 'the member\'s landing was accepted');
  const pose = mate.me().pose!;
  assert.deepEqual([pose.x, pose.y, pose.z], [to.x, to.y, to.z], 'the member stands on the leader\'s spot');
  // ...and walks off from there like anyone (the landing left no hold on the member).
  mate.c.sendMove({ x: to.x + 40, y: to.y, z: to.z });
  await sleep(150);
  assert.equal(mate.me().cellKey, to.cellKey);
}

for (const order of ['jump-first', 'fare-before-cell'] as const) {
  test(`silt strider, ${order}: the fare is taken, the leader arrives, the party is offered the trip, a member follows on their own fare`, async (t) => {
    const { lead, mate, idle, gold, clean } = await boot(t, SEYDA);
    await leaderTravels(lead, SEYDA, BALMORA, order);
    clean('the leader\'s trip');
    await memberFollows(mate, lead, BALMORA);
    // The member who did not answer was asked too, and nothing happened to them.
    const asked = (await idle.c.waitEvent('PartyFollowPrompt')).value as Prompt;
    assert.equal(asked.fare, FARE);
    assert.equal(idle.me().cellKey, SEYDA.cellKey);
    assert.deepEqual([await gold(lead, PURSE - FARE), await gold(mate, PURSE - FARE), await gold(idle, PURSE)], [PURSE - FARE, PURSE - FARE, PURSE],
      'each traveller paid one fare; the one who stayed paid nothing');
    assert.equal(lead.c.inbox.events.filter((e) => e.name === 'PartyFollowPrompt').length, 0, 'the leader is not offered their own trip');
    clean('the member\'s follow');
  });
}

test('guild guide (interior to interior, the cell change reported first): the same trip, the same offer', async (t) => {
  const { lead, mate, gold, clean } = await boot(t, GUILD_A);
  await leaderTravels(lead, GUILD_A, GUILD_B, 'cell-first');
  clean('the leader\'s trip');
  await memberFollows(mate, lead, GUILD_B);
  assert.deepEqual([await gold(lead, PURSE - FARE), await gold(mate, PURSE - FARE)], [PURSE - FARE, PURSE - FARE]);
  clean('the member\'s follow');
});

test('a leader who claims a trip and never leaves offers nothing (OT3-579 holds over the wire)', async (t) => {
  const { lead, mate } = await boot(t, SEYDA);
  lead.c.sendEvent('PartyTravel', { state: SEYDA.cellKey, value: 0 });
  await sleep(200);
  assert.equal(mate.c.inbox.events.filter((e) => e.name === 'PartyFollowPrompt').length, 0, 'no cell change: no offer');
  // A same-cell hop is not leaving either (a short one needs no explanation and is accepted).
  lead.c.sendCellChange(SEYDA.cellKey, SEYDA.x + 600, SEYDA.y, SEYDA.z);
  await sleep(200);
  assert.equal(mate.c.inbox.events.filter((e) => e.name === 'PartyFollowPrompt').length, 0, 'still in the cell: no offer');
});

// Finding 082: a member who follows a strider or boat trip spends its hours, as the leader's
// Travel window did (travelwindow.cpp rest + advanceTime), instead of arriving hours "early" on a
// clock that never moved and unhealed by the journey. A guide's trip (0 h) and a summon carry none.
for (const [what, from, to, order, claimed, want] of [
  ['silt strider, 3 h', SEYDA, BALMORA, 'jump-first', 3, 3],
  ['a claim beyond a day is clamped', SEYDA, BALMORA, 'jump-first', 500, 24],
  ['guild guide, 0 h', GUILD_A, GUILD_B, 'cell-first', 0, undefined],
  ['an older client (no hours)', SEYDA, BALMORA, 'jump-first', undefined, undefined],
] as const) {
  test(`finding 082: ${what}: PartyFollowGo hands the member the trip's hours`, async (t) => {
    const { lead, mate } = await boot(t, from);
    await leaderTravels(lead, from, to, order, claimed);
    const prompt = (await mate.c.waitEvent('PartyFollowPrompt')).value as Prompt;
    mate.c.sendEvent('PartyFollow', { acct: prompt.leaderAcct });
    const go = (await mate.c.waitEvent('PartyFollowGo')).value as { hours?: number };
    assert.equal(go.hours, want);
  });
}

// Finding 151: a member who says yes after the leader has gone on (a door into a house or a
// dungeon locked in the member's world, a second trip, a Recall) lands where the TRIP ended, as
// their own ticket would have put them: not wherever the leader went next, for the first fare.
test('finding 151: the leader has gone on before the yes: the member lands at the trip\'s end', async (t) => {
  const { lead, mate, gold } = await boot(t, SEYDA);
  await leaderTravels(lead, SEYDA, BALMORA, 'jump-first');
  const prompt = (await mate.c.waitEvent('PartyFollowPrompt')).value as Prompt;
  // The leader walks on: the server's record of them is now another cell.
  lead.me().cellKey = GUILD_A.cellKey;
  lead.me().pose = { ...lead.me().pose!, x: GUILD_A.x, y: GUILD_A.y, z: GUILD_A.z };
  mate.c.sendEvent('PartyFollow', { acct: prompt.leaderAcct });
  const go = (await mate.c.waitEvent('PartyFollowGo')).value as Spot & { paid?: number };
  assert.deepEqual([go.cellKey, go.x, go.y, go.z, go.paid], [BALMORA.cellKey, BALMORA.x, BALMORA.y, BALMORA.z, FARE],
    'the member is set down at the strider port the trip ended at, for that trip\'s fare');
  assert.equal(await gold(mate, PURSE - FARE), PURSE - FARE);
});

test('finding 151: the leader still in the trip\'s cell: the member lands on their live spot', async (t) => {
  const { lead, mate } = await boot(t, SEYDA);
  await leaderTravels(lead, SEYDA, BALMORA, 'cell-first');
  const prompt = (await mate.c.waitEvent('PartyFollowPrompt')).value as Prompt;
  lead.me().pose = { ...lead.me().pose!, x: BALMORA.x + 300 };
  mate.c.sendEvent('PartyFollow', { acct: prompt.leaderAcct });
  const go = (await mate.c.waitEvent('PartyFollowGo')).value as Spot;
  assert.deepEqual([go.cellKey, go.x], [BALMORA.cellKey, BALMORA.x + 300], 'beside the leader, where they stand now');
});

// Finding 802 (OT3-2082): a dead friend lying out the 60 s wait ([rules] downed = false, the default)
// pressed Follow: the fare was taken, the corpse was moved to the leader, and the respawn then took
// them to the last town. Down is down (as trades have it since finding 370): refused, nothing taken,
// and the card stays for the rest of its minute.
test('finding 802: a dead member cannot be carried along or charged; the offer waits', async (t) => {
  const { lead, mate, gold } = await boot(t, SEYDA);
  await leaderTravels(lead, SEYDA, BALMORA, 'jump-first');
  const prompt = (await mate.c.waitEvent('PartyFollowPrompt')).value as Prompt;
  mate.c.sendEvent('PlayerStatsDynamic', { hp: { c: 0, b: 50 }, mp: { c: 0, b: 30 }, ft: { c: 0, b: 100 } });
  await sleep(300);
  mate.c.sendEvent('PlayerDeath', {});
  await mate.c.waitEvent('PlayerDeathWait');
  mate.c.sendEvent('PartyFollow', { acct: prompt.leaderAcct });
  const r = await Promise.race([
    mate.c.waitEvent('SocialResult', (v) => (v as { op: string }).op === 'PartyFollow').then((e) => e.value as { ok: boolean; detail: string }),
    mate.c.waitEvent('PartyFollowGo').then(() => ({ ok: true, detail: 'the corpse was moved' })),
  ]);
  assert.deepEqual([r.ok, r.detail], [false, 'in_combat']);
  assert.equal(await gold(mate, PURSE), PURSE, 'no fare taken from the dead');
  assert.equal(mate.me().serverMove, undefined);
});
