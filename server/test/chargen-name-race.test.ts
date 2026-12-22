// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 102: two friends in character creation at once could both name their character
// "Nerevar". Creation writes no slot until ChargenComplete, and the uniqueness check read only the
// slots, so neither saw the other's name. nameHeldInCreation is the half the slots cannot answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountStore, nameHeldInCreation } from '../src/core/accounts';
import { tmpDataDir } from './helpers';

test('a name typed by another account still in creation is taken; the slots alone miss it', async () => {
  const store = new AccountStore(tmpDataDir());
  const a = await store.createSso('alpha');
  const b = await store.createSso('beta');
  assert.ok(typeof a !== 'string' && typeof b !== 'string');
  // alpha is in the census office as "Nerevar": a provisional character, no slot written yet.
  const inCreation = [{ accountKey: 'alpha', name: 'Nerevar' }];
  assert.equal(store.characterNameTaken('Nerevar', 'beta'), false, 'the defect: the slots do not know it');
  assert.equal(nameHeldInCreation('nerevar', 'beta', inCreation), true, 'case folded like the slots');
  assert.equal(nameHeldInCreation(' NEREVAR ', 'beta', inCreation), true);
  assert.equal(nameHeldInCreation('Nerevar', 'ALPHA', inCreation), false, 'the own account never clashes');
  assert.equal(nameHeldInCreation('Nerevar', 'beta', [{ accountKey: 'alpha', name: undefined }]), false, 'no name yet');
  assert.equal(nameHeldInCreation('Dagoth', 'beta', inCreation), false);
});
