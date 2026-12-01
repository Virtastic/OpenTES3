// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-296: the in-play HUD is the engine's. The party frame, the compass and the revive HUD are
// drawn by openmw.ui (scripts/mp/partyui.lua, reviveui.lua), on by default; the page's HTML
// versions (#omw-party, #omw-compass, the downed panel's rings and words, #omw-protect, the
// revive prompt's ring and notice) are gone, with their Settings switches. The page keeps what the
// engine GUI cannot do: live regions a screen reader hears (omw-party-live says the party's
// changes from the same Lua state; omw-dn-live the downed / reviving / revived ones), the G / H
// keys and the gamepad, and on touch screens the Give up / Help buttons and the revive button.
// Executes the page's PARTYLIVE block.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { STRINGS, format } from '../src/l10n';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const mpUrl = new URL('../../openmw/files/data/scripts/mp/', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const luaOpts = existsSync(new URL('partyui.lua', mpUrl)) ? {} : { skip: 'openmw/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

type Facts = Record<string, { name: string; on: boolean; down: boolean; held: boolean }>;
function live() {
  const m = /\/\*PARTYLIVE\*\/([\s\S]*?)\/\*END PARTYLIVE\*\//.exec(html);
  assert.ok(m, 'the PARTYLIVE block is in the page');
  return new Function(`${m[1]}; return { omwPartyFacts, omwPartySay };`)() as {
    omwPartyFacts(rows: unknown, others: unknown): Facts;
    omwPartySay(prev: Facts | null, next: Facts, t: (c: string, a?: Record<string, string>) => string): string[];
  };
}
const t = (c: string, a?: Record<string, string>) => format(STRINGS.en[c] ?? c, a);

test('party live region: the facts come from the PartyUpdate rows and the downed snapshot', opts, () => {
  const { omwPartyFacts } = live();
  const rows = [{ acct: 'b', name: 'Bob', cell: '-2,-9', playerId: 7 }, { acct: 'c', name: 'Cat' }, { name: 'no acct' }];
  assert.deepEqual(omwPartyFacts(rows, [{ id: 7, held: { by: 'Ann' } }]), {
    b: { name: 'Bob', on: true, down: true, held: true },
    c: { name: 'Cat', on: false, down: false, held: false },
  });
  assert.deepEqual(omwPartyFacts(null, null), {});
  assert.deepEqual(omwPartyFacts('x', 'y'), {});
});

test('party live region: what it says between two looks', opts, () => {
  const { omwPartyFacts: f, omwPartySay: say } = live();
  const bob = { acct: 'b', name: 'Bob', cell: '-2,-9', playerId: 7 }, cat = { acct: 'c', name: 'Cat', cell: 'Balmora', playerId: 8 };
  assert.deepEqual(say(null, f([], []), t), [], 'no party at first: silence');
  assert.deepEqual(say(null, f([bob, cat], []), t), ['In a party with Bob, Cat.']);
  assert.deepEqual(say(f([], []), f([bob], []), t), ['In a party with Bob.'], 'a party from nothing is one line');
  assert.deepEqual(say(f([bob], []), f([bob, cat], []), t), ['Cat joined the party.']);
  assert.deepEqual(say(f([bob, cat], []), f([bob], []), t), ['Cat left the party.']);
  assert.deepEqual(say(f([bob], []), f([], []), t), ['You are no longer in a party.']);
  assert.deepEqual(say(f([bob], []), f([{ acct: 'b', name: 'Bob' }], []), t), ['Bob went offline.']);
  assert.deepEqual(say(f([{ acct: 'b', name: 'Bob' }], []), f([bob], []), t), ['Bob is back online.']);
  assert.deepEqual(say(f([bob], []), f([bob], [{ id: 7 }]), t), ['Bob is down.']);
  assert.deepEqual(say(f([bob], [{ id: 7 }]), f([bob], [{ id: 7, held: { by: 'Cat' } }]), t), ['Bob is being revived.']);
  assert.deepEqual(say(f([bob], [{ id: 7, held: { by: 'Cat' } }]), f([bob], []), t), ['Bob is back up.']);
  assert.deepEqual(say(f([bob], [{ id: 7 }]), f([{ acct: 'b', name: 'Bob' }], []), t), ['Bob went offline.'], 'down then gone: not "back up"');
  assert.deepEqual(say(f([bob, cat], []), f([bob, cat], [{ id: 99 }]), t), [], 'someone outside the party going down: nothing');
});

