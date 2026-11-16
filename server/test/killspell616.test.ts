// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-616 (s445), end to end: Dagoth Gares' CorprusOnPC says `player->AddSpell "Corprus"` on
// OnDeath. With the class table off every witness's engine runs it and declares the spell in its
// next PlayerSpellbook. The killer keeps it; a bystander (attacked by him, never landing a blow)
// is judged like the stage under [sharing] killEffectCheck: observe stores it and counts it,
// enforce does not store it and takes it off the client again (SelfSpells remove).

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { metrics } from '../src/metrics';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const REF = { __refnum: { index: 42, contentFile: 0 } };
const GARES = 'dagoth gares';
const APPEARANCE = { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_02', isMale: true, class: 'nightblade', name: 'Drelas' };
// The row tools/scan-quests.mjs writes for CorprusOnPC (playerSpells since OT3-616)...
const EXACT = { corprusonpc: { run: 'client', attachedTo: [GARES], analysis: { onDeath: true, readsPlayer: ['journal', 'player-ref'], refWrites: ['addspell'], playerSpells: ['corprus'] } } };
// ...and the one a table built before it holds: it adds some spell, which one is not known.
const COARSE = { corprusonpc: { run: 'client', attachedTo: [GARES], analysis: { onDeath: true, readsPlayer: ['journal', 'player-ref'], refWrites: ['addspell'] } } };

async function scene(t: { after(fn: () => unknown): void }, mode: 'observe' | 'enforce', table: object = EXACT) {
  const dir = mkdtempSync(join(tmpdir(), 'pt-'));
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify(table));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  let server: Awaited<ReturnType<typeof startServer>>;
  try {
    server = await startServer({
      requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, sharing: { killEffectCheck: mode, scriptClasses: false } },
    });
  } finally {
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('PlayerCellChange');
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant')).value as { epoch: number }).epoch;
  const join1 = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name)).playerId;
    await c.waitEvent('JournalSync');
    c.sendEvent('PlayerAppearance', APPEARANCE); // without one the next login is given no playerRecord
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === '0,0');
    return c;
  };
  return { server, peer, epoch, killer: await join1('Killer'), watcher: await join1('Watcher') };
}
type Scene = Awaited<ReturnType<typeof scene>>;

// Gares swings at the watcher, the killer's blows kill him (the peer's `hitters`).
function garesDies(s: Scene) {
  s.peer.sendEvent('ActorAI', { cellKey: '0,0', epoch: s.epoch, ref: REF, combat: s.watcher.playerId });
  s.peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch: s.epoch, ref: REF, killerPlayerId: s.peer.playerId, deathNo: 1,
    killedRecordId: GARES, hitters: [s.killer.playerId] });
}
async function fence(s: Scene, ...cs: TestClient[]) {
  const text = `fence-${Math.random()}`;
  s.peer.sendEvent('ChatSend', { text, channel: 'global' });
  for (const c of cs) await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
}
const removals = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'SelfSpells')
  .flatMap((e) => ((e.value as { remove?: string[] }).remove ?? []));
// What the next login restores: the stored spellbook (SessionWelcome playerRecord).
async function storedSpells(s: Scene, c: TestClient, account: string): Promise<string[]> {
  c.sendEvent('ChatSend', { text: 'bye' });
  await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'bye');
  c.close();
  await c.closed;
  const again = await TestClient.connect(s.server.port);
  try {
    again.hello();
    await again.waitJson('SessionHelloOk');
    again.login(account, 'hunter22');
    const w = await again.waitJson('SessionWelcome');
    return ((w['playerRecord'] as { spells?: string[] } | undefined)?.spells ?? []).map((x) => x.toLowerCase());
  } finally {
    again.close();
    await again.closed;
  }
}
const flagged = (mode: string) => metrics.killEffectBystander.get({ kind: 'spell', mode }) ?? 0;

test('enforce: the killer keeps Corprus; the bystander Gares attacked does not, and its client is told to take it off (s445)', async (t) => {
  const s = await scene(t, 'enforce');
  const before = flagged('enforce');
  garesDies(s);
  await fence(s, s.killer, s.watcher);
  // Both engines ran CorprusOnPC: each declares the spell (and one it bought earlier, untouched).
  s.killer.sendEvent('PlayerSpellbook', { add: ['corprus'], remove: [] });
  s.watcher.sendEvent('PlayerSpellbook', { add: ['corprus', 'fire_bite'], remove: [] });
  const fix = await s.watcher.waitEvent('SelfSpells', (v) => Array.isArray((v as { remove?: unknown }).remove));
  assert.deepEqual(fix.value, { remove: ['corprus'], quiet: true }, 'the bystander\'s client is corrected: the spell comes off');
  await fence(s, s.killer, s.watcher);
  assert.deepEqual(removals(s.killer), [], 'the killer is never told to remove it');
  assert.equal(flagged('enforce') - before, 1, 'one bystander spell judged');
  // A repeat (the client's diff saying it again) is refused again, not stored on the second try.
  s.watcher.sendEvent('PlayerSpellbook', { add: ['corprus'], remove: [] });
  await fence(s, s.watcher);
  const kept = await storedSpells(s, s.killer, 'Killer');
  const lost = await storedSpells(s, s.watcher, 'Watcher');
  assert.ok(kept.includes('corprus'), `the killer's stored book holds corprus (${JSON.stringify(kept)})`);
  assert.ok(!lost.includes('corprus'), `the bystander's stored book does not (${JSON.stringify(lost)}): nothing to restore at the next login`);
  assert.ok(lost.includes('fire_bite'), 'the rest of the same declaration is stored');
});

test('observe (production): the bystander\'s Corprus is stored, counted and logged; nothing is taken off the client', async (t) => {
  const s = await scene(t, 'observe');
  const before = flagged('observe');
  garesDies(s);
  await fence(s, s.killer, s.watcher);
  s.watcher.sendEvent('PlayerSpellbook', { add: ['corprus'], remove: [] });
  await fence(s, s.watcher);
  assert.equal(flagged('observe') - before, 1, 'counted (omwmp_kill_effect_bystander_total{kind="spell",mode="observe"})');
  assert.deepEqual(removals(s.watcher), []);
  assert.ok((await storedSpells(s, s.watcher, 'Watcher')).includes('corprus'), 'observe applies it: the bystander has Corprus');
});

test('enforce: a spell Gares\' script does not give is nobody\'s business; an older table (no spell ids) refuses any new spell in the window', async (t) => {
  const s = await scene(t, 'enforce');
  garesDies(s);
  await fence(s, s.killer, s.watcher);
  s.watcher.sendEvent('PlayerSpellbook', { add: ['fire_bite'], remove: [] });
  await fence(s, s.watcher);
  assert.deepEqual(removals(s.watcher), [], 'exact table: only the spell the script names');
  assert.ok((await storedSpells(s, s.watcher, 'Watcher')).includes('fire_bite'));

  const o = await scene(t, 'enforce', COARSE);
  garesDies(o);
  await fence(o, o.killer, o.watcher);
  o.watcher.sendEvent('PlayerSpellbook', { add: ['corprus'], remove: [] });
  await o.watcher.waitEvent('SelfSpells', (v) => Array.isArray((v as { remove?: unknown }).remove));
  o.killer.sendEvent('PlayerSpellbook', { add: ['corprus'], remove: [] });
  await fence(o, o.killer, o.watcher);
  assert.deepEqual(removals(o.killer), []);
  assert.ok(!(await storedSpells(o, o.watcher, 'Watcher')).includes('corprus'));
});
