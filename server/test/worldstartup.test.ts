// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-541: vanilla Startup is the WORLD's new-game state. The sim peer boots with --skip-menu
// (CharGenState -1), so its Main never started Startup, and a chargen client's run reached the
// peer as that player's: every Startup-disabled ref (the Sarethi Manor assassins, Fight 90) stood
// live in the base world and attacked any avatar. The first peer of a world is told to run it,
// once; a Startup write sets a default only, never over a row the world already holds.
// OT3-543: the same for Tribunal's MarkTRStartScript and Bloodmoon's BMStartUpScript (core/
// worldsetup.ts). The peer runs those at every boot, but BMStartUpScript is client-class, so its
// unattributed disables of phase-relevant refs were dropped and the base kept the Caenlorn wolves,
// the Gandrung smugglers, the Hircine aspects ... enabled for everyone.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { isStartupWrite } from '../src/core/worldstate';
import { WORLD_SETUP_SCRIPTS } from '../src/core/worldsetup';
import { Quests } from '../src/core/quests';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-541';
const ASSASSIN = { __refnum: { index: 281645, contentFile: 0 } };
const REVEALED = { __refnum: { index: 5410, contentFile: 0 } };
const settle = () => new Promise((r) => setTimeout(r, 300));

test('isStartupWrite: the engine names vanilla Startup in any case, nothing else', () => {
  assert.equal(isStartupWrite('Startup'), true);
  assert.equal(isStartupWrite('startup'), true);
  assert.equal(isStartupWrite('startupX'), false);
  assert.equal(isStartupWrite(undefined), false);
  assert.equal(isStartupWrite('@dialogue:athyn sarethi'), false);
  // OT3-543: the expansions' new-game start scripts; not the per-character ones they start.
  assert.equal(isStartupWrite('BMStartUpScript'), true);
  assert.equal(isStartupWrite('MarkTRStartScript'), true);
  for (const own of ['TribunalMain', 'TribFabAttackCheck', 'wereCheckScript', 'bloodmoonScript', 'dbAttackScript', 'VampireCheck', 'CharGen', 'Main']) {
    assert.equal(isStartupWrite(own), false, own);
  }
});

test('the first peer of a world runs Startup once; its disables are the world\'s, never over a row it has', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } } as never,
  });
  t.after(() => server.close());

  const ann = await TestClient.connect(server.port);
  t.after(() => ann.close());
  await ann.joinAsNew('Ann');
  ann.sendCellChange('0,0', 0, 0, 0);
  await ann.waitEvent('PlayerCellChange');

  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  await peer.waitUntil(() => peer.inbox.events.filter((e) => e.name === 'ScriptStart').length >= WORLD_SETUP_SCRIPTS.length, 'the world\'s new game');
  // No causer: the world's own runs, not a player's. Startup first; then the expansions' (OT3-543).
  assert.deepEqual(peer.inbox.events.filter((e) => e.name === 'ScriptStart').map((e) => e.value), WORLD_SETUP_SCRIPTS.map((script) => ({ script })));
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');

  // Startup's disable lands in the shared world: the player in the cell is told.
  peer.sendEvent('ObjectEnabled', { ref: ASSASSIN, cellKey: '0,0', enabled: false, script: 'Startup' });
  const off = await ann.waitEvent('ObjectEnabled', (v) => (v as { enabled: boolean }).enabled === false);
  assert.deepEqual((off.value as { ref: unknown }).ref, ASSASSIN);

  // A ref the world has since revealed keeps its row against a later Startup run (a chargen
  // client's, forwarded to the peer); the peer's copy is put back.
  peer.sendEvent('ObjectEnabled', { ref: REVEALED, cellKey: '0,0', enabled: true, script: 'somequestscript' });
  await ann.waitEvent('ObjectEnabled', (v) => (v as { enabled: boolean }).enabled === true);
  peer.sendEvent('ObjectEnabled', { ref: REVEALED, cellKey: '0,0', enabled: false, script: 'startup' });
  const back = await peer.waitEvent('ObjectEnabled', (v) => (v as { enabled: boolean }).enabled === true);
  assert.deepEqual((back.value as { ref: unknown }).ref, REVEALED);
  ann.sendEvent('ChatSend', { text: 'fence-541' });
  await ann.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence-541');
  await settle();
  const annOff = ann.inbox.events.filter((e) => e.name === 'ObjectEnabled'
    && (e.value as { enabled: boolean }).enabled === false
    && JSON.stringify((e.value as { ref: unknown }).ref) === JSON.stringify(REVEALED));
  assert.equal(annOff.length, 0, 'the revealed ref was not hidden again');

  // A peer that rejoins the same world is not told again.
  peer.close();
  await settle();
  const again = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world-2');
  t.after(() => again.close());
  await again.waitEvent('RestoreDone');
  await settle();
  assert.equal(again.inbox.events.filter((e) => e.name === 'ScriptStart').length, 0, 'once per world');
});

