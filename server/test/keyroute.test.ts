// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-159: the page's own keys in play (play/index.html omwKeyRoute). T is Rest/Wait in
// Morrowind's default bindings, so it must reach the game; chat is Enter, Social is O, and both
// match the PHYSICAL key so a non-QWERTY layout gets the same position. Executes the block.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

type Ev = { code?: string; key?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; isComposing?: boolean; keyCode?: number };
type St = { socialKey?: string; ready?: boolean; netHold?: boolean; chatOpen?: boolean; socialOpen?: boolean; engineWindow?: boolean; downed?: boolean; prompt?: boolean; engineMode?: string; whisperIn?: boolean };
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
  assert.equal(r({ code: 'Enter', key: 'Enter' }, { ready: false, engineWindow: true }), null, 'creation screens (name typing) keep Enter');
  assert.equal(r({ code: 'KeyO', key: 'o' }, { ready: false, engineWindow: true }), null, 'and O');
  assert.equal(r({ code: 'Enter', key: 'Enter' }, { ready: true, netHold: true }), null, 'nothing behind Reconnecting');
  assert.equal(r({ code: 'Enter', key: 'Process', isComposing: true }, world), null, 'an IME composition is not a shortcut');
  assert.equal(r({ code: 'Enter', key: 'Process', keyCode: 229 }, world), null);
});

test('key route while downed: G gives up, H calls for help', opts, () => {
  const r = route();
  assert.equal(r({ code: 'KeyG', key: 'g' }, { downed: true }), 'giveup');
  assert.equal(r({ code: 'KeyH', key: 'h' }, { downed: true }), 'help');
  assert.equal(r({ code: 'KeyG', key: 'п' }, { downed: true }), 'giveup');
  assert.equal(r({ code: 'KeyG', key: 'g' }, world), null, 'not downed: G is the game\'s');
  assert.equal(r({ code: 'KeyT', key: 't' }, { downed: true }), null);
  assert.equal(r({ code: 'KeyU', key: 'g' }, { downed: true }), 'giveup', 'Dvorak: the key labelled G');
  assert.equal(r({ code: 'KeyG', key: 'i' }, { downed: true }), null, 'Dvorak: the key labelled I');
  srcMatch(html, /dn\.keyG = e\.code \|\| 'g'/, 'the key that began the hold ends it');
});

