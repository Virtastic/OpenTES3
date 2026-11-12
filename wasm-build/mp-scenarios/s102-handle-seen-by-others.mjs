// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s102 (OT3-297): A HANDLE CHOSEN MID-SESSION REACHES THE OTHER PLAYER WITHOUT A RECONNECT.
//
// A and B are both in the world. A picks a handle in-game (ProfileSetup, the `profile:` test
// command s100/s101 use). The server re-sends PlayerJoinWorld {id,name} for A's known id and
// B's global.lua treats it as a rename. What this proves, on B's screen, with B never
// reconnecting:
//   1. B's roster mirror (omw.state.players, global.lua mirrorRoster -> the Players list)
//      names A's id with the new handle, and still holds A exactly once (a rename, not a join);
//   2. the next chat line from A (omw.state.lastChat, global.lua; lastChatLine, player.lua)
//      is attributed to the new handle.
// Each failure names which half is missing. The nameplate is not read here: it has no
// mirror, and the Lua runner covers the plate signature reset (run.lua OT3-297 block).
import assert from 'node:assert/strict';

const STEP = 30_000;
const CHAT_BUDGET_MS = Number(process.env.OMW_CHAT_BUDGET_MS || 10000);

// B's roster entry for an id, read inside the page. The id is passed through JSON.stringify
// of a Number, so a negative or non-numeric value cannot break the expression.
const rosterNameJs = (id) => `(() => { try {
  const want = Number(${JSON.stringify(Number(id))});
  const rows = JSON.parse(window.omw.state.players || '[]');
  const hit = (Array.isArray(rows) ? rows : Object.values(rows)).filter((p) => p && Number(p.id) === want);
  return JSON.stringify(hit.map((p) => String(p.name)));
} catch (e) { return '[]'; } })()`;

export default async function run(ctx) {
  const [a, b] = await Promise.all([ctx.launchClient('hdl-a'), ctx.launchClient('hdl-b')]);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.state === "Joined"', 60_000, `${c.name} joined`);
    await c.waitFor('Number(window.omw.state.playerId||0) > 0', STEP, `${c.name} knows its id`);
  }
  const idA = Number(await a.eval('window.omw.state.playerId'));
  assert.ok(Number.isInteger(idA) && idA > 0, `A's player id must be a positive integer, got ${idA}`);

  // B must know A BEFORE the rename, or step 1 would pass on a plain join.
  await b.waitFor(`JSON.parse(${rosterNameJs(idA)}).length === 1`, STEP, `B lists A (id ${idA}) before the rename`);
  const before = JSON.parse(await b.eval(rosterNameJs(idA)))[0];

  const tag = String(ctx.runId ?? Date.now()).replace(/[^a-z0-9]/gi, '').slice(-6);
  const handle = `hdl${tag}x`; // letters and digits only, 3-20 characters
  assert.notEqual(before.toLowerCase(), handle.toLowerCase(), 'the handle must differ from the old name');

  await a.cmd(`profile:hdl-a@example.com:${handle}`);
  await a.waitFor('window.omw.state.profileOk !== undefined', STEP, 'A profile answered');
  assert.equal(await a.eval('window.omw.state.profileOk'), 'true',
    `the server refused A's handle (${await a.eval("window.omw.state.profileError||''")}): nothing to prove`);

  // 1. ROSTER / PLAYER LIST on B.
  const renamedJs = `(() => { const n = JSON.parse(${rosterNameJs(idA)});
    return n.length === 1 && n[0] === ${JSON.stringify(handle)}; })()`;
  try {
    await b.waitFor(renamedJs, STEP, 'B roster shows the new handle');
  } catch (e) {
    const seen = await b.eval(rosterNameJs(idA));
    throw new Error(`ROSTER HALF MISSING: B still lists id ${idA} as ${seen}, want ["${handle}"] `
      + `(was "${before}"): the re-sent PlayerJoinWorld did not reach B, or B's global.lua `
      + `did not treat a known id as a rename. ${e.message}`);
  }
  ctx.log(`ok: B's roster renamed id ${idA} "${before}" -> "${handle}" without reconnecting`);

  // 2. NEXT CHAT LINE from A on B.
  const nonce = 'n' + Math.random().toString(36).slice(2, 10);
  await a.eval(`window.omw.send('chatx:say::' + ${JSON.stringify('renamed ' + nonce)})`);
  try {
    await b.waitFor(`(() => { try { const m = JSON.parse(window.omw.state.lastChat || 'null');
        return !!m && String(m.text || '').includes(${JSON.stringify(nonce)})
          && m.from === ${JSON.stringify(handle)}; } catch (e) { return false; } })()`,
    CHAT_BUDGET_MS, 'B chat attributed to the new handle');
    await b.waitFor(`(window.omw.state.lastChatLine || '').includes(${JSON.stringify(nonce)})
      && (window.omw.state.lastChatLine || '').startsWith(${JSON.stringify(handle + ':')})`,
    CHAT_BUDGET_MS, 'B chat line shows the new handle');
  } catch (e) {
    const last = await b.eval("window.omw.state.lastChat||''");
    throw new Error(`CHAT HALF MISSING: A's next line on B is not attributed to "${handle}" `
      + `(last ChatMessage on B: ${String(last).slice(0, 200)}). ${e.message}`);
  }
  ctx.log(`ok: A's next chat line reached B as "${handle}: …"`);

  // Still the same session on B: A appears once, and B never re-joined.
  assert.equal(JSON.parse(await b.eval(rosterNameJs(idA))).length, 1, 'A must be listed once on B (rename, not a second join)');
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors during the rename:\n' + errs.join('\n'));
  ctx.log('PASS: a handle chosen mid-session reaches the other player\'s roster and chat at once');
}
