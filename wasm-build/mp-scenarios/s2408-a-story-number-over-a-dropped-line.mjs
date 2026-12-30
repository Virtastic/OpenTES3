// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2408: A STORY NUMBER THAT MOVES AROUND A DROPPED LINE IS WITH THE SERVER AFTERWARDS (OT3-3547, finding 2624). One player in Arrille's Tradehouse. The numbers are globals which in the
//   original game only lines of dialogue touch, so nothing but this run writes them.
//   262401  after a quick reconnect: the server's values have come, and a number moves before the page's next look at its numbers (the rest of a second). Wanted: the server is told, and the number stands after
//           one more dropped line. The page looks once a second at a fixed moment, and the first redial comes after a random 0 to 1 s: the line is cut right after a look, and that is tried up to TRIES times until
//           the moment was hit KEPT times.
//   262402  the page wrote a number the server has no value for, the line was dead, and the number moves on while the page dials. Wanted: the server has the last value, and it stands after one more dropped line.
//           Beside it a number the server does hold moves in the same seconds: that one is finding 1158, mended before, and right on both builds. It shows that the scene was as meant.
// CONTROL on an ENGINE without the mend (client Lua), by reading: 262401 red, "never told", at the first try that hits the moment. 262402 red for the first number alone; a word about the second is another fault (1158).
// NOT JUDGED: 262401: the moment was not hit often enough. 262402: the first value was not lost on the line, or the server's values held it already. Both: the page did not come back on its session, or its own game does not
//   have the value.
// A green control of 262401 from a slow page proves nothing: each try prints when the number was told, and it should be near 1,000 ms after the cut, not near 1,500.
// SEAMS (logged): gvar: in place of a script or a line; netdrop; frames swallowed; no new line while it is shut (s2175's SHUT). NOT PLAYED: a character whose record holds no number at all (the server sends no
//   values then, and the gap is still open), a page loaded again.
// s2191 (release side) has the drop, but waits until the page has looked: it covers neither.
// THE MEND IS IN THE JOIN: where it is not in the tree a part is played only when named, S2408_ONLY=262401,262402.
// RETAIL DATA, managed peer, TEST_HOOKS. About 6 and 4 minutes, a guess. Unrun at commit time. Pinned by server/test/s2408plan.test.ts.
import { LONG, STEP, hasExpr, globalOf, pick } from './_journey.mjs';
import { seam } from './_trib.mjs';
import { Unjudged, inTree, ofPlayer, players, recordOf, runParts, tablesEnv, until } from './_parts.mjs';
import { PREP_CELL as SHOP } from './_heart.mjs';
import { SHUT } from './s2175-a-dead-line-a-door-a-border-and-a-yes.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 26 * 60_000;
export const CLAIMS = { 262401: 'a story number that moves right after a quick reconnect is told to the server', 262402: 'a story number that moves on while the line is down is with the server afterwards' };
const LUA = 'openmw/files/data/scripts/mp/quests.lua';
export const NEEDS = { 262401: [LUA, 'if not globalsSeeded then'], 262402: [LUA, 'if p then was = p.value end'] };
export const { ORDER, EXTRA } = inTree([262401, 262402], NEEDS);
export const LIMIT_MS = { 262401: 14 * 60_000, 262402: 10 * 60_000 };
const LOOK = [[], [], /conn\.|player\.(join|leave)_world|resume|global/];
export const LOOKS = { 262401: LOOK, 262402: LOOK };

/** BEAT shows when the page looks: it goes out in the same moment. HELD and FRESH: the server has the first and not the second. */
export const BEAT = 'kgaveblade', STORY = 'museumdonations', HELD = 'helass', FRESH = 'expredoran';
/** The page's look at its numbers comes every LOOK_MS (shared.lua BEATS). A number told within MID_MS of the cut went with the first look after it; the next one is at 2 * LOOK_MS. */
export const LOOK_MS = 1_000, MID_MS = 1_500, TRIES = 14, KEPT = 2;

