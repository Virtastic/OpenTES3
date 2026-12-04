// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1244 sends the player who holds a propylon index through the propylon, and only that
// player. This pins, without a browser: the scenario's shape (its id alone, the managed peer, B
// refused before A goes, a relog and a restart that do not wait for puppets in an empty chamber, a
// JOURNEY.md row), and on the retail master (skipped without it) that the activator it uses stands
// in the chamber it starts in, runs a script that counts the index it gives and moves the Player to
// the chamber and spot it expects, and says the refusal text it waits for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's1244-propylon-two-players.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
interface S1244 { FROM: string; TO: string; PORT: string; INDEX: string; LANDING: { x: number; y: number; z: number }; NO_INDEX: RegExp; managedPeer: boolean }
const load = async () => await import(pathToFileURL(FILE).href) as S1244;

test('s1244: one scenario of that id, B refused before A goes, relog + restart without puppets, JOURNEY.md row', { skip }, async () => {
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => /^s1244-/.test(f)), ['s1244-propylon-two-players.mjs']);
  const s = await load();
  assert.equal(s.managedPeer, true);
  const src = readFileSync(FILE, 'utf8');
  const refused = src.indexOf('await usePort(ctx, b);'), aGoes = src.indexOf('await usePort(ctx, a);');
  assert.ok(refused > 0 && aGoes > refused, 'B (no index) tries first, then A');
  srcMatch(src, /restartAndRejoin\(ctx, \[a, b\], \{ puppets: false \}\)/, 'the chamber holds no actor: no puppet wait');
  const player = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'player.lua'), 'utf8');
  for (const h of ['activate', 'give', 'gvar', 'bot']) assert.ok(player.includes(`'^${h}`), `player.lua parses no ${h}:`);
  const row = readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').split('\n').find((l) => l.startsWith('| s1244 | '));
  assert.ok(row, 'JOURNEY.md has the s1244 row');
  srcMatch(row, /^\| s1244 \| s1244-propylon-two-players\.mjs \|.*OT3-1030/);
});

test('s1244 on the retail master: the propylon counts the index, moves the Player to the landing, and refuses in those words', { skip: skip || (MW ? false : 'no retail Morrowind.esm') }, async () => {
  const s = await load();
  const f = await morrowind();
  assert.ok(f.refs.some((r) => r.id === s.PORT && r.cell === s.FROM), `${s.PORT} does not stand in ${s.FROM}`);
  const script = f.scripts.get(f.activators.get(s.PORT) ?? '');
  assert.ok(script, `${s.PORT} runs no script`);
  srcMatch(script, /OnActivate\s*==\s*1/);
  srcMatch(script, new RegExp(`Player->GetItemCount,?\\s*"${s.INDEX}"\\s*>\\s*0`, 'i'), `the script does not count ${s.INDEX}`);
  const pc = /Player->PositionCell,?\s*(-?\d+),\s*(-?\d+),\s*(-?\d+),\s*-?\d+,\s*"([^"]+)"/i.exec(script);
  assert.ok(pc, 'the script moves no Player');
  assert.equal(pc[4], s.TO);
  assert.deepEqual([Number(pc[1]), Number(pc[2]), Number(pc[3])], [s.LANDING.x, s.LANDING.y, s.LANDING.z]);
  const box = /MessageBox\s+"([^"]+)"/.exec(script);
  assert.ok(box && s.NO_INDEX.test(box[1]!), `the refusal is ${box?.[1]}`);
  // OT3-1470: the refusal is a MessageBox with no buttons, which the engine shows as a transient
  // message, never an interactive box; the scenario must not wait for bot:msgbox to read it.
  assert.ok(!/MessageBox\s+"[^"]+"\s+"/.test(script), 'the refusal has buttons: it would be an interactive box');
  const src = readFileSync(FILE, 'utf8');
  srcNoMatch(src, /NO_INDEX\.test\(box/, 'the scenario waits for the plain refusal in bot:msgbox, which never shows it');
  assert.ok(f.refs.some((r) => r.cell === s.TO), `${s.TO} is no cell of Morrowind.esm`);
});
