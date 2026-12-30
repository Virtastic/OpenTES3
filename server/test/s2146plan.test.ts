// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2146 judges findings 1081, 1087, 1088, 1089 and 1211, and OT3-2514, from what it saw. Good facts pass; each fault put back, and each
// "it never struck", fails under its own finding. And the names it takes hold of are still the page's and the engine's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { SCEN_DIR } from './esmfacts';

const FILE = join(SCEN_DIR, 's2146-saves-in-a-bad-storage.mjs'), PAGE = join(process.cwd(), '..', 'play', 'index.html');
const opts = { skip: !existsSync(FILE) || !existsSync(PAGE) };
interface Save { key: string; size: number; sum: string }
interface Plan { JUDGE: Record<string, (seen: any) => void>; CLAIMS: Record<string, string>; OLD: string[]; UNREADABLE: string; DELETED: string[]; REFUSE_AT: number; PIECES: number; PIECE: number; RELIEF: string; RELIEF_BYTES: number; FAULTS: string }

const plan = async () => await import(FILE) as Plan;
const quick: Save = { key: '/omwsp/demo/saves/player/Quicksave.omwsave', size: 91_000, sum: 'a1' };

test('s2146: each finding passes on a good run and fails on its own fault', opts, async () => {
  const p = await plan(), old = p.OLD.map((key, i): Save => ({ key, size: 5e6, sum: `o${i}` }));
  const all = [...old, quick], later = { ...quick, sum: 'b2' }, newest = { ...quick, sum: 'c3' };
  const good: Record<string, object[]> = {
    1089: [{ first: quick, struck: 1, after: all }],
    1081: [{ was: all, struck: 1, is: all, fault: 'open', told: [] }, { was: all, struck: 1, is: all, fault: 'unread', told: ['One save could not be read.'] }],
    1211: [{ lines: ['[boot] last run: end=player at 40 s'], end: 'player' }, { lines: ['[boot] last run: end=killed at 40 s'], end: 'killed' }],
    1087: [{ refused: true, before: later, game: newest, stored: [old[0], old[3], newest] }],
    1088: [{ before: later, game: newest, stored: [old[0], newest], had: p.PIECES * p.PIECE, left: 40 * p.PIECE }],
    251401: [{ packed: 2e6, taken: 1 }],
    251402: [{ before: later, game: newest, stored: [old[0], newest], had: p.RELIEF_BYTES, left: 0, files: p.PIECES * p.PIECE, filesLeft: p.PIECES * p.PIECE }],
  };
  assert.deepEqual(Object.keys(good).sort(), Object.keys(p.CLAIMS).sort(), 'every claim is judged');
  for (const [n, seen] of Object.entries(good)) for (const s of seen) p.JUDGE[n]!(s);
  const bad = (n: number, i: number, change: object, says: RegExp) => assert.throws(() => p.JUDGE[n]!({ ...good[n]![i], ...change }), says, `${n} ${JSON.stringify(change).slice(0, 80)}`);
  // the faults, as the builds before the fixes show them
  bad(1089, 0, { after: [...old, { ...quick, size: 28_000, sum: 'zz' }] }, /half a save took the place/);
  bad(1089, 0, { after: old }, /the quicksave is gone/);
  bad(1081, 0, { is: [] }, /cost saves/);
  bad(1081, 1, { is: all.filter((x) => x.key !== p.UNREADABLE) }, /cost saves/);
  bad(1081, 1, { told: [] }, /not told/);
  bad(1211, 0, { lines: ['[boot] last run: end=killed at 40 s'] }, /the page before was player/);
  bad(1211, 1, { lines: ['[boot] last run: end=player at 40 s'] }, /the page before was killed/);
  bad(1087, 0, { stored: [...old, later] }, /deleted by the player, is still stored/);
  bad(1087, 0, { stored: [old[0], old[3], later] }, /not stored/);
  bad(1088, 0, { stored: [old[0], later], left: p.PIECES * p.PIECE }, /not stored/);
  bad(251401, 0, { taken: 0 }, /the next start took none of them/);
  bad(251402, 0, { stored: [old[0], later], left: p.RELIEF_BYTES }, /not stored/);
  bad(251402, 0, { left: p.RELIEF_BYTES }, /did not give way first/);
  bad(251402, 0, { filesLeft: 40 * p.PIECE }, /the game files gave way/);
  // nothing was tested
  bad(251402, 0, { files: 0, filesLeft: 0 }, /nothing was tested/);
  bad(251402, 0, { had: 0 }, /nothing was tested/);
  bad(1089, 0, { struck: 0 }, /nothing was tested/);
  bad(1081, 0, { struck: 0 }, /nothing was tested/);
  bad(1081, 0, { was: [quick] }, /nothing to lose/);
  bad(1211, 0, { lines: [] }, /said nothing/);
  bad(1087, 0, { refused: false }, /nothing was tested/);
  bad(1088, 0, { had: 0 }, /nothing was tested/);
  bad(1088, 0, { left: p.PIECES * p.PIECE }, /nothing was tested/);
});

test('s2146: the faults parse, and strike at names the page still has', opts, async () => {
  const p = await plan(), page = readFileSync(PAGE, 'utf8');
  new vm.Script(p.FAULTS);
  assert.ok(p.OLD.includes(p.UNREADABLE) && p.DELETED.every((k) => p.OLD.includes(k) && k !== p.UNREADABLE), 'the unreadable save is not one of the deleted');
  for (const name of ['__omwSyncfs', '__omwSyncIdle', '/omwsp', 'could not be read', 'omw-note', 'last run', '__omwRunning'])
    assert.ok(page.includes(name), `play/index.html has no "${name}" any more`);
  const store = readFileSync(join(PAGE, '..', 'streamfs.js'), 'utf8');
  assert.ok(store.includes('sfs-chunks-v1'), 'the game files are kept under another name');
  assert.ok(store.includes(`'${p.RELIEF}'`), 'the relief is kept under another name');
  const engine = join(PAGE, '..', '..', 'openmw', 'components', 'resource', 'generatedmaps.cpp');
  if (existsSync(engine)) assert.ok(readFileSync(engine, 'utf8').includes('" kept from an earlier visit"'), 'the engine says it in other words');
});
