// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2503 (OT3-3275): SOMEBODY ELSE SPEAKS UP, AND WHAT WAS PAID FOR IS LOST. A script's ForceGreeting or a guard's arrest opens
// over a talk nobody ended: what the bribe changed for good went to whoever spoke next. Over a lesson whose bar runs: its two hours never passed.
// The engine's own functions are taken out of its sources and compiled here against a small stand-in for the rest of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX ?? 'c++';
const skip = !existsSync(join(APP, 'mwgui', 'trainingwindow.cpp')) ? 'openmw/ is not part of the server image' : spawnSync(CXX, ['--version']).status !== 0 ? 'no compiler' : false;
const src = (f: string): string => readFileSync(join(APP, f), 'utf8');
/** One member function out of an engine source, or nothing where this engine has none. */
function fn(cpp: string, head: string): string {
  const at = cpp.indexOf(`    ${head}`);
  return at < 0 ? '' : cpp.slice(at, cpp.indexOf('\n    }\n', at) + 7);
}
function run(name: string, code: string): string {
  const dir = tmpDir(`${name}-`), out = join(dir, 't');
  writeFileSync(`${out}.cpp`, code);
  const cc = spawnSync(CXX, ['-std=c++20', '-w', '-o', out, `${out}.cpp`], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  return spawnSync(out, [], { encoding: 'utf8', timeout: 20_000 }).stdout.trim();
}

const TALK = (code: string, settles: boolean): string => `#include <algorithm>
#include <cstdio>
#include <map>
struct Npc { int id, base; bool gone = false; };
static std::map<int, Npc*> registry;
namespace ESM { struct MagicEffect { static constexpr int Charm = 0; }; }
struct Mag { float getMagnitude() const { return 0; } };
struct Effects { Mag getOrDefault(int) const { return {}; } };
namespace MWMechanics { struct NpcStats { Npc* n; int getBaseDisposition() const { return n->base; } void setBaseDisposition(int v) const { n->base = v; } Effects getMagicEffects() const { return {}; } }; }
namespace MWWorld {
  struct Ptr; struct Class { bool isNpc() const { return true; } MWMechanics::NpcStats& getNpcStats(const Ptr&) const; };
  struct Ref { int n; int getRefNum() const { return n; } };
  struct Ptr { Npc* n = nullptr; bool isEmpty() const { return !n; } Class getClass() const { return {}; } Ref getCellRef() const { return { n->id }; } };
  MWMechanics::NpcStats& Class::getNpcStats(const Ptr& p) const { static MWMechanics::NpcStats s[4]; if (p.n->gone) std::puts("read somebody who is gone"); s[p.n->id].n = p.n; return s[p.n->id]; }
  struct SafePtr { int mId = 0; SafePtr() = default; explicit SafePtr(const Ptr& p) : mId(p.n->id) {} int id() const { return mId; } Ptr ptrOrEmpty() const { return { registry.count(mId) ? registry[mId] : nullptr }; } };
}
namespace MWBase { struct Mechanics { int getDerivedDisposition(const MWWorld::Ptr&, bool) { return 0; } };
  struct Environment { static Environment get() { return {}; } Mechanics* getMechanicsManager() { static Mechanics m; return &m; } }; }
struct DialogueManager {
  MWWorld::Ptr mActor; MWWorld::SafePtr mPartner; int mOriginalDisposition = 0, mCurrentDisposition = 0, mPermanentDispositionChange = 0;
  void updateOriginalDisposition(); void goodbyeSelected(); void settlePartner(const MWWorld::Ptr&);
  void speaks(Npc& n) { const MWWorld::Ptr actor{ &n }; ${settles ? 'settlePartner(actor);' : ''} mActor = actor; mPartner = MWWorld::SafePtr(actor); }
  void bribed(int temp, int perm) { updateOriginalDisposition(); mCurrentDisposition += temp; mActor.n->base = mCurrentDisposition; mPermanentDispositionChange += perm; } // (persuade)
};
${code}
int main() {
  Npc a{ 1, 40 }, b{ 2, 60 }; registry = { { 1, &a }, { 2, &b } };
  { DialogueManager d; d.speaks(a); d.bribed(20, 5); d.speaks(b); d.goodbyeSelected(); std::printf("another: %d %d\\n", a.base, b.base); }
  a.base = 40; b.base = 60;
  { DialogueManager d; d.speaks(a); d.bribed(20, 5); d.speaks(a); std::printf("the same: %d", a.base); d.goodbyeSelected(); std::printf(" %d\\n", a.base); }
  a.base = 40; b.base = 60;
  { DialogueManager d; d.speaks(a); d.bribed(20, 5); d.goodbyeSelected(); d.speaks(b); d.goodbyeSelected(); std::printf("ended: %d %d\\n", a.base, b.base); }
  a.base = 40; b.base = 60;
  { DialogueManager d; d.speaks(a); d.bribed(20, 5); registry.erase(1); a.gone = true; d.speaks(b); d.goodbyeSelected(); std::printf("gone: %d\\n", b.base); }
}
`;
test('finding 2503: what a bribe changes for good stays with whoever took it when somebody else speaks up', { skip }, () => {
  const cpp = src('mwdialogue/dialoguemanagerimp.cpp'), start = fn(cpp, 'bool DialogueManager::startDialogue(');
  const settles = /settlePartner\(actor\);[\s\S]*isDead\(\)[\s\S]*mActor = actor;\s*mPartner = MWWorld::SafePtr\(actor\);/.test(start);
  const out = run('settled', TALK(['void DialogueManager::updateOriginalDisposition()', 'void DialogueManager::settlePartner(', 'void DialogueManager::goodbyeSelected()'].map((h) => fn(cpp, h)).join('\n'), settles));
  assert.deepEqual(out.split('\n'), ['another: 45 60', 'the same: 60 45', 'ended: 45 60', 'gone: 60']);
});

// Finding 2668: what the goodbye would leave is told while the talk goes on, so it has to be the goodbye's own sum, and asking changes nothing.
test('finding 2668: what a goodbye said now would leave is what the goodbye then leaves, and asking changes nothing', { skip }, () => {
  const cpp = src('mwdialogue/dialoguemanagerimp.cpp');
  const code = TALK(['void DialogueManager::updateOriginalDisposition()', 'void DialogueManager::settlePartner(', 'void DialogueManager::goodbyeSelected()', 'std::optional<int> DialogueManager::settledDisposition(']
    .map((h) => fn(cpp, h)).join('\n'), true)
    .replace('#include <map>', '#include <map>\n#include <optional>').replace('void updateOriginalDisposition();', 'void updateOriginalDisposition(); std::optional<int> settledDisposition(const MWWorld::Ptr&);')
    .replace(/int main\(\) \{[\s\S]*$/, `
static void ask(const char* what, DialogueManager& d, Npc& n) {
  const int before = n.base; const auto one = d.settledDisposition({ &n }), two = d.settledDisposition({ &n });
  std::printf("%s: %d", what, one.value_or(-1)); if (one != two || n.base != before) std::printf(" CHANGED by asking");
  d.goodbyeSelected(); std::printf(" %d\\n", n.base);
}
int main() {
  Npc a{ 1, 40 }, b{ 2, 60 }; registry = { { 1, &a }, { 2, &b } };
  { DialogueManager d; d.speaks(a); ask("nothing said", d, a); }
  a.base = 40; { DialogueManager d; d.speaks(a); d.bribed(20, 5); ask("a bribe", d, a); }
  a.base = 40; { DialogueManager d; d.speaks(a); a.base += 10; ask("a line's kind word", d, a); }
  a.base = 40; { DialogueManager d; d.speaks(a); d.bribed(20, 5); a.base += 10; ask("the word after the bribe", d, a); }
  a.base = 40; { DialogueManager d; d.speaks(a); a.base += 10; d.bribed(20, 5); ask("the bribe after the word", d, a); }
  a.base = 98; { DialogueManager d; d.speaks(a); d.bribed(20, 5); ask("no more than all", d, a); }
  { DialogueManager d; std::printf("no talk: %d\\n", d.settledDisposition({ &a }).value_or(-1)); d.speaks(a); std::printf("somebody else: %d\\n", d.settledDisposition({ &b }).value_or(-1));
    registry.erase(1); std::printf("gone: %d\\n", d.settledDisposition({ &a }).value_or(-1)); }
}
`);
  const said = run('settledask', code).split('\n'), two = Object.fromEntries(said.map((l) => [l.split(':')[0], l.split(': ')[1]]));
  for (const k of ['nothing said', 'a bribe', "a line's kind word", 'the word after the bribe', 'the bribe after the word', 'no more than all']) {
    const [told, left, ...more] = String(two[k]).split(' ');
    assert.deepEqual([told, more], [left, []], `${k}: ${two[k]}`);
  }
  assert.equal(two['a bribe'], '45 45');
  assert.deepEqual(said.slice(-3), ['no talk: -1', 'somebody else: -1', 'gone: -1']);
});

const LESSON = (code: string, asks: boolean): string => `#include <cstdio>
static double hours = 0, healed = 0; static int modes = 0;
struct Manager { void rest(double h, bool) { healed += h; } void advanceTime(double h) { hours += h; } void removeGuiMode(int) { ++modes; } void exitCurrentGuiMode() { ++modes; } };
namespace MWBase { struct Environment { static Environment get() { return {}; } Manager* one() { static Manager m; return &m; } Manager* getMechanicsManager() { return one(); } Manager* getWorld() { return one(); } Manager* getWindowManager() { return one(); } }; }
enum { GM_Training };
struct Bar { bool shown = false; void setVisible(bool v) { shown = v; } };
struct TimeAdvancer { bool running = false; bool isRunning() const { return running; } void stop() { running = false; } };
struct TrainingWindow { Bar mProgressBar; TimeAdvancer mTimeAdvancer; void onTrainingFinished(); void passHours(); void finishIfClosed(bool); bool exit();
  void lesson() { mProgressBar.setVisible(true); mTimeAdvancer.running = true; }
  void guiFrame(bool open) { ${asks ? 'finishIfClosed(open);' : ''} } };
${code}
static void say(const char* what, const TrainingWindow& w) { std::printf("%s: %g %g %d %d\\n", what, hours, healed, w.mProgressBar.shown, modes); hours = healed = modes = 0; }
int main() {
  { TrainingWindow w; w.lesson(); w.guiFrame(true); say("runs", w); w.mTimeAdvancer.stop(); w.onTrainingFinished(); w.guiFrame(false); say("finished", w); }
  { TrainingWindow w; w.lesson(); w.exit(); w.guiFrame(false); w.guiFrame(false); say("closed over it", w); }
  { TrainingWindow w; w.exit(); w.guiFrame(false); say("no lesson", w); }
}
`;
// identity.lua counts the fatigue as a rest's in the look at the bars that sees the window gone (finding 1701): the hours have to pass before it.
test('finding 2503: the two hours pass in the frame that closes the window, before the scripts look at the bars', { skip }, () => {
  const cpp = src('engine.cpp'), from = cpp.indexOf('bool OMW::Engine::frame('), frame = cpp.slice(from, cpp.indexOf('\n}\n', from));
  const at = ['mMechanicsManager->update(', 'mGuiWindowManager->update(', 'mLuaWorker->allowUpdate('].map((s) => frame.indexOf(s));
  assert.ok(at[0]! > 0 && at[0]! < at[1]! && at[1]! < at[2]!, at.join(' '));
});

test('finding 2503: a lesson cut off while its bar runs takes its two hours all the same, once', { skip }, () => {
  const cpp = src('mwgui/trainingwindow.cpp'), update = fn(src('mwgui/windowmanagerimp.cpp'), 'void WindowManager::update(float');
  // Asked on every frame, before the open windows get theirs: a closed one gets none.
  const asks = /if \(gameRunning && mTrainingWindow != nullptr\)[^\n]*\n\s*mTrainingWindow->finishIfClosed\(containsMode\(GM_Training\)\);\s*if \(!mGuiModes\.empty\(\)\)/.test(update);
  const out = run('lesson', LESSON(['void TrainingWindow::onTrainingFinished()', 'void TrainingWindow::passHours()', 'void TrainingWindow::finishIfClosed(', 'bool TrainingWindow::exit()'].map((h) => fn(cpp, h)).join('\n'), asks));
  assert.deepEqual(out.split('\n'), ['runs: 0 0 1 0', 'finished: 2 2 0 2', 'closed over it: 2 2 0 0', 'no lesson: 0 0 0 0']);
});
