// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-273 (client pass): "whose story the party is in" on play/index.html. Markup, CSS and JS
// each sit in ONE delimited block; the pure text/co-presence helpers are extracted and run;
// scope resolution for the whole page is pagescope.test.ts's job.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { STRINGS, format } from '../src/l10n';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

function block(kind: string): string {
  const re = new RegExp(`OT3-273 PARTY WORLD ${kind}: BEGIN([\\s\\S]*?)OT3-273 PARTY WORLD ${kind}: END`, 'g');
  const all = [...html.matchAll(re)];
  assert.equal(all.length, 1, `exactly one ${kind} block`);
  return all[0]![1]!;
}

type W = Record<string, unknown>;
interface PW {
  pwLine(w: W | null): string;
  pwToastText(w: W | null): string;
  pwRelation(q: W, n: string): string;
}
function helpers(): PW {
  const m = /\/\*PARTYWORLD\*\/([\s\S]*?)\/\*END PARTYWORLD\*\//.exec(html);
  assert.ok(m, 'helper block present');
  const pj = (s: string) => { try { return JSON.parse(s); } catch { return null; } };
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  // OT3-944: the words are page.* codes; the page's translator, English here, renders them.
  const pageT = (c: string, a?: Record<string, string>) => format(STRINGS.en[c] ?? c, a);
  return new Function('pj', 'esc', 'pageT', `${m[1]}; return { pwLine, pwToastText, pwRelation };`)(pj, esc, pageT) as PW;
}

test('party world: one markup, CSS and JS block; toasts and the frame line are announced politely', opts, () => {
  const mk = block('MARKUP');
  srcMatch(mk, /id="omw-pw-toast" role="status" aria-live="polite"/);
  srcMatch(mk, /id="omw-pw-live" role="status" aria-live="polite"/);
  srcMatch(mk, /id="omw-pw-hint" role="status" aria-live="polite"/);
  srcMatch(mk, /<button type="button" id="omw-pw-why"[ >]/, 'the hint opens Stories with a real button');
  srcMatch(mk, /id="omw-pw-fade" aria-hidden="true"/);
  for (const m of block('JS').matchAll(/getElementById\('([\w-]+)'\)/g)) {
    if (m[1] === 'omw-pw-stories') continue; // built by pwStoriesSection
    srcMatch(mk, new RegExp(`id="${m[1]}"`), `#${m[1]} exists`);
  }
});

test('party world CSS: reduced motion drops the fade, phone width, visible focus, ~250 ms', opts, () => {
  const css = block('CSS');
  srcMatch(css, /@media \(prefers-reduced-motion: reduce\)\{ #omw-pw-fade\{ display:none !important; \}/);
  srcMatch(css, /transition:opacity 250ms/);
  srcMatch(css, /calc\(100vw - 32px\)/, 'fits a phone with a 16px gutter');
  srcMatch(css, /@media \(max-width:480px\)/);
  srcMatch(css, /:focus-visible\{ outline:2px solid/);
  srcNoMatch(css, /@keyframes/);
  const js = block('JS');
  srcMatch(js, /if \(!f \|\| pwReduced\(\)\) return;/, 'no fade under reduced motion (toast only)');
  srcNoMatch(js, /showNotice|omw-loading/, 'never a modal or a loading screen');
});

test('party world JS: one bridge value, toast on a new seq, leader-only switch, ask in party chat', opts, () => {
  const js = block('JS');
  srcMatch(js, /raw = m\.partyWorld \|\| ''/, 'reads window.omw.state.partyWorld');
  srcMatch(js, /w\.seq !== pw\.seq\)\{\s*pw\.seq = w\.seq; pw\.hinted = \{\};\s*pwFade\(\); pwToast\(pwToastText\(w\)\);/);
  srcMatch(js, /if \(!pw\.hinted\[r\.target\]\)/, 'the hint fires once per target');
  const sec = /function pwStoriesSection[\s\S]*$/.exec(js)![0];
  const lead = sec.indexOf("if (party.youLead === true){"), other = sec.indexOf('} else if (!youAnchor){', lead);
  assert.ok(lead > 0 && other > lead);
  const leaderPart = sec.slice(lead, other), memberPart = sec.slice(other);
  srcMatch(leaderPart, /pwBtn\(pageT\('page\.pw\.play_in', \{ name: pm\.name \}\)/);
  srcMatch(leaderPart, /pwBtn\(pageT\('page\.pw\.back_mine'\)/);
  srcMatch(leaderPart, /cmd\('social:PartySync:' \+ acct\)/);
  srcMatch(leaderPart, /askConfirm\(/, 'the switch is confirmed first');
  srcNoMatch(memberPart, /PartySync/, 'non-leaders never get the switch');
  srcMatch(memberPart, /pwBtn\(pageT\(ln \? 'page\.pw\.ask_named' : 'page\.pw\.ask_leader', \{ name: ln \}\)/);
  srcMatch(memberPart, /cmd\('chatx:party::/, 'the ask is a party-chat line, no new server message');
  srcMatch(sec, /if \(!n \|\| !anchor\) return;/, 'no story facts from the server: no section');
  // hooks outside the block, one call each
  srcMatch(html, /pwStoriesSection\(sec, party, partyMembers\); \/\/ OT3-273/);
  // OT3-296: the frame's story line and row tags are the engine frame's (partyui.lua), not the page's.
  srcNoMatch(html, /function pwFrameLine|function pwRowTag|function pwNear/);
  srcMatch(html, /answeredTradeSeq, m\.partyWorld[,\]]/);
  srcNoMatch(html, /\['sync to',/, 'the old per-row sync button moved into Stories');
});

test('party world text: the four situations, literally', opts, () => {
  const h = helpers();
  const ann = { inParty: true, anchorName: 'Ann', anchorId: 'ann', youAnchor: false };
  assert.equal(h.pwToastText({ ...ann, viewing: 'party', reason: 'joined' }), "You are now in Ann's story. Your own progress is unchanged.");
  assert.equal(h.pwToastText({ ...ann, viewing: 'party', reason: 'anchor_changed' }), 'Ann now leads the story.');
  assert.equal(h.pwToastText({ inParty: false, viewing: 'own', reason: 'left_party' }), 'Back in your own story.');
  assert.equal(h.pwToastText({ ...ann, viewing: 'own', reason: 'apart' }), 'Back in your own story. Walk back to Ann to share theirs.');
  assert.equal(h.pwToastText({ ...ann, youAnchor: true, viewing: 'own', reason: 'you_anchor' }), 'The party is now in your story.');
  assert.equal(h.pwLine({ ...ann, viewing: 'party' }), "In Ann's story");
  assert.equal(h.pwLine({ ...ann, youAnchor: true, viewing: 'own' }), 'In your story');
  assert.equal(h.pwLine({ ...ann, viewing: 'own' }), 'In your own story');
  assert.equal(h.pwLine({ inParty: false }), '', 'not in a party: nothing');
  assert.equal(h.pwLine(null), '');
  assert.equal(h.pwLine({ inParty: true, viewing: 'own' }), '', 'an older server (no anchor facts): no line');
  assert.equal(h.pwRelation({ mine: 10, theirs: 30 }, 'Ann'), 'Further along than you');
  assert.equal(h.pwRelation({ mine: 30, theirs: 10 }, 'Ann'), 'Behind you');
  assert.equal(h.pwRelation({ mine: 30, theirs: 0 }, 'Ann'), "Not started in Ann's story");
  assert.equal(h.pwRelation({ mine: 30 }, 'Ann'), "Different in Ann's story", 'no stages from the server');
});

