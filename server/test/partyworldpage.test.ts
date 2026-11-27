// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-273 (client pass): "whose story the party is in" on play/index.html. Markup, CSS and JS
// each sit in ONE delimited block; the pure text/co-presence helpers are extracted and run;
// scope resolution for the whole page is pagescope.test.ts's job.
import test from 'node:test';
import assert from 'node:assert/strict';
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
  pwNear(a: unknown, b: unknown): boolean;
  pwRowTag(r: W, w: W | null, rows: W[], myCell: string): string;
  pwFrameLine(w: W | null): string;
}
function helpers(): PW {
  const m = /\/\*PARTYWORLD\*\/([\s\S]*?)\/\*END PARTYWORLD\*\//.exec(html);
  assert.ok(m, 'helper block present');
  const pj = (s: string) => { try { return JSON.parse(s); } catch { return null; } };
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  // OT3-944: the words are page.* codes; the page's translator, English here, renders them.
  const pageT = (c: string, a?: Record<string, string>) => format(STRINGS.en[c] ?? c, a);
  return new Function('pj', 'esc', 'pageT', `${m[1]}; return { pwLine, pwToastText, pwRelation, pwNear, pwRowTag, pwFrameLine };`)(pj, esc, pageT) as PW;
}

test('party world: one markup, CSS and JS block; toasts and the frame line are announced politely', opts, () => {
  const mk = block('MARKUP');
  assert.match(mk, /id="omw-pw-toast" role="status" aria-live="polite"/);
  assert.match(mk, /id="omw-pw-live" role="status" aria-live="polite"/);
  assert.match(mk, /id="omw-pw-hint" role="status" aria-live="polite"/);
  assert.match(mk, /<button type="button" id="omw-pw-why"[ >]/, 'the hint opens Stories with a real button');
  assert.match(mk, /id="omw-pw-fade" aria-hidden="true"/);
  for (const m of block('JS').matchAll(/getElementById\('([\w-]+)'\)/g)) {
    if (m[1] === 'omw-pw-stories') continue; // built by pwStoriesSection
    assert.match(mk, new RegExp(`id="${m[1]}"`), `#${m[1]} exists`);
  }
});

test('party world CSS: reduced motion drops the fade, phone width, visible focus, ~250 ms', opts, () => {
  const css = block('CSS');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\{ #omw-pw-fade\{ display:none !important; \}/);
  assert.match(css, /transition:opacity 250ms/);
  assert.match(css, /calc\(100vw - 32px\)/, 'fits a phone with a 16px gutter');
  assert.match(css, /@media \(max-width:480px\)/);
  assert.match(css, /:focus-visible\{ outline:2px solid/);
  assert.doesNotMatch(css, /@keyframes/);
  const js = block('JS');
  assert.match(js, /if \(!f \|\| pwReduced\(\)\) return;/, 'no fade under reduced motion (toast only)');
  assert.doesNotMatch(js, /showNotice|omw-loading/, 'never a modal or a loading screen');
});

test('party world JS: one bridge value, toast on a new seq, leader-only switch, ask in party chat', opts, () => {
  const js = block('JS');
  assert.match(js, /raw = m\.partyWorld \|\| ''/, 'reads window.omw.state.partyWorld');
  assert.match(js, /w\.seq !== pw\.seq\)\{\s*pw\.seq = w\.seq; pw\.hinted = \{\};\s*pwFade\(\); pwToast\(pwToastText\(w\)\);/);
  assert.match(js, /if \(!pw\.hinted\[r\.target\]\)/, 'the hint fires once per target');
  const sec = /function pwStoriesSection[\s\S]*$/.exec(js)![0];
  const lead = sec.indexOf("if (party.youLead === true){"), other = sec.indexOf('} else if (!youAnchor){', lead);
  assert.ok(lead > 0 && other > lead);
  const leaderPart = sec.slice(lead, other), memberPart = sec.slice(other);
  assert.match(leaderPart, /pwBtn\(pageT\('page\.pw\.play_in', \{ name: pm\.name \}\)/);
  assert.match(leaderPart, /pwBtn\(pageT\('page\.pw\.back_mine'\)/);
  assert.match(leaderPart, /cmd\('social:PartySync:' \+ acct\)/);
  assert.match(leaderPart, /askConfirm\(/, 'the switch is confirmed first');
  assert.doesNotMatch(memberPart, /PartySync/, 'non-leaders never get the switch');
  assert.match(memberPart, /pwBtn\(pageT\(ln \? 'page\.pw\.ask_named' : 'page\.pw\.ask_leader', \{ name: ln \}\)/);
  assert.match(memberPart, /cmd\('chatx:party::/, 'the ask is a party-chat line, no new server message');
  assert.match(sec, /if \(!n \|\| !anchor\) return;/, 'no story facts from the server: no section');
  // hooks outside the block, one call each
  assert.match(html, /pwStoriesSection\(sec, party, partyMembers\); \/\/ OT3-273/);
  assert.match(html, /pf\.innerHTML = pwFrameLine\(pwW\) \+ rows\.map/);
  assert.match(html, /\+pwRowTag\(r, pwW, rows, myCell\)\+/);
  assert.match(html, /answeredTradeSeq, m\.partyWorld[,\]]/);
  assert.doesNotMatch(html, /\['sync to',/, 'the old per-row sync button moved into Stories');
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
  assert.equal(h.pwFrameLine({ inParty: true, viewing: 'own' }), '', 'an older server (no anchor facts): no line');
  assert.equal(h.pwRelation({ mine: 10, theirs: 30 }, 'Ann'), 'Further along than you');
  assert.equal(h.pwRelation({ mine: 30, theirs: 10 }, 'Ann'), 'Behind you');
  assert.equal(h.pwRelation({ mine: 30, theirs: 0 }, 'Ann'), "Not started in Ann's story");
  assert.equal(h.pwRelation({ mine: 30 }, 'Ann'), "Different in Ann's story", 'no stages from the server');
});

test('party world frame: anchor marker in text, "apart" by the server co-presence rule', opts, () => {
  const h = helpers();
  assert.ok(h.pwNear('3,4', '4,5') && h.pwNear('balmora', 'balmora'));
  assert.ok(!h.pwNear('3,4', '5,4') && !h.pwNear('3,4', 'balmora') && !h.pwNear(undefined, '3,4'));
  const w = { inParty: true, anchorId: 'ann', anchorName: 'Ann', youAnchor: false, viewing: 'party' };
  const rows = [{ acct: 'ann', cell: '3,4' }, { acct: 'bo', cell: '3,5' }, { acct: 'cy', cell: 'vivec' }];
  assert.match(h.pwRowTag(rows[0]!, w, rows, '3,4'), /&#9670; story/);
  assert.equal(h.pwRowTag(rows[1]!, w, rows, '3,4'), '');
  assert.match(h.pwRowTag(rows[2]!, w, rows, '3,4'), /apart/);
  assert.match(h.pwRowTag(rows[1]!, { ...w, youAnchor: true, anchorId: 'me' }, rows, 'vivec'), /apart/, 'we anchor: measured from our cell');
  assert.equal(h.pwRowTag(rows[1]!, null, rows, '3,4'), '');
});