// OT3-543: per script, persisted. A world that ran Startup under OT3-541 (startupRan) still runs
// the expansions' once; a script the loaded content does not define (no Bloodmoon) is neither
// sent nor recorded, so adding the expansion later still runs it.
test('the world new-game scripts are sent once each, per world, only when the content has them', () => {
  const sent: string[] = [];
  const peer = { id: 2, name: 'simpeer', system: true, peer: { sendEvent: (name: string, body: { script?: string }) => { if (name === 'ScriptStart') sent.push(body.script!); } } } as unknown as Player;
  const shared: { scripts?: string[]; startupRan?: boolean; setupRan?: string[] } = { startupRan: true };
  let saves = 0;
  let content = new Set(['main', 'startup', 'marktrstartscript']); // Morrowind + Tribunal
  const q = new Quests({
    players: { getCached: () => undefined },
    cells: { worldShared: () => shared, saveShared: () => { saves++; } },
    roster: { humansInWorld: () => [] },
    scriptCensusClass: (id: string) => (content.has(id) ? 'world' : undefined),
  } as unknown as ConstructorParameters<typeof Quests>[0]);
  q.sendScriptsSync(peer);
  assert.deepEqual(sent, ['marktrstartscript'], 'Startup already ran (OT3-541); Bloodmoon is not loaded');
  assert.deepEqual(shared.setupRan, ['startup', 'marktrstartscript']);
  assert.equal(shared.startupRan, undefined, 'the old flag is folded in');
  q.sendScriptsSync(peer);
  assert.deepEqual(sent, ['marktrstartscript'], 'once');
  content = new Set([...content, 'bmstartupscript']);
  q.sendScriptsSync(peer);
  assert.deepEqual(sent, ['marktrstartscript', 'bmstartupscript'], 'Bloodmoon added later: run then');
  assert.equal(saves, 2);
});

// The s474 class on Solstheim: the peer's BMStartUpScript disables a quest ref (phase-refs.json
// lists it). That is the shared world's base state -- every avatar stops seeing the Caenlorn wolf --
// and nobody's fact; a human's later run of it is then nothing new.
test('a peer BMStartUpScript disable of a phase-relevant ref is the world\'s, not dropped and not a fact', async (t) => {
  const tables = join(tmpDataDir(), 'phase-tables');
  mkdirSync(tables, { recursive: true });
  writeFileSync(join(tables, 'phase-refs.json'), JSON.stringify({ '-20,25': { 'c:11537:0': { id: 'bm_wolf_caenlorn1' } } }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } } as never,
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const WOLF = { __refnum: { index: 11537, contentFile: 1 } };

  const ann = await TestClient.connect(server.port);
  t.after(() => ann.close());
  await ann.joinAsNew('Ann');
  ann.sendCellChange('-20,25', 0, 0, 0);
  await ann.waitEvent('PlayerCellChange');
  const charId = server.roster.inWorld().find((p) => p.name === 'Ann')!.charId!;

  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  await peer.waitEvent('ScriptStart', (v) => (v as { script: string }).script === 'bmstartupscript');
  assert.equal(server.phaseCapture.relevant('-20,25', 'c:11537:1'), true, 'the table lists the wolf');
  peer.sendEvent('ObjectEnabled', { ref: WOLF, cellKey: '-20,25', enabled: false, script: 'BMStartUpScript' });
  const off = await ann.waitEvent('ObjectEnabled', (v) => (v as { enabled: boolean }).enabled === false);
  assert.deepEqual((off.value as { ref: unknown }).ref, WOLF);
  assert.equal((await server.world.staffRefState('-20,25', 'c:11537:1')).enabled, false, 'the shared doc holds the disable');
  assert.equal(server.world.viewerFacts?.(charId, '-20,25')?.['c:11537:1'], undefined, 'and it is nobody\'s fact');
  await settle();
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ObjectEnabled' && (e.value as { enabled: boolean }).enabled === true).length, 0,
    'the peer is not corrected back to enabled');
});

