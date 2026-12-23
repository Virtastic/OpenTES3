// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1086: single player lost everything since the last save when the browser took the graphics
// card away: the page said "Your game is safe" and reloaded. The engine is whole at that moment, so the
// page has it write an Autosave first, outside of any frame, and says what the player comes back to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { srcMatch } from './srcassert';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const stateUrl = new URL('../../openmw/apps/openmw/mwstate/statemanagerimp.cpp', import.meta.url);
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const opts = html ? {} : { skip: 'play/ is not part of the server image' };
const DETAIL = 'The browser lost the graphics card for a moment. Your game is safe. Reloading…';

/* eslint-disable @typescript-eslint/no-explicit-any */
function lose(o: { online?: boolean; running?: number; save?: () => number }) {
  const m = /\/\*GPUSAVE\*\/([\s\S]*?)\/\*END GPUSAVE\*\//.exec(html);
  assert.ok(m, 'the GPUSAVE block is in play/index.html');
  const calls: string[] = [], later: (() => void)[] = [], el = { textContent: '' };
  const M: any = { __omwRunning: o.running ?? 1, __omwRuntimeUp: true };
  if (o.save) M._omw_rescue_save = () => { calls.push('save'); return o.save!(); };
  const win: any = { __omwMPEnabled: !!o.online, Module: M };
  const overlay = (_t: string, d: string) => { calls.push('overlay'); M.__omwRunning = false; el.textContent = d; }; // killEngine
  const show = new Function('window', 'document', 'fatalOverlay', 'append', 'setTimeout', `${m[1]}\nreturn omwGpuOverlay;`)(
    win, { getElementById: () => el }, overlay, () => {}, (f: () => void) => later.push(f));
  show('Graphics context lost', DETAIL);
  assert.deepEqual(calls, ['overlay'], 'nothing is saved inside the call: a WebGPU loss is told during a frame');
  later.forEach((f) => f());
  return { calls, text: el.textContent };
}

test('1086: single player is saved before the reload, and the panel says so', opts, () => {
  const r = lose({ save: () => 1 });
  assert.deepEqual(r.calls, ['overlay', 'save']);
  assert.match(r.text, /Your game was saved as “Autosave”\. Reloading/);
});

test('1086: where no save can be made the panel does not promise one', opts, () => {
  for (const save of [() => 0, () => { throw new Error('memory access out of bounds'); }, undefined]) {
    const r = lose({ save });
    assert.doesNotMatch(r.text, /safe/);
    assert.match(r.text, /goes back to your last save\. Reloading/);
  }
});

test('1086: online, and at the title menu, nothing changes', opts, () => {
  for (const o of [{ online: true }, { running: 0 }]) {
    const r = lose({ ...o, save: () => 1 });
    assert.deepEqual([r.calls, r.text], [['overlay'], DETAIL]);
  }
});

test('1086: every reload for a lost graphics card goes this way', opts, () => {
  const code = html.replace(/\/\*GPUSAVE\*\/[\s\S]*?\/\*END GPUSAVE\*\//, '');
  const promises = [...code.matchAll(/(\w+)\([^;]{0,200}?Your game is safe\./g)].map((m) => m[1]);
  assert.ok(promises.length >= 5, 'the texts are found');
  for (const fn of promises) assert.ok(['omwGpuOverlay', 'gpuReloadSame', 'omwPreflightFail'].includes(fn!), `${fn} promises a safe game`);
  srcMatch(html.slice(html.indexOf('var gpuReloadSame')).slice(0, 500), /omwGpuOverlay\(title, detail\)/);
});

test('1086: the save draws nothing and keeps the rules of the save before a rest', existsSync(stateUrl) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const cpp = readFileSync(stateUrl, 'utf8'), at = cpp.indexOf('StateManager::rescueSave()');
  assert.ok(at > 0);
  const body = cpp.slice(at, cpp.indexOf('\n}', at));
  for (const rule of [/isOnlineSession\(\)/, /State_Running/, /sCharGenState/, /rescueWouldLoseAnAnswer\(\)/, /isDead\(\)/, /quickSave\("Autosave"\)/]) srcMatch(body, rule);
  srcMatch(cpp, /if \(!mRescueSave\)\s*\{[^}]*writeScreenshot/);
  srcMatch(cpp, /mRescueSave \? noScreen : \*/);
});

// Finding 1677: with the inventory, a shop, a book or a conversation open no save was made, and the player went back to the last one.
test('1677: an open window does not cost the game; a question that waits for an answer still does', existsSync(stateUrl) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const cpp = readFileSync(stateUrl, 'utf8'), modes = readFileSync(new URL('../mwgui/mode.hpp', stateUrl), 'utf8');
  const cut = (from: string) => { const i = cpp.indexOf(from); assert.ok(i > 0, from); return cpp.slice(i, cpp.indexOf('\n    }', i) > 0 ? cpp.indexOf('\n}', i) : undefined); };
  const rule = cut('bool rescueWouldLoseAnAnswer()'), save = cut('StateManager::rescueSave()'), quick = cut('StateManager::quickSave(');
  srcMatch(rule, /isInteractiveMessageBoxActive\(\)/);
  srcMatch(rule, /containsMode\(MWGui::GM_Dialogue\) && [\s\S]*?isInChoice\(\)/);
  assert.doesNotMatch(save, /isSavingAllowed/);
  srcMatch(quick, /mRescueSave \|\| [\s\S]*?isSavingAllowed\(\)/);
  assert.ok(save.indexOf('goodbyeSelected()') > 0 && save.indexOf('goodbyeSelected()') < save.indexOf('quickSave('), 'a bribe does not become permanent');
  // The rule refuses a range of the list of windows: what stands in it is what is meant.
  srcMatch(rule, /mode = MWGui::GM_Levelup; mode <= MWGui::GM_Jail; \+\+mode/);
  const names = [...modes.slice(modes.indexOf('enum GuiMode'), modes.indexOf('};')).matchAll(/^\s*(GM_\w+)/gm)].map((m) => m[1]!);
  assert.deepEqual(names.slice(names.indexOf('GM_Levelup'), names.indexOf('GM_Jail') + 1), ['GM_Levelup', 'GM_Name', 'GM_Race', 'GM_Birth', 'GM_Class',
    'GM_ClassGenerate', 'GM_ClassPick', 'GM_ClassCreate', 'GM_Review', 'GM_Loading', 'GM_LoadingWallpaper', 'GM_Jail']);
});

const s2077 = new URL('../../wasm-build/mp-scenarios/s2077-sp-lost-gpu-keeps-progress.mjs', import.meta.url);
test('1086: s2077 plays on the renderer of the run, and does not take a save without a picture for half a save', existsSync(s2077) ? {} : { skip: 'wasm-build/ is not part of the server image' }, () => {
  const src = readFileSync(s2077, 'utf8');
  srcMatch(src, /rawPath: withRenderer\('\/index\.html\?nomw', gpuMode\)/); // the harness adds no ?renderer= to a rawPath: it played on WebGL2 in a WebGPU run
  srcMatch(src, /\.chosen\)"\), asked/);
  const floor = Number(/list\[0\]\[1\] > ([\d_]+)/.exec(src)![1]!.replace(/_/g, ''));
  assert.ok(floor > 0 && floor < 11_802, `${floor}: the rescue save of fa9f1157 had 11,802 bytes`);
});
