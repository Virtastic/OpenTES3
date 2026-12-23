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
