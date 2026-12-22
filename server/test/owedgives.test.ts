// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 098): a party-credited stage item (AdminGive) whose member drops before a
// declaration shows it is folded into the doc at logout, once; a declaration that shows it, or one
// SETTLE_MS later, settles it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SETTLE_MS, foldOwedGives, oweGive, settleOwedGives } from '../src/core/owedgives';
import type { Player } from '../src/core/players';

const member = () => ({ id: 2, name: 'b', charId: 'b', accountKey: 'b' } as unknown as Player);

test('finding 098: a drop before any declaration: the logout folds the Wraithguard into the doc, once', () => {
  const p = member();
  oweGive(p, 'wraithguard', 1, 0, 1_000);
  const inv = [{ id: 'gold_001', n: 40 }];
  const listed = foldOwedGives(p, inv);
  assert.deepEqual(listed, [{ k: listed[0]?.k, id: 'wraithguard', n: 1 }]);
  assert.ok(listed[0]!.k, 'by the name it was sent with (finding 1381)');
  assert.deepEqual(inv, [{ id: 'gold_001', n: 40 }, { id: 'wraithguard', n: 1 }]);
  assert.deepEqual(foldOwedGives(p, inv), [], 'folded once');
  assert.equal(inv.length, 2);
});

test('finding 098: a declaration that predates the give settles nothing; one that shows it settles it', () => {
  const p = member();
  oweGive(p, 'Gold_001', 100, 40, 1_000);
  settleOwedGives(p, new Map([['gold_001', 40]]), 1_200);
  assert.equal(p.owedGives?.length, 1, 'stale declaration (in flight as the give went out)');
  settleOwedGives(p, new Map([['gold_001', 140]]), 2_000);
  assert.equal(p.owedGives, undefined);
  const inv = [{ id: 'gold_001', n: 140 }];
  assert.deepEqual(foldOwedGives(p, inv), []);
  assert.equal(inv[0]!.n, 140, 'no second copy at logout');
});

test('finding 098: a declaration SETTLE_MS after the give settles it even when the count fell (spent gold)', () => {
  const p = member();
  oweGive(p, 'gold_001', 100, 40, 1_000);
  settleOwedGives(p, new Map([['gold_001', 90]]), 1_000 + SETTLE_MS);
  assert.equal(p.owedGives, undefined);
});

test('finding 098: the wiring: the credit owes, a declaration settles, the logout folds and lists it', () => {
  const src = (f: string) => readFileSync(join(process.cwd(), 'src', f), 'utf8');
  srcMatch(src('server.ts'), /giveItem\(m, playerStore, item, count\)/); // finding 735: the one helper
  srcMatch(src('core/playerstate.ts'), /settleOwedGives\(player, sum\)/);
  srcMatch(src('net/connection.ts'), /const owed = this\.player!\.owedGives\?\.length \? foldOwedGives\(this\.player!, \(doc\.inventory \?\?= \[\]\), this\.lastInAt\) : \[\];\s+delete this\.player!\.owedGives;\s+if \(owed\.length > 0\) \{\s+doc\.gives = listMore\(doc\.gives, owed\);/);
  // OT3-1587: a logout that owes nothing must not create inventory: [] on a doc without one.
  srcNoMatch(src('net/connection.ts'), /const owed = foldOwedGives\(this\.player!, \(doc\.inventory \?\?= \[\]\)/);
});
