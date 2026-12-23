// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2111: A QUESTION KEEPS ITS ANSWER FOR THE SCRIPT THAT ASKED. Online the world goes on behind a question. Whoever was
// killed or moved with the wolf door's riddle open answered it elsewhere, where the door's script does not run; the next box with a
// button wiped the answer out, and the door was silent until the page was loaded anew.
// The rule is openmw/mwgui/scriptquestions.hpp, compiled here. The game's own scripts are played with and without their answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MW, ROOT } from './esmfacts';
import { frame, newWorld, parse } from './scriptplay';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const APPS = fileURLToPath(new URL('../../openmw/apps/openmw', import.meta.url));
const src = (f: string) => readFileSync(join(APPS, f), 'utf8');
const skip = existsSync(join(APPS, 'mwgui/messagebox.cpp')) ? false : 'openmw/ is not part of the server image';
const noGcc = spawnSync('g++', ['--version']).status === 0 ? false : 'no g++';

test('finding 2111: the rule, compiled', { skip: skip || noGcc }, () => {
  const dir = tmpDir('ownanswer-');
  // Box: the message box manager with one box and one last button, as mwgui/messagebox.cpp has them.
  writeFileSync(join(dir, 't.cpp'), `#include "${join(APPS, 'mwgui/scriptquestions.hpp')}"
#include <cstdio>
using MWGui::ScriptQuestions;
struct Box {
  ScriptQuestions q; bool up = false; int last = -1; std::string text;
  void ask(std::string who, std::string t) { q.asked({ who, t, { "Yes", "No" } }, up, last); up = true; last = -1; text = t; }
  void press(int b) { up = false; last = b; }
  int read(std::string who) { if (auto a = q.answer(who)) return *a; int b = last; last = -1; return b; }
  void frames(int n) { while (n-- > 0) if (!up) if (auto d = q.due()) ask(d->mAsker, d->mText); }
};
const std::string door = "wolfdoor\\nc:1", altar = "shrine\\nc:2", altar2 = "shrine\\nc:3", ring = "ring";
int main() {
  { Box b; b.ask(door, "riddle"); int early = b.read(door); b.press(2); int got = b.read(door); std::printf("as ever: %d %d %d\\n", early, got, b.read(door)); }
  { Box b; b.ask(door, "riddle"); b.press(2); b.ask("", "Ok?"); b.press(0); b.frames(20); int got = b.read(door); std::printf("answered elsewhere, an Ok since: %d %d\\n", got, b.read(door)); }
  { Box b; b.ask(altar, "gift"); b.press(1); b.ask(altar2, "gift"); b.press(0); int two = b.read(altar2); std::printf("two altars of one script: %d %d\\n", two, b.read(altar)); }
  { Box b; b.ask(door, "riddle"); b.ask("", "Ok?"); b.press(0); int notMine = b.read(door); b.frames(4); bool soon = b.up; b.frames(1);
    std::printf("pushed aside by an Ok: %d %d %s", notMine, soon, b.up ? b.text.c_str() : "gone"); b.press(3); std::printf(" %d\\n", b.read(door)); }
  { Box b; b.ask(door, "riddle"); b.ask(altar, "gift"); int d = b.read(door); b.press(1); int d2 = b.read(door); b.frames(5); int a = b.read(altar); b.press(2);
    std::printf("pushed aside by another question: %d %d, %d, %d\\n", d, d2, a, b.read(door)); }
  { Box b; b.ask(door, "riddle"); b.press(2); b.ask("", "Ok?"); b.press(0); b.ask(door, "again"); int none = b.read(door); b.press(4); std::printf("asked anew, the old answer is void: %d %d\\n", none, b.read(door)); }
  { Box b; b.ask(altar, "gift"); b.ask(altar, "which"); b.press(1); b.frames(20); std::printf("its own next question replaces it: %d %d\\n", b.up, b.read(altar)); }
  { Box b; b.ask("", "Ok?"); b.press(0); std::printf("a box of no reader: %d\\n", b.read(ring)); }
  { Box b; b.ask("ring\\nc:9", "use"); b.press(1); std::printf("an item picked up in between: %d\\n", b.read(ring)); }
  { Box b; b.ask(door, "riddle"); b.press(2); b.ask("", "Ok?"); b.press(-1); b.q.clear(); std::printf("another game: %d\\n", b.read(door)); }
}`);
  execFileSync('g++', ['-std=c++20', '-Wall', '-Werror', '-o', join(dir, 't'), join(dir, 't.cpp')]);
  assert.deepEqual(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split('\n'), [
    'as ever: -1 2 -1',
    'answered elsewhere, an Ok since: 2 -1',
    'two altars of one script: 0 1',
    'pushed aside by an Ok: -1 0 riddle 3',
    'pushed aside by another question: -1 -1, 1, 2',
    'asked anew, the old answer is void: -1 4',
    'its own next question replaces it: 0 1',
    'a box of no reader: 0',
    'an item picked up in between: 1',
    'another game: -1',
  ]);
});

test('finding 2111: every box and every GetButtonPressed goes by it', { skip }, () => {
  const box = src('mwgui/messagebox.cpp');
  srcMatch(box.slice(box.indexOf('bool MessageBoxManager::createInteractiveMessageBox(')), /^[\s\S]{0,400}mQuestions\.asked\([\s\S]*?mInterMessageBoxe->setVisible\(false\)/);
  srcMatch(box.slice(box.indexOf('void MessageBoxManager::clear()')), /^[\s\S]{0,500}mQuestions\.clear\(\);/);
  srcMatch(box.slice(box.indexOf('void MessageBoxManager::onFrame(')), /isGuiMode\(\)\)\s*\{\s*if \([^\n]*mQuestions\.due\(\)\)/);
  srcMatch(src('mwscript/guiextensions.cpp'), /readScriptAnswer\(context\.getAsker\(\)\)/);
  srcMatch(src('mwscript/interpretercontext.cpp'), /scriptQuestion\(message, buttons, getAsker\(\)\)/);
});

test('finding 2111: the wolf door and the cave-in of the game itself', { skip: MW ? false : 'no retail Data Files' }, async () => {
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  const { scripts } = (sq.load as (f: string[]) => { scripts: Map<string, string> })(defaultContentList(MW!));
  for (const [id, wait, button, done] of [['wolfdoorscript', 'controlvar', 2, 2], ['cavein_script', 'state', 0, 2]] as const) {
    const s = parse(id, scripts.get(id)!);
    const after = (answer: number): [number | undefined, number] => {
      const own = new Map<string, number>(), w = newWorld();
      w.items.set('player dwemer_satchel00', 1);
      let asked = 0;
      const click = () => { w.log = []; w.events.add('onactivate'); frame(s, own, w); asked += w.log.filter((l) => /^messagebox .*".*".*"/.test(l)).length; };
      w.inputs.set('getbuttonpressed', -1);
      click();
      assert.equal(asked, 1, `${id} asks`);
      assert.equal(own.get(wait), 1);
      w.inputs.set('getbuttonpressed', answer);
      frame(s, own, w);
      w.inputs.set('getbuttonpressed', -1);
      const state = own.get(wait);
      for (let i = 0; i < 5; i++) click();
      return [state, asked];
    };
    assert.deepEqual(after(-1), [1, 1], `${id}: without the answer it never says another word`);
    assert.equal(after(button)[0], done, `${id}: with the answer it goes on`);
  }
});
