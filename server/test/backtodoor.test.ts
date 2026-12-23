// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1082: the Back button out of the game. The browser shows the character screen as it was left
// (back/forward cache): "Opening the world…", Play greyed out, and its one answer already given.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const file = new URL('../../play/launcher.html', import.meta.url);
const opts = existsSync(file) ? {} : { skip: 'play/ is not part of the server image' };

test('1082: the character screen that comes back from the game starts again; any other page is left alone', opts, () => {
  const html = readFileSync(file, 'utf8');
  const cut = /\/\*BACKTODOOR\*\/([\s\S]*?)\/\*END BACKTODOOR\*\//.exec(html);
  assert.ok(cut, 'the page looks at how it came back');
  const run = (leftForGame: boolean, persisted: boolean): string[] => {
    const did: string[] = [];
    let show = (_e: { persisted: boolean }): void => {};
    const win = { __omwLeftForGame: leftForGame, addEventListener: (t: string, f: typeof show) => { if (t === 'pageshow') show = f; } };
    new Function('window', 'history', 'location', cut[1]!)(win,
      { replaceState: (_s: unknown, _t: string, u: string) => did.push(u) }, { pathname: '/join', reload: () => did.push('reload') });
    show({ persisted });
    return did;
  };
  assert.deepEqual(run(true, true), ['/join#characters', 'reload']);
  assert.deepEqual(run(true, false), [], 'a normal load runs its own course');
  assert.deepEqual(run(false, true), [], 'the chooser, or a character screen nobody left for the game');
  assert.match(html, /window\.__omwLeftForGame = true;\s*\n\s*location\.href = 'index\.html' \+ frag;/);
});

// Finding 2045: the ticket leaves the address the moment it is read, so a reload of the characters' page, or Back from the
// game where the browser did not keep the page, came without one and was sent to the front page.
test('2045: a reload of the characters\' page stays with the characters while the tab holds the sign-in', opts, () => {
  const html = readFileSync(file, 'utf8');
  const head = /<script>\s*\n \/\/ TWO MODES, ONE FILE[\s\S]*?<\/script>/.exec(html)?.[0].replace(/<\/?script>/g, '');
  assert.ok(head, 'the script that runs before the page is drawn');
  const run = (hash: string, held: string | null | 'blocked', pathname = '/join'): string[] => {
    const did: string[] = [];
    new Function('window', 'location', 'history', 'sessionStorage', 'localStorage', head)({},
      { pathname, hash, search: '', replace: (u: string) => did.push('go ' + u) }, { replaceState: (_s: unknown, _t: string, u: string) => did.push(u) },
      { getItem: (k: string) => { if (held === 'blocked') throw new Error('blocked'); return k === 'opentes3-mp-session' ? held : null; }, removeItem() {} }, { setItem() {} });
    return did;
  };
  const session = JSON.stringify({ account: 'a', lockerToken: 'tok' });
  assert.deepEqual(run('', session), ['/join#characters'], 'the characters, asked for afresh');
  for (const held of [null, '{}', 'not json', 'blocked'] as const) assert.deepEqual(run('', held), ['go /'], `no sign-in here (${held}): the front page`);
  assert.deepEqual(run('#mpticket=t', session), []); assert.deepEqual(run('#characters', null), [], 'these say themselves what they are');
  assert.deepEqual(run('', session, '/'), [], 'the front page stays the front page');
});
