// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-994: s991's touch Use goes through the engine's Activate, which takes what the CROSSHAIR is
// on (World::getFocusObject: a rendering ray from the camera through the screen centre). On
// 01d9ab99 three Use taps 62 u from Fargoth, facing him at pitch 0, never sent a DialogueLock:
// moveNear's face: (npc.z + 100, measured from the hand at p.z + 100) leaves the view level, and a
// level ray at the eye passes over a Wood Elf male's head (height 0.9, ~115 u). The aim math is
// wasm-build/mp-scenarios/_dialogue.mjs bodyAim / crosshairZAt; s991 must aim before each tap.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const LIB = join(DIR, '_dialogue.mjs');
const S991 = join(DIR, 's991-ime-esc-touch.mjs');
const PAGE = join(process.cwd(), '..', 'play', 'index.html');
const skip = existsSync(LIB) && existsSync(S991) ? false : 'wasm-build/ is not in this build context';
const skipPage = !skip && existsSync(PAGE) ? false : 'wasm-build/ or play/ is not in this build context';

type P = { x: number; y: number; z: number };
interface Lib {
  bodyAim: (npc: P) => P;
  crosshairZAt: (me: P, npc: P, aim: P) => number | null;
  EYE_Z: number; HAND_Z: number; BODY_MID_Z: number;
}
const load = async () => await import(pathToFileURL(LIB).href) as Lib;
const FARGOTH_TOP = 0.9 * 128; // Wood Elf male height 0.9 (Morrowind.esm RACE "Wood Elf" RADT)
// 01d9ab99, s991 attempt 2, "Use 2: no conversation": B and Fargoth as the tablet drew them.
const B = { x: -10077, y: -71325.92, z: 153 };
const FARGOTH = { x: -10139.1, y: -71326.26, z: 153 };

test('OT3-994: the old aim (face: at npc.z + 100) puts the crosshair over Fargoth\'s head; bodyAim puts it on his body', { skip }, async () => {
  const { bodyAim, crosshairZAt } = await load();
  const old = { x: FARGOTH.x, y: FARGOTH.y, z: FARGOTH.z + 100 }; // moveNear's face:
  const oldHit = crosshairZAt(B, FARGOTH, old)! - FARGOTH.z;
  assert.ok(oldHit > FARGOTH_TOP, `the level view meets him ${oldHit.toFixed(0)} u up, over his ${FARGOTH_TOP.toFixed(0)} u`);
  const hit = crosshairZAt(B, FARGOTH, bodyAim(FARGOTH))! - FARGOTH.z;
  assert.ok(hit > 30 && hit < 90, `the body aim meets him ${hit.toFixed(0)} u up`);
});

test('OT3-994: the body aim lands mid-body at every reach and slope moveNear leaves, and stays on him for a wrong eye guess', { skip }, async () => {
  const { bodyAim, crosshairZAt, EYE_Z, BODY_MID_Z } = await load();
  for (const d of [40, 62, 100, 140]) {
    for (const dz of [-30, 0, 30]) {
      for (const a of [0, 1.3, -2.4]) {
        const me = { x: 0, y: 0, z: 0 };
        const npc = { x: d * Math.cos(a), y: d * Math.sin(a), z: dz };
        const hit = crosshairZAt(me, npc, bodyAim(npc))! - npc.z;
        assert.ok(Math.abs(hit - BODY_MID_Z) < 2, `d ${d} dz ${dz}: ${hit.toFixed(1)}`);
        // the real eye is EYE_Z +- 15 (race height 0.9-1.1): the hit moves by the same amount
        for (const eye of [EYE_Z - 15, EYE_Z + 15]) {
          const h = me.z + eye + (bodyAim(npc).z - (me.z + 100)) - npc.z;
          assert.ok(h > 30 && h < FARGOTH_TOP - 20, `eye ${eye}: ${h.toFixed(0)}`);
        }
      }
    }
  }
  assert.equal(crosshairZAt({ x: 1, y: 2, z: 0 }, { x: 1, y: 2, z: 0 }, { x: 1, y: 2, z: 0 }), null);
});

