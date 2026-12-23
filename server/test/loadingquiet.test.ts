// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 580: NO GAME SOUND BEHIND THE LOADING SCREEN. The engine draws and simulates before the page
// lets the player see it, so its sounds were heard over the loading screen ("people yelling or getting
// attacked", then silence). play/index.html puts one gain between the engine's output and the speakers
// and closes it exactly while the loading screen covers a game: these tests run that code against a
// stub of the Web Audio graph the way emscripten's OpenAL uses it (one master gain per context,
// connected to ctx.destination; each sound is createBufferSource + start(at, offset)).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const indexPath = join(process.cwd(), '..', 'play', 'index.html');
const S1831 = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios', 's1831-silent-load-in.mjs');
const html = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';
const opts = html === '' ? { skip: 'play/index.html is not part of the server image' } : {};
const audioSrc = /\(function\(\)\{\n   const audioCtxs = window\.__omwAudioCtxs[\s\S]*?\n \}\)\(\);/.exec(html)?.[0] ?? '';
const loadSrc = /window\.__omwLoading = (\(function\(\)\{[\s\S]*?\n \}\)\(\));/.exec(html)?.[1] ?? '';
const cut = (from: string, to: string) => {
  const i = html.indexOf(from), j = html.indexOf(to, i);
  assert.ok(i >= 0 && j > i, `found ${from}`);
  return html.slice(i, j);
};

