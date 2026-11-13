// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s449: THE ACCOUNT, EXPORTED AND THEN ERASED. Ticket OT3-439 ("account delete and export");
// OT3-395 built the two routes LEGAL.md and PRIVACY.md promise: GET /auth/account/export and
// POST /auth/account/delete {"confirm":"DELETE"} (gateway/frontdoor.ts accountRoutes). They have
// unit tests; nothing ran them against a gateway that has a real player in a real world.
//
// What it proves (all over HTTP with the player's own locker Bearer token):
//   1. No token: both routes answer 401 sign_in_first.
//   2. The export is a JSON download (content-disposition attachment): the account profile, the
//      character slot the client plays (same id as its characterId) with its stored document
//      (carrying the marker global the player earned), and NO password hash or TOTP secret.
//   3. A delete without the word DELETE is not done (ok:false) and the character is untouched.
//   4. A delete while the character is in play is refused ("being played right now").
//   5. After the tab closes the delete goes through (polled: the gateway must see the character
//      leave); the stored character document is gone from players.db and the marker is nowhere.
//   6. The export route no longer finds the account (404 no_account or 401 once the session is
//      revoked).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the harness account key is the one the Bearer token resolves to, and the front door has an
//     account row for it once the client has joined (the export answers 200, not 404).
//   - the world has released the character within about a minute of the tab closing.
// GATEWAY + the retail boot (for the marker global), no peer. Unrun at commit time.
import assert from 'node:assert/strict';
import { gatewayRules, harnessSession, startGatewayAndClient } from './_gateway.mjs';
import { RETAIL } from './_phase.mjs';
import { STEP, LONG, docByGlobal, hasExpr, storedDocs } from './_journey.mjs';

const GW_PORT = 19250;
export const bootTimeoutMs = 420_000;
export const serverRules = gatewayRules(GW_PORT);
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const MARK = 'FreedSlavesCounter', VALUE = 77;
const base = `http://127.0.0.1:${GW_PORT}/auth/account`;
const call = async (method, path, token, body) => {
  const r = await fetch(base + path, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, headers: r.headers, text, json };
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const gw = await startGatewayAndClient(ctx, { gwPort: GW_PORT, name: 'acct-del', boot: BOOT });
  const a = gw.client;
  try {
    await a.waitFor("(window.omw.state.characterId||'') !== ''", STEP, 'Welcome carried a characterId');
    const charId = String(await a.eval('window.omw.state.characterId'));
    await a.waitFor('window.omw.state.journalSynced === "true"', LONG, 'journal synced');
    await a.waitFor('(window.omw.state.globalVars||"") !== ""', LONG, 'globals mirror live');
    await a.cmd(`gvar:${MARK}:${VALUE}`);
    await a.waitFor(hasExpr('globalVars', MARK, VALUE), STEP, 'marker global set');
    const stored = async () => { for (const until = Date.now() + 30_000; Date.now() < until;) { if (await docByGlobal(ctx, MARK, VALUE)) return true; await ctx.sleep(1_000); } return false; };
    assert.ok(await stored(), "the marker never reached the server's record (players.db)");
    const token = await harnessSession(GW_PORT, gw.account);

    // --- 1. signed out.
    for (const [m, p] of [['GET', '/export'], ['POST', '/delete']]) {
      const r = await call(m, p, '', m === 'POST' ? { confirm: 'DELETE' } : undefined);
      assert.equal(r.status, 401, `${m} ${p} without a token answered ${r.status}`);
    }

    // --- 2. the export.
    const ex = await call('GET', '/export', token);
    assert.equal(ex.status, 200, `the export answered ${ex.status}: ${ex.text.slice(0, 200)}`);
    assert.match(String(ex.headers.get('content-disposition')), /attachment/, 'the export is not a download');
    assert.ok(ex.json, 'the export is not JSON');
    assert.ok(ex.json.account, 'the export carries no account profile');
    const mine = (ex.json.characters ?? []).find((c) => c.slot?.id === charId);
    assert.ok(mine, `the export has no slot for the character in play (${charId}): ${JSON.stringify((ex.json.characters ?? []).map((c) => c.slot))}`);
    assert.ok(mine.document, "the export has the slot but not its stored document");
    assert.ok(JSON.stringify(mine.document).toLowerCase().includes(MARK.toLowerCase()), "the exported document does not hold the marker global the player earned");
    assert.ok(!/passwordhash|totp/i.test(ex.text), 'the export leaks a password hash or a TOTP secret field');
    ctx.log(`ok: the export is a download with the account, ${ex.json.characters.length} character(s) and the locker list`);

    // --- 3. without the word.
    const nope = await call('POST', '/delete', token, { confirm: 'delete please' });
    assert.equal(nope.json?.ok, false, `a delete without DELETE was not refused: ${nope.text}`);
    assert.ok(await docByGlobal(ctx, MARK, VALUE), 'a refused delete still removed the stored character');

    // --- 4. in play.
    const live = await call('POST', '/delete', token, { confirm: 'DELETE' });
    assert.equal(live.json?.ok, false, `a delete while the character is in play was not refused: ${live.text}`);
    assert.match(String(live.json?.error), /played|sign out/i, `the refusal does not say why: ${live.text}`);
    assert.ok(await docByGlobal(ctx, MARK, VALUE), 'the refused delete removed the stored character');
    ctx.log('ok: a missing confirmation and a live session are both refused, nothing removed');

    // --- 5. after the tab closes.
    a.close();
    let done = null;
    for (const until = Date.now() + 90_000; Date.now() < until && !done?.json?.ok;) {
      await ctx.sleep(4_000);
      done = await call('POST', '/delete', token, { confirm: 'DELETE' });
      if (done.status === 429) await ctx.sleep(15_000);
    }
    assert.equal(done?.json?.ok, true, `the delete never went through after the tab closed: ${done?.text}`);
    assert.equal(await docByGlobal(ctx, MARK, VALUE), null, "the character's stored document survived the delete");
    assert.ok(!(await storedDocs(ctx)).some((d) => JSON.stringify(d).includes(`"${MARK}"`) && JSON.stringify(d).includes(String(VALUE))), 'a stored document still carries the marker');

    // --- 6. gone.
    const after = await call('GET', '/export', token);
    assert.ok(after.status === 404 || after.status === 401, `the export after the delete answered ${after.status}, not 404/401: ${after.text.slice(0, 200)}`);
    ctx.log('PASS: the export is a complete download, the delete is refused until confirmed and out of play, and then erases the character and the account');
  } finally {
    gw.stop();
  }
}
