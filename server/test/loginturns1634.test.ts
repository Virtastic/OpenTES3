// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1634: a crowd that signs in at once must not stop the world for whoever is inside.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loginTurn } from '../src/core/loginturns';
import { srcMatch } from './srcassert';

test('finding 1634: logins that arrive together take turns, in order, and the loop runs between two of them', async () => {
  const order: string[] = [];
  let served = 0, stop = false;
  // Everything else the server does (a message, a timer) stands in the same loop.
  const others = (): void => { served++; if (!stop) setImmediate(others); };
  setImmediate(others);
  const servedAt: number[] = [];
  await Promise.all(Array.from({ length: 50 }, async (_, i) => { await loginTurn(); order.push(`${i}`); servedAt.push(served); }));
  stop = true;
  assert.equal(order.join(), Array.from({ length: 50 }, (_, i) => i).join(), 'first come, first served');
  assert.ok(servedAt.every((n, i) => i === 0 || n > servedAt[i - 1]!), `two logins in one pass: ${servedAt.join()}`);
  await loginTurn(); // and the queue starts again after it ran empty
});

test('finding 1634: every way in goes through the turn', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'src', 'net', 'connection.ts'), 'utf8');
  srcMatch(src, /const p = this\.onTurn\(\(\) => \(msg\.t === 'SessionRegister'/);
  srcMatch(src, /this\.onTurn\(\(\) => this\.handleResume\(msg\)\)/);
});
