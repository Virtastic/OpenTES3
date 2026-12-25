// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// WHAT ONE PAGE SENDS, HELD BACK (findings 1918, 1924, 1927). Library, not a scenario. s2217's shapeLine holds what a page
// receives; this holds what it sends, so that a press of the button and its release reach the simulator together.
// The functions that take `w` run in the page (c.eval of their text): they use nothing from outside themselves.

/** Runs in a page before its own scripts (newDocScript): the newest socket it opens stays in window.__s2217Sock. The page itself
 *  keeps one in __omwSock only since 95aedf071. */
export const CATCH = `(function(){
  if (!window.WebSocket) return;
  window.WebSocket = new Proxy(window.WebSocket, { construct: function(N, a){ return window.__s2217Sock = Reflect.construct(N, a); } });
})();`;

/** From `lead` ms on, for `hole` ms of every `every`, nothing the page sends leaves it; then all of it at once, in order.
 *  Answers 'ok', or why not. w.__heldSends counts; its end() lets everything go and ends it. */
export function holdSends(w, hole, every, lead) {
  const sock = () => w.__s2217Sock || w.__omwSock, s = sock(), clock = () => w.performance.now();
  if (!s) return 'the page kept no socket (neither __s2217Sock nor __omwSock)';
  if (s.readyState !== 1) return `the socket the page kept is not open (readyState ${s.readyState})`;
  if (w.__heldSends && w.__heldSends.on) return 'held already';
  const real = s.send, q = [], t0 = clock() + lead;
  const L = w.__heldSends = { on: true, t0, held: 0, holes: 0, same: () => sock() === s && s.readyState === 1, waiting: () => q.length };
  let timer = 0, last = -1;
  const left = () => { const t = clock() - t0; return L.on && t >= 0 && t % every < hole ? hole - t % every : 0; };
  const drain = () => { timer = 0; if (left() > 0) { timer = w.setTimeout(drain, left()); return; } while (q.length) real.call(s, q.shift()); };
  s.send = (d) => {
    const wait = left();
    if (!(wait > 0)) { drain(); return real.call(s, d); }
    const n = Math.floor((clock() - t0) / every);
    if (n !== last) { L.holes++; last = n; }
    L.held++;
    q.push(ArrayBuffer.isView(d) ? d.slice() : d);
    if (!timer) timer = w.setTimeout(drain, wait);
  };
  L.end = () => { L.on = false; drain(); s.send = real; };
  return 'ok';
}

/** `n` full blows at the nearest `rec`, one every `every` ms from t0 (the page's clock) on: face it, press 100 ms later, hold for
 *  `hold`. `turn`: look a quarter turn past it while the arm is back, and at it just after letting go. w.__blows says how far it is. */
export function strikeBlows(w, rec, n, every, hold, t0, turn) {
  const B = w.__blows = { asked: 0, blind: 0, done: false };
  const look = (aside) => {
    const st = w.omw.state, p = JSON.parse(st.pose || 'null'), t = JSON.parse(st.actorProbe || '{}')[rec];
    if (!p || !t) { B.blind++; return; }
    const dx = t.x - p.x, dy = t.y - p.y;
    w.omw.send(`face:${Math.round(aside ? p.x - dy : t.x)},${Math.round(aside ? p.y + dx : t.y)},${Math.round(t.z + 60)}`);
  };
  const wait = (i, ms, f) => w.setTimeout(f, Math.max(0, t0 + i * every + ms - w.performance.now()));
  for (let i = 0; i < n; i++) {
    wait(i, 0, () => look(turn));
    wait(i, 100, () => { B.asked++; w.omw.send(`press:${hold}`); });
    if (turn) wait(i, 100 + hold + 40, () => look(false));
  }
  wait(n, 0, () => { B.done = true; });
  return 'ok';
}

/** The simulator's lines of one stretch -> its blows in order: { strength, victim, wide }. `wide`: it struck nobody, and somebody
 *  stood in reach but not where the body looked. parseBlow: _hitroll.mjs. */
