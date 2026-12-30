// OT3-3483 (finding 2581): VELANDA OMANI ASKED FOR THE FORGED LAND DEED AND OFFERED NO ANSWER. The first text of her
// Choice line closes with an apostrophe where a quotation mark belongs, and the compiler drops a result it cannot read.
// The engine puts that one line right in memory when the content is loaded (mwmp/mendedlines.hpp).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';
import { creditServer } from './creditserver';
import { buildEffectTables, type EffectTables } from '../src/phase/effectcheck';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const MWMP = join(APP, 'mwmp');
const CXX = process.env.CXX || 'c++';
const cxx = !existsSync(join(MWMP, 'openmenu.hpp')) ? { skip: 'openmw/ is not part of the server image' }
  : spawnSync(CXX, ['--version']).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};
const MW = process.env.OMW_MWDATA;
const retail = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? {} : { skip: 'no retail masters (OMW_MWDATA)' };

const TOPIC = 'forged land deed', LINE = '2535878202473527910';
const AS_SHIPPED = 'Choice "Give her the land deed\' 1 "Keep the land deed" 2';
const MENDED = 'Choice "Give her the land deed" 1 "Keep the land deed" 2';

// Without the header the engine reads the line as it stands, so this shows what the player is offered before and after.
const DRIVER = `
#include <cstdio>
#include <string>
#include "openmenu.hpp"
#if __has_include("mendedlines.hpp")
#include "mendedlines.hpp"
#else
namespace MWMP { inline std::string_view mendedResult(std::string_view, std::string_view) { return {}; } }
#endif
int main(int argc, char** argv)
{
    std::string script = argv[2];
    if (const std::string_view mended = MWMP::mendedResult(argv[1], script); !mended.empty())
        script = mended;
    std::printf("%s\\n", script.c_str());
    for (const int v : MWMP::choiceValuesOf(MWMP::choiceLinesOf(script)))
        std::printf("%d\\n", v);
}
`;

test('finding 2581: her line offers both answers, and no other line is touched', cxx, () => {
  const dir = tmpDir('velanda-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Werror', '-I', MWMP, join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const read = (info: string, script: string): string[] => spawnSync(bin, [info, script], { encoding: 'utf8' }).stdout.trimEnd().split('\n');
    assert.deepEqual(read(LINE, AS_SHIPPED), [MENDED, '1', '2'], 'give it, or keep it');
    assert.deepEqual(read(LINE, MENDED), [MENDED, '1', '2'], 'a plugin has mended it already');
    const own = 'Choice "Give it back" 1 "No" 2 "Say nothing" 3';
    assert.deepEqual(read(LINE, own), [own, '1', '2', '3'], 'a plugin has written it anew');
    assert.equal(read('1', AS_SHIPPED)[0], AS_SHIPPED, 'another line');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 2581: the engine does it where the topics are put together', cxx, () => {
  const store = readFileSync(join(APP, 'mwworld', 'store.cpp'), 'utf8');
  const setUp = store.slice(store.indexOf('void Store<ESM::Dialogue>::setUp()'), store.indexOf('Store<ESM::Dialogue>::search('));
  assert.match(setUp, /dial\.setUp\(\);[\s\S]*mendedResult\([\s\S]*mResultScript = mended/);
});

// Since the line is mended somebody can stand at 30, so a friend must not be handed it: their journal said that they had
// given the deed back, and as somebody with another answer they then missed the credit for 50 or 55.
const DEED = 'tg_ss_generosity2';
const apart = (tables: EffectTables): void => {
  const s = creditServer(['w', 'f'], tables);
  s.setJournal('w', DEED, 10); s.setJournal('f', DEED, 10);
  assert.equal(s.write('w', DEED, 30).f!.stage, 10, 'the writer gives it back, the friend has not');
  const got = s.write('f', DEED, 50);
  assert.deepEqual([got.f!.stage, got.w!.stage], [50, 30], 'the friend takes theirs to Indrele, the writer has given it away');
  for (const thanks of [50, 55]) {
    const both = creditServer(['w', 'f', 'g'], tables);
    for (const l of ['w', 'f', 'g']) both.setJournal(l, DEED, 10);
    both.write('g', DEED, 30);
    assert.equal(both.write('w', DEED, thanks).f!.stage, thanks, `${thanks} is for both, also after a third has given one back`);
  }
};

test('finding 2581: who gives the deed back does it for themselves alone', async () => {
  const { SLIP_STAGES } = await import('../tools/scan-quests.mjs' as string) as { SLIP_STAGES: Record<string, number[]> };
  // The row as the scanner writes it: 100 ends the quest, and 30, 50 and 55 are the answers.
  apart(buildEffectTables({ stages: {} } as never, { [DEED]: { stages: [10, 30, 50, 55, 100], branches: [100], choices: [[30, 50, 55]], slips: SLIP_STAGES[DEED] } } as never));
});

test('finding 2581 on the retail masters: and with the tables of the real files', retail, async () => {
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { refEffects: unknown; quests: Record<string, Record<string, unknown>> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const t = scan(defaultContentList(MW!)), row = Object.entries(t.quests).find(([q]) => q.toLowerCase() === DEED)![1];
  assert.deepEqual([row.branches, row.choices, row.slips], [[100], [[30, 50, 55]], [30]], 'the row the test above writes by hand');
  apart(buildEffectTables(t.refEffects as never, t.quests as never));
});

type Infos = Map<string, { result?: string }>;
const loaded = async () => {
  const { loadDialogue, answer } = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => { dials: Map<string, { infos: Infos }> };
    answer: (db: unknown, q: unknown) => { info: string | null; result?: string } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  return { answer, db: loadDialogue(defaultContentList(MW!)) };
};

test('finding 2581 on the retail masters: it is the line she says, its answers are there, and it is the only one of its kind', retail, async () => {
  const { answer, db } = await loaded();
  const ask = (stage: number, choice?: number) => answer(db, { npc: 'velanda omani', topic: TOPIC,
    state: { journal: { tg_ss_generosity2: stage }, items: { bk_indreledeed: 1 }, choice } });
  assert.deepEqual([ask(10).info, ask(10).result], [LINE, AS_SHIPPED]);
  assert.match(ask(10, 1).result ?? '', /journal tg_ss_generosity2 30[\s\S]*player->removeitem bk_indreledeed 1[\s\S]*additem bk_indreledeed 1/i, 'given back');
  assert.doesNotMatch(ask(10, 2).result ?? '', /journal|removeitem/i, 'kept');
  const open: string[] = [];
  for (const d of db.dials.values()) for (const [id, i] of d.infos)
    for (const l of (i.result ?? '').split(/\r\n|\r|\n/)) if ((l.split('"').length - 1) % 2 === 1 && (l.split(';')[0]!.split('"').length - 1) % 2 === 1) open.push(id);
  assert.deepEqual(open, [LINE]);
});
