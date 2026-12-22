// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 813 (OT3-2324): FROM EVERY ROOM A PLAYER CAN STAND IN, IS THERE A WAY OUT? A friend's
// invitation or a party's Follow takes a player into rooms that their own story has not opened. In Raven Rock
// the inside of the door is hidden by the visitor's own ColonyState, so the Bar, the Factor's Estate and the
// mine had no way out for them. The first half plays the rule (mwmp/roomexit.hpp, host c++). The second reads
// every interior of the three masters and names each room whose way out is not a plain door. Skips without
// openmw/, a host compiler or the masters.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { entersSealedPlace } from '../src/core/questplace';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const MWMP = join(APP, 'mwmp');
const CXX = process.env.CXX || 'c++';
const src = existsSync(APP) ? {} : { skip: 'openmw/ is not part of the server image' };
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;

test('813: a room of Raven Rock keeps a way out at every stage, for a guest too, and when the party ends (host c++)',
  !existsSync(APP) ? src : haveCxx ? {} : { skip: `no host C++ compiler (${CXX})` }, () => {
    assert.ok(existsSync(join(MWMP, 'roomexit.hpp')), 'mwmp/roomexit.hpp is missing: a script hides the last door of the room');
    const out = tmpDir('omw-roomexit-');
    try {
      const exe = join(out, 'roomexit_test');
      const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, join(MWMP, 'test', 'roomexit_test.cpp')], { encoding: 'utf8' });
      assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
      const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
      assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
      srcMatch(run.stdout, /\d+ checks, 0 failed/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

test('813: a script\'s Disable asks it first, online only, by the character\'s own world', src, () => {
  const misc = readFileSync(join(APP, 'mwscript', 'miscextensions.cpp'), 'utf8');
  srcMatch(misc.slice(misc.indexOf('class OpDisable ')), /if \(MWMP::keepsWayOut\(ptr\)\)[^\n]*\n\s*return;\n\s*if \(MWMP::viewHeldToggle\(ptr, false\)\)/);
  const cpp = readFileSync(join(MWMP, 'puppets.cpp'), 'utf8');
  const fn = cpp.slice(cpp.indexOf('bool keepsWayOut('));
  srcMatch(fn.slice(0, 400), /if \(!isClient\(\)/);
  srcMatch(fn.slice(0, 2000), /viewHolds\(\)\.own\(/);
});

// ---- the retail rooms -------------------------------------------------------------------------------
interface Door { from: string; to: string; id: string; script: string; locked: boolean }
interface World { rooms: Set<string>; doors: Door[]; scripts: Map<string, string> }
const OUT = 'outside';

async function retail(): Promise<World> {
  type Rec = { type: string; subs: [string, Buffer][] };
  const { readRecords, sub, zstr } = await import(join(import.meta.dirname, '..', 'tools', 'esm-reader.mjs')) as
    { readRecords(f: string): Iterable<Rec>; sub(r: Rec, k: string): Buffer | undefined; zstr(b?: Buffer): string };
  const scripts = new Map<string, string>(), scriptOf = new Map<string, string>(), rooms = new Set<string>();
  const refs = new Map<string, { from: string; id: string; to?: string; lock: number; gone: boolean }>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) {
    if (r.type === 'SCPT') scripts.set(zstr(sub(r, 'SCHD')!.subarray(0, 32)).toLowerCase(), zstr(sub(r, 'SCTX')).replace(/;.*/g, '').toLowerCase());
    else if (r.type === 'DOOR') scriptOf.set(zstr(sub(r, 'NAME')).toLowerCase(), zstr(sub(r, 'SCRI')).toLowerCase());
    if (r.type !== 'CELL') continue;
    const data = sub(r, 'DATA')!;
    const from = (data.readUInt32LE(0) & 1) === 1 ? zstr(sub(r, 'NAME')).toLowerCase() : OUT;
    if (from !== OUT) rooms.add(from);
    let cur: { from: string; id: string; to?: string; lock: number; gone: boolean } | undefined;
    for (const [k, v] of r.subs) {
      if (k === 'FRMR') {
        const n = v.readUInt32LE(0); // the high byte: 0 = this file, 1 = its first master (Morrowind.esm)
        const key = `${n >>> 24 ? 'Morrowind.esm' : f}:${n & 0xffffff}`;
        cur = refs.get(key);
        if (!cur) refs.set(key, cur = { from, id: '', lock: 0, gone: false });
        cur.from = from;
      } else if (!cur) continue;
      else if (k === 'NAME') cur.id = zstr(v).toLowerCase();
      else if (k === 'DODT') cur.to = OUT;
      else if (k === 'DNAM') cur.to = zstr(v).toLowerCase();
      else if (k === 'FLTV') cur.lock = v.readInt32LE(0);
      else if (k === 'DELE') cur.gone = true;
    }
  }
  const doors = [...refs.values()].filter((r) => r.to !== undefined && !r.gone)
    .map((r) => ({ from: r.from, to: r.to!, id: r.id, script: scriptOf.get(r.id) ?? '', locked: r.lock > 0 }));
  return { rooms, doors, scripts };
}

/** The rooms from which walking through the doors `ok` allows never leads outside. The city of Mournhold is
 *  a set of interiors: its squares count as outside (the guild guide there takes you home). */
function shut(w: World, ok: (d: Door) => boolean): string[] {
  const free = new Set([OUT, 'mournhold, temple courtyard', 'mournhold, plaza brindisi dorom']);
  for (let more = true; more;) {
    more = false;
    for (const d of w.doors) if (!free.has(d.from) && free.has(d.to) && ok(d)) { free.add(d.from); more = true; }
  }
  return [...w.rooms].filter((c) => !free.has(c)).sort();
}

/** No door leads out. Everybody who gets in there was put there by a quest's script. */
const BY_SCRIPT = {
  'magas volar': 'the amulet takes them back (findings 691, 809)',
  'solstheim, mortrag glacier: entry': 'Hircine sends them home; a quest place, /stuck stays in it (692, 808)',
  'solstheim, mortrag glacier: outer ring': 'the same', 'solstheim, mortrag glacier: inner ring': 'the same',
  "solstheim, mortrag glacier: huntsman's hall": 'the same',
  ...Object.fromEntries(['central gearworks', 'chamber of sohleh', 'dome of kasia', 'dome of serlyn', 'dome of sotha sil', 'dome of the imperfect',
    'dome of udok', 'hall of delirium', 'hall of mileitho', 'hall of sallaemu', 'hall of theuda', 'inner flooded halls', 'outer flooded halls']
    .map((c) => [`sotha sil, ${c}`, 'the Mazed Band, once Almalexia is dead; a quest place (692)'])),
};
/** Left over in the files: no door, script or line of dialogue leads into them. */
const UNUSED = ['character stuff wonderland', 'clutter warehouse - everything must go!', 'draugr test', "ken's test hole", "mark's script testing cell",
  "mark's vampire test cell", 'mournhold', 'mournhold temple', 'mournhold, royal palace', 'redoran interior', 'redoran interior2', 'solstheim',
  'sotha sil,', 'toddtest', 'vor lair, chambers of alta vor', 'vor lair, interior'];
/** Every way out passes a door with a script on it. */
const SCRIPTED = {
  'imperial prison ship': 'the start of the game',
  "bamz-amschend, king's walk": 'a crawl space: the script asks yes or no', 'bamz-amschend, passage of the walker': 'the same',
  'bamz-amschend, skybreak gallery': 'the same', 'norenen-dur': 'the same', 'norenen-dur, basilica of divine whispers': 'the same',
  'norenen-dur, citadel of myn dhrur': 'the same', 'norenen-dur, the grand stair': 'the same', 'norenen-dur, the teeth that gnash': 'the same',
  'norenen-dur, the wailingdelve': 'the same',
  'mournhold, royal palace throne room': 'barred for the duellist until Karrod yields: strike him (703)',
  "mournhold, royal palace: barenziah's chambers": 'sealed for whoever has the assassins at 85, until the three are dead',
  'raven rock, bar': 'finding 813', "raven rock, factor's estate": 'finding 813', 'raven rock, mine entrance': 'finding 813',
  'raven rock, mine': 'through the entrance', 'raven rock, abandoned mine shaft': 'through the mine',
};
const noData = { skip: MW === undefined || !existsSync(join(MW, 'Tribunal.esm')) || !existsSync(join(MW, 'Bloodmoon.esm')) };
const same = (got: string[], want: string[], what: string): void => {
  const g = new Set(got), w = new Set(want);
  assert.equal(got.filter((c) => !w.has(c)).join(' | '), '', `${what}: not on the list`);
  assert.equal(want.filter((c) => !g.has(c)).join(' | '), '', `${what}: on the list, and has a way out`);
};

test('813: every interior of the game: the rooms whose way out is no plain door are known, one by one (retail)', noData, async () => {
  const w = await retail();
  assert.ok(w.rooms.size > 1200, `${w.rooms.size} rooms read`);
  const none = shut(w, () => true);
  same(none, [...Object.keys(BY_SCRIPT), ...UNUSED], 'no door leads out');
  for (const c of Object.keys(BY_SCRIPT)) assert.ok(entersSealedPlace(OUT, c), `${c}: nobody is brought along into it (finding 814)`);
  for (const c of UNUSED) assert.equal(w.doors.filter((d) => d.to === c && d.from !== c).length, 0, `${c}: a door leads in`);
  const scripted = shut(w, (d) => d.script === '');
  same(scripted.filter((c) => !none.includes(c)), Object.keys(SCRIPTED), 'only a scripted door leads out');
  // The captain's body in the lower level has the key; the lock is the original's, and /stuck leads out.
  same(shut(w, (d) => d.script === '' && !d.locked).filter((c) => !scripted.includes(c)), ['prelude shipwreck, cabin'], 'only a locked door leads out');
});

test('813: the doors out of a room that a script hides are Raven Rock\'s five, and the rule covers each (retail)', noData, async () => {
  const w = await retail();
  const hides = (s: string): boolean => /^\s*(disable|setdelete)\b/m.test(w.scripts.get(s) ?? '');
  const hidden = w.doors.filter((d) => d.from !== OUT && d.script && hides(d.script));
  assert.deepEqual(hidden.map((d) => `${d.from}: ${d.script} -> ${d.to}`).sort(), [
    'mournhold, plaza brindisi dorom: fab_attack_enable2 -> bamz-amschend, hearthfire hall', // a way in, not out
    'raven rock, bar: colony_e_2_f -> outside',
    "raven rock, factor's estate: colonyfactor1_final -> outside",
    "raven rock, factor's estate: colonyfactor2_final -> outside",
    "raven rock, factor's estate: colonyfactor3_final -> outside",
    'raven rock, mine entrance: colonyminedoor -> outside',
  ]);
});
