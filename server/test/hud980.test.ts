// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-980: two of the three HUD faults s874 showed on 833e1eaf, on the page (the third, the
// offline row's name, is server-side: partyframe.test.ts). (1) the compass drew members at a
// similar bearing on one spot ("s874c- 9m" over "s874b- 10m"): the page's compassStack /
// compassLayout stack them a row down, nearest on the strip's line. (2) the party channel drew
// the server's own notice as "[Party] ?: <name> is down": a line with no sender is the channel's
// tag and the text. Executes the page's PARTYCOMPASS block and its lineHtml.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

type Item = { x: number; w: number; d: number };
function compassBlock() {
  const m = /\/\*PARTYCOMPASS\*\/([\s\S]*?)\/\*END PARTYCOMPASS\*\//.exec(html);
  assert.ok(m, 'compass block present');
  assert.match(m[1]!, /function compassStack\(/, 'compassStack is in the PARTYCOMPASS block');
  const layout = /function compassLayout\(cp\)\{[\s\S]*?\n  \}\n/.exec(html);
  assert.ok(layout, 'compassLayout present');
  return new Function(`${m[1]}; ${layout[0]}; return { compassStack, compassLayout, COMPASS_ROW_H };`)() as {
    compassStack(items: Item[]): number[];
    compassLayout(cp: unknown): void;
    COMPASS_ROW_H: number;
  };
}
const overlapping = (items: Item[], rows: number[]) => items.some((a, i) => items.some((b, j) =>
  j > i && rows[i] === rows[j] && Math.abs(a.x - b.x) < (a.w + b.w) / 2));

test('compass (page): s874 -- two marks at a similar bearing stack, the nearer keeps the line', opts, () => {
  const { compassStack } = compassBlock();
  // 260 px strip: B 10 m at 51.7 %, C 9 m at 50 % (the run's shot), labels ~70 px wide.
  const items = [{ x: 134.3, w: 72, d: 10 }, { x: 130, w: 65, d: 9 }];
  const rows = compassStack(items);
  assert.deepEqual(rows, [1, 0], 'C (nearer) on the strip line, B one row down');
  assert.equal(overlapping(items, rows), false);
});

test('compass (page): clear marks stay put; a full party ahead takes a row each, nearest first', opts, () => {
  const { compassStack } = compassBlock();
  assert.deepEqual(compassStack([{ x: 30, w: 60, d: 5 }, { x: 200, w: 60, d: 50 }]), [0, 0]);
  const crowd = [50, 40, 30, 20, 10].map((d) => ({ x: 130, w: 60, d }));
  const rows = compassStack(crowd);
  assert.deepEqual(rows, [4, 3, 2, 1, 0]);
  assert.equal(overlapping(crowd, rows), false);
  // A gap fills: a later mark clear of row 0's marks goes back to row 0.
  assert.deepEqual(compassStack([{ x: 130, w: 60, d: 1 }, { x: 140, w: 60, d: 2 }, { x: 240, w: 30, d: 3 }]), [0, 1, 0]);
  assert.deepEqual(compassStack([]), []);
});

test('compass (page): compassLayout sets each mark\'s top and the strip\'s data-rows', opts, () => {
  const { compassLayout, COMPASS_ROW_H } = compassBlock();
  const mk = (left: string, w: number, d: number, text: string) => {
    const attrs: Record<string, string> = { 'data-d': String(d) };
    return { style: { left, top: '' } as Record<string, string>, offsetWidth: w, textContent: text, getAttribute: (k: string) => attrs[k] ?? null };
  };
  const ks = [mk('51.7%', 72, 10, 's874b- 10m'), mk('50%', 65, 9, 's874c- 9m')];
  const set: Record<string, string> = {};
  const cp = { clientWidth: 260, querySelectorAll: () => ks, setAttribute: (k: string, v: string) => { set[k] = v; } };
  compassLayout(cp);
  assert.equal(ks[0]!.style.top, `${COMPASS_ROW_H}px`);
  assert.equal(ks[1]!.style.top, '0px');
  assert.equal(set['data-rows'], '2');
  // Not laid out (display:none): widths are estimated from the text, never 0 (all on one row).
  const hidden = [mk('50%', 0, 10, 's874b- 10m'), mk('51%', 0, 9, 's874c- 9m')];
  compassLayout({ clientWidth: 0, querySelectorAll: () => hidden, setAttribute: (k: string, v: string) => { set[k] = v; } });
  assert.equal(set['data-rows'], '2', 'estimated widths still stack');
});

test('compass (page): wiring -- marks carry their distance, the layout runs after the marks, the strip grows', opts, () => {
  assert.match(html, /cp\.innerHTML = marks \+ dnCompassMarks\(me, myCell, rows\); \/\/ OT3-294\n\s*compassLayout\(cp\); \/\/ OT3-980/);
  assert.match(html, /<span class="mk" data-d="'\+b\.dist\+'"/);
  assert.match(html, /'" data-d="' \+ b\.dist \+ '" style="left:'/);
  for (const n of [2, 3, 4, 5, 6]) assert.match(html, new RegExp(`#omw-compass\\[data-rows="${n}"\\]\\{ height:\\d+px; \\}`));
});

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
  assert.doesNotMatch(down, /\?/, down);
  assert.doesNotMatch(down, /class="who"/);
  assert.match(down, /^<div class="ln c-party sys"><span class="tag">\[Party\]<\/span> s874c-mwzxojru is down\./);
  assert.match(line({ channel: 'fellowship', text: 'x' }), /^<div class="ln c-fellowship sys">/);
  assert.match(line({ channel: 'faction', faction: 'fg', text: 'x' }), /^<div class="ln c-faction sys"><span class="tag">\[Fighters Guild\]<\/span> x<\/div>$/);
  // Spoken lines keep their sender; an outgoing whisper names its target; server lines unchanged.
  assert.match(line({ channel: 'party', from: 'Ann', text: 'hi' }), /<span class="who">Ann:<\/span> hi/);
  assert.match(line({ channel: 'whisper', to: 'Bo', text: 'psst' }), /<span class="who">to Bo:<\/span> psst/);
  assert.match(line({ channel: 'faction', faction: 'fg', from: 'Ann', rank: 2, text: 'x' }), /<span class="who">Ann \(Swordsman\):<\/span> x/);
  assert.equal(line({ channel: 'server', text: 'Welcome' }), '<div class="ln c-server">Welcome</div>');
});