// s720 (sweep of 1d545cd5): a relogging character's fresh browser runs BMStartUpScript at its new
// game, before its journal is restored, so "Saenus Lusius"->Disable reached the server from A and
// became A's fact over the enable A's own return to Fort Frostmoth had made. A human's run of a
// world new-game script is now nothing: not a fact, not a shared row.
test('a human\'s run of a world new-game script is neither the character\'s fact nor the world\'s row', async (t) => {
  const tables = join(tmpDataDir(), 'phase-tables');
  mkdirSync(tables, { recursive: true });
  writeFileSync(join(tables, 'phase-refs.json'), JSON.stringify({ 'fort frostmoth, general quarters': { 'c:23705:1': { id: 'saenus lusius' } } }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } } as never,
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const CELL = 'fort frostmoth, general quarters', KEY = 'c:23705:1';
  const SAENUS = { __refnum: { index: 23705, contentFile: 1 } };

  const ann = await TestClient.connect(server.port);
  t.after(() => ann.close());
  await ann.joinAsNew('Ann');
  ann.sendCellChange(CELL, 0, 0, 0);
  await ann.waitEvent('PlayerCellChange');
  const charId = server.roster.inWorld().find((p) => p.name === 'Ann')!.charId!;

  // Ann's own quest script reveals Saenus: her fact.
  ann.sendEvent('ObjectEnabled', { ref: SAENUS, cellKey: CELL, enabled: true, script: 'cariusgoneScript' });
  await ann.waitUntil(() => server.world.viewerFacts?.(charId, CELL)?.[KEY] !== undefined, 'Ann\'s enable became her fact');
  const fact = JSON.stringify(server.world.viewerFacts?.(charId, CELL)?.[KEY]);

  // Her next session's BMStartUpScript, run before the journal came back, hides him again.
  ann.sendEvent('ObjectEnabled', { ref: SAENUS, cellKey: CELL, enabled: false, script: 'BMStartUpScript' });
  ann.sendEvent('ChatSend', { text: 'fence-720' });
  await ann.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence-720');
  await settle();
  assert.equal(JSON.stringify(server.world.viewerFacts?.(charId, CELL)?.[KEY]), fact, 'Ann\'s fact is unchanged');
  assert.equal((await server.world.staffRefState(CELL, KEY)).enabled, undefined, 'and the shared doc holds no row from it');
});

