// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Character-name uniqueness folds case in every script, not ASCII only (SQLite's lower() does
// only ASCII): "Ñandu" and "ñandu" are one name, a combining "n + ~" is the same letter as "ñ",
// accents are kept ("Nandu" is another name). Existing characters that collide only under this
// rule keep their names: only a NEW name is checked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountStore, characterNameKey } from '../src/core/accounts';
import { tmpDataDir } from './helpers';

async function account(store: AccountStore, name: string) {
  const a = await store.createSso(name);
  assert.ok(typeof a !== 'string', `could not create ${name}: ${String(a)}`);
  return a;
}

test('characterNameKey: trim, NFC, full case fold; accents kept', () => {
  assert.equal(characterNameKey('  Ñandu '), characterNameKey('ñandu'));
  assert.equal(characterNameKey('Ñandu'), characterNameKey('ñandu'), 'combining tilde = precomposed');
  assert.notEqual(characterNameKey('Nandu'), characterNameKey('Ñandu'));
  assert.equal(characterNameKey('ÉLODIE'), characterNameKey('élodie'));
});

test('a new name that differs only by non-ASCII case is taken; existing collisions are tolerated', async () => {
  const store = new AccountStore(tmpDataDir());
  const a = await account(store, 'alpha');
  const b = await account(store, 'beta');
  store.createCharacter(a, 'Ñandu Élan');
  assert.equal(store.characterNameTaken('ñandu élan', 'beta'), true);
  assert.equal(store.characterNameTaken('Ñandu Élan', 'beta'), true);
  assert.equal(store.characterNameTaken('Nandu Elan', 'beta'), false, 'accents are not stripped');
  assert.equal(store.characterNameTaken('ñandu élan', 'alpha'), false, 'the owner\'s own account is not a clash');
  // An existing pair that collides only under the new rule (made before it): both stay, and
  // both are still found by their exact owners; a staff lookup by that name is ambiguous.
  store.createCharacter(b, 'ñandu élan');
  const names = async (k: string) => ((await store.get(k))?.characters ?? []).map((c) => c.name);
  assert.ok((await names('alpha')).includes('Ñandu Élan'));
  assert.ok((await names('beta')).includes('ñandu élan'));
  assert.equal(store.characterByName('ÑANDU ÉLAN'), undefined, 'two characters share it: no guess');
  assert.equal(store.characterNameTaken('Ñandu Élan', 'gamma'), true, 'a third account still cannot take it');
});
