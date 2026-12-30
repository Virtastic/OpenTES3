// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2436: s2045 and s2046 judge friendly fire by what the sim peer says. This holds their readers (mp-scenarios/_sides.mjs)
// against the format strings of the scripts and the engine, and shows that each of them can fail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const LIB = join(ROOT, 'wasm-build', 'mp-scenarios', '_sides.mjs');
const COMBAT = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'combat.cpp');
const opts = existsSync(LIB) && existsSync(COMBAT) ? {} : { skip: 'wasm-build/ or openmw/ is not part of the server image' };
const lua = (f: string) => readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', f), 'utf8');
/** The script's own format string holding `has`, filled in. */
function said(file: string, has: string, ...args: (string | number)[]): string {
  const at = lua(file).split('\n').find((l) => l.includes(has) && l.includes('string.format('));
  assert.ok(at, `${file} no longer prints "${has}"`);
  const fmt = /string\.format\('((?:[^'\\]|\\.)*)'/.exec(at)![1]!.replaceAll("\\'", "'");
  let i = 0;
  const line = fmt.replace(/%(?:\.\d)?[sdf]/g, () => String(args[i++]));
  assert.equal(i, args.length, `${file}: "${fmt}"`);
  return line;
}

test('a blow between two of ours counts as landed unless the peer says it withheld it', opts, async () => {
  const { betweenOurs } = await import(LIB);
  const hit = (v: string, by: string, hp = 9) => said('companion.lua', '[mp] hit on peer:', v, by, 'true', hp, 'nil', 'melee');
  const ours = (r: string) => /^generated:|^scamp|^darvame/.test(r);
  const spared = said('companion.lua', '[mp] companion %s spared a hit from', 'scamp', 'Generated:0x2');
  const read = (...l: string[]) => { const r = betweenOurs(l, ours); return [r.arrived, r.landed.length]; };
  assert.deepEqual(read(hit('scamp', 'Generated:0x2')), [1, 1]);
  assert.deepEqual(read(hit('scamp', 'Generated:0x2'), hit('scamp', 'Generated:0x2', 4), spared), [2, 0], 'equal lines of one second come as one');
  assert.deepEqual(read(hit('scamp', 'Generated:0x3'), spared), [1, 1], "another's blow is not cleared by it");
  assert.deepEqual(read(spared, hit('scamp', 'Generated:0x2')), [1, 1], 'nor a later one');
  assert.deepEqual(read(hit('tanisie verethi', 'scamp'), hit('Generated:0x2', 'tanisie verethi')), [0, 0], 'the enemy, either way');
  assert.deepEqual(read(hit('darvame hleran', 'Generated:0x3'), said('companion.lua', 'withheld, fight forks', 'darvame hleran', 'Generated:0x3')), [1, 0]);
  assert.deepEqual(read(hit('Generated:0x1', 'Generated:0x2'), said('avatar.lua', 'hit vetoed', 1, 'pvp pair not listed', 'Generated:0x2', 2, '', 'false', 0)), [1, 0]);
});

test('spells: what reached the target, and what was refused there', opts, async () => {
  const { spellHits, refusedOn, passedBy } = await import(LIB);
  const reached = said('combat.lua', 'CombatSpellHit on peer: spell=%s net=%s ref=', 'cruel firebloom', 'nil', 'x', '-1,-9', 'scamp', 40);
  assert.deepEqual(spellHits([reached, reached.replace('scamp', 'scamp_x')], 'cruel firebloom', 'scamp'), [40]);
  assert.deepEqual(spellHits([reached], 'fireball', 'scamp'), []);
  const lines = [
    said('combat.lua', "withheld, another player\\'s companion", 'scamp', 'firedamage', 'cruel firebloom', '3.0'),
    said('combat.lua', '%s: spell from player %s withheld', 'scamp', 3, 'fight forks'),
    said('combat.lua', 'mind effect %s from player %s refused', 'command creature', 'commandcreature', 3, 'scamp', "another player's companion"),
  ];
  assert.equal(refusedOn(lines, 'scamp', 3), 3);
  assert.equal(refusedOn(lines, 'scamp', 1) + refusedOn(lines, 'skeleton', 3), 0);
  const src = readFileSync(COMBAT, 'utf8');
  assert.match(src, /"\[mp\] avatar swing found nothing: "/);
  assert.match(src, /"spared"/);
  // As combat.cpp writes it (r-s2046b): a player's body without quotes, everybody else in them.
  const swing = '[mp] avatar swing found nothing: 2 in range, "scamp_summon"@72:reach Generated:0x10@64:spared by=#3';
  assert.equal(passedBy([swing, swing.replace('#3', '#31'), swing.replace('spared', 'angle')], 3), 1);
  assert.equal(passedBy([swing.replace('spared', 'phase')], 3), 1, 'a stranger in another copy of the place');
  assert.equal(passedBy([swing.replace('spared', 'angle').replace('reach', 'phase')], 3), 0, 'a creature passed by is no player');
});

test('nobody lost health: a missing reading is not a pass', opts, async () => {
  const { unhurt } = await import(LIB);
  unhurt({ A: 100, scamp: 40 }, { A: 100, scamp: 40 });
  assert.throws(() => unhurt({ A: 100 }, { A: 91 }), /A lost health: 100 -> 91/);
  assert.throws(() => unhurt({ A: null }, { A: 91 }), /no health to compare/);
  assert.throws(() => unhurt({ A: 100 }, { A: null }), /is gone/);
});

test('the server says of a refused spell between players what s2046 asks for', opts, () => {
  assert.match(readFileSync(join(ROOT, 'server', 'src', 'plugins', 'builtin', 'pvp.ts'), 'utf8'), /'pvp\.blocked', \{ attacker: attacker\.name, victimId, name, why \}/);
});