export function blowsOf(texts, parseBlow) {
  const out = [];
  let wide = false;
  for (const l of texts) {
    if (/\[mp\] avatar swing found nothing:/.test(l)) { wide = /angleXY|behind/.test(l); continue; }
    const b = parseBlow(l);
    if (!b) continue;
    out.push({ strength: b.strength, victim: b.victim, wide: b.victim === 'none' && wide });
    wide = false;
  }
  return out;
}

const mid = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;
/** Finding 1927. good, held: { asked, blows }; line: { holes, held, same } of the held stretch. [PASS | FAIL | NOT JUDGED, why]. */
export function judgeBlows(good, held, line) {
  const full = mid(good.blows.map((b) => b.strength)), n = (s) => s.blows.length, say = (s) => s.blows.map((b) => b.strength.toFixed(2)).join(' ');
  const weak = held.blows.filter((b) => b.strength < full * 0.6).length, wide = good.blows.filter((b) => b.wide).length;
  const met = good.blows.filter((b) => b.victim !== 'none').length;
  const said = `good line ${n(good)} of ${good.asked} blows (${say(good)}), ${met} met somebody, ${wide} went past; sending held ${n(held)} of ${held.asked} (${say(held)})`;
  if (wide > 2) return ['FAIL', `on a good line ${wide} blows went where the player no longer looked: ${said}`];
  if (n(good) < good.asked - 1 || full < 0.5) return ['NOT JUDGED', `the good line has no full blows to compare with: ${said}`];
  if (!line.same) return ['NOT JUDGED', `the socket was replaced or closed, so nothing was held: ${said}`];
  if (line.holes < held.asked - 1 || line.held < line.holes) return ['NOT JUDGED', `only ${line.holes} holes, ${line.held} messages held: ${said}`];
  if (n(held) < n(good) - 1) return ['FAIL', `blows were lost: ${said}`];
  if (weak > 1) return ['FAIL', `${weak} full blows landed without their strength: ${said}`];
  if (met < good.asked - 3) return ['NOT JUDGED', `the aim: too few blows had somebody in reach: ${said}`];
  return ['PASS', said];
}

/** Runs in the page: `spends.length` spends of magicka, one every `every` ms, and the bar read ten times a second.
 *  w.__spent = { casts: [{ to, seen: [n, ...] }], done }. setmp: does to the bar what a cast does. */
export function spendMagicka(w, spends, every) {
  const S = w.__spent = { casts: [], done: false }, t0 = w.performance.now();
  spends.forEach((to, i) => w.setTimeout(() => { S.casts.push({ to, at: w.performance.now(), seen: [] }); w.omw.send(`setmp:${to}`); }, i * every));
  const read = () => {
    const c = S.casts[S.casts.length - 1], now = w.performance.now();
    let mp = null;
    try { mp = JSON.parse(w.omw.state.bars).mp.c; } catch { /* not told yet */ }
    if (c && mp !== null && now - c.at > 400) c.seen.push(mp); // what was asked before the spend is out of the mirror
    if (now - t0 >= spends.length * every) { S.done = true; return; }
    w.omw.send('bars');
    w.setTimeout(read, 100);
  };
  read();
  return 'ok';
}
/** Finding 1924. casts: of spendMagicka; end: the simulator's own magicka after them. */
export function judgeMagicka(casts, end) {
  const up = casts.map((c) => Math.max(0, ...c.seen.map((m) => m - c.to)));
  const said = casts.map((c, i) => `spent down to ${c.to}: ${c.seen.length} looks, ${up[i] > 1 ? `back up to ${(c.to + up[i]).toFixed(0)}` : 'stayed'}`).join('; ') + `; the simulator ends at ${end}`;
  if (casts.length === 0 || casts.some((c) => c.seen.length < 15)) return ['skip', `too few looks at the bar: ${said}`];
  if (casts.some((c) => Math.min(...c.seen) > c.to + 1)) return ['skip', `a spend never reached the bar: ${said}`];
  if (!(Math.abs(end - casts.at(-1).to) <= 1.5)) return ['skip', `the simulator never took the spends: ${said}`];
  return [up.some((u) => u > 1) ? 'bad' : 'ok', said];
}
