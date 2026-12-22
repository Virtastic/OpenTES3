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
