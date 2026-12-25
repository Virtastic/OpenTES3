// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (sp-with-friends 1874): A SPELL THAT COSTS NOTHING IS PAID FOR. The Khajiit's Eye of Night is a spell, not a
// power, with the cost 0 on its record: no magicka is spent, and the cast check counted every use as "unpaid".
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { castCheck, UNPAID_WINDOW_MS } from '../src/core/castcheck';
import { metrics } from '../src/metrics';
import type { Player } from '../src/core/players';
import { tmpDataDir } from './helpers';

test('Eye of Night is not counted as unpaid; a spell with a cost is', async (t) => {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ spells: {
    'eye of night': { mag: 50, dur: 30, t: 0, free: true }, fireball: { mag: 20, dur: 1, t: 0 }, 'ancestor guardian': { mag: 50, dur: 60, t: 5 } } }));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const unpaid = () => metrics.castCheck.get({ kind: 'unpaid' }) ?? 0;
  const p = { id: 1, name: 'Cat' } as unknown as Player;
  const before = unpaid();
  castCheck.noteCast(p, 'Eye of Night', 1_000);
  castCheck.noteCast(p, 'Ancestor Guardian', 1_000);
  castCheck.sweep(p, 1_001 + UNPAID_WINDOW_MS);
  assert.equal(unpaid() - before, 0);
  castCheck.noteCast(p, 'Fireball', 20_000);
  castCheck.sweep(p, 20_001 + UNPAID_WINDOW_MS);
  assert.equal(unpaid() - before, 1);
});

const MW = process.env['OMW_MWDATA'];
test('on the retail files: it is free, an ordinary spell is not', { skip: MW === undefined || !existsSync(join(MW, 'Morrowind.esm')) }, () => {
  const out = join(tmpDataDir(), 'content-table.json');
  execFileSync(process.execPath, [join(import.meta.dirname, '..', 'tools', 'gen-content-table.mjs'), '--out', out, join(MW!, 'Morrowind.esm')], { stdio: 'ignore' });
  const { spells } = JSON.parse(readFileSync(out, 'utf8')) as { spells: Record<string, { free?: boolean }> };
  assert.equal(spells['eye of night']?.free, true);
  assert.equal(spells['fireball']?.free, undefined);
});
