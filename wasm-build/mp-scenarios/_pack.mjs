// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Things counted in every place they can be (the pack, the floor, the server's record), and the line that goes in the middle of it: for s2364 and s2380. Library, not a scenario.
import { STEP } from './_journey.mjs';
import { recordOf, until } from './_parts.mjs';

/** What is wrong with `have` against `want` ({ id: n }): what there is too many and too few of, or null. */
export function askew(want, have) {
  const off = Object.entries(want).filter(([id, n]) => (have[id] ?? 0) !== n).map(([id, n]) => [id, (have[id] ?? 0) - n]);
  const say = (rows, what) => rows.length ? `${rows.length} ${what} (${rows.slice(0, 4).map(([id, d]) => `${id} ${d > 0 ? '+' : ''}${d}`).join(', ')}${rows.length > 4 ? ', ...' : ''})` : null;
  return [say(off.filter(([, d]) => d > 0), 'too many of'), say(off.filter(([, d]) => d < 0), 'too few of')].filter(Boolean).join('; ') || null;
}
export const listed = (items) => { const all = {}; for (const i of items ?? []) { const id = String(i.id).toLowerCase(); all[id] = (all[id] ?? 0) + Number(i.n); } return all; };
/** Several places together, only the things of `want`. */
export const together = (want, ...places) => Object.fromEntries(Object.keys(want).map((id) => [id, places.reduce((n, p) => n + (p[id] ?? 0), 0)]));
export const ask = async (c, cmd, key) => {
  await c.eval(`window.omw.state[${JSON.stringify(key)}] = null; 1`);
  await c.cmd(cmd);
  await c.waitFor(`typeof window.omw.state[${JSON.stringify(key)}] === "string"`, STEP, `${c.name}: ${cmd} is answered`);
  return String(await c.eval(`window.omw.state[${JSON.stringify(key)}]`));
};
export const packOf = async (c) => JSON.parse(await ask(c, 'count:*', 'packAll'));
export const heard = (c, ms = 120_000) => c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', ms, `the server has all that ${c.name} did`);
export const recordNow = async (ctx, c) => { await heard(c); await ctx.sleep(8_000); return await recordOf(ctx, c.name) ?? {}; }; // written in batches
export const joined = (a, why) => a.waitFor('window.omw.state.state === "Joined"', 180_000, `A is back after ${why}`);
/** Nothing the page says goes out for ten seconds; then the socket goes, and the page comes back. */
export async function lineGone(ctx, a) {
  await a.eval('(function(){var o=WebSocket.prototype.send,s=window.__lineGone={mute:true,lost:0};WebSocket.prototype.send=function(d){if(s.mute){s.lost++;return;}return o.call(this,d);};})(); 1');
  const depth = () => a.eval('String(window.omw.state.outboxDepth||"")'), before = await depth();
  await ctx.sleep(10_000);
  const cut = await depth(), lost = Number(await a.eval('window.__lineGone.lost')), was = Number(await a.eval('window.omw.state.reconnectTotal||0'));
  await a.eval('window.__lineGone.mute = false; 1');
  await a.cmd('netdrop');
  await a.waitFor(`Number(window.omw.state.reconnectTotal||0) > ${was}`, 90_000, 'the page notices');
  await joined(a, 'the line was gone');
  ctx.log(`   the line was gone, ${lost} messages with it; not yet heard by the server: ${before || '?'} as it went, ${cut || '?'} ten seconds later, ${await depth() || '?'} back in the world`);
  if (!lost) throw new Error('no message was lost: the line was not gone');
}
/** The loose things the page knows by the server's numbers: { number: record }. */
export const loose = async (c) => Object.fromEntries(Object.entries(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'))).map(([n, id]) => [n, String(id).toLowerCase()]));
export const layDown = async (ctx, c, id) => {
  await c.cmd(`drop:${id}`);
  if (!await until(ctx, async () => Object.values(await loose(c)).includes(id), STEP)) throw new Error(`the server gave no number to the ${id} ${c.name} laid down`);
};