/** Runs in the page: `out`, the numbers it tells (GlobalVarUpdate: when, which, and whether the frame was swallowed); `sync`, the server's values as they come (GlobalVarSync: when, and which of `names` are in it).
 *  `cutOn`: a name; as it goes out, the line is dropped. `say`: a command; it is given three frames after the server's values came, so the game has them. Frames: u16 type, u32 seq, u8 length, name, body. */
export function storyTap(w, names) {
  if (w.__s2408) return 1;
  const T = w.__s2408 = { mute: false, out: [], sync: [], cutOn: null, say: null, said: null }, send = w.WebSocket.prototype.send, heard = new w.WeakSet();
  const read = (d, name) => {
    const u = d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : null;
    if (!u || u.length < 7 || u[6] !== name.length || String.fromCharCode(...u.slice(7, 7 + u[6])) !== name) return null;
    let s = '';
    for (let i = 7 + u[6]; i < u.length; i++) s += String.fromCharCode(u[i]);
    s = s.toLowerCase();
    return names.filter((n) => s.includes(n));
  };
  const after = (frames, fn) => (frames > 0 ? w.requestAnimationFrame(() => after(frames - 1, fn)) : fn());
  w.WebSocket.prototype.send = function (d) {
    if (!heard.has(this)) {
      heard.add(this);
      this.addEventListener('message', (ev) => {
        const has = read(ev.data, 'GlobalVarSync');
        if (!has) return;
        T.sync.push({ at: w.performance.now(), has });
        if (T.say) { const cmd = T.say; T.say = null; after(3, () => { T.said = w.performance.now(); w.omw.send(cmd, 20000); }); }
      });
    }
    const told = read(d, 'GlobalVarUpdate');
    for (const name of told ?? []) {
      T.out.push({ at: w.performance.now(), name, lost: T.mute });
      if (T.cutOn === name) { T.cutOn = null; w.omw.send('netdrop', 20000); }
    }
    return T.mute ? undefined : send.call(this, d);
  };
  return 1;
}

/** 262401, one try. `cut`: when the page looked and the line was cut; `said`: when the number was moved, after the server's values; `told`: when it went out, or null; `path`: how the page came back; `holds`: its own game has
 *  the value. 'kept', 'lost', or why it says nothing. */
export function judgeTry({ cut, said, told, path, holds }) {
  if (!Number.isFinite(cut)) return 'the page did not say when it looks';
  if (path !== 'resume') return `the page came back by "${path}", not on its session`;
  if (!Number.isFinite(said)) return "the server's values did not come";
  if (!holds) return 'the number did not move in the game';
  if (told === null) return 'lost';
  return told - cut < MID_MS ? 'kept' : `the page had looked already (told ${Math.round(told - cut)} ms after the cut)`;
}
/** What is wrong with a number, or null. `want`: where it was moved to; `record`: the server's, or undefined; `later`: the game's after one more dropped line. */
export function wrongWith(name, { want, record, later }) {
  const off = [];
  if (record !== want) off.push(`the server has ${record ?? 'nothing'}`);
  if (later !== want) off.push(`after the next dropped line the game has ${later ?? 'nothing'}`);
  return off.length ? `${name} moved to ${want}: ${off.join('; ')}` : null;
}

