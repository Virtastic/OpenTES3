// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2053: "[sfs] slow read Morrowind.bsa@262MB ... in=a,b,c" named the first three files of the 2 MB piece, in
// the archive's own order, whatever the game had been reading in it. The file read now comes first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { SFS, bsa, game, skip } from './streamfsgame';

test('OT3-2053: a slow read names the file that was read first', { skip }, async () => {
  const files = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((n) => [`textures/${n}.dds`, new Uint8Array(100)]));
  const arch = bsa(files), data = arch.length - 500;
  const g = game({ 'Morrowind.bsa': arch });
  await g.SF.preload([{ path: '/mwdata/Morrowind.bsa', offs: [0] }]);
  const inside = (pos?: number) => [...g.SF.entriesAt('Morrowind.bsa', 0, 3, pos)];
  assert.deepEqual(inside(), ['(directory)', 'textures/a.dds', 'textures/b.dds']);
  assert.deepEqual(inside(data + 350), ['textures/d.dds', '(directory)', 'textures/a.dds']);
  assert.deepEqual(inside(5), inside(), 'the archive\'s own table: no file');
  // The position goes from the read to the line.
  const src = readFileSync(SFS, 'utf8'), html = join(SFS, '..', 'index.html');
  srcMatch(src, /fetchChunkSync\(src, keyPrefix \+ ':' \+ cs, cs, ce, size, pos, length - done\)/);
  srcMatch(src, /__omwSlowRead\([^\n]*, start, Math\.round\(waited\), named, pos\)/);
  if (existsSync(html)) srcMatch(readFileSync(html, 'utf8'), /entriesAt\(file, off, 3, pos\)/);
});