test('party live region: the markup, the poll and the strings', opts, () => {
  assert.match(html, /<div class="omw-sr" id="omw-party-live" role="status" aria-live="polite" aria-atomic="true"><\/div>/);
  assert.match(html, /var facts = omwPartyFacts\(pj\(m\.partyFrame\), d && d\.on \? d\.others : \[\]\)/, 'the same Lua state the engine frame draws');
  assert.match(html, /setInterval\(partyLiveTick, 500\);/);
  for (const c of ['with', 'joined', 'left', 'none', 'offline', 'online', 'down', 'held', 'up']) {
    assert.ok(STRINGS.en[`page.party.live_${c}`], `page.party.live_${c} is in the table`);
  }
});

test('the HTML HUD is gone: no frame, no compass, no rings, no protection pill, no page switch', opts, () => {
  for (const id of ['omw-party', 'omw-compass', 'omw-protect', 'omw-rv-ring', 'omw-rv-msg', 'omw-dn-hold', 'omw-dn-who', 'omw-dn-why']) {
    assert.doesNotMatch(html, new RegExp(`id="${id}"`), `#${id} removed`);
  }
  assert.doesNotMatch(html, /omw-hud-(party|compass|revive)/, 'no body class for a page twin');
  assert.doesNotMatch(html, /opentes3\.hud(Party|Compass|Revive)/, 'no saved switch');
  assert.doesNotMatch(html, /hud-' \+ h\[0\] \+ '-toggle|page\.set\.hud_/, 'no Settings rows for them');
  // OT3-1036: and the connection indicator's switch went with the indicator.
  assert.doesNotMatch(html, /HUD_KEYS|opentes3\.hudNet|hud-net-toggle|applyHud\(|page\.set\.net|omw\.state\.netview/, 'no page HUD switch at all');
  assert.doesNotMatch(html, /function renderParty|PARTYCOMPASS|compassLayout|dnCompassMarks/);
});

test('touch and gamepad still give up, call for help and start a revive', opts, () => {
  // The engine GUI takes no touch in the browser build (#omw-touch owns the canvas), so the page's
  // controls stay, on screen where the pointer is coarse and in the accessibility tree otherwise.
  assert.match(html, /@media not all and \(any-pointer:coarse\)\{\s*html body #omw-downed \.panel, html body #omw-revive\{ position:fixed;[^}]*clip-path:inset\(50%\);/);
  // The hidden rule must outrank the later layout rules of #omw-downed .panel / #omw-revive (same
  // specificity, later wins: s873 measured a 420x26 box on 6ad759d4). html body adds two type selectors.
  for (const later of [/\n#omw-downed \.panel\{ position:absolute;/, /\n#omw-revive\{ position:fixed; left:50%;/]) assert.match(html, later);
  assert.match(html, /<button type="button" id="omw-dn-giveup"/);
  assert.match(html, /<button type="button" id="omw-dn-help"/);
  assert.match(html, /<button type="button" id="omw-rv-btn" hidden>/);
  assert.match(html, /navigator\.getGamepads/, 'gamepad: Y held gives up, X calls for help');
  assert.match(html, /cmd\('hud:giveup:' \+ \(on \? 'on' : 'off'\)\)/, "the engine panel's give-up bar is fed from every hold");
  assert.match(html, /var k = omwKeyRoute\(e, \{ downed: true \}\);/, 'G and H are the page\'s keys');
});

test('the engine pieces are on by default and mirror their switch', luaOpts, () => {
  const pu = readFileSync(new URL('partyui.lua', mpUrl), 'utf8');
  const ru = readFileSync(new URL('reviveui.lua', mpUrl), 'utf8');
  const pl = readFileSync(new URL('player.lua', mpUrl), 'utf8');
  assert.match(pu, /function M\.new\(env\)\n    local self = \{ enabled = true,/, 'the frame');
  assert.match(pu, /function M\.newCompass\(env\)\n    local self = \{ enabled = true,/, 'the compass');
  assert.match(ru, /function M\.new\(env\)\n    local self = \{ enabled = true,/, 'the revive HUD');
  assert.match(pl, /pcall\(mp\.set, 'hud_' \.\. w, piece and piece\.enabled and 'on' or 'off'\)/);
});
