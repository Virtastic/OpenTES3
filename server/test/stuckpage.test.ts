// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-647: the page side of /stuck. The server has no slash commands, so the page turns the line
// into the 'stuck' command instead of sending it to chat; the same command is behind
// Social > Settings > Stuck?. Executes the page's own matcher.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

test('/stuck (and /unstuck, /unstick) alone on a line is the command; anything else is chat', opts, () => {
  const m = /\/\*STUCK\*\/([\s\S]*?)\/\*END STUCK\*\//.exec(html);
  assert.ok(m, 'block present');
  const is = new Function(`${m[1]}; return omwStuckLine;`)() as (line: string) => boolean;
  for (const line of ['/stuck', '/STUCK', '/stuck  ', '/unstuck', '/unstick']) assert.equal(is(line), true, line);
  for (const line of ['/stuck in a wall', 'stuck', 'help /stuck', '/stuckk', '/r /stuck', '']) assert.equal(is(line), false, line);
});

test('sendChat sends the command and never the literal line; Settings has the same button', opts, () => {
  const i = html.indexOf('function sendChat(){');
  assert.ok(i > 0);
  const body = html.slice(i, html.indexOf('\n  }\n', i));
  const at = body.indexOf("if (omwStuckLine(t)){ cmd('stuck'); tx.value = ''; return; }");
  assert.ok(at > 0, 'the line is taken');
  assert.ok(at < body.indexOf("cmd('chatx:"), 'before anything is sent to chat');
  const s = html.indexOf("} else if (sTab === 'settings'){");
  const e = html.indexOf("sec.appendChild(el('h3',null,pageT('page.set.privacy')));", s);
  assert.ok(e > s, 'the Settings tab reaches its Privacy heading');
  const settings = html.slice(s, e);
  srcMatch(settings, /stBtn\.setAttribute\('data-t','stuck'\);/);
  srcMatch(settings, /stBtn\.onclick = function\(\)\{ cmd\('stuck'\);/);
  srcMatch(html, /\/stuck if trapped/, 'the chat hint names it');
});

test('player.lua answers the stuck command in a release build', { skip: !existsSync(new URL('../../openmw/files/data/scripts/mp/player.lua', import.meta.url)) && 'openmw/ is not part of the server image' }, () => {
  const lua = readFileSync(new URL('../../openmw/files/data/scripts/mp/player.lua', import.meta.url), 'utf8');
  srcMatch(/local PAGE_COMMANDS = \{[\s\S]*?\}/.exec(lua)?.[0] ?? '', /stuck = true/);
  srcMatch(lua, /if cmd == 'stuck' then pcall\(function\(\) mp\.sendEvent\('StuckRequest', \{\}\) end\); return end/);
});
