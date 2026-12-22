// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 605: "how many?" is asked while the world goes on. The pack can change before the answer, and the
// window that asked can be closed (a death, a killed merchant, a guard). The answer must be about the stack
// that was picked, and a question nobody can use any more must go with its window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(process.cwd(), '..');
const GUI = join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui');
const engine = existsSync(join(GUI, 'countdialog.cpp')) ? false : 'openmw/ is not in this build context';
const skip = engine || (spawnSync('g++', ['--version'], { stdio: 'ignore' }).status !== 0 ? 'no host g++' : false);
const read = (f: string): string => readFileSync(join(GUI, f), 'utf8');
/** One member function, from its head to the next one. */
const fn = (src: string, head: string): string => {
  const at = src.indexOf(head);
  assert.ok(at >= 0, `${head} is gone`);
  return src.slice(at, src.indexOf('\n    }\n', at));
};

const CPP = `
#include <apps/openmw/mwgui/pickedstack.hpp>
#include <cstdio>
#include <vector>
struct Item { int mBase; std::size_t mCount; };
struct Pack {
  std::vector<Item> rows;
  Item getItem(int i) { return rows.at(i); }
  std::size_t getItemCount() { return rows.size(); }
};
int main() {
  Pack pack{ { { 1, 3 }, { 2, 1 }, { 3, 40 } } }; // potions, a ring, 40 arrows
  MWGui::PickedStack<int> picked; std::size_t n = 40;
  picked.set(pack.getItem(2).mBase);
  pack.rows.insert(pack.rows.begin(), { 9, 1 }); // a friend's quest step gives an item: every row moves
  const int moved = picked.find(pack, n); std::printf("%d %zu ", pack.getItem(moved).mBase, n);
  pack.rows[3].mCount = 12;                       // part of the stack went meanwhile
  picked.find(pack, n); std::printf("%zu ", n);
  pack.rows.pop_back();                           // all of it went
  std::printf("%d\\n", picked.find(pack, n));
}`;

test('the answer is about the stack that was picked, wherever its row is now', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'picked-'));
  try {
    writeFileSync(join(dir, 't.cpp'), CPP);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'), join(dir, 't.cpp'), '-o', join(dir, 't')], { stdio: ['ignore', 'pipe', 'pipe'] });
    assert.equal(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim(), '3 40 12 -1');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('every window looks its stack up again before it acts on the answer', { skip: engine }, () => {
  const windows: Array<[string, string, string[]]> = [
    ['inventorywindow.cpp', 'InventoryWindow', ['dragItem', 'transferItem', 'sellItem']],
    ['container.cpp', 'ContainerWindow', ['dragItem', 'transferItem']],
    ['companionwindow.cpp', 'CompanionWindow', ['dragItem', 'transferItem']],
    ['tradewindow.cpp', 'TradeWindow', ['sellItem']],
  ];
  for (const [file, cls, fns] of windows) {
    for (const f of fns) {
      const body = fn(read(file), `void ${cls}::${f}(`);
      assert.ok(body.includes('mPicked.find('), `${cls}::${f} acts on a row number from before the question`);
    }
  }
  // a merchant window closed under its question has no model left
  srcMatch(fn(read('tradewindow.cpp'), 'void TradeWindow::sellItem('), /if \(mTradeModel == nullptr\)\s*return;/);
});

test('a question goes when the window that asked it goes', { skip: engine }, () => {
  const wm = read('windowmanagerimp.cpp');
  for (const head of ['void WindowManager::popGuiMode(bool', 'void WindowManager::removeGuiMode(', 'void WindowManager::pushGuiMode(GuiMode mode, const MWWorld::Ptr& arg, bool force)'])
    assert.ok(fn(wm, head).includes('withdrawQuestions();'), `${head} leaves the question on the screen`);
  const questions: Array<[string, string]> = [['countdialog.hpp', 'CountDialog'], ['itemselection.hpp', 'ItemSelectionDialog'], ['mapwindow.hpp', 'EditNoteDialog'], ['spellcreationdialog.hpp', 'EditEffectDialog']];
  // finding 914: persuasion over a conversation somebody else ended, "delete this spell?" over a closed spell window
  questions.push(['dialogue.hpp', 'PersuasionDialog'], ['confirmationdialog.hpp', 'ConfirmationDialog']);
  for (const [file, cls] of questions) {
    const src = read(file);
    const decl = src.slice(src.indexOf(`class ${cls} :`));
    assert.ok(decl.slice(0, decl.indexOf('\n    };')).includes('bool isQuestion() const override { return true; }'), cls);
  }
});
