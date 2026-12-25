// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 911: the enchanting, repair, recharge and alchemy windows keep pointers to things in the pack, and
// a trade closed on the page takes one away meanwhile. What has left the pack must not be used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const APP = join(ROOT, 'openmw', 'apps', 'openmw');
const engine = existsSync(join(APP, 'mwgui', 'enchantingdialog.cpp')) ? false : 'openmw/ is not in this build context';
const skip = engine || (spawnSync('g++', ['--version'], { stdio: 'ignore' }).status !== 0 ? 'no host g++' : false);

// A pointer as the engine has it: it names a stack, and the stack's count is 0 once it is all gone.
const CPP = `
#include <apps/openmw/mwmechanics/leftpack.hpp>
#include <cstdio>
#include <vector>
struct Ref { int n; int getCount() const { return n; } };
struct Ptr {
  Ref* ref = nullptr;
  bool isEmpty() const { return ref == nullptr; }
  Ref& getCellRef() const { return *ref; }
};
int main() {
  using namespace MWMechanics;
  Ref sword{ 1 }, gem{ 1 }, bread{ 5 }, salt{ 2 };
  std::vector<Ptr> mortar{ { &bread }, {}, { &salt }, {} };
  std::printf("%d%d%d ", leftPack(Ptr{ &sword }), leftPack(Ptr{}), clearLeft(mortar)); // all there; an empty slot is not gone
  sword.n = 0;  // given to a friend
  bread.n = 3;  // part of a stack given away: still there
  salt.n = 0;   // the whole stack
  std::printf("%d%d ", leftPack(Ptr{ &sword }), leftPack(Ptr{ &gem }));
  std::printf("%d", clearLeft(mortar));
  std::printf("%d%d%d ", !mortar[0].isEmpty(), !mortar[1].isEmpty(), !mortar[2].isEmpty());
  std::printf("%d\\n", clearLeft(mortar)); // once
}`;

test('finding 911: what has left the pack is out of its slot; an empty slot and a smaller stack are not', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'leftpack-'));
  try {
    writeFileSync(join(dir, 't.cpp'), CPP);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'), join(dir, 't.cpp'), '-o', join(dir, 't')], { stdio: ['ignore', 'pipe', 'pipe'] });
    assert.equal(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim(), '000 10 1100 0');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('finding 911: every crafting window asks before it uses or takes anything', { skip: engine }, () => {
  const uses: Array<[string, string, string, string]> = [ // file, function, the question, what must come after it
    ['mwgui/enchantingdialog.cpp', 'void EnchantingDialog::onBuyButtonClicked(', 'leftPack(mEnchanting.getGem())', 'mEnchanting.soulEmpty())\n        {'],
    ['mwgui/enchantingdialog.cpp', 'void EnchantingDialog::onBuyButtonClicked(', 'leftPack(mEnchanting.getOldItem())', 'mEnchanting.create()'],
    ['mwgui/merchantrepair.cpp', 'void MerchantRepair::onRepairButtonClick(', 'leftPack(item)', 'sGoldId, price)'],
    ['mwmechanics/recharge.cpp', 'bool rechargeItem(', 'leftPack(item)', 'remove('],
    ['mwmechanics/alchemy.cpp', 'Alchemy::create(const std::string& name, int& count)', 'clearLeft(mIngredients)', 'getReadyStatus()'],
  ];
  for (const [file, head, asks, then] of uses) {
    const src = readFileSync(join(APP, file), 'utf8');
    const body = src.slice(src.indexOf(head));
    assert.ok(src.includes(head), head);
    assert.ok(body.indexOf(asks) >= 0 && body.indexOf(asks) < body.indexOf(then), `${file}: ${asks}`);
  }
});
