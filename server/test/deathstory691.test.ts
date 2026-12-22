// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 691: A BOSS WHOSE OWN DEATH SCRIPT IS THE REWARD (no quest stage names him).
// Lord Dregas Volar (dremora_special_fyr, Magas Volar): magasScript's OnDeath teleports the player
// out of a room with no door and hands over the Daedric Crescent; no journal, no phase ref. The
// eight Grahl of Castle Karstaag and the ten Dire Frost Atronachs of Aesliip's Lair count their
// deaths in a story global (trollsdead, deaddaedra) the quest waits for. All of them fight in the
// shared world (Fight 90), and worldstate.ts took their deaths for a cave bandit's: gone for
// everybody for 72 game hours, so the next character found an empty room.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

const PASS = 'peer-pass';
const CELL = 'magas volar';
const R = (index: number) => ({ __refnum: { index, contentFile: 0 } });
const row = (attachedTo: string[], analysis: Record<string, unknown>, run = 'client') => ({
  classes: ['local'], startedBy: [], stoppedBy: [], attachedTo, run, why: ['reads-player'],
  analysis: { readsPlayer: [], globalsRead: [], globalsWritten: [], refWrites: [], onActivate: false, onDeath: true, addsTopic: false, playerSpells: [], ...analysis },
});
// Three rows of the retail script-classes.json, cut to what the server reads.
const CLASSES = {
  magasscript: row(['dremora_special_fyr'], { readsPlayer: ['player-ref'], refWrites: ['additem', 'positioncell', 'removeitem'] }),
  karstaagtrollscript: row(['bm_icetroll_fg_uni'], { readsPlayer: ['journal'], globalsRead: ['trollsdead'], globalsWritten: ['trollsdead'] }),
  rieklingsword: row(['bm_riekling_mounted'], { refWrites: ['additem'] }, 'world'),
};

test('finding 691: a death whose own script is the reward belongs to its killer and stands again for the next character', async (t) => {
  const dataDir = tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'content-table.json'), JSON.stringify({}));
  writeFileSync(pathJoin(dataDir, 'phase-refs.json'), JSON.stringify({}));
  writeFileSync(pathJoin(dataDir, 'story-kills.json'), JSON.stringify({}));
  writeFileSync(pathJoin(dataDir, 'script-classes.json'), JSON.stringify(CLASSES));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dataDir;
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { harness: true }, time: { scale: 0 } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4000, 3552, 13413);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4003, 4510, 13299);
    const st = await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, id: me.id, charId: me.charId, state: st.value as { deaths?: string[]; disabled?: string[] } };
  };
  const a = await join('Avis');
  const kill = (index: number, killedRecordId: string) =>
    peer.sendEvent('ActorDeath', { ref: R(index), cellKey: CELL, epoch, deathNo: 1, killedRecordId, hitters: [a.id] });
  kill(454238, 'dremora_special_fyr');
  kill(70, 'bm_icetroll_fg_uni');
  kill(71, 'bm_riekling_mounted');
  await a.c.waitUntil(() => a.c.inbox.events.filter((e) => e.name === 'ActorDeath').length >= 3, 'deaths relayed');
  await settle(300);
  server.api.world.advanceTime(2.5);
  const b = await join('Brannoc');
  const gone = (s: { deaths?: string[]; disabled?: string[] }, key: string) => (s.deaths ?? []).includes(key) || (s.disabled ?? []).includes(key);
  assert.equal(gone(b.state, 'c:454238:0'), false, 'Lord Dregas Volar stands for the next character who puts the amulet on');
  assert.equal(gone(b.state, 'c:70:0'), false, 'the Grahl stands for the next character on the siege');
  assert.equal(gone(b.state, 'c:71:0'), true, 'a mounted Riekling (its script arms its own body) stays an open-world death');
  const held = (server.world as unknown as { viewerFacts(c: string, cell: string): Record<string, { t: string }> | undefined }).viewerFacts(a.charId, CELL) ?? {};
  assert.deepEqual([held['c:454238:0']?.t, held['c:70:0']?.t, held['c:71:0']?.t], ['dead', 'dead', undefined], 'the killer holds the two deaths: neither stands again for them');
});
