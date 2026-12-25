// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1108: a notice ("Ann invited you to their party") is on screen for 10 s from when it came, and the feed is not
// on screen in a dialogue, a shop, the inventory, behind the loading screen or in a background tab: nobody ever read it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const opts = html ? {} : { skip: 'play/ is not part of the server image' };
type Hold = (at: unknown, last: number, now: number, unseen: boolean) => number;
function block(): { hold: Hold; gone(n: boolean, at: unknown, now: number, open: boolean): boolean; ms: number } {
  const m = /\/\*NOTICELIFE\*\/([\s\S]*?)\/\*END NOTICELIFE\*\//.exec(html);
  assert.ok(m, 'NOTICELIFE block present');
  return new Function(`${m[1]}; return { hold: typeof omwNoticeHold === 'function' ? omwNoticeHold : null, gone: omwNoticeGone, ms: OMW_NOTICE_MS };`)() as ReturnType<typeof block>;
}
/** Sweeps once a second; `unseen` says whether the feed is off screen in that second. Returns how long it was seen. */
function seen(at0: number, secs: number, unseen: (s: number) => boolean): number {
  const b = block();
  assert.ok(b.hold, 'omwNoticeHold present');
  let at: number = at0, last = at0, shown = 0;
  for (let s = 1; s <= secs; s++) {
    const now = at0 + s * 1000;
    at = b.hold(String(at), last, now, unseen(s));
    last = now;
    if (!unseen(s) && !b.gone(true, at, now, false)) shown++;
  }
  return shown;
}

test('1108: a notice that came in a dialogue is on screen its full time after it', opts, () => {
  const T = 1_000_000;
  const plain = seen(T, 60, () => false);
  assert.ok(plain === 9 || plain === 10, `${plain}`);
  assert.equal(seen(T, 120, (s) => s <= 45), plain, 'a 45 s dialogue');
  assert.equal(seen(T, 120, (s) => s > 4 && s <= 30), plain, 'a shop opened over it: the time left is kept');
});

test('1108: one that was read already does not come back, and an old line stays old', opts, () => {
  const { hold, ms } = block(), T = 1_000_000;
  assert.equal(hold(T, T + ms + 5000, T + ms + 6000, true), T, 'its time was over before the window opened');
  assert.equal(hold('0', T, T + 1000, true), 0, 'a line from before the reload');
  assert.equal(hold(null, T, T + 1000, true), 0);
  assert.equal(hold(T + 900, T, T + 1000, true), T + 1000, 'came between two looks: never in the future');
});

test('1108: the sweep holds them while the feed cannot be seen', opts, () => {
  const at = html.indexOf('function noticeSweep(){'), sweep = html.slice(at, html.indexOf('\n  }\n', at));
  assert.ok(sweep.includes('omwNoticeHold('));
  for (const why of ['omw-engine-window', '__omwMPSettling', 'document.hidden']) assert.ok(sweep.includes(why), why);
});

// The feed code itself on a feed of plain objects: what came with the join, before the character was there.
test('1108: a notice that came with the join is new when the chat appears; what a reload kept is not', opts, () => {
  const cut = (from: string, to: string) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a > 0 && b > a, from); return html.slice(a, b); };
  type Line = { textContent: string; at?: string };
  const lines: Line[] = [];
  const el = (l: Line) => Object.assign(l, { classList: { contains: () => true }, setAttribute: (_: string, v: string) => { l.at = v; }, getAttribute: () => l.at ?? null });
  const feed = {
    set innerHTML(h: string) { lines.length = 0; if (h) for (const t of h.split('|').filter(Boolean)) lines.push(el({ textContent: t })); },
    insertAdjacentHTML: (_: string, h: string) => { for (const t of h.split('|').filter(Boolean)) lines.push(el({ textContent: t })); },
    querySelectorAll: () => lines, removeChild: () => lines.shift(), get childElementCount() { return lines.length; },
    get firstElementChild() { return link(0); }, get lastElementChild() { return link(lines.length - 1); }, scrollTop: 0, scrollHeight: 0,
  };
  const link = (i: number): unknown => (lines[i] ? new Proxy(lines[i]!, { get: (o, k) => (k === 'nextElementSibling' ? link(i + 1) : k === 'previousElementSibling' ? link(i - 1) : (o as never)[k]) }) : null);
  const code = [/\/\*CHATKEPT\*\/([\s\S]*?)\/\*END CHATKEPT\*\//.exec(html)![1], cut('  function noticeStamp(', '  function noticeSweep('),
    cut('  function renderFeed(){', '  // Persisted once on the way out'), cut('  function chatLines(){', '  // OT3-763: a whisper RECEIVED')].join('\n');
  const api = new Function('feed', 'chatPrior', 'log', `var chatReady = false, chatOpen = false, IDLE_LINES = 8, feedWaiting = 0;
    function mpState(){ return { chatLog: log }; } function pj(x){ return x; } function lineHtml(m){ return m.text + '|'; }
    function noticeSweep(){} function applyChatVisibility(){}
    ${code}
    return { came: appendFeed, ready: function(){ chatReady = true; feedReady(); } };`);
  const log: { channel: string; text: string }[] = [];
  const page = api(feed, [{ channel: 'server', text: 'kept' }], log) as { came(n: number): void; ready(): void };
  log.push({ channel: 'server', text: 'Ann invited you to their party' });
  page.came(1);
  page.ready();
  assert.deepEqual(lines.map((l) => l.textContent), ['kept', 'Ann invited you to their party']);
  assert.equal(Number(lines[0]!.at) || 0, 0, 'from before the reload');
  assert.ok(Number(lines[1]!.at) > 0, 'its 10 s start now');
});
