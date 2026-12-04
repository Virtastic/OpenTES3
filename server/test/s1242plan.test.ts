// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1242 casts two players' Marks in two cells, restarts the server, relogs A onto a fresh
// engine and has each Recall to its OWN mark. This pins, without a browser: the scenario's shape
// (its id alone, the managed peer, a party, the restart BEFORE A's relog so A's mark can only come
// from the record the restarted server read, A recalling from B's mark), the Mark path it stands on
// (the client sends PlayerMark, the server stores doc.mark, the restore calls mp.setMark), the far
// spot being in the cell it names, and on the retail master (skipped without it) that "mark" and
// "recall" are the Mark (60) and Recall (61) spells.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's1242-mark-recall-per-character-restart.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
interface S1242 { FAR: { x: number; y: number; z: number }; FAR_CELL: string; MA: number; MB: number; NEAR_MARK: number; managedPeer: boolean }

test('s1242: one scenario of that id, a party, the restart before A\'s relog, A recalling from B\'s mark, JOURNEY.md row', { skip }, async () => {
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => /^s1242-/.test(f)), ['s1242-mark-recall-per-character-restart.mjs']);
  const s = await import(pathToFileURL(FILE).href) as S1242;
  assert.equal(s.managedPeer, true);
  assert.equal(`${Math.floor(s.FAR.x / 8192)},${Math.floor(s.FAR.y / 8192)}`, s.FAR_CELL, 'the far spot is in the cell it names');
  assert.notEqual(s.FAR_CELL, '-2,-9', 'B\'s mark is not in A\'s cell');
  const src = readFileSync(FILE, 'utf8');
  srcMatch(src, /partyUp\(ctx, a, \[\[b, 'mk-b'\]\]\)/);
  const restart = src.indexOf('restartAndRejoin(ctx, [a, b])'), relogA = src.indexOf("a = await relog(ctx, a, 'mk-a')");
  assert.ok(restart > 0 && relogA > restart, 'the restart comes first, then A relogs onto a fresh engine');
  srcMatch(src, /snapStand\(ctx, a, \{ x: FAR\.x \+ 120, y: FAR\.y, z: FAR\.z \}, FAR_CELL\);[\s\S]*castRecall\(ctx, a, markA\)/, 'A recalls standing on B\'s mark, to A\'s own');
  srcMatch(src, /castRecall\(ctx, b, markB\)/);
  // The row alone (a failed match on the whole file would print all of it).
  const row = readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').split('\n').find((l) => l.startsWith('| s1242 | '));
  assert.ok(row, 'JOURNEY.md has the s1242 row naming OT3-1030');
  srcMatch(row, /^\| s1242 \| s1242-mark-recall-per-character-restart\.mjs \|.*OT3-1030/);
});

test('s1242: the Mark round trip it stands on exists (PlayerMark -> doc.mark -> mp.setMark)', { skip }, () => {
  const lua = (f: string) => readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', f), 'utf8');
  const identity = lua('identity.lua');
  srcMatch(identity, /mp\.sendEvent\('PlayerMark'/, 'the client reports its Mark');
  srcMatch(identity, /pcall\(mp\.setMark, record\.mark\.cell/, 'the restore puts the Mark back');
  const ps = readFileSync(join(ROOT, 'server', 'src', 'core', 'playerstate.ts'), 'utf8');
  srcMatch(ps, /doc\.mark = [^;]*\{ cell, x, y, z(, rz)? \}/, 'the server stores the Mark on the character');
  const player = lua('player.lua');
  for (const h of ['learnspell', 'setskill', 'setmp', 'press', 'snapto', 'social', 'gvar']) assert.ok(player.includes(`'^${h}`), `player.lua parses no ${h}:`);
});

test('s1242 on the retail master: "mark" and "recall" are the Mark and Recall effects', { skip: skip || (MW ? false : 'no retail Morrowind.esm') }, async () => {
  const f = await morrowind();
  assert.deepEqual(f.spells.get('mark'), [60], 'mark is one Mark effect (60)');
  assert.deepEqual(f.spells.get('recall'), [61], 'recall is one Recall effect (61)');
});
