// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1241 keeps one player's bounty through a relog and a server restart and has it paid at
// a guard by the real "Pay Gold." choice. This pins, without a browser: the scenario's shape (its id
// alone, the managed peer, the relog before and after the fine, the restart, a JOURNEY.md row), the
// hooks and server events it relies on, and on the retail master (skipped without it) that the two
// INFOs it accepts as the answer are guard Greeting 0 lines that take the gold and clear the crime,
// that a guard greeting offers "Pay Gold." as choice 1, and that imperial guards stand in Seyda Neen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's1241-bounty-relog-restart-fine.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
interface S1241 { GUARD: string; BOUNTY: number; PAY: number; PAY_INFOS: string[]; MA: number; MB: number; managedPeer: boolean }

test('s1241: one scenario of that id, managed peer, relog / restart / pay / relog in that order, JOURNEY.md row', { skip }, async () => {
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => /^s1241-/.test(f)), ['s1241-bounty-relog-restart-fine.mjs']);
  const s = await import(pathToFileURL(FILE).href) as S1241;
  assert.equal(s.managedPeer, true);
  assert.ok(s.BOUNTY > 0 && s.BOUNTY < 1000, 'a bounty the guards arrest for, not attack (iCrimeThreshold 1000)');
  assert.ok(s.BOUNTY <= 200, 'the 200 gold given pays it (PCHasCrimeGold: the "Pay Gold." menu)');
  const src = readFileSync(FILE, 'utf8');
  const at = (re: RegExp) => { const m = re.exec(src); assert.ok(m, `no ${re}`); return m.index; };
  const order = [at(/a\.cmd\(`bounty:\$\{BOUNTY\}`\)/), at(/a = await relog\(ctx, a, 'bn-a'\);\n  await a\.waitFor/), at(/restartAndRejoin\(ctx, \[a, b\]\)/), at(/await payFine\(ctx, a\)/), at(/--- 6\. A relogs/)];
  assert.deepEqual([...order].sort((x, y) => x - y), order, 'wanted, relog, restart, pay, relog: in that order');
  // The row alone (a failed match on the whole file would print all of it).
  const row = readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').split('\n').find((l) => l.startsWith('| s1241 | '));
  assert.ok(row, 'JOURNEY.md has the s1241 row naming OT3-1030');
  assert.match(row, /^\| s1241 \| s1241-bounty-relog-restart-fine\.mjs \|.*OT3-1030/);
});

test('s1241: the hooks it sends are parsed and the events it reads are written', { skip }, () => {
  const player = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'player.lua'), 'utf8');
  for (const h of ['bounty', 'give', 'gvar', 'bot']) assert.ok(player.includes(`'^${h}`), `player.lua parses no ${h}:`);
  const quests = readFileSync(join(ROOT, 'server', 'src', 'core', 'quests.ts'), 'utf8');
  assert.match(quests, /'quest\.crime_drop_refused'/);
  assert.match(quests, /doc\.bounty = bounty/, 'the bounty is the character\'s stored record');
  assert.match(quests, /sendEvent\('CrimeCleared'/, 'a paid fine is told to the peers');
});

test('s1241 on the retail master: "Pay Gold." is choice 1 and both accepted answers take the gold and clear the crime', { skip: skip || (MW ? false : 'no retail Morrowind.esm') }, async () => {
  const s = await import(pathToFileURL(FILE).href) as S1241;
  const f = await morrowind();
  const guardGreet = f.infos.filter((i) => i.topic === 'greeting 0' && i.cls.toLowerCase() === 'guard');
  assert.ok(guardGreet.some((i) => new RegExp(`Choice,?\\s*"Pay Gold\\.",\\s*${s.PAY}\\b`, 'i').test(i.result)), 'no guard greeting offers "Pay Gold." as choice 1');
  for (const id of s.PAY_INFOS) {
    const i = guardGreet.find((x) => x.id === id);
    assert.ok(i, `INFO ${id} is not a guard Greeting 0 line`);
    assert.match(i.result, /RemoveItem\s+Gold_001/i, `INFO ${id} takes no gold`);
    assert.match(i.result, /SetPCCrimeLevel\s+0/i, `INFO ${id} does not clear the crime`);
    assert.match(i.result, /\bPayFine\b/i, `INFO ${id} does not PayFine`);
  }
  const guards = f.refs.filter((r) => r.id === s.GUARD && r.cell === '-2,-9');
  assert.ok(guards.length >= 1, `no ${s.GUARD} placed in Seyda Neen (-2,-9)`);
});
