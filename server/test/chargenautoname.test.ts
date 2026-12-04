// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-682 (s183): A NAME WINDOW CLOSED WITH NOTHING TYPED KEEPS THE NAME. s183 relogs its new
// character with ?start= (every harness relog does), and the page sets OPENMW_QA_AUTOCHARGEN for
// that boot, whose CharacterCreation::onFrame closes any creation window it meets by calling its
// done handler directly, past the OK button's "empty name" refusal. The character is restored
// onto the prison ship, where Jiub's CharGenNameNPC runs again on the fresh engine; since OT3-682
// his line ends on a silent page, so EnableNameMenu opened the name window with this engine's
// empty mPlayerName, the auto-chargen accepted it, and setPlayerName("") wiped the name the
// restore had just applied (sweep of 1d545cd5: after relog name '' and state.appearance_frozen
// fields=name). The engine cannot be compiled in this suite, so the contract is checked by shape:
// the page half that arms the auto-chargen, the auto-chargen's direct call, and the done handler's
// guard. Fails on 1d545cd5 at the last check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CPP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui', 'charactercreation.cpp');
const HTML = join(ROOT, 'play', 'index.html');
const skip = existsSync(CPP) && existsSync(HTML) ? false : 'no engine tree or play/ here (the server image)';

function body(src: string, sig: string): string {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, 'found: ' + sig);
  let depth = 0;
  const j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}' && --depth === 0) return src.slice(j, k + 1);
  }
  throw new Error('unbalanced: ' + sig);
}
// The code only: a comment that quotes the old line must not satisfy (or fail) a check.
const code = (s: string): string => s.replace(/\/\/[^\n]*/g, '');

test('the ?start= boot arms the auto-chargen, which closes the name window past the OK button', { skip }, () => {
  const html = readFileSync(HTML, 'utf8');
  // OT3-253 (e12785bf): &autochargen=0 opts a ?start= boot out (s1011); every other ?start= boot keeps it.
  srcMatch(html, /if \(\/\[\?&\]start=\/\.test\(location\.search\)(?: && !\/\[\?&\]autochargen=0\(\?:&\|\$\)\/\.test\(location\.search\))?\) ENV\.OPENMW_QA_AUTOCHARGEN='1';/,
    'a ?start= boot (every harness relog) runs with the auto-chargen on');
  const cpp = readFileSync(CPP, 'utf8');
  const frame = code(body(cpp, 'void CharacterCreation::onFrame(float duration)'));
  srcMatch(frame, /getenv\("OPENMW_QA_AUTOCHARGEN"\)[\s\S]*if \(mNameDialog\) \{ onNameDialogDone\(mNameDialog\.get\(\)\); return; \}/,
    'the auto-chargen calls the name window\'s done handler directly (no OK button, no empty check)');
  const ok = code(body(readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui', 'textinput.cpp'), 'utf8'),
    'void TextInputDialog::onOkClicked'));
  srcMatch(ok, /getCaption\(\)\.empty\(\)/, 'the OK button refuses an empty name (the only check on that path)');
});

test('the name window\'s done handler never writes an empty name over the record', { skip }, () => {
  const done = code(body(readFileSync(CPP, 'utf8'), 'void CharacterCreation::onNameDialogDone(WindowBase* parWindow)'));
  const calls = [...done.matchAll(/setPlayerName\(/g)].length;
  assert.equal(calls, 1, 'one setPlayerName in the handler');
  // The one call sits in the branch taken only when something was typed.
  const guarded = /const std::string (\w+) = mNameDialog->getTextInput\(\);\s*if \(!\1\.empty\(\)\)\s*\{[^}]*setPlayerName\(mPlayerName\);[^}]*\}/;
  srcMatch(done, guarded, 'setPlayerName runs only for a non-empty input (an empty one keeps the record\'s name)');
  srcNoMatch(done, /mPlayerName = mNameDialog->getTextInput\(\);\s*MWBase::Environment::get\(\)\.getMechanicsManager\(\)->setPlayerName/,
    'the input is not written unconditionally');
  // And the empty branch remembers the record's own name, so a later window (or the review) shows it.
  srcMatch(done, /else\s*mPlayerName = MWBase::Environment::get\(\)\.getWorld\(\)->getPlayerPtr\(\)\.get<ESM::NPC>\(\)->mBase->mName;/);
});
