// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1704 (finding 242): after Esc released the pointer lock in gameplay, the click that took it
// back also reached the game (a swing or an activate). The page counts unlocked canvas mousedowns
// before SDL sees them; the engine drops that press (and its release) in gameplay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { srcMatch } from './srcassert';

const page = join(process.cwd(), '..', 'play', 'index.html');
const cpp = join(process.cwd(), '..', 'openmw', 'apps', 'openmw', 'mwinput', 'mousemanager.cpp');

test('the pointer-lock re-grab click is not a game click (finding 242)', { skip: !existsSync(page) || !existsSync(cpp) }, () => {
  const html = readFileSync(page, 'utf8');
  const i = html.indexOf("window.addEventListener('mousedown', function(e){", html.indexOf('// OT3-1704 (finding 242)'));
  assert.ok(i > 0, 'the page counts unlocked canvas mousedowns');
  const block = html.slice(i, html.indexOf('}, true);', i) + 9);
  // Run the listener: capture phase, counts only canvas downs without the lock.
  let h: ((e: { target: unknown }) => void) | null = null; let capture = false;
  const canvas = {}; const ctx: Record<string, unknown> = {
    canvas, document: { pointerLockElement: null as unknown },
  };
  ctx.window = { addEventListener: (_t: string, f: typeof h, c: boolean) => { h = f; capture = c; } };
  vm.runInNewContext(block, ctx);
  assert.equal(capture, true, 'capture phase, before SDL');
  h!({ target: canvas }); h!({ target: {} });
  (ctx.document as { pointerLockElement: unknown }).pointerLockElement = canvas; h!({ target: canvas });
  assert.equal((ctx.window as Record<string, number>).__omwUnlockedDowns, 1);
  const src = readFileSync(cpp, 'utf8');
  const press = src.slice(src.indexOf('void MouseManager::mousePressed'), src.indexOf('void MouseManager::updateCursorMode'));
  srcMatch(press, /__omwUnlockedDowns/);
  srcMatch(press, /if \(unlockedDown && mInputWrapper->getMouseRelative\(\)\)/);
  const rel = src.slice(src.indexOf('void MouseManager::mouseReleased'), src.indexOf('void MouseManager::mousePressed'));
  srcMatch(rel, /mSwallowRelease & \(1u << id\)/);
});
