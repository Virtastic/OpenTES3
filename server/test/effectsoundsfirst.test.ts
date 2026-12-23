// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 926 (OT3-2268): THE FIRST RAIN, THUNDER, DOOR OR SPELL OF A SESSION STOPPED THE GAME FOR ITS SOUND (live
// 2026-12: rainHVY.wav 1.5 s, thndr_far2.wav 0.6 s, a door 0.4 s, an alteration hit 0.4 s). Only the fill after the
// release fetched them, the small files first at a quarter of the line: 12 to 35 MB before thunder and rain.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PLAY = join(process.cwd(), '..', 'play');
const DATA = process.env.OMW_MWDATA || join(PLAY, 'mwdata');
const noPage = existsSync(join(PLAY, 'index.html')) ? false : 'play/ is not in this build context';
const noData = noPage || (existsSync(join(DATA, 'Morrowind.esm')) && existsSync(join(DATA, 'Sound')) ? false : 'no retail data');

/** Every sound file as the page mounts it, with its size. */
function sounds(): Map<string, number> {
  const out = new Map<string, number>();
  const walk = (dir: string, at: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(dir, e.name), `${at}/${e.name}`);
      else out.set(`${at}/${e.name}`, statSync(join(dir, e.name)).size);
    }
  };
  walk(join(DATA, 'Sound'), '/mwdata/Sound');
  return out;
}

/** Sound record id -> its file (TES3: tag, size, two flags, then subrecords); a later content file wins. */
function soundRecords(): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) if (existsSync(join(DATA, f))) addSounds(readFileSync(join(DATA, f)), out);
  return out;
}
function addSounds(b: Buffer, out: Map<string, string>) {
  for (let p = 0; p + 16 <= b.length;) {
    const size = b.readUInt32LE(p + 4);
    if (b.toString('latin1', p, p + 4) === 'SOUN') {
      let id = '';
      for (let q = p + 16; q < p + 16 + size;) {
        const n = b.readUInt32LE(q + 4), text = b.toString('latin1', q + 8, q + 8 + n).split('\0')[0]!;
        const tag = b.toString('latin1', q, q + 4);
        if (tag === 'NAME') id = text.toLowerCase();
        if (tag === 'FNAM') out.set(id, `/mwdata/Sound/${text.replaceAll('\\', '/')}`.toLowerCase());
        q += 8 + n;
      }
    }
    p += 16 + size;
  }
}

// Morrowind.ini's weather sounds (openmw.cfg fallback=Weather_*_Sound_ID*).
const WEATHER = ['rain', 'rain heavy', 'ashstorm', 'blight', 'bm blizzard', 'thunder0', 'thunder1', 'thunder2', 'thunder3'];

test('finding 926: the sounds of every weather, of doors, spells and items are fetched after the boot data, before the music', { skip: noData }, () => {
  const html = readFileSync(join(PLAY, 'index.html'), 'utf8');
  const calls = [...html.matchAll(/StreamFS\.prefetchPaths\(StreamFS\.mounted\((\/\^.*?\/i)\)\.map/g)].map((m) => vm.runInNewContext(m[1]!) as RegExp);
  const music = calls.findIndex((re) => re.test('/mwdata/Music/Explore/mx_explore_2.mp3'));
  assert.ok(music >= 0, 'the explore music is fetched');
  const early = calls.slice(0, music), named = (p: string) => early.some((re) => re.test(p));
  const records = soundRecords();
  const asked = [...WEATHER, 'door heavy open', 'alteration hit', 'item potion up'];
  assert.deepEqual(asked.filter((id) => !records.has(id)), [], 'the game has these records');
  assert.deepEqual(asked.filter((id) => !named(records.get(id)!)), [], 'not fetched before the music');
  const bytes = [...sounds()].reduce((n, [p, size]) => n + (named(p) ? size : 0), 0);
  assert.ok(bytes < 8.5e6, `${(bytes / 1e6).toFixed(1)} MB`);
});

// Finding 1768: the first blow of a session, and the first voice of a creature.
test('finding 1768: what a blow is heard by comes with them, the voices of the creatures in idle time', { skip: noData }, () => {
  const html = readFileSync(join(PLAY, 'index.html'), 'utf8');
  const calls = [...html.matchAll(/StreamFS\.prefetchPaths\(StreamFS\.mounted\((\/\^.*?\/i)\)\.map/g)].map((m) => vm.runInNewContext(m[1]!) as RegExp);
  const early = calls.slice(0, calls.findIndex((re) => re.test('/mwdata/Music/Explore/mx_explore_2.mp3')));
  const records = soundRecords();
  // By the names the engine plays them by (npc.cpp, creature.cpp, combat.cpp, player.cpp).
  const blow = ['miss', 'weapon swish', 'hand to hand hit', 'hand to hand hit 2', 'health damage', 'critical damage',
    'light armor hit', 'medium armor hit', 'heavy armor hit', 'drown', 'disarm trap', 'underwater', 'torch out'];
  assert.deepEqual(blow.filter((id) => !early.some((re) => re.test(records.get(id) ?? ''))), []);
  const m = /__omwPrefetch\(StreamFS\.mounted\((\/\^.*?\/i)\)\.map\(.{0,60}\)\.join\(String\.fromCharCode\(10\)\), 9\)/.exec(html);
  assert.ok(m, 'asked for as idle files, behind the others');
  const idle = vm.runInNewContext(m[1]!) as RegExp, voices = [...sounds()].filter(([p]) => idle.test(p));
  for (const id of ['rat moan', 'mudcrab roar', 'cliff racer scream', 'skeleton moan']) assert.ok(idle.test(records.get(id) ?? ''), `${id}: ${records.get(id)}`);
  assert.ok(voices.length > 150 && voices.reduce((n, [, z]) => n + z, 0) < 14e6, `${voices.length} files`);
});