const T = (c, expr) => c.eval(`JSON.stringify((function(T){return ${expr};})(window.__s2408) ?? null)`).then((s) => JSON.parse(s));
const JOINED = (id) => `window.omw.state.state === "Joined" && Number(window.omw.state.playerId||0) > 0 && Number(window.omw.state.playerId) !== ${id}`;
const idOf = async (c) => Number(await c.eval('window.omw.state.playerId'));
const set = (c, name, v) => c.cmd(`gvar:${name}:${v}`);
/** Back after a drop, everything restored and said. The way it came in. */
async function isBack(ctx, c, idWas) {
  await c.waitFor(JOINED(idWas), 120_000, `${c.name} is back in the world on a new session`);
  await c.waitFor('window.omw.state.baselineReady === "1"', LONG, `${c.name}: the restore is done`);
  return String(await c.eval('window.omw.state.authPath'));
}
const allSaid = (c) => c.waitFor('window.omw.state.outboxDepth === "0"', LONG, `${c.name}: the server has everything`);
/** One more dropped line on a good one; what the game has for `names` then. */
async function oneMore(ctx, c, names) {
  await allSaid(c);
  const id = await idOf(c);
  await c.cmd('netdrop');
  const path = await isBack(ctx, c, id);
  if (path !== 'resume') throw new Unjudged(`the second time the page came back by "${path}", not on its session`);
  await ctx.sleep(4_000); // the page shows its numbers twice a second
  return Promise.all(names.map((n) => globalOf(c, n)));
}
const inRecord = async (ctx, c, want) => {
  const good = (d) => Object.entries(want).every(([n, v]) => pick(d.globals ?? {}, n) === v);
  const d = await recordOf(ctx, c.name, good, 45_000) ?? await recordOf(ctx, c.name);
  if (!d) throw new Unjudged("the server's record of the player was not found");
  return Object.fromEntries(Object.keys(want).map((n) => [n, pick(d.globals ?? {}, n)]));
};
/** A player, and `held` told on a good line. */
const start = (ctx, P, tag, held, fresh = []) => P.setup("a player in Arrille's Tradehouse", async () => {
  const { cs: [c] } = await players(ctx, P, tag, SHOP, 1);
  await c.eval(`(${storyTap})(window, ${JSON.stringify([BEAT, STORY, HELD, FRESH])})`);
  for (const [n, v] of Object.entries(held)) { await set(c, n, v); await c.waitFor(hasExpr('globalVars', n, v), STEP, `${n} is ${v}`); }
  await allSaid(c);
  const got = await inRecord(ctx, c, { ...held, ...Object.fromEntries(fresh.map((n) => [n, undefined])) });
  for (const [n, v] of Object.entries(got)) if (v !== held[n]) throw new Unjudged(`the server's record has ${n} at ${v ?? 'nothing'} before the start, not ${held[n] ?? 'nothing'}`);
  return c;
});

async function rightAfter(ctx, P, n) {
  const a = await start(ctx, P, 's08a', { [STORY]: 1, [BEAT]: 1 });
  seam(ctx, a, `${STORY} by gvar: right after the server's values, the line cut by netdrop as ${BEAT} goes out`);
  let v = 1, kept = 0, verdict = null;
  await P.setup('the moment after a quick reconnect', async () => {
    for (let i = 1; i <= TRIES && kept < KEPT && verdict !== 'lost'; i++) {
      await allSaid(a);
      await ctx.sleep(3_000);
      v++;
      const id = await idOf(a);
      await T(a, `(T.out = [], T.sync = [], T.said = null, T.say = ${JSON.stringify(`gvar:${STORY}:${v}`)}, T.cutOn = ${JSON.stringify(BEAT)}, 1)`);
      await set(a, BEAT, v);
      const path = await isBack(ctx, a, id);
      const told = await until(ctx, () => T(a, `T.said === null ? null : T.out.find((o) => o.name === ${JSON.stringify(STORY)} && o.at > T.said)`), 8_000, 200);
      const holds = await a.waitFor(hasExpr('globalVars', STORY, v), 5_000, 'the number moved').then(() => true, () => false);
      const [cut, sync, said] = await T(a, `[(T.out.find((o) => o.name === ${JSON.stringify(BEAT)})||{}).at, (T.sync[0]||{}).at, T.said]`);
      verdict = judgeTry({ cut: cut ?? NaN, said: said ?? NaN, told: told ? told.at : null, path, holds });
      ctx.log(`   try ${i}: the values ${Math.round(sync - cut)} ms after the cut, ${STORY} ${v} at ${Math.round(said - cut)} ms, told ${told ? `at ${Math.round(told.at - cut)} ms` : 'never'}: ${verdict}`);
      if (verdict === 'kept') kept++;
    }
    if (kept < KEPT && verdict !== 'lost') throw new Unjudged(`the moment was hit ${kept} times in ${TRIES} tries, ${KEPT} are wanted (the last: ${verdict})`);
  });
  const record = (await P.setup("the server's record", () => inRecord(ctx, a, { [STORY]: v })))[STORY];
  const [later] = await P.setup('one more dropped line', () => oneMore(ctx, a, [STORY]));
  const wrong = wrongWith(STORY, { want: v, record, later });
  ofPlayer(ctx, P, n, a, verdict === 'lost' ? `the server was never told; ${wrong ?? 'it has it all the same'}` : wrong, `told ${kept} times, and ${v} on both sides after one more dropped line`);
}

