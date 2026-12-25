// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2911: the telemetry's once-per-load state= part held the display names of the players (the roster, nameplates, party frame, compass).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..'), PAGE = join(ROOT, 'play', 'index.html'), LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp');
const html = existsSync(PAGE) ? readFileSync(PAGE, 'utf8') : '';
const NAME = 'Nerevarine Q';

function dump(state: Record<string, unknown>): string {
  const m = /\nvar OMW_STATE_DUMP = [\s\S]*?\nfunction omwStateDump\(s\)\{[\s\S]*?\n\}\n/.exec(html);
  assert.ok(m, 'omwStateDump is gone');
  return (new Function(m[0] + 'return omwStateDump;')() as (s: unknown) => string)(state);
}

test('OT3-2911: no key that carries a display name reaches the line, and what the scripts believe does', { skip: !html && 'play/ is not in this build context' }, () => {
  // Every key the game's scripts set that can hold a name, each with one in it, and one nobody has thought of yet.
  const named = ['players', 'platesTexts', 'hudPartyDrawn', 'hudCompassDrawn', 'partyFrame', 'partymapMarkers', 'partymapDrawn', 'partyFinder', 'partyInvites', 'invites', 'invitedTo',
    'whoami', 'lastChatLine', 'mail', 'mailResult', 'msgBox', 'mentor', 'summonFriend', 'downed', 'trade', 'cellNpcs', 'friends', 'characters', 'profileUsername', 'lastKey', 'tomorrowsKey'];
  const s: Record<string, unknown> = Object.fromEntries(named.map((k) => [k, `[{"id":1,"name":"${NAME}"}]`]));
  const line = dump({ ...s, netstate: 'Joined', cell: '-2,-9', simReady: '1', chargenDone: '1', viewDistanceWhy: 'x'.repeat(61) });
  assert.doesNotMatch(line, new RegExp(NAME));
  assert.equal(line, ' state={"netstate":"Joined","simReady":"1","cell":"-2,-9","chargenDone":"1"}');
  srcMatch(html, /if \(!dumped\) \{ dumped = true; line \+= omwStateDump\(s\); \}/);
});

test('OT3-2911: the keys it does send are set from no name in the scripts', { skip: !(html && existsSync(LUA)) && 'openmw/ is not in this build context' }, () => {
  const keys: string[] = (/OMW_STATE_DUMP = \(([\s\S]*?)\)\.split/.exec(html)![1]!.match(/[A-Za-z_]+/g) ?? []);
  assert.ok(keys.length > 30);
  for (const f of readdirSync(LUA).filter((n) => n.endsWith('.lua')))
    for (const l of readFileSync(join(LUA, f), 'utf8').split('\n')) {
      const m = /mp\.set,? ?\(?'(\w+)',(.*)/.exec(l);
      if (m && keys.includes(m[1]!)) assert.doesNotMatch(m[2]!, /[Nn]ame\b|title|text/, `${f}: ${l.trim().slice(0, 120)}`);
    }
});
