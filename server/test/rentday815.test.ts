// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 815: a room in the Winged Guar (Mournhold), rented once, was the player's for good. An innkeeper's
// script keeps the day of the rent in its own values. With the class table off the server keeps those per character
// only for the scripts [sharing] ownLocalScripts names, "pub_*" as shipped. Hession's is called HessionScript.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { ownLocalScriptIds } from '../src/core/content-table';
import { TestClient, tmpDataDir } from './helpers';
import { tmpDir } from './tmpdirs';
import { MW, ROOT } from './esmfacts';

const CLIENT = { run: 'client', why: ['story-global'] };

/** What a player's game is told to keep for its own character, on a server as shipped with the class table off. */
async function kept(t: import('node:test').TestContext, scripts: string[]): Promise<string[]> {
  const dir = tmpDir('pt-');
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify(Object.fromEntries(scripts.map((s) => [s, CLIENT]))));
  const before = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { sharing: { scriptClasses: false } } }).finally(() => {
    if (before === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = before;
  });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Avis');
  const ids = ((await a.waitEvent('OwnScripts', undefined, 5000)).value as { ids: unknown }).ids;
  return (Array.isArray(ids) ? ids : Object.values(ids as object)).map(String).sort();
}

test('finding 815: the Winged Guar\'s rent is the character\'s own, as every other inn\'s', async (t) => {
  assert.deepEqual(await kept(t, ['pub_balmora_eight', 'hessionscript', 'sleepers']), ['hessionscript', 'pub_balmora_eight']);
});

test('finding 815: every innkeeper of the retail game who counts the days of a rent is named', { skip: MW ? false : 'no retail Data Files' }, async (t) => {
  const { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs'));
  const keepers = new Set<string>();
  const texts = new Map<string, string>(), worn = new Set<string>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) {
    if (r.type === 'SCPT') texts.set(zstr(sub(r, 'SCHD')!.subarray(0, 32)).toLowerCase(), zstr(sub(r, 'SCTX')));
    if (r.type === 'NPC_' && sub(r, 'SCRI')) worn.add(zstr(sub(r, 'SCRI')).toLowerCase());
  }
  for (const [id, text] of texts) if (worn.has(id) && /^\s*short\s+rentday\b/im.test(text)) keepers.add(id);
  assert.ok(keepers.size >= 20, `${keepers.size} innkeepers found`);
  const named = await kept(t, [...keepers]);
  assert.deepEqual([...keepers].filter((k) => !named.includes(k)), []);
  assert.deepEqual(ownLocalScriptIds({ world: [], client: ['hessionscript'], both: [] }, []), [], 'an operator can still name none');
});
