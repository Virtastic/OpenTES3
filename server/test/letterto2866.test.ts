// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2866: a letter found only a character's own name, which nobody else is shown, and goods for the
// player everybody calls Mara went to a stranger whose character is called Mara.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AccountStore } from '../src/core/accounts';
import { tmpDataDir } from './helpers';

async function account(store: AccountStore, login: string, handle: string, ...chars: string[]) {
  const a = await store.createSso(login);
  assert.ok(typeof a !== 'string', String(a));
  assert.equal(await store.setUsername(a, handle), 'ok');
  return { key: login, chars: chars.map((c) => store.createCharacter(a, c)) };
}

test('a letter goes to the player who is called that, not to a stranger\'s character of the same name', async () => {
  const store = new AccountStore(tmpDataDir());
  const mara = await account(store, 'login-one', 'Mara', 'Velandru');
  const other = await account(store, 'login-two', 'Somebody', 'Mara');
  const nobody = () => undefined, to = (name: string, from = 'login-two') => store.letterTo(name, from, nobody, nobody);
  assert.equal(store.characterByName('mara')?.key, other.key, 'what it was asked before');
  assert.equal(to(' mara ')?.key, mara.key);
  assert.equal(to('Mara')?.name, 'Velandru', 'the letter is the character\'s');
  assert.equal(to('Nobody Here'), undefined);
});

test('OT3-3805: a character\'s own name is its player\'s alone: for others it is a name nobody has, for them it is their other character', async () => {
  const store = new AccountStore(tmpDataDir());
  const mara = await account(store, 'login-one', 'Mara', 'Velandru', 'Hlavora');
  await account(store, 'login-two', 'Somebody', 'Tarhiel');
  const a = await store.createSso('plain');
  assert.ok(typeof a !== 'string');
  const plain = store.createCharacter(a, 'Fjol');
  assert.ok(plain !== 'full');
  const to = (name: string, from: string, online: (n: string) => string | undefined = () => undefined) => store.letterTo(name, from, online, () => undefined);
  for (const n of ['Velandru', 'velandru', 'Hlavora', 'login-one', 'Fjol']) assert.equal(to(n, 'login-two'), undefined, n);
  assert.equal(to(' hlavora ', 'login-one')?.key, mara.key);
  assert.equal(to('hlavora', 'login-one')?.name, 'Hlavora');
  assert.equal(to('Plain', 'login-two')?.charId, plain.id, 'without a public name the account\'s own is what people read');
  assert.equal(to('Outlander-1a2b3c', 'login-two', (n) => (n === 'Outlander-1a2b3c' ? 'plain' : undefined))?.key, 'plain', 'or the one it goes by in the world');
});

test('of two characters the one in the world gets it, else the one played last', async () => {
  const store = new AccountStore(tmpDataDir());
  await account(store, 'login-one', 'Mara', 'Velandru', 'Hlavora');
  const a = (await store.get('login-one'))!;
  const [first, second] = a.characters!;
  await new Promise((r) => setTimeout(r, 10));
  store.touchCharacter(a, first!.id);
  assert.equal(store.letterTo('Mara', 'login-two', () => undefined, () => undefined)?.charId, first!.id);
  assert.equal(store.letterTo('Mara', 'login-two', () => undefined, (k) => (k === 'login-one' ? second!.id : undefined))?.charId, second!.id);
});

test('the server asks it that way', () => {
  const src = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
  assert.match(src, /letterTo: \(name, sender\) => accounts\.letterTo\(name, sender, \(n\) => roster\.findByName\(n\)\?\.accountKey, \(key\) => \{ const p = roster\.activeForAccount\(key\);/);
});