// OT3-794 (s723): the peer's implicit Disable from a script that hides its object on a fresh journal
// (skaalwere1Script, listed by the scan as a base self-disable) is the object's base state: filed
// as the row when the world has none, nobody's fact, the peer not corrected back; a later toggle
// of the same ref takes the ordinary path.
test('OT3-794: the peer\'s fresh-journal self-Disable of a phase ref is filed as the base row', async (t) => {
  const tables = join(tmpDataDir(), 'phase-tables');
  mkdirSync(tables, { recursive: true });
  writeFileSync(join(tables, 'phase-refs.json'), JSON.stringify({ '-20,25': {
    'c:14628:0': { id: 'bm_werewolf_skaal1a3' }, 'c:14629:0': { id: 'some_quest_ref' } } }));
  writeFileSync(join(tables, 'phase-ref-effects.json'), JSON.stringify({ stages: {}, unattributed: [
    { op: 'disable', source: 'script:skaalwere1script', site: 'script:skaalwere1script:12', when: [{ quest: 'bm_skaalattack', cmp: 'lt', value: 10 }], implicit: true, target: 'bm_werewolf_skaal1a3' },
  ] }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } } as never,
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const WOLF = { __refnum: { index: 14628, contentFile: 1 } };
  const OTHER = { __refnum: { index: 14629, contentFile: 1 } };
  const ann = await TestClient.connect(server.port);
  t.after(() => ann.close());
  await ann.joinAsNew('Ann');
  ann.sendCellChange('-20,25', 0, 0, 0);
  await ann.waitEvent('PlayerCellChange');
  const charId = server.roster.inWorld().find((p) => p.name === 'Ann')!.charId!;
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('-20,25', 0, 0, 0);
  await settle();
  assert.equal(server.phaseCapture.relevant('-20,25', 'c:14628:1'), true, 'the table lists the wolf');
  peer.sendEvent('ObjectEnabled', { ref: WOLF, cellKey: '-20,25', enabled: false, script: 'skaalwere1Script' });
  await ann.waitEvent('ObjectEnabled', (v) => (v as { enabled: boolean; ref: unknown }).enabled === false);
  assert.equal((await server.world.staffRefState('-20,25', 'c:14628:1')).enabled, false, 'the base row holds the disable');
  assert.equal(server.world.viewerFacts?.(charId, '-20,25')?.['c:14628:1'], undefined, 'and it is nobody\'s fact');
  // A script not listed (an ordinary quest toggle by the peer's dummy): no base row (OT3-607 / capture as before).
  peer.sendEvent('ObjectEnabled', { ref: OTHER, cellKey: '-20,25', enabled: false, script: 'otherscript' });
  await settle();
  assert.equal((await server.world.staffRefState('-20,25', 'c:14629:1')).enabled, undefined, 'an unlisted peer disable is not the base');
});

// s717 on cd895b59 (OT3-794 follow-up): almaScript hides Almalexia on a fresh journal ("if
// GetJournalIndex TR_MazedBand < 90: Disable"), so since OT3-794 the peer runs that Disable, on its
// dummy journal, also AFTER characters brought her in (an `enabled` fact each). It may only ever set
// the shared base: it never touches a character's fact, and nobody who holds `enabled` is told to
// hide her.
for (const firstPeer of [true, false]) test(`OT3-794: the peer's fresh-journal self-Disable never clears or overrides a character's enabled fact (${firstPeer ? 'base row first' : 'characters first, the s717 order'})`, async (t) => {
  const tables = join(tmpDataDir(), 'phase-tables');
  mkdirSync(tables, { recursive: true });
  const CELL = 'mournhold temple: high chapel';
  writeFileSync(join(tables, 'phase-refs.json'), JSON.stringify({ [CELL]: { 'c:14405:0': { id: 'almalexia', stages: ['tr_sothasil:70'] } } }));
  writeFileSync(join(tables, 'phase-ref-effects.json'), JSON.stringify({ stages: {}, unattributed: [
    { op: 'disable', source: 'script:almascript', site: 'script:almascript:9', when: [{ quest: 'tr_mazedband', cmp: 'lt', value: 90 }], implicit: true, target: 'almalexia' },
  ] }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 8 } } as never,
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const ALMA = { __refnum: { index: 14405, contentFile: 1 } };
  const KEY = 'c:14405:1';
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  await settle();
  if (firstPeer) {
    // The peer's first run on its fresh journal: the base.
    peer.sendEvent('ObjectEnabled', { ref: ALMA, cellKey: CELL, enabled: false, script: 'almaScript' });
    await settle();
    assert.equal((await server.world.staffRefState(CELL, KEY)).enabled, false, 'the base hides her');
  }
  const join2 = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return { c, charId: server.roster.inWorld().find((p) => p.name === name)!.charId! };
  };
  const a = await join2('Ann'), b = await join2('Bea');
  // Each character's own quest brings her in (Gavas's result: almalexia->enable). Without a base row
  // yet, their own engine hid her first (their almaScript below 90), then the enable.
  for (const x of [a, b]) {
    if (!firstPeer) x.c.sendEvent('ObjectEnabled', { ref: ALMA, cellKey: CELL, enabled: false, script: 'almascript' });
    x.c.sendEvent('ObjectEnabled', { ref: ALMA, cellKey: CELL, enabled: true, script: 'almascript' });
  }
  await settle();
  for (const x of [a, b]) assert.equal(server.world.viewerFacts?.(x.charId, CELL)?.[KEY]?.t, 'enabled', 'each holds her as enabled');
  const offsBefore = [a, b].map((x) => x.c.inbox.events.filter((e) => e.name === 'ObjectEnabled' && (e.value as { enabled: boolean }).enabled === false).length);
  // The peer's dummy runs almaScript again (TR_MazedBand 0 there): Disable.
  peer.sendEvent('ObjectEnabled', { ref: ALMA, cellKey: CELL, enabled: false, script: 'almaScript' });
  await settle();
  for (const [i, x] of [a, b].entries()) {
    assert.equal(server.world.viewerFacts?.(x.charId, CELL)?.[KEY]?.t, 'enabled', 'the fact is kept');
    const offs = x.c.inbox.events.filter((e) => e.name === 'ObjectEnabled' && (e.value as { enabled: boolean }).enabled === false).length;
    assert.equal(offs, offsBefore[i], 'nobody holding her is told to hide her');
  }
  assert.equal((await server.world.staffRefState(CELL, KEY)).enabled, false, 'the base still hides her for everyone else');
});

