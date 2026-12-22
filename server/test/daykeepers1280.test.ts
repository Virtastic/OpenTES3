// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1280: with [sharing] scriptClasses off (the default) a player's game files only the values of the
// scripts the server names (OwnScripts). A script that keeps the day it last saw the player (the ring that counts the
// days of an expulsion from the Mages Guild) has to be among them, whatever ownLocalScripts says: not filed, the day
// is 0 at every login and the count starts again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { tmpDir } from './tmpdirs';
import { MW, ROOT } from './esmfacts';

/** The scripts a player's game is told to keep, on a server with the class table off. */
async function kept(t: test.TestContext, classes: Record<string, unknown>, sharing: Record<string, unknown> = {}): Promise<string[]> {
  const dir = tmpDir('dk-');
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify(classes));
  const before = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { sharing: { scriptClasses: false, ...sharing } } }).finally(() => {
    if (before === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = before;
  });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Avis');
  const ids = ((await a.waitEvent('OwnScripts', undefined, 5000)).value as { ids: unknown }).ids;
  return (Array.isArray(ids) ? ids : Object.values(ids as object)).map(String).sort();
}

const row = (run: string, why: string[], globalsRead: string[], attachedTo: string[]) => ({ run, why, attachedTo, analysis: { globalsRead } });
const CUT = {
  expelledmg: row('client', ['reads-player', 'story-global'], ['day', 'expmagesguild'], ['common_ring_01_mge']),
  ahnassiscript: row('client', ['reads-player'], ['day'], ['ahnassi']),
  pub_balmora_eight: row('client', ['story-global'], ['day', 'month'], ['dulnea ralaal']),
  barassscript: row('client', ['reads-player'], ['dayspassed'], ['active_assassin_unique']), // keeps a yes, and a running timer
  lookoutscript: row('client', ['reads-player'], ['gamehour'], ['fargoth']),
  colonytimer: row('client', ['reads-player', 'dialogue-started'], ['day'], []), // on no object: a global script, filed with those
  fraldscript: row('world', ['world-only'], ['day'], ['frald the white']),
};
const DAYS = ['ahnassiscript', 'expelledmg'];

test('finding 1280: a script that keeps the day is the character\'s own, also with script classes off', async (t) => {
  assert.deepEqual(await kept(t, CUT), [...DAYS, 'pub_balmora_eight']);
});

test('finding 1280: also where the operator\'s config names its own list', async (t) => {
  assert.deepEqual(await kept(t, CUT, { ownLocalScripts: ['pub_*'], personalDayCounters: false }), [...DAYS, 'pub_balmora_eight']);
});

test('finding 1280: every script of the retail game that notes the day on an object is named', { skip: MW ? false : 'no retail Data Files' }, async (t) => {
  const { scan } = await import(join(ROOT, 'server', 'tools', 'scan-quests.mjs'));
  const { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs'));
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f));
  const classes = scan(files).scriptClasses as Record<string, { attachedTo?: string[] }>;
  assert.deepEqual(classes.expelledmg?.attachedTo, ['common_ring_01_mge']);
  const texts = new Map<string, string>();
  for (const f of files) for (const r of readRecords(f)) if (r.type === 'SCPT') texts.set(zstr(sub(r, 'SCHD')!.subarray(0, 32)).toLowerCase(), zstr(sub(r, 'SCTX')));
  // Read from the text itself, not from the scanner: "set <own value> to Day".
  const notes = [...texts].filter(([id, text]) => /^[ \t]*set\s+\w+\s+to\s+\(?\s*day\s*\)?\s*(;.*)?$/im.test(text) && (classes[id]?.attachedTo?.length ?? 0) > 0).map(([id]) => id);
  for (const id of ['expelledmg', 'ahnassiscript', 'nibanimaesa', 'svenjathirsk', 'spymasterscript', 'colonyaenar', 'colonyhidar', 'waitoneday']) assert.ok(notes.includes(id), `${id} is not read from the game files`);
  assert.ok(notes.length >= 30, `${notes.length} scripts note the day`);
  const named = await kept(t, classes);
  assert.deepEqual(notes.filter((id) => !named.includes(id)), []);
});