type Ev = { t: number; v: number; ramp: boolean };
class Param {
  evs: Ev[] = []; base = 1;
  constructor(private c: Ctx) {}
  set value(v: number) { this.evs = []; this.base = v; }
  get value() { return this.at(this.c.currentTime); }
  cancelScheduledValues(t: number) { this.evs = this.evs.filter((e) => e.t < t); }
  setValueAtTime(v: number, t: number) { this.evs.push({ t, v, ramp: false }); }
  linearRampToValueAtTime(v: number, t: number) { this.evs.push({ t, v, ramp: true }); }
  at(t: number): number {
    let v = this.base, pt = 0;
    for (const e of this.evs) {
      if (e.t <= t) { v = e.v; pt = e.t; continue; }
      if (e.ramp) return v + ((e.v - v) * (t - pt)) / (e.t - pt);
      break;
    }
    return v;
  }
}
class Node_ {
  out: Node_[] = [];
  gain?: Param; started?: { at: number; offset: number };
  buffer = { duration: 1 }; loop = false; playbackRate = { value: 1 };
  constructor(public name: string) {}
  connect(n: Node_) { this.out.push(n); return n; }
  disconnect() { this.out = []; }
  start(at = 0, offset = 0) { this.started = { at, offset }; }
  stop() {}
}
class Ctx {
  state = 'running'; currentTime = 0; speakers = new Node_('speakers'); listeners: (() => void)[] = [];
  get destination() { return this.speakers; }
  createGain() { const n = new Node_('gain'); n.gain = new Param(this); return n; }
  createBufferSource() { return new Node_('sound'); }
  addEventListener(_: string, f: () => void) { this.listeners.push(f); }
  resume() { this.state = 'running'; this.listeners.forEach((f) => f()); return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
}

/** How loud a node reaches the speakers right now: the product of the gains on its way, 0 if cut off. */
function heard(ctx: Ctx, from: Node_): number {
  const walk = (n: Node_): number => {
    if (n === ctx.speakers) return 1;
    const g = n.gain ? n.gain.at(ctx.currentTime) : 1;
    return g * n.out.reduce((a, o) => a + walk(o), 0);
  };
  return walk(from);
}

function page(o: { skipMenu?: boolean; noScreen?: boolean; ctx?: typeof Ctx } = {}) {
  const node = () => {
    const cls = new Set<string>();
    return { textContent: '', style: { display: '', setProperty: () => {} },
      classList: { add: (...c: string[]) => c.forEach((x) => cls.add(x)), remove: (...c: string[]) => c.forEach((x) => cls.delete(x)),
        contains: (c: string) => cls.has(c) }, cls };
  };
  const els: Record<string, ReturnType<typeof node>> = { 'ld-title': node(), 'ld-status': node(), 'ld-fill': node(), 'ld-detail': node() };
  if (!o.noScreen) els.loading = node();
  const timers: (() => void)[] = [];
  const gestures: Record<string, (() => void)[]> = {};
  const clock = { now: 0 };
  const window: Record<string, any> = {
    omw: { state: {} }, __omwBoot: {}, __omwMark: (n: string) => { window.__omwBoot[n] ??= clock.now; },
    __omwSkipMenu: o.skipMenu ?? true, AudioContext: o.ctx ?? Ctx,
    addEventListener: (ev: string, f: () => void) => { (gestures[ev] ??= []).push(f); },
  };
  const document = { getElementById: (id: string) => els[id] ?? null, addEventListener: () => {}, hidden: false };
  const perf = { now: () => clock.now * 1000 };
  const every = (f: () => void) => { timers.push(f); return timers.length; };
  new Function('window', 'document', 'setInterval', 'clearInterval', 'performance', audioSrc)(window, document, every, () => {}, perf);
  const ld = new Function('window', 'document', 'append', 'setInterval', 'setTimeout', 'performance', `function omwWaits() {} return ${loadSrc};`)(
    window, document, () => {}, every, () => 0, perf);
  window.__omwLoading = ld;
  const ctxs: Ctx[] = [];
  /** What emscripten's alcCreateContext does. */
  const openAL = (state = 'running') => {
    const c = new window.AudioContext() as Ctx; c.state = state;
    const master = c.createGain(); master.connect(c.destination);
    ctxs.push(c);
    const play = (seconds: number, loop = false) => {
      const s = c.createBufferSource(); s.buffer = { duration: seconds }; s.loop = loop; s.connect(master);
      s.start(c.currentTime, 0); return s;
    };
    return { c, master, play, heard: (n: Node_ = master) => heard(c, n) };
  };
  /** Seconds pass; the page's timers run and a running context's clock moves. */
  const pass = (s: number) => { for (let t = 0; t < s - 1e-9; t += 0.25) {
    clock.now += 0.25; ctxs.forEach((c) => { if (c.state === 'running') c.currentTime += 0.25; }); timers.forEach((f) => f()); } };
  const click = () => { (gestures.pointerdown ?? []).forEach((f) => f()); };
  return { window, ld, els, openAL, pass, click };
}

test('580: joining, nothing is heard until the loading screen lifts, then the game fades in', opts, () => {
  const p = page();
  p.pass(1);
  const al = p.openAL();
  assert.equal(al.heard(), 0, 'silent from the first sound on');
  p.pass(5);
  assert.equal(al.heard(), 0, 'silent while the screen is up');
  p.ld.show('Almost there', 'Settling the world…');
  p.pass(5);
  assert.equal(al.heard(), 0, 'and through the settle hold');
  p.ld.done();
  assert.ok(al.heard() < 1, 'it does not jump in at full volume');
  p.pass(1);
  assert.equal(al.heard(), 1, 'then it is there, whole');
});

test('580: a restore that is still landing keeps both the screen and the silence', opts, () => {
  const p = page();
  let waiting = true;
  p.window.__omwAwaitRestore = () => waiting;
  const al = p.openAL();
  p.ld.done(); // the engine's first frame: the player still stands at the default start
  p.pass(2);
  assert.equal(al.heard(), 0);
  waiting = false;
  p.ld.done();
  p.pass(1);
  assert.equal(al.heard(), 1);
});

test('580: the title menu of single player keeps its music as it was; a game started past the menu is silent', opts, () => {
  const menu = page({ skipMenu: false });
  menu.pass(1);
  assert.equal(menu.openAL().heard(), 1, 'the title music plays from its first note');
  const cell = page({ skipMenu: true });
  cell.pass(1);
  const al = cell.openAL();
  assert.equal(al.heard(), 0);
  cell.ld.done(); cell.pass(1);
  assert.equal(al.heard(), 1);
});

test('580: the opening movie is heard; a returning screen is silent again', opts, () => {
  const p = page();
  const al = p.openAL();
  p.window.Module = { __omwVideo: 1 };
  p.pass(1);
  assert.equal(al.heard(), 1);
  p.window.Module.__omwVideo = 0;
  p.pass(1);
  assert.equal(p.els.loading!.style.display, '', 'the screen is back for the join');
  assert.equal(al.heard(), 0);
});

test('580: the reconnect screen is silent, a door is not', opts, () => {
  const p = page();
  const al = p.openAL();
  p.ld.done(); p.pass(1);
  for (const [label, detail] of [['Reconnecting', 'Putting you back in the world…'], ['The server is restarting', 'Putting you back in…']]) {
    p.ld.show(label, detail); p.pass(1);
    assert.equal(al.heard(), 0, label);
    p.ld.hide(); p.pass(1);
    assert.equal(al.heard(), 1, `after ${label}`);
  }
  // A door is the game going on: its creak and the music play through, as in the original.
  p.ld.door('Loading', 'Entering a new area…');
  assert.equal(al.heard(), 1, 'not even for an instant'); p.pass(1);
  assert.equal(al.heard(), 1);
  p.ld.door('Loading', 'Waiting for the world to be simulated…'); p.pass(1);
  assert.equal(al.heard(), 1);
  p.ld.show('Reconnecting', 'x'); p.pass(1);
  assert.equal(al.heard(), 0, 'the line drops while the door screen is up');
  p.ld.door('Loading', 'Entering a new area…'); p.pass(1);
  assert.equal(al.heard(), 0, 'and a door does not end that silence');
  p.ld.withdraw(); p.pass(1);
  assert.equal(al.heard(), 1);
});

test('580: the watcher that shows the door screen asks for the door one', opts, () => {
  const w = cut('(function watchCellLoad(){', '// ---- keys: handled HERE');
  assert.equal((w.match(/__omwLoading\.door\(/g) ?? []).length, 2);
  assert.ok(!/__omwLoading\.show\(/.test(w));
});

test('580: a screen that is not there mutes nothing', opts, () => {
  const none = page({ noScreen: true });
  none.pass(1);
  const a = none.openAL(); none.pass(1);
  assert.equal(a.heard(), 1, 'no loading screen on the page');
  const gone = page();
  const b = gone.openAL(); gone.pass(1);
  assert.equal(b.heard(), 0);
  gone.els.loading!.style.display = 'none'; // whoever took it down, and however
  gone.pass(2);
  assert.equal(b.heard(), 1, 'the player sees the game, so the player hears it');
});

test('s1831: the meter\'s verdict (pure)', { skip: existsSync(S1831) ? false : 'wasm-build/ is not here' }, async () => {
  const { judge, SILENT, METER } = await import(pathToFileURL(S1831).href) as { judge: (r: number[][]) => any; SILENT: number; METER: string };
  new Function(METER); // it parses
  // [ms, peak, screen up, audio running]
  assert.deepEqual(judge([[0, 0, 1, 1], [40, 0, 1, 1], [80, 0.2, 0, 1]]), { lifted: 80, under: 2, loudUnder: 0, loudAfter: 0.2 });
  assert.ok(judge([[0, 0, 1, 1], [40, 0.03, 1, 1], [80, 0.2, 0, 1]]).loudUnder > SILENT, 'a shout under the screen is caught');
  assert.equal(judge([[0, 0, 1, 0], [40, 0, 1, 0]]).under, 0, 'suspended audio proves nothing');
  assert.equal(judge([[0, 0, 1, 1]]).lifted, null, 'the screen never lifted');
});

test('580: a browser that cannot build the gate plays as before', opts, () => {
  class Old extends Ctx { override createGain(): Node_ { throw new Error('not here'); } }
  const p = page({ ctx: Old as typeof Ctx });
  const c = new p.window.AudioContext() as Ctx;
  assert.equal(c.destination, c.speakers);
});

test('581: sounds that ended before the first click are not all played on it', opts, () => {
  // Without a gesture the browser holds the audio clock still, and every sound the engine starts is
  // queued on that one instant: the first click played minutes of shouts and blows together.
  const p = page();
  const al = p.openAL('suspended');
  const shout = al.play(2), blow = al.play(0.5), sea = al.play(4, true);
  p.pass(10);
  p.ld.done(); p.pass(3);
  const late = al.play(3);
  p.pass(1);
  p.click();
  assert.equal(al.c.state, 'running');
  p.pass(1);
  assert.equal(al.heard(shout), 0, 'over long ago');
  assert.equal(al.heard(blow), 0);
  assert.equal(al.heard(sea), 1, 'a looping sound goes on');
  assert.equal(al.heard(late), 1, 'and so does one that would still be sounding');
  assert.equal(al.heard(al.play(1)), 1, 'everything after the click is heard');
});

test('582: a new character meets the game when the opening movie ends, not a loading screen over its first words', opts, () => {
  const p = page();
  p.window.__omwNewGame = true;
  p.window.__omwBootParam = () => 'wss://x/w/';
  // The page's own rule for "still being placed".
  new Function('window', 'cmd', 'Date', cut('var isMp = !!(window.__omwBootParam', '(function watchCellLoad(){'))(p.window, () => {}, Date);
  const al = p.openAL();
  p.ld.done(); // first frame
  assert.equal(p.ld.up(), true, 'the movie has not started yet');
  p.window.Module = { __omwVideo: 1 };
  p.pass(3);
  p.window.Module.__omwVideo = 0; // skipped; not joined yet
  p.pass(0.5);
  assert.equal(p.ld.up(), false, 'Jiub speaks one second after the movie');
  p.pass(0.5);
  assert.equal(al.heard(), 1);
  assert.notEqual(p.els.loading!.style.display, '', 'and nothing covers him');
});
