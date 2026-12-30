// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// A line that dies in the very moment a page says something, and the page loaded again (s2022: 1890, s2123: 1561). Library, not a scenario.
/** Runs in the page: the first frame named `name` and everything after it goes nowhere (a line that is dead and says nothing), and
 *  `ms` later the page is loaded again. Event frames (NetManager::sendEvent): u16 type, u32 seq, u8 length, name. */
export function deadLineAt(w, name, ms) {
  const send = w.WebSocket.prototype.send;
  let dead = false;
  w.WebSocket.prototype.send = function (d) {
    if (dead) return undefined;
    if (typeof d === 'string') return send.call(this, d);
    const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    if (u.length < 7 || String.fromCharCode(...u.slice(7, 7 + u[6])) !== name) return send.call(this, d);
    dead = true;
    w.setTimeout(() => { w.__omwAllowLeave = true; w.location.reload(); }, ms);
    return undefined;
  };
  return 1;
}

/** Runs in the page: from now on it hears nothing any more, and everything it says still goes out (a line that is dead one way).
 *  What it sends (each frame's name and the first 400 signs of what it carries: the fields come in any order, and 120 did not reach the thing's name in a place with a long one) stays in sessionStorage[key] for the next page. 'ok', or why not. */
export function deafLine(w, key) {
  const s = w.__omwSock;
  if (!s || s.readyState !== 1) return 'the page has no open socket in __omwSock';
  if (typeof s.onmessage !== 'function') return `the socket has no onmessage handler (${typeof s.onmessage})`;
  const send = s.send, said = [];
  w.sessionStorage.setItem(key, '[]');
  s.onmessage = () => {};
  s.send = function (d) {
    if (typeof d !== 'string') {
      const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
      if (u.length >= 7 && u.length >= 7 + u[6]) { said.push(`${String.fromCharCode(...u.slice(7, 7 + u[6]))} ${String.fromCharCode(...u.slice(7 + u[6], 407 + u[6])).replace(/[^ -~]+/g, ' ')}`); w.sessionStorage.setItem(key, JSON.stringify(said.slice(-400))); }
    }
    return send.call(this, d);
  };
  return 'ok';
}

/** Runs in the page: from its next word on nothing goes out and nothing comes in, and the socket stays open (a line that died without a word). The page talks many times a second, so
 *  `__omwSilent` is true at once; `__omwMute = false` lets a NEW socket speak again; the silenced one stays silent, or a word said before it is cut would reach the server ahead of those that were lost (outbox.gap), and they
 *  would never be done. The socket is caught as it sends, for older engines do not keep it in __omwSock. */
export function silentLine(w) {
  const send = w.WebSocket.prototype.send;
  w.__omwMute = true;
  w.__omwSilent = false;
  w.WebSocket.prototype.send = function (d) {
    if (!w.__omwMute && !this.__omwDead) return send.call(this, d);
    this.__omwDead = true;
    if (typeof this.onmessage === 'function') { this.onmessage = () => {}; w.__omwSilent = true; }
    return undefined;
  };
  return 1;
}
/** `c`'s line falls silent; resolves when the page neither says nor hears anything. Throws when the page's socket was not caught. */
export async function fallSilent(c) {
  await c.eval(`(${silentLine})(window)`);
  await c.waitFor('window.__omwSilent === true', 10_000, `${c.name}: the socket was caught and hears nothing any more`);
}
/** The silent line drops, and the same page dials again. Resolves with its way in ("resume" = the same page) once it is back in the world as a new session. */
export async function sameBack(c, idWas) {
  await c.eval('window.__omwMute = false; 1');
  await c.cmd('netdrop');
  await c.waitFor(`window.omw.state.state === "Joined" && Number(window.omw.state.playerId||0) > 0 && Number(window.omw.state.playerId) !== ${Number(idWas)}`, 90_000, `${c.name} is back on a new session`);
  await c.waitFor('window.omw.state.baselineReady === "1"', 60_000, `${c.name}: the restore is done`);
  return String(await c.eval('window.omw.state.authPath'));
}
