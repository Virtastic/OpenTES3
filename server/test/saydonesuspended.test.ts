// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-682: THE OPENING MUST NOT WAIT ON AUDIO. Every step of Morrowind's opening waits on SayDone
// (CharGenNameNPC: Say, then `if ( SayDone == 1 ) EnableNameMenu`; the escort and the dock guard the
// same). In the browser the engine's output is a Web Audio context that starts suspended until the
// player's first gesture on the page, and a line queued on it never ends, so Jiub never asked the
// name (s590: two new players, 240 s). The engine (soundmanagerimp.cpp, web build only) now ends a
// line on a suspended output once its nominal length has passed. It learns "suspended" from the
// page's list of AudioContexts (index.html: window.__omwAudioCtxs), so the two halves are checked
// together here; the engine cannot be compiled in this suite, so its rule is checked by shape and
// the rule's arithmetic is mirrored below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CPP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwsound', 'soundmanagerimp.cpp');
const HTML = join(ROOT, 'play', 'index.html');
const skip = existsSync(CPP) && existsSync(HTML) ? false : 'no engine tree or play/ here (the server image)';

function body(src: string, sig: string): string {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, 'found: ' + sig);
  let depth = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}' && --depth === 0) return src.slice(j, k + 1);
  }
  throw new Error('unbalanced: ' + sig);
}

test('say on a suspended web output: SayDone ends on the line\'s length, the page names the contexts', { skip }, () => {
  const cpp = readFileSync(CPP, 'utf8');
  const html = readFileSync(HTML, 'utf8');
  assert.match(html, /const audioCtxs = window\.__omwAudioCtxs = \[\];/, 'the page tracks every AudioContext the engine makes');
  const upd = body(cpp, 'void SoundManager::update(float duration)');
  assert.match(upd, /mOutputSuspended = EM_ASM_INT\(\{[\s\S]*window\.__omwAudioCtxs[\s\S]*state === 'running'[\s\S]*\}\) != 0;/,
    'update reads the page\'s contexts once per frame');
  const em = /#ifdef __EMSCRIPTEN__\s*\/\/ OT3-682[\s\S]*?#endif/.exec(upd);
  assert.ok(em, 'the read is web-only');
  // EM_ASM splits its code on top-level commas: the JS block must have none.
  const js = /EM_ASM_INT\(\{([\s\S]*?)\}\) != 0/.exec(upd)![1]!;
  assert.doesNotMatch(js.replace(/\([^()]*\)/g, ''), /,/, 'no top-level comma in the EM_ASM block');
  assert.match(body(cpp, 'bool SoundManager::sayDone('), /if \(sayExpired\(snditer->second\)\)\s*return true;/, 'SayDone is true for an expired line');
  assert.match(body(cpp, 'bool SoundManager::sayActive('), /if \(sayExpired\(snditer->second\)\)\s*return false;/, 'and it is no longer active');
  const us = body(cpp, 'void SoundManager::updateSounds(float duration)');
  assert.match(us, /sayiter->second\.mAge \+= duration;/, 'each line ages with the frames');
  assert.match(us, /!mOutput->isStreamPlaying\(sound\) \|\| sayExpired\(sayiter->second\)\)\s*\{\s*mOutput->finishStream\(sound\);/,
    'an expired line is finished, so it does not start late over the next ones once audio resumes');
  const ex = body(cpp, 'bool SoundManager::sayExpired(const SaySound& say) const');
  assert.match(ex, /if \(!mOutputSuspended\)\s*return false;/, 'only while suspended: a playing line ends when its sound does');
  assert.match(ex, /say\.mLength > 0\.0 \? say\.mLength : 8\.0/, 'unknown length: 8 s');
  // Both say() overloads record the length before the decoder is handed to the output.
  const n = cpp.match(/const double length = voiceLength\(decoder\);[\s\S]{0,400}?say\.mLength = length;/g) ?? [];
  assert.equal(n.length, 2, 'both say() overloads keep the line\'s length');
});

test('say expiry rule: a line ends at its length (+0.25 s) only while the output is suspended', () => {
  // Mirror of SoundManager::sayExpired.
  const expired = (suspended: boolean, length: number, age: number) =>
    suspended && age >= (length > 0 ? length : 8.0) + 0.25;
  assert.equal(expired(true, 3.2, 3.0), false, 'mid-line');
  assert.equal(expired(true, 3.2, 3.5), true, 'past its length: SayDone, so EnableNameMenu runs');
  assert.equal(expired(false, 3.2, 60), false, 'audio running: the stream decides');
  assert.equal(expired(true, -1, 7), false, 'unknown length, under 8 s');
  assert.equal(expired(true, -1, 8.3), true, 'unknown length, past 8 s');
});
