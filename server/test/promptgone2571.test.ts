// Finding 2571: the message that says "Press O" went on standing after O had opened Social; and nobody is told to look for
// a party unless somebody is waiting for them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const path = process.env.OMW_INDEX_HTML || join(import.meta.dirname, '..', '..', 'play', 'index.html');
const html = existsSync(path) ? readFileSync(path, 'utf8') : '';
const opts = html === '' ? { skip: 'play/ is not part of the server image' } : {};

function page() {
  const prompt = html.slice(html.indexOf('  var promptEl = null, promptTimer = 0;'), html.indexOf('  window.__omwPromptAnswer = omwPromptAnswer;'));
  const open = /^  function openSocial\(\)\{.*$/m.exec(html)?.[0];
  assert.ok(prompt.includes('function omwPromptShow(') && open, 'the page has both');
  const classes = new Set<string>();
  const el = { textContent: '', setAttribute() {}, classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) } };
  const window: Record<string, any> = {};
  const nop = () => {};
  const api = new Function('window', 'document', 'setTimeout', 'clearTimeout', 'cmd', 'hand', 'escPush', 'sEl', 'uiHold', 'renderSocial', 'premintTicket', 'focusDialog', 'attentionCue', 'pageT', 'pj',
    `var socialOpen = false, rosterHeld, answeredTradeSeq = 0;\n${prompt}\n${open}\nreturn { show: omwPromptShow, open: openSocial, isOpen: function(){ return socialOpen; } };`)(
    window, { hidden: false, createElement: () => el, body: { appendChild: nop } }, () => 1, nop, nop, { fresh: nop }, nop, { classList: { add: nop } }, nop, nop, nop, nop, nop, (c: string) => c, nop);
  return { ...api, window, up: () => classes.has('show') } as { show(p: object): void; open(): void; isOpen(): boolean; up(): boolean; window: Record<string, any> };
}

test('2571: opening Social takes the message that asked for it away', opts, () => {
  const p = page();
  p.show({ kind: 'info', text: 'Ann invited you to their party. Press O to answer.' });
  assert.equal(p.up(), true);
  p.open();
  assert.equal(p.isOpen(), true);
  assert.equal(p.up(), false, 'it does not stand on beside the open panel');
  assert.equal(p.window['__omwPrompt'], null);
});

test('2571: a trade somebody asks for can still be answered with Y or N', opts, () => {
  const p = page();
  p.show({ kind: 'trade', from: 'Ann', seq: 1, text: 'Ann wants to trade' });
  p.open();
  assert.equal(p.up(), true);
  assert.equal(p.window['__omwPrompt'].kind, 'trade');
});

/** The page's own lines for the way out of the Census office, ticked by hand. */
test('2571: on the way out of the office only a waiting friend is named, also one who comes a moment later', opts, () => {
  const at = html.indexOf('if (pfs && pfs.nudge && pfs.seq > seenFinderSeq)'), end = html.indexOf('var pfw = pjFollow(m.partyFollow);', at);
  assert.ok(at > 0 && end > at);
  const make = () => {
    const shown: string[] = [], clock = { now: 1_000 }, window: Record<string, any> = {};
    const tick = new Function('window', 'omwPromptShow', 'omwFinderText', 'Date', 'PROMPT_TTL_MS',
      `var seenFinderSeq = 0, finderUntil = 0, sTab = ''; return function(pfs, m, socialOpen){ ${html.slice(at, end)} };`)(
      window, (p: { text: string }) => shown.push(p.text), (m: { who?: string }) => (m.who ? `${m.who} waits` : ''), clock, 25_000) as (pfs: object, m: object, open: boolean) => void;
    return { shown, clock, tick, window };
  };
  const nudge = { nudge: true, seq: 1 };
  // `Date` is the clock above: Date.now() must be a function.
  const with_ = (t: ReturnType<typeof make>) => { const c = t.clock as unknown as { now: unknown; at: number }; c.at = 1_000; c.now = () => c.at; return c; };
  const a = make(); with_(a);
  a.tick(nudge, {}, false); a.tick(nudge, {}, false);
  assert.deepEqual(a.shown, [], 'nobody waits');
  a.tick(nudge, { who: 'Ann' }, false); a.tick(nudge, { who: 'Ann' }, false);
  assert.deepEqual(a.shown, ['Ann waits'], 'once');
  const b = make(), c = with_(b);
  b.tick(nudge, {}, false); c.at += 25_001; b.tick(nudge, {}, false); b.tick(nudge, { who: 'Ann' }, false);
  assert.deepEqual(b.shown, [], 'too late: the chat line and the panel say it');
  const t = make(); with_(t);
  t.window['__omwPrompt'] = { kind: 'trade' };
  t.tick(nudge, { who: 'Ann' }, false);
  assert.deepEqual(t.shown, [], 'a trade ask is not displaced: Y and N still answer it');
  t.window['__omwPrompt'] = null; t.tick(nudge, { who: 'Ann' }, false);
  assert.deepEqual(t.shown, ['Ann waits']);
  const d = make(); with_(d);
  d.tick(nudge, { who: 'Ann' }, true); d.tick(nudge, { who: 'Ann' }, false);
  assert.deepEqual(d.shown, [], 'Social is open: they see the card');
});
