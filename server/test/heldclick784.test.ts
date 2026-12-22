// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2151 (finding 784): Rigmor's letter (bk_bmtrial_unique) could not be picked up by the friend who was credited with
// finding it. Its script asks for the click only while BM_Trial is 20 to 49 and the pick-up writes 50, so after the
// credit the engine kept the click for a script that no longer asked. The letter is bound: nobody can hand it over.
// RefData's click functions are taken from the engine's source, compiled with the host c++ and played.
// Skips without openmw/ (the server image), a host compiler or the retail masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';
import { srcMatch } from './srcassert';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';

const ROOT = join(import.meta.dirname, '..', '..');
const APP = join(ROOT, 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const noSrc = existsSync(APP) ? false : 'openmw/ is not part of the server image';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Bloodmoon.esm')));
const noMw = MW ? false : 'no retail masters under play/mwdata';

const PLAY = String.raw`
struct RefData { unsigned mFlags = 0; bool activate(); bool onActivate(); bool activateByScript(); void releaseActivation(); };
FUNCTIONS
#include <cstdio>
static int failed = 0;
static void check(bool ok, const char* what) { std::printf("%s %s\n", ok ? "ok" : "FAIL", what); if (!ok) ++failed; }
/* RigNoteScript: asks between 20 and 49, picks up and writes 50. True = the item was picked up. */
static bool letter(RefData& r, int& stage) { if (stage >= 20 && stage < 50 && r.onActivate() && r.activateByScript()) { stage = 50; return true; } return false; }
int main()
{
    { RefData r; int stage = 45; letter(r, stage); check(!r.activate(), "the finder's click goes to the script"); check(letter(r, stage) && stage == 50, "which picks the letter up"); }
    { RefData r; int stage = 45; letter(r, stage); stage = 50; letter(r, stage); check(!r.activate(), "credited with 50, the friend's click is held");
      check(!letter(r, stage), "and nobody reads it"); r.releaseActivation(); letter(r, stage); check(r.activate(), "let go, the click picks the letter up"); }
    { RefData r; int stage = 20; letter(r, stage); r.releaseActivation(); letter(r, stage); check(!r.activate(), "a script that still asks has its click back");
      check(letter(r, stage), "and picks up as before"); }
    { RefData r; r.onActivate(); r.activate(); check(r.onActivate(), "the Bitter Cup read the click and asks: drink or pick up?"); r.releaseActivation();
      check(r.activateByScript(), "a stage that arrives meanwhile does not take the answer away"); }
    return failed;
}
`;

test('784: a click nobody asks for any more is let go; one that is asked for, or read, is not (host c++)',
  { skip: noSrc || (haveCxx ? false : `no host C++ compiler (${CXX})`) }, () => {
    const cpp = readFileSync(join(APP, 'mwworld', 'refdata.cpp'), 'utf8');
    const flags = /enum RefDataFlags\s*\{[^}]*\};/.exec(cpp)?.[0];
    const fns = ['bool RefData::activateByScript', 'void RefData::releaseActivation', 'bool RefData::activate', 'bool RefData::onActivate']
      .map((f) => new RegExp(`    ${f}\\(\\)\\n    \\{[\\s\\S]*?\\n    \\}\\n`).exec(cpp)?.[0]);
    assert.ok(flags && fns.every(Boolean), 'refdata.cpp has the four click functions');
    const dir = tmpDir('omw-click-');
    try {
      writeFileSync(join(dir, 'click.cpp'), PLAY.replace('FUNCTIONS', () => `${flags}\n${fns.join('\n')}`));
      const cc = spawnSync(CXX, ['-std=c++17', '-Wall', '-o', join(dir, 'click'), join(dir, 'click.cpp')], { encoding: 'utf8' });
      assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 3000)}`);
      const run = spawnSync(join(dir, 'click'), [], { encoding: 'utf8', timeout: 60_000 });
      assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-2000)}`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

test('784: the client asks for it, for loose items only', { skip: noSrc }, () => {
  srcMatch(readFileSync(join(APP, 'mwmp', 'luabindings.cpp'), 'utf8'),
    /api\["releaseItemActivations"\][\s\S]{0,600}isInCell\(\) && script\.second\.getClass\(\)\.isItem\(script\.second\)\)\s*script\.second\.getRefData\(\)\.releaseActivation\(\);/);
});

test('784: on the retail data the letter is the one item with such a script, it is bound, and a friend is credited past it', { skip: noMw }, async () => {
  const tool = async (f: string) => await import(join(import.meta.dirname, '..', 'tools', f)) as Record<string, (...a: unknown[]) => unknown>;
  const [sq, src, ca] = await Promise.all(['scan-quests.mjs', 'quest-item-sources.mjs', 'content-args.mjs'].map(tool));
  const files = ca!['defaultContentList']!(MW);
  const { items } = src!['questItemSources']!(files) as { items: Map<string, { needs: string[]; bound: boolean }> };
  const { scripts } = sq!['load']!(files) as { scripts: Map<string, string> };
  // OnActivate asked only under a journal ceiling: once the journal passes it, nobody asks.
  const ceiling = (text: string): boolean => {
    const open: string[] = [], asked: string[][] = [];
    for (const line of text.replace(/;.*$/gm, '').split(/\r?\n/).map((l) => l.trim())) {
      if (/^elseif\b/i.test(line)) open[open.length - 1] = line;
      else if (/^if\b/i.test(line)) open.push(line);
      if (/\bonactivate\b/i.test(line)) asked.push([...open]);
      if (/^endif\b/i.test(line)) open.pop();
    }
    return asked.length > 0 && asked.every((o) => o.some((c) => /getjournalindex[^)]*<\s*\d/i.test(c)));
  };
  const held = [...items].filter(([, x]) => x.needs.some((n) => n.startsWith('own script ') && ceiling(scripts.get(n.slice(11)) ?? ''))).map(([id]) => id);
  assert.deepEqual(held.filter((id) => id !== 'sc_lycanthropycure'), ['bk_bmtrial_unique']); // the scroll's is about the reader being a werewolf
  assert.equal(items.get('bk_bmtrial_unique')!.bound, true);
  assert.ok(items.get('bk_bmtrial_unique')!.needs.some((n) => /rigmor halfhand/.test(n)), 'Rigmor asks to see it');
  const s = creditServer(['finder', 'friend'], buildEffectTables(sq!['scan']!(files) as never) as never);
  for (const who of ['finder', 'friend']) s.setJournal(who, 'bm_trial', 45);
  assert.equal(s.write('finder', 'bm_trial', 50)['friend']!.stage, 50);
});
