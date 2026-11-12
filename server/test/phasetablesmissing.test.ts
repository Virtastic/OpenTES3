// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: an image built without the phase tables must say so at boot, not degrade silently.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContentTable, PHASE_TABLE_FILES } from '../src/core/content-table';
import { onLog } from '../src/log';

async function eventsOf(phaseDir: string): Promise<{ level: string; event: string; missing?: unknown }[]> {
  const seen: { level: string; event: string; missing?: unknown }[] = [];
  const off = onLog((e) => { if (String(e.event).startsWith('content_table.phase_tables')) seen.push(e as never); });
  try { await ContentTable.load(mkdtempSync(join(tmpdir(), 'ct-')), phaseDir); } finally { off(); }
  return seen;
}

test('no phase tables at all is an error naming every file', async () => {
  const seen = await eventsOf(mkdtempSync(join(tmpdir(), 'pt-none-')));
  assert.equal(seen.length, 1);
  assert.equal(seen[0]!.level, 'error');
  assert.equal(seen[0]!.event, 'content_table.phase_tables_missing');
  assert.deepEqual(seen[0]!.missing, [...PHASE_TABLE_FILES]);
});

test('a partial set is a warning naming what is missing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pt-part-'));
  writeFileSync(join(dir, 'phase-refs.json'), '{}');
  const seen = await eventsOf(dir);
  assert.equal(seen.length, 1);
  assert.equal(seen[0]!.event, 'content_table.phase_tables_incomplete');
  assert.ok(!(seen[0]!.missing as string[]).includes('phase-refs.json'));
});

test('a full set says nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pt-full-'));
  for (const f of PHASE_TABLE_FILES) writeFileSync(join(dir, f), '{}');
  assert.deepEqual(await eventsOf(dir), []);
});
