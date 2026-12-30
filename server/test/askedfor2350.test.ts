// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2350: two friends on one errand put their finds together, and whoever asked for exactly so many said nothing about it any more.
// openmw/apps/openmw/mwmp/askedfor.hpp is compiled with the host c++; its table is held against the retail files, and the wiring check pins where
// the dialogue asks it.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..'), ENGINE = join(ROOT, 'openmw', 'apps', 'openmw'), MWMP = join(ENGINE, 'mwmp');
const here = existsSync(join(MWMP, 'puppets.cpp'));
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Bloodmoon.esm')));

const DRIVER = `
#include "askedfor.hpp"
#include <cstdio>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    using MWMP::countedByLine;
    CHECK(countedByLine("Exquisite_Shirt_01_Rasha", 10) == 5); // both friends' shirts
    CHECK(countedByLine("exquisite_shirt_01_rasha", 6) == 5);
    CHECK(countedByLine("exquisite_shirt_01_rasha", 5) == 5);
    CHECK(countedByLine("exquisite_shirt_01_rasha", 4) == 4); // still one short
    CHECK(countedByLine("ingred_guar_hide_girith", 11) == 10);
    CHECK(countedByLine("ingred_innocent_heart", 2) == 1);
    CHECK(countedByLine("ingred_innocent_heart", 0) == 0);
    CHECK(countedByLine("bk_playscript", 3) == 1);
    CHECK(countedByLine("bk_bm_stockcert", 2) == 1);
    CHECK(countedByLine("miner's pick", 6) == 6); // a line for each number
    CHECK(countedByLine("bk_bm_stockcert_2", 2) == 2);
    CHECK(countedByLine("gold_001", 70000) == 70000);
    CHECK(countedByLine("", 3) == 3);
    return failed;
}
`;

test('2350: a surplus of the five things is not counted by a line', here && haveCxx ? {} : { skip: 'no engine tree or no host compiler' }, () => {
  const dir = tmpDir('askedfor-');
  try {
    writeFileSync(join(dir, 'd.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', MWMP, join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout.slice(0, 2000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('2350: the dialogue asks it, on a player\'s page only', here ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  assert.match(readFileSync(join(ENGINE, 'mwdialogue', 'filter.cpp'), 'utf8'),
    /case ESM::DialogueCondition::Function_Item:[\s\S]{0,600}MWMP::isClient\(\) \? MWMP::countedByLine\(select\.getId\(\)\.toString\(\), count\) : count;/);
});

/** Every number the retail lines ask of a thing in the player's pack: id -> [comparison, number]. */
function asked(file: string, out: Map<string, [string, number][]>): void {
  const d = readFileSync(file);
  for (let i = 0; i < d.length;) {
    const size = d.readUInt32LE(i + 4), end = i + 16 + size;
    if (d.toString('latin1', i, i + 4) === 'INFO') {
      let cond: string | undefined;
      for (let j = i + 16; j < end;) {
        const tag = d.toString('latin1', j, j + 4), n = d.readUInt32LE(j + 4);
        if (tag === 'SCVR') cond = d.toString('latin1', j + 8, j + 8 + n);
        else if (cond !== undefined && (tag === 'INTV' || tag === 'FLTV')) {
          if (cond[1] === '5') {
            const id = cond.slice(5).replace(/\0.*$/s, '').toLowerCase(), op = ['=', '!=', '>', '>=', '<', '<='][Number(cond[4])]!;
            if (!out.has(id)) out.set(id, []);
            out.get(id)!.push([op, tag === 'INTV' ? d.readInt32LE(j + 8) : d.readFloatLE(j + 8)]);
          }
          cond = undefined;
        }
        j += 8 + n;
      }
    }
    i = end;
  }
}
test('2350: no retail line asks more of the five than the table says, and each has one that asks for exactly that', { skip: here && MW ? false : 'no engine tree or no retail files' }, () => {
  const rows = [...readFileSync(join(MWMP, 'askedfor.hpp'), 'utf8').matchAll(/\{ "([^"]+)", (\d+) \}/g)].map((m) => [m[1]!, Number(m[2])] as const);
  assert.equal(rows.length, 5);
  const out = new Map<string, [string, number][]>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) asked(join(MW!, f), out);
  for (const [id, n] of rows) {
    const a = out.get(id) ?? [];
    assert.ok(a.some(([op, v]) => op === '=' && v === n), `${id}: exactly ${n}`);
    // With the count held at n every line answers as it does for any number above n, but the ones that want exactly n.
    // "Not n", "at most n" and "more than n" do tell n from a surplus; "less than n" and "at least n" do not.
    assert.deepEqual(a.filter(([op, v]) => (op === '=' || op === '>=' || op === '<' ? v > n : v >= n)), [], id);
  }
});
