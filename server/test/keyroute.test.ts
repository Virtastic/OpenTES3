// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-159: the page's own keys in play (play/index.html omwKeyRoute). T is Rest/Wait in
// Morrowind's default bindings, so it must reach the game; chat is Enter, Social is O, and both
// match the PHYSICAL key so a non-QWERTY layout gets the same position. Executes the block.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

type Ev = { code?: string; key?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; isComposing?: boolean; keyCode?: number };
type St = { ready?: boolean; netHold?: boolean; chatOpen?: boolean; socialOpen?: boolean; engineWindow?: boolean; downed?: boolean; prompt?: boolean };
function route(): (e: Ev, s: St) => string | null {
  const m = /\/\*KEYROUTE\*\/([\s\S]*?)\/\*END KEYROUTE\*\//.exec(html);
  assert.ok(m, 'route block present');
  return new Function(`${m[1]}; return omwKeyRoute;`)() as (e: Ev, s: St) => string | null;
}
const world: St = { ready: true };

test('key route in the world: T reaches the game, Enter opens chat, O opens Social', opts, () => {
  const r = route();
  assert.equal(r({ code: 'KeyT', key: 't' }, world), null, 'T is Rest/Wait: never taken by the page');
  assert.equal(r({ code: 'Enter', key: 'Enter' }, world), 'chat');
  assert.equal(r({ code: 'NumpadEnter', key: 'Enter' }, world), 'chat');
  assert.equal(r({ code: 'KeyO', key: 'o' }, world), 'social');
  assert.equal(r({ code: 'Space', key: ' ' }, world), null, 'Activate is the game\'s');
  assert.equal(r({ code: 'KeyO', key: 'o', ctrlKey: true }, world), null, 'modifiers are the browser\'s');
});

test('key route matches the physical key, so other layouts keep the same positions', opts, () => {
  const r = route();
  assert.equal(r({ code: 'KeyO', key: 'щ' }, world), 'social', 'Cyrillic layout: the O position');
  assert.equal(r({ code: 'KeyS', key: 'o' }, world), null, 'Dvorak: the key that types o sits on S (Move Back)');
  assert.equal(r({ key: 'o' }, world), 'social', 'no code at all: the character is the fallback');
});

test('key route with chat or Social open, or an engine window up', opts, () => {
  const r = route();
  assert.equal(r({ code: 'Enter', key: 'Enter' }, { ready: true, chatOpen: true }), 'chat', 'chat open but focus elsewhere: back into the field (in the field, typing() sends first)');
  assert.equal(r({ code: 'KeyO', key: 'o' }, { ready: true, socialOpen: true }), 'social', 'O closes Social again');
  assert.equal(r({ code: 'Enter', key: 'Enter' }, { ready: true, engineWindow: true }), null, 'dialogue / Rest window owns Enter');
  assert.equal(r({ code: 'KeyO', key: 'o' }, { ready: true, engineWindow: true }), null);
  assert.equal(r({ code: 'Enter', key: 'Enter' }, { ready: false }), null, 'nothing before the character exists');
  assert.equal(r({ code: 'Enter', key: 'Enter' }, { ready: true, netHold: true }), null, 'nothing behind Reconnecting');
  assert.equal(r({ code: 'Enter', key: 'Process', isComposing: true }, world), null, 'an IME composition is not a shortcut');
  assert.equal(r({ code: 'Enter', key: 'Process', keyCode: 229 }, world), null);
});

test('key route while downed: G gives up, H calls for help, by physical key', opts, () => {
  const r = route();
  assert.equal(r({ code: 'KeyG', key: 'g' }, { downed: true }), 'giveup');
  assert.equal(r({ code: 'KeyH', key: 'h' }, { downed: true }), 'help');
  assert.equal(r({ code: 'KeyG', key: 'п' }, { downed: true }), 'giveup');
  assert.equal(r({ code: 'KeyG', key: 'g' }, world), null, 'not downed: G is the game\'s');
  assert.equal(r({ code: 'KeyT', key: 't' }, { downed: true }), null);
});

test('no page key handler still takes T, and the Lua side no longer opens chat on it', opts, () => {
  assert.doesNotMatch(html, /k === 't'/, 'the old T branch is gone');
  assert.match(html, /var act = omwKeyRoute\(e, \{/, 'the world handler goes through the route');
  assert.match(html, /omwKeyRoute\(e, \{ downed: true \}\)/, 'so does the downed one');
  assert.match(html, /Press <span class="key">Enter<\/span> to talk/, 'the tour names Enter');
  const lua = new URL('../../openmw/files/data/scripts/mp/player.lua', import.meta.url);
  if (existsSync(lua)) assert.doesNotMatch(readFileSync(lua, 'utf8'), /key\.symbol == 't'/);
});

test('gamepad: the page says honestly what a controller cannot reach', opts, () => {
  const m = /\/\*PADNOTE\*\/([\s\S]*?)\/\*END PADNOTE\*\//.exec(html);
  assert.ok(m, 'note block present');
  const note = new Function(`${m[1]}; return PAD_NOTE;`)() as string;
  assert.match(note, /Chat, the Social window and the page's pop-ups still need the keyboard and mouse/);
  assert.match(html, /addEventListener\('gamepadconnected'/);
  assert.match(html, /n\.id = 'omw-pad-note'; n\.setAttribute\('role', 'status'\)/);
});

test('OT3-278: a live trade toast answers to Y/N in the world, never inside an engine window or a panel', opts, () => {
  const r = route();
  const s = { ...world, prompt: true } as St;
  assert.equal(r({ code: 'KeyY', key: 'y' }, s), 'accept');
  assert.equal(r({ code: 'KeyN', key: 'n' }, s), 'decline');
  assert.equal(r({ code: 'KeyY', key: 'y' }, world), null, 'no toast: Y is the game\'s');
  assert.equal(r({ code: 'KeyY', key: 'y' }, { ...s, engineWindow: true }), null);
  assert.equal(r({ code: 'KeyY', key: 'y' }, { ...s, chatOpen: true }), null, 'typing a y in chat');
});

test('OT3-278: server prompts never open the Social panel by themselves', opts, () => {
  const poll = html.slice(html.indexOf('OT3-278: A SERVER PROMPT'), html.indexOf('var tro = pj(m.trade);') + 600);
  assert.doesNotMatch(poll.replace(/tro\.phase === 'open' && !socialOpen\)\{ sTab = 'friends'; openSocial\(\);/, ''), /openSocial\(\)/);
  assert.match(poll, /omwPromptShow\(\{ kind: 'trade'/);
});

test('OT3-278: a session reset closes the page overlays that held the Interface mode and drops a stale prompt', opts, () => {
  const i = html.indexOf("if ((m.sessionReset || '') !== seenSessionReset)");
  assert.ok(i > 0);
  const blk = html.slice(i, i + 300);
  assert.match(blk, /omwPromptClear\(\); if \(socialOpen\) closeSocial\(\); if \(chatOpen\) closeChat\(\);/);
  assert.match(blk, /var first = seenSessionReset === null/, 'the first poll after load is not a reset');
});