async function whileDown(ctx, P, n) {
  const a = await start(ctx, P, 's08b', { [HELD]: 3 }, [FRESH]);
  await P.setup(`${FRESH} is written on a dead line, and both move on while the page dials`, async () => {
    const id = await idOf(a), dials = 'window.__s2175d.dials';
    await a.eval(SHUT);
    seam(ctx, a, `the line is dead; ${FRESH} 5 by gvar:`);
    await T(a, '(T.mute = true, T.out = [], 1)');
    await set(a, FRESH, 5);
    await a.waitFor(`window.__s2408.out.some((o) => o.name === ${JSON.stringify(FRESH)} && o.lost)`, 6_000, 'the page has told it to the dead line');
    await a.eval('window.__s2175d.shut = true; 1');
    await a.cmd('netdrop');
    await a.waitFor(`${dials} >= 1 && window.omw.state.state !== "Joined"`, STEP, 'the line is gone and a dial has failed');
    seam(ctx, a, `${FRESH} 6 and ${HELD} 4 by gvar:, while the page dials`);
    await set(a, FRESH, 6);
    await set(a, HELD, 4);
    await ctx.sleep(1_500);
    await T(a, '(T.mute = false, T.sync = [], 1)');
    await a.eval('window.__s2175d.shut = false; 1');
    const path = await isBack(ctx, a, id);
    if (path !== 'resume') throw new Unjudged(`the page came back by "${path}", not on its session`);
    const sync = await T(a, 'T.sync[0]');
    if (!sync) throw new Unjudged("the server's values did not come");
    if (sync.has.includes(FRESH)) throw new Unjudged(`the server's values held ${FRESH} already: it had heard the page before it sent them`);
    await a.waitFor(hasExpr('globalVars', FRESH, 6), 10_000, `the game itself has ${FRESH} at 6`);
    await allSaid(a);
  });
  const record = await P.setup("the server's record", () => inRecord(ctx, a, { [FRESH]: 6, [HELD]: 4 }));
  const later = await P.setup('one more dropped line', () => oneMore(ctx, a, [FRESH, HELD]));
  ctx.log(`   the record ${JSON.stringify(record)}; the game after one more dropped line ${JSON.stringify(later)}`);
  const wrong = [wrongWith(FRESH, { want: 6, record: record[FRESH], later: later[0] }), wrongWith(HELD, { want: 4, record: record[HELD], later: later[1] })].filter(Boolean);
  ofPlayer(ctx, P, n, a, wrong.join(' | ') || null, 'both stand where they moved to, on both sides, after one more dropped line');
}

export const PARTS = { 262401: (ctx, P) => rightAfter(ctx, P, 262401), 262402: (ctx, P) => whileDown(ctx, P, 262402) };

export default (ctx) => runParts(ctx, SHOP, { id: 's2408', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2408_ONLY);
