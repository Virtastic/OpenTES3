// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1791: A NAME THAT LOOKS LIKE SOMEBODY ELSE'S. Names were compared letter by letter, so a capital I
// for an l, or a 0 for an o, made the name of a friend or of staff free to take.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountStore, characterNameProblemMsg, nameHeldInCreation, validUsername } from '../src/core/accounts';
import { fellowshipName } from '../src/core/social';
import { tmpDataDir } from './helpers';

async function account(store: AccountStore, name: string) {
  const a = await store.createSso(name);
  assert.ok(typeof a !== 'string', `could not create ${name}: ${String(a)}`);
  return a;
}

test('finding 1791: a handle that reads as staff through digits or capitals is refused', () => {
  for (const n of ['adm1n', 'M0derat0r', '5taff', 'supp0rt', '0wner', 'Adm1n7', '0penTES3', 'AdminBob', 'TheAdmin', 'GMBob', 'TheGM', 'OpenTES3Support', 'StaffJohn', 'GameMaster']) assert.equal(validUsername(n), 'reserved-word', n);
  for (const n of ['Badminton', 'badminton', 'ModestMouse', 'Modryn1', 'Sigmund', 'Imogm', 'Staffan9', 'SystemShock', 'M4iq', 'Bob1', 'Player10', 'xX0rcXx', 'SGM4000', 'Gmork', 'Supportive']) assert.equal(validUsername(n), 'ok', n);
});

test('finding 1791: a handle that looks like somebody else\'s is taken', async () => {
  const store = new AccountStore(tmpDataDir());
  const a = await account(store, 'alpha');
  const b = await account(store, 'beta');
  assert.equal(await store.setUsername(a, 'Kaldor'), 'ok');
  for (const n of ['KaIdor', 'Ka1dor', 'Kald0r']) {
    assert.equal(await store.setUsername(b, n), 'taken', n);
    assert.deepEqual(await store.staffSetUsername(b, n, 0), { ok: false, why: 'taken' }, n);
  }
  assert.equal(await store.setUsername(b, 'Kaidor'), 'ok', 'a small i is another letter to the eye');
  const again = await account(store, 'gamma');
  assert.equal(await store.setUsername(again, 'Kaldora'), 'ok');
});

test('finding 1791: the owner may change to a look-alike of their own handle', async () => {
  const store = new AccountStore(tmpDataDir());
  const a = await account(store, 'alpha');
  assert.equal(await store.setUsername(a, 'Kaldor'), 'ok');
  assert.notEqual(await store.setUsername(a, 'Kald0r'), 'taken');
});

test('finding 1791: a character name that looks like somebody else\'s, or a quest person\'s, is refused', async () => {
  const store = new AccountStore(tmpDataDir());
  const a = await account(store, 'alpha');
  store.createCharacter(a, 'Ella Valen');
  assert.equal(store.characterNameTaken('EIla VaIen', 'beta'), true);
  assert.equal(store.characterNameTaken('Elia Valen', 'beta'), false, 'Elia is another name than Ella');
  assert.equal(store.characterNameTaken('EIla Valen', 'alpha'), false, 'their own');
  assert.equal(nameHeldInCreation('BiIbo', 'beta', [{ accountKey: 'alpha', name: 'Bilbo' }]), true);
  assert.equal(characterNameProblemMsg('Sotha SiI')?.code, 'srv.name.npc');
  assert.equal(characterNameProblemMsg('Ilia'), null);
  assert.equal(characterNameProblemMsg('IVO'), null);
});

// Finding 1793: the name of a fellowship stands on the invitation a stranger reads.
test('finding 1793: a fellowship cannot be called what reads as staff', () => {
  for (const n of ['OpenTES3 Staff', 'Moderators', 'The Admins', 'Game Masters', 'adm1n team', 'Server Support', 'Official Team', 'GM Help', 'TheAdmins', '\u0410dmins', 'M\u043Ed Team']) assert.equal(fellowshipName(n), undefined, n);
  for (const n of ['Tea Drinkers', 'Staff of Magnus', 'The Broken Staff', 'Mod Squad', 'Support Group', 'The Server Room', '\u0427\u0430\u0439\u043D\u0438\u043A\u0438', 'Caf\u00E9 Vivec', 'Badminton Club', 'House 42', 'Team Rocket']) assert.equal(fellowshipName(n), n, n);
});