// OT3-792 (s719 on cd895b59): the peer runs client-class treeliveScript (reads MournWeather) on the
// story globals it was last handed (A's storm, 7) and disabled Mournhold's living trees; the trees
// are no phase ref, so the Disable became the shared row and reached B (MournWeather 0). A
// causer-less peer toggle from such a script is neither stored nor relayed; a world-class script's
// still is.
test('OT3-792: the peer\'s causer-less toggle from a client-class story-global script is not shared; a world-class one is', async (t) => {
  const tables = join(tmpDataDir(), 'phase-tables');
  mkdirSync(tables, { recursive: true });
  const CELL = 'mournhold, godsreach';
  writeFileSync(join(tables, 'phase-refs.json'), JSON.stringify({}));
  writeFileSync(join(tables, 'script-classes.json'), JSON.stringify({
    treelivescript: { run: 'client', why: ['story-global'], attachedTo: ['act_flora_tree_mh_01'], analysis: { globalsRead: ['mournweather'] } },
    gatescript: { run: 'world', why: ['world-only'], attachedTo: ['ex_gate'] },
  }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } } as never,
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const TREE = { __refnum: { index: 501, contentFile: 1 } };
  const GATE = { __refnum: { index: 502, contentFile: 1 } };
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  const bea = await TestClient.connect(server.port);
  t.after(() => bea.close());
  await bea.joinAsNew('Bea');
  bea.sendCellChange(CELL, 0, 0, 0);
  await bea.waitEvent('PlayerCellChange');
  await settle();
  peer.sendEvent('ObjectEnabled', { ref: TREE, cellKey: CELL, enabled: false, script: 'treeliveScript' });
  peer.sendEvent('ObjectEnabled', { ref: GATE, cellKey: CELL, enabled: false, script: 'gateScript' });
  await bea.waitEvent('ObjectEnabled', (v) => JSON.stringify((v as { ref: unknown }).ref) === JSON.stringify(GATE));
  await settle();
  assert.equal(bea.inbox.events.filter((e) => e.name === 'ObjectEnabled' && JSON.stringify((e.value as { ref: unknown }).ref) === JSON.stringify(TREE)).length, 0,
    'B was told to hide the tree on the peer\'s copy of A\'s weather');
  assert.equal((await server.world.staffRefState(CELL, 'c:501:1')).enabled, undefined, 'the shared row holds the peer\'s guess');
  assert.equal((await server.world.staffRefState(CELL, 'c:502:1')).enabled, false, 'a world-class script\'s toggle is still the world\'s');
});