test('no page key handler still takes T, and the Lua side no longer opens chat on it', opts, () => {
  srcNoMatch(html, /k === 't'/, 'the old T branch is gone');
  srcMatch(html, /var act = omwKeyRoute\(e, \{/, 'the world handler goes through the route');
  srcMatch(html, /omwKeyRoute\(e, \{ downed: true \}\)/, 'so does the downed one');
  srcMatch(html, /Press <span class="key">Enter<\/span> to talk/, 'the tour names Enter');
  const lua = new URL('../../openmw/files/data/scripts/mp/player.lua', import.meta.url);
  if (existsSync(lua)) srcNoMatch(readFileSync(lua, 'utf8'), /key\.symbol == 't'/);
});

test('gamepad: the page says honestly what a controller cannot reach', opts, () => {
  const m = /\/\*PADNOTE\*\/([\s\S]*?)\/\*END PADNOTE\*\//.exec(html);
  assert.ok(m, 'note block present');
  const note = new Function(`${m[1]}; return PAD_NOTE;`)() as string;
  srcMatch(note, /Chat, the Social window and the page's pop-ups still need the keyboard and mouse/);
  srcMatch(html, /addEventListener\('gamepadconnected'/);
  srcMatch(html, /n\.id = 'omw-pad-note'; n\.setAttribute\('role', 'status'\)/);
});

test('OT3-278: a live trade toast answers to Y/N in the world, never inside an engine window or a panel', opts, () => {
  const r = route();
  const s = { ...world, prompt: true } as St;
  assert.equal(r({ code: 'KeyY', key: 'y' }, s), 'accept');
  assert.equal(r({ code: 'KeyN', key: 'n' }, s), 'decline');
  assert.equal(r({ code: 'KeyY', key: 'y' }, world), null, 'no toast: Y is the game\'s');
  // Finding 1738: the toast says Y and N, so the key that prints the letter answers.
  assert.equal(r({ code: 'KeyZ', key: 'y' }, s), 'accept', 'German: the key labelled Y');
  assert.equal(r({ code: 'KeyY', key: 'z' }, s), null, 'German: the key labelled Z accepts nothing');
  assert.equal(r({ code: 'KeyL', key: 'n' }, s), 'decline', 'Dvorak');
  assert.equal(r({ code: 'KeyY', key: 'н' }, s), 'accept', 'Russian: no Latin letter, the position counts');
  assert.equal(r({ code: 'KeyY', key: 'y' }, { ...s, engineWindow: true }), null);
  assert.equal(r({ code: 'KeyY', key: 'y' }, { ...s, chatOpen: true }), null, 'typing a y in chat');
});

test('OT3-278: server prompts never open the Social panel by themselves', opts, () => {
  const poll = html.slice(html.indexOf('OT3-278: A SERVER PROMPT'), html.indexOf('var tro = pjTrade(m.trade);') + 600);
  // The one allowed opener: a trade the player accepted (phase 'open') brings its card up. Since
  // OT3-952 that decision is omwTradeCardStep's (act 'open' only for phase 'open' with the panel
  // shut; tradebusy.test.ts runs it), dispatched here.
  srcNoMatch(poll.replace(/else if \(tstep\.act === 'open'\)\{ sTab = 'friends'; openSocial\(\); \}/, ''), /openSocial\(\)/);
  srcMatch(html, /if \(tro\.phase === 'open'\) return socialOpen \? \{ act: null, byTrade: byTrade \} : \{ act: 'open', byTrade: true \};/);
  srcMatch(poll, /omwPromptShow\(\{ kind: 'trade'/);
});

test('OT3-278: a session reset closes the page overlays that held the Interface mode and drops a stale prompt', opts, () => {
  const i = html.indexOf("if ((m.sessionReset || '') !== seenSessionReset)");
  assert.ok(i > 0);
  const blk = html.slice(i, i + 300);
  srcMatch(blk, /omwPromptClear\(\); if \(socialOpen\) closeSocial\(\); if \(chatOpen\) closeChat\(\);/);
  srcMatch(blk, /var first = seenSessionReset === null/, 'the first poll after load is not a reset');
});

test('OT3-278: Enter opens chat over shopping/looting/inventory/journal, never over dialogue, books, name fields or a message box', opts, () => {
  const r = route();
  const enter = { code: 'Enter', key: 'Enter' };
  for (const m of ['Barter', 'Container', 'Interface', 'Journal']) assert.equal(r(enter, { ...world, engineWindow: true, engineMode: m }), 'chat', m);
  for (const m of ['Dialogue', 'Book', 'Scroll', 'MessageBox', 'ChargenName', 'SpellCreation', 'Enchanting']) assert.equal(r(enter, { ...world, engineWindow: true, engineMode: m }), null, m);
  assert.equal(r({ code: 'KeyO', key: 'o' }, { ...world, engineWindow: true, engineMode: 'Barter' }), null, 'Social stays out of engine windows');
});

function layout(): (s: Record<string, unknown>) => { engineWindow: boolean; scale: number; reserveBottom: number; reserveLeft: number } {
  const m = /\/\*HUDLAYOUT\*\/([\s\S]*?)\/\*END HUDLAYOUT\*\//.exec(html);
  assert.ok(m, 'layout block present');
  return new Function(`${m[1]}; return omwHudLayout;`)() as never;
}

test('OT3-278 layout contract: overlays yield to engine windows, not to our own Interface hold; reserves scale with the GUI', opts, () => {
  const l = layout();
  assert.equal(l({ uiMode: 'none' }).engineWindow, false);
  assert.equal(l({ uiMode: 'Barter' }).engineWindow, true);
  assert.equal(l({ uiMode: 'Interface', ourOverlay: true }).engineWindow, false, 'the chat/social panel is ours');
  assert.equal(l({ uiMode: 'Interface' }).engineWindow, true, 'the real inventory');
  const one = l({ uiMode: 'none', guiScale: 1, pageScale: 1 });
  assert.equal(one.reserveBottom, 84, 'above the 65-unit minimap at 12 from the bottom, plus a gap');
  const big = l({ uiMode: 'none', guiScale: 3, pageScale: 1.5 });
  assert.equal(big.scale, 2);
  assert.equal(big.reserveBottom, 168, 'a 2x GUI doubles the reserve');
  assert.equal(l({ uiMode: 'none', guiScale: 'x' }).scale, 1, 'no engine report: 1');
  assert.equal(l({ uiMode: 'none', guiScale: 100, pageScale: 1 }).scale, 4, 'clamped');
  // the CSS reads the reserve and fades the closed chat feed in an engine window (the party frame
  // and compass are the engine's own HUD since OT3-296)
  srcMatch(html, /bottom:calc\(14px \+ var\(--omw-hud-reserve-b, 84px\)\)/);
  srcMatch(html, /body\.omw-engine-window #omw-chat:not\(\.active\) \.feed\{ opacity:0;/);
  // 1366x768: the feed stays inside 42vw and 24vh
  srcMatch(html, /width:min\(440px, 42vw\)/);
  srcMatch(html, /height:min\(190px, 24vh\)/);
});

test('OT3-278: the harness login switches (mpauto, pass) are honoured on loopback pages only', opts, () => {
  srcMatch(html, /var harnessHost = \/\^\(127\\\.0\\\.0\\\.1\|localhost/);
  srcMatch(html, /var mpPass = harnessHost \? /);
  srcMatch(html, /if \(harnessHost && \/\[\?&\]mpauto=1/);
});

test('OT3-278: online, a lowered actors processing range is raised to the page\'s online floor', opts, () => {
  const i = html.indexOf('ONLINE, THE ACTORS PROCESSING RANGE HAS A FLOOR');
  assert.ok(i > 0);
  const blk = html.slice(i, i + 1400);
  srcMatch(blk, /if \(ENV\.OPENMW_MP_URL && FS\.analyzePath\(ucfg2\)\.exists\)/);
  srcMatch(blk, /Number\(mR\[1\]\) < floorR/);
});

test('OT3-763: in character creation Enter and O say they unlock later; Enter answers a whisper', opts, () => {
  const r = route();
  const cg: St = { ready: false };
  assert.equal(r({ code: 'Enter', key: 'Enter' }, cg), 'locked', 'Enter in the world in creation: the toast');
  assert.equal(r({ code: 'KeyO', key: 'o' }, cg), 'locked', 'O: the toast');
  assert.equal(r({ code: 'KeyT', key: 't' }, cg), null, 'other keys are the game\'s');
  assert.equal(r({ code: 'Enter', key: 'Enter' }, { ready: false, whisperIn: true }), 'chat', 'a friend whispered: Enter answers');
  assert.equal(r({ code: 'KeyO', key: 'o' }, { ready: false, whisperIn: true }), 'locked', 'Social stays locked');
  assert.equal(r({ code: 'Enter', key: 'Enter' }, { ready: false, chatOpen: true }), null, 'the open whisper chat keeps its field');
  assert.equal(r({ code: 'Enter', key: 'Enter' }, { ready: false, netHold: true }), null, 'nothing behind Reconnecting');
  assert.equal(r({ code: 'Enter', key: 'Enter' }, { ready: false, whisperIn: true, engineWindow: true }), null, 'an engine window keeps Enter');
  // the page shows the toast and lets the key reach the game
  srcMatch(html, /if \(act === 'locked'\)\{ showCgNote\(\); return; \}/);
});

// OT3-1063 (finding 035): the Social key is the one bound in Options > Controls. Binding O to
// another action unbinds Social (the binder moves the key), and a hard O on the page swallowed
// that action. social.lua mirrors the binding's SDL scancode as state.socialKey.
function keyBlock(): string {
  const m = /\/\*KEYROUTE\*\/([\s\S]*?)\/\*END KEYROUTE\*\//.exec(html);
  assert.ok(m, 'route block present');
  return m[1] ?? '';
}

test('finding 035: the page takes the Social key the player bound, not a hard O', opts, () => {
  const r = route();
  const P = String(4 + 15); // SDL_SCANCODE_P
  assert.equal(r({ code: 'KeyP', key: 'p' }, { ready: true, socialKey: P }), 'social', 'Social rebound to P: P opens it');
  assert.equal(r({ code: 'KeyO', key: 'o' }, { ready: true, socialKey: P }), null, 'and O reaches the game (the action bound to it)');
  assert.equal(r({ code: 'KeyO', key: 'o' }, { ready: true, socialKey: '0' }), null, 'Social unbound: O is the game\'s');
  assert.equal(r({ code: 'KeyP', key: 'p' }, { ready: true, socialKey: '0' }), null);
  assert.equal(r({ code: 'KeyO', key: 'o' }, { ready: true, socialKey: '18' }), 'social', 'bound to O (18): O');
  assert.equal(r({ code: 'KeyO', key: 'o' }, { ready: true }), 'social', 'no mirror yet (an older engine): O, as before');
  assert.equal(r({ key: 'o' }, { ready: true, socialKey: P }), null, 'no e.code: only the default O is told by its character');
  assert.equal(r({ code: 'KeyP', key: 'p' }, { ready: false, socialKey: P }), 'locked', 'creation: the bound key shows the toast');
  assert.equal(r({ code: 'KeyO', key: 'o' }, { ready: false, socialKey: P }), null, 'and O is the game\'s');
  assert.equal(r({ code: 'F5', key: 'F5' }, { ready: true, socialKey: '62' }), 'social', 'a function key');
  assert.equal(r({ code: 'KeyP', key: 'p' }, { ready: true, socialKey: P, engineWindow: true }), null, 'an engine window still keeps it');
  assert.equal(r({ code: 'Enter', key: 'Enter' }, { ready: true, socialKey: P }), 'chat', 'chat stays on Enter');
});

test('finding 035: SDL scancodes name the physical keys the page sees (e.code)', opts, () => {
  const f = new Function(`${keyBlock()}; return [omwSdlKeyCode, omwKeyLabel];`)() as [(n?: string | number) => string | null, (c: string | null) => string];
  const [code, label] = f;
  const want: Array<[number, string]> = [[4, 'KeyA'], [18, 'KeyO'], [29, 'KeyZ'], [30, 'Digit1'], [38, 'Digit9'], [39, 'Digit0'],
    [40, 'Enter'], [44, 'Space'], [58, 'F1'], [69, 'F12'], [89, 'Numpad1'], [97, 'Numpad9'], [98, 'Numpad0'], [225, 'ShiftLeft']];
  for (const [n, c] of want) assert.equal(code(String(n)), c, `scancode ${n}`);
  assert.equal(code(undefined), 'KeyO', 'no mirror: O');
  assert.equal(code('0'), null, 'unbound or a mouse button: no key');
  assert.equal(code('300'), null, 'a key the table does not name: no key (the engine action still works)');
  assert.equal(label('KeyP'), 'P');
  assert.equal(label('Digit1'), '1');
  assert.equal(label('F5'), 'F5');
});

test('finding 035: the binding reaches the page: engine getter, mp.actionKey, social.lua mirror, the route call', opts, (t) => {
  srcMatch(html, /socialKey: \(mpState\(\) \|\| \{\}\)\.socialKey \}\);/, 'the keydown handler hands the mirror to the route');
  const root = new URL('../../', import.meta.url);
  const lua = new URL('openmw/files/data/scripts/mp/social.lua', root);
  const cpp = new URL('openmw/apps/openmw/mwmp/luabindings.cpp', root);
  if (!existsSync(lua) || !existsSync(cpp)) { t.skip('the engine\'s half was not read: openmw/ is not here'); return; }
  const l = readFileSync(lua, 'utf8');
  srcMatch(l, /mp\.actionKey\('social'\)/);
  srcMatch(l, /set\('socialKey', v\)/);
  srcMatch(l, /onFrame = function\(\)\s*mirrorSocialKey\(/);
  const c = readFileSync(cpp, 'utf8');
  srcMatch(c, /api\["actionKey"\]/);
  srcMatch(c, /getActionKeyScancode\(MWInput::A_Social\)/);
});