test('OT3-994: s991 aims at the body before every Use tap, re-taps Weapon, and every in-play wait says why it failed', { skip }, () => {
  const src = readFileSync(S991, 'utf8');
  assert.match(src, /import \{[^}]*\bbodyAim\b[^}]*\} from '\.\/_dialogue\.mjs'/);
  const loop = /for \(let i = 0; i < 4 && !talked; i\+\+\) \{([\s\S]*?)\n {2}\}/.exec(src);
  assert.ok(loop, 'the Use loop');
  const body = loop[1]!;
  const aimAt = body.indexOf('aimAtBody('), tapAt = body.indexOf("t.tap(BTN('activate')");
  assert.ok(aimAt >= 0 && tapAt > aimAt, 'the crosshair is put on him right before the Use tap');
  assert.ok(body.indexOf('moveNear(') < aimAt, 'after the approach, not before it (moveNear faces level)');
  assert.match(body, /i > 0 && await t\.eval\(DIALOGUE\)/, 'a conversation that opened late counts');
  assert.match(src, /tapUntil\(ctx, t, BTN\('weapon'\), `window\.omw\.state\.stance !== "weapon"`/, 'Weapon is tapped again when a swing ate the first tap');
  assert.doesNotMatch(src, /t\.waitFor\(MODE\('game'\), 15_000/, 'every in-play wait goes through inPlay (it reports touchWhy)');
  for (const k of ['uiMode', 'uiHold', 'locked', 'lastPointer', 'pref', 'chargenDone', 'tour', 'ask', 'social', 'chat']) {
    assert.match(src, new RegExp(`\\b${k}:`), `touchWhy reports ${k}`);
  }
  assert.match(src, /window\.__s991ptr = e\.pointerType/, 'the last pointer type is recorded (tcMode hides on a mouse)');
});

test('OT3-994: every element touchWhy reads exists on the page, and tcMode reads no input touchWhy leaves out', { skip: skipPage }, () => {
  const html = readFileSync(PAGE, 'utf8');
  for (const id of ['omw-touch', 'omw-tour', 'omw-ask', 'omw-keys', 'omw-social', 'omw-chat', 'omw-touch-offer']) {
    assert.match(html, new RegExp(`id="${id}"`), `#${id}`);
  }
  const m = /function tcMode\(o\)\{([\s\S]*?)\n {2}\}/.exec(html);
  assert.ok(m, 'tcMode');
  const read = [...new Set([...m[1]!.matchAll(/o\.(\w+)/g)].map((x) => x[1]))].sort();
  assert.deepEqual(read, ['locked', 'mouse', 'on', 'ready', 'uiHold', 'uiMode'], 'tcMode inputs changed: teach s991 touchWhy the new one');
});

