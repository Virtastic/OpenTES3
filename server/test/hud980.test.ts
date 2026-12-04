// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-980: one of the three HUD faults s874 showed on 833e1eaf, on the page (the offline row's
// name is server-side: partyframe.test.ts; the compass marks that piled on one spot are stacked
// by the engine compass, partyui.lua, in the Lua runner: the page's own compass is gone, OT3-296).
// The party channel drew the server's own notice as "[Party] ?: <name> is down": a line with no
// sender is the channel's tag and the text. Executes the page's lineHtml.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

function lineHtml() {
  const fn = /function lineHtml\(m\)\{[\s\S]*?\n  \}\n/.exec(html);
  assert.ok(fn, 'lineHtml present');
  const CLABEL = { world: '[World]', party: '[Party]', whisper: '[Whisper]', novice: '[Novice]', fellowship: '[Fellowship]' };
  return new Function('esc', 'CLABEL', 'factionOf', 'rankNameOf', `${fn[0]}; return lineHtml;`)(
    (s: unknown) => String(s), CLABEL, (id: string) => (id ? { name: 'Fighters Guild' } : null), () => 'Swordsman',
  ) as (m: Record<string, unknown>) => string;
}

test('chat (page): a party notice with no sender is "[Party] text", never "?:"', opts, () => {
  const line = lineHtml();
  const down = line({ channel: 'party', text: 's874c-mwzxojru is down. Hold revive on them within 300.0 s to stand them up.', code: 'srv.downed.other_down' });
  srcNoMatch(down, /\?/, down);
  srcNoMatch(down, /class="who"/);
  srcMatch(down, /^<div class="ln c-party sys"><span class="tag">\[Party\]<\/span> s874c-mwzxojru is down\./);
  srcMatch(line({ channel: 'fellowship', text: 'x' }), /^<div class="ln c-fellowship sys">/);
  srcMatch(line({ channel: 'faction', faction: 'fg', text: 'x' }), /^<div class="ln c-faction sys"><span class="tag">\[Fighters Guild\]<\/span> x<\/div>$/);
  // Spoken lines keep their sender; an outgoing whisper names its target; server lines unchanged.
  srcMatch(line({ channel: 'party', from: 'Ann', text: 'hi' }), /<span class="who">Ann:<\/span> hi/);
  srcMatch(line({ channel: 'whisper', to: 'Bo', text: 'psst' }), /<span class="who">to Bo:<\/span> psst/);
  srcMatch(line({ channel: 'faction', faction: 'fg', from: 'Ann', rank: 2, text: 'x' }), /<span class="who">Ann \(Swordsman\):<\/span> x/);
  assert.equal(line({ channel: 'server', text: 'Welcome' }), '<div class="ln c-server">Welcome</div>');
});
