// OT3-194: /rename forces a new character name, enforces the chargen rules and uniqueness,
// and keeps the old name in the audit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { AccountStore } from '../src/core/accounts';
import { AdminAudit } from '../src/core/admin-audit';
import { Admin } from '../src/core/admin';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';
import { startServer } from '../src/server';

test('/rename works offline, enforces name rules, and audits the old name', async () => {
  const dir = tmpDataDir();
  const store = new AccountStore(dir);
  const a = await store.createSso('victim');
  const b = await store.createSso('other');
  assert.ok(typeof a !== 'string' && typeof b !== 'string');
  const ca = store.createCharacter(a, 'Rude Name');
  const cb = store.createCharacter(b, 'Taken Name');
  assert.ok(typeof ca !== 'string' && typeof cb !== 'string');
  const audit = new AdminAudit(dir);
  const admin = new Admin({
    audit, allow: () => true, motd: () => '', setMotd: () => {},
    roster: { findByName: () => undefined }, resume: { revokeAccount: () => {} },
    chars: {
      resolve: async () => ca.id, edit: () => {}, safePoint: () => ({ cellKey: 'x', x: 0, y: 0, z: 0 }),
      rename: (k: string, n: string) => store.renameCharacter(k, n),
    },
  } as never);
  const staff = { id: 1, name: 'Admin', accountKey: 'staff', rank: 1 } as Player;

  srcMatch(String(await admin.exec(staff, 'rename', ['victim', 'Taken', 'Name', '--', 'x'])), /already has that name/);
  srcMatch(String(await admin.exec(staff, 'rename', ['victim', 'B4d', '--', 'x'])), /letters only/);
  srcMatch(String(await admin.exec(staff, 'rename', ['victim', 'Nice', 'Name'])), /usage/);
  srcMatch(String(await admin.exec(staff, 'rename', ['victim', 'Nice', 'Name', '--', 'offensive'])), /Renamed Rude Name to Nice Name/);
  const fresh = await new AccountStore(dir).get('victim');
  assert.equal(fresh?.characters?.find((c) => c.id === ca.id)?.name, 'Nice Name');
  assert.ok(audit.recent().some((r) => r.cmd === 'rename' && /Rude Name/.test(r.result)));
  srcMatch(String(await store.renameCharacter('nope', 'Fine Name')), /No character/);
});

// The rename must survive the target's next login. The character's stored look carries the name
// too: the Welcome restores it into the engine, the client declares it back, OT3-570's freeze
// holds a declaration to it, and onCharacterNamed writes it onto the slot. A rename of the slot
// alone was put back by that login, and viewers were shown the old name.
let fenceNo = 0;
async function fence(from: TestClient, watcher: TestClient = from): Promise<void> {
  const text = `fence-${++fenceNo}`;
  from.sendEvent('ChatSend', { text });
  await watcher.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
}
const LOOK = { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', isMale: true, class: 'warrior', birthsign: 'the warrior' };

test('/rename of an online character holds through their rejoin: restored, relayed and kept on the slot', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { admin: { owners: ['Owner'] }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const owner = await TestClient.connect(server.port); t.after(() => owner.close());
  await owner.joinAsNew('Owner');
  await server.api.world.promoteOwner('Owner');
  const victim = await TestClient.connect(server.port);
  const { playerId } = await victim.joinAsNew('Rudy');
  victim.sendEvent('PlayerAppearance', { ...LOOK, name: 'Rude Name' });
  await fence(victim, owner);
  const charKey = server.roster.get(playerId)!.charId;
  // A finished character (a test join never runs chargen, so the slot is marked as one would be).
  server.accounts.completeCharacter((await server.accounts.get('rudy'))!, charKey);
  assert.equal(server.playerStore.getCached(charKey)?.appearance?.name, 'Rude Name');

  const staff = server.roster.activeForAccount('owner')!;
  srcMatch(String(await server.admin.exec(staff, 'rename', ['Rudy', 'Nice', 'Name', '--', 'offensive'])), /Renamed Rude Name to Nice Name/);
  await victim.closed;

  const back = await TestClient.connect(server.port); t.after(() => back.close());
  const w = await back.joinExisting('Rudy');
  assert.notEqual(server.roster.activeForAccount('rudy')?.inChargen, true, 'past creation');
  const record = w['playerRecord'] as { appearance?: { name?: string } } | null;
  assert.equal(record?.appearance?.name, 'Nice Name', 'the Welcome restores the new name into the engine');
  // A client that still declares the old name (a stale cache) is held to the stored one.
  // The relay goes to every viewer of the cell and to the sender itself (playerstate.ts
  // relayToViewers): the sender's copy is the one this test can see without placing two players.
  const before = back.inbox.events.length;
  back.sendEvent('PlayerAppearance', { ...LOOK, name: 'Rude Name' });
  await fence(back);
  const seen = back.inbox.events.slice(before).filter((e) => e.name === 'PlayerAppearance').map((e) => (e.value as { name?: string }).name);
  assert.deepEqual(seen, ['Nice Name'], 'the relayed look carries the new name');
  await server.flush(); // onCharacterNamed's slot write is tracked: drained here
  const account = await server.accounts.get('rudy');
  assert.equal(account?.characters?.find((c) => c.id === charKey)?.name, 'Nice Name', 'the slot keeps the new name');
});