// OT3-995: on 644b6c49 step 7's moveNear put B beside Fargoth, inside 300 u of the census office's
// CharGenJournalMessage activator, and its MessageBox ("Press J to use your journal ... Good luck."
// / "Ok") held the touch layer in menu mode until inPlay gave up. A player meets that box; s991
// answers it as a tablet player can: a tap on the page's answer row, never a key or a test hook.
test('OT3-995: s991 answers a script message box with a finger on the page row, and says so', { skip }, () => {
  const src = readFileSync(S991, 'utf8');
  const fn = /async function inPlay\(ctx, t, what, ms = 15_000\) \{([\s\S]*?)\n\}/.exec(src);
  assert.ok(fn, 'inPlay(ctx, ...)');
  assert.match(fn[1]!, /await answerBoxByTouch\(ctx, t, what\)/, 'inPlay answers a box on the way');
  assert.match(fn[1]!, /throw new Error\(`\$\{what\}: the touch controls stayed out of play \$\{JSON\.stringify\(await touchWhy\(t\)\)\}`\)/);
  const ans = /async function answerBoxByTouch\(ctx, t, what\) \{([\s\S]*?)\n\}/.exec(src);
  assert.ok(ans, 'answerBoxByTouch');
  assert.match(ans[1]!, /await t\.tap\('#omw-tc-msgbox button', 120\)/, 'a finger on the page answer button');
  assert.doesNotMatch(ans[1]!, /t\.key\(|t\.cmd\(|testDialogue|clickAt/, 'no key, bridge command or test hook answers it');
  assert.match(ans[1]!, /Back shows under a message box it cannot close/);
  assert.equal([...src.matchAll(/await inPlay\(t,/g)].length, 0, 'every call passes ctx');
  assert.match(src, /\bmsgBox: s\.msgBox === undefined \? 'no mirror'/, 'touchWhy reports the box');
});

test('OT3-995: what s991 reads of the answer row exists on the page', { skip: skipPage }, () => {
  const html = readFileSync(PAGE, 'utf8');
  assert.match(html, /id="omw-tc-msgbox"/);
  assert.match(html, /root\.setAttribute\('data-msgbox', 'on'\)/);
  assert.match(html, /root\.removeAttribute\('data-msgbox'\)/);
  assert.match(html, /mirror: m\.msgBox/, 'the row reads the msgBox mirror s991 reads');
});

// OT3-1007: on 0ed264dd s991's Use 1 (aimed at Fargoth, 59 u) opened a Dialogue window, and the
// wait for a grant naming Fargoth timed out: the server had granted and parked c:128967:1, a Seyda
// Neen guard (Fargoth is c:128964:1, phase.capture "@dialogue:fargoth"), held until the run ended.
// The Activate took whom the crosshair was on; the scenario took "a window opened" as his.
test('OT3-1007: talkPartner reads whom the granted conversation is with from the dialogueLock mirror', { skip }, async () => {
  const { talkPartner } = await import(pathToFileURL(LIB).href) as { talkPartner: (lock: unknown, npc: string) => 'npc' | 'other' | null };
  assert.equal(typeof talkPartner, 'function', '_dialogue.mjs exports talkPartner');
  assert.equal(talkPartner({ ref: 'imperial guard', granted: true }, 'fargoth'), 'other', 'the 0ed264dd grant: a guard, not him');
  assert.equal(talkPartner({ ref: 'fargoth', granted: true }, 'fargoth'), 'npc');
  assert.equal(talkPartner({ ref: 'Fargoth', granted: true }, 'fargoth'), 'npc', 'record ids compare without case');
  assert.equal(talkPartner({ ref: 'fargoth', granted: false, why: 'windowclosed' }, 'fargoth'), null, 'a release is no talk');
  assert.equal(talkPartner({ ref: 'imperial guard', granted: false, why: 'windowclosed' }, 'fargoth'), null, 'the closed wrong talk is not a talk either');
  assert.equal(talkPartner({ ref: 'fargoth', granted: false, reason: 'busy_combat' }, 'fargoth'), null);
  assert.equal(talkPartner(null, 'fargoth'), null, 'no mirror yet');
  assert.equal(talkPartner('fargoth', 'fargoth'), null, 'junk');
});

test('OT3-1007: s991 checks whom each opened conversation is with, closes one with anybody else by Back and tries again', { skip }, () => {
  const src = readFileSync(S991, 'utf8');
  assert.match(src, /import \{[^}]*\btalkPartner\b[^}]*\} from '\.\/_dialogue\.mjs'/);
  const fn = /const withHim = async \(what\) => \{([\s\S]*?)\n {2}\};/.exec(src);
  assert.ok(fn, 'withHim');
  const w = fn[1]!;
  assert.match(w, /talkPartner\(lock, 'fargoth'\)/, 'the grant decides whom');
  const other = w.indexOf("who !== 'other'"), back = w.indexOf("t.tap(BTN('back'))"), closed = w.indexOf("=== 'none'");
  assert.ok(other >= 0 && back > other && closed > back, 'a talk with someone else is closed with the touch Back, and the close is waited for');
  assert.match(w, /return false;\s*$/, 'and is not the talk');
  const loop = /for \(let i = 0; i < 4 && !talked; i\+\+\) \{([\s\S]*?)\n {2}\}/.exec(src);
  assert.ok(loop, 'the Use loop');
  const body = loop[1]!;
  assert.match(body, /i > 0 && await t\.eval\(DIALOGUE\)\) \{\s*if \(\(talked = await withHim\(/, 'a late window is checked too');
  assert.match(body, /else talked = await withHim\(`Use \$\{i \+ 1\}/, 'a window the tap opened counts only when it is with him');
  assert.doesNotMatch(body, /talked = await t\.waitFor\(DIALOGUE/, 'an open Dialogue window alone is never the talk');
  assert.doesNotMatch(body, /\{ talked = true;/, 'nor a late one');
});
