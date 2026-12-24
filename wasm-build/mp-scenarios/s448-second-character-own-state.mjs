// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s448: A SECOND CHARACTER ON ONE ACCOUNT HAS ITS OWN STATE. Ticket OT3-439 ("second
// character"); OT3-51 (per-character record), s53 (slots exist, a switch lands on the new
// character and back). s53 stops at "the ids flip". This is the journey: you play one
// character, you make another, and nothing of the first leaks into the second.
//
// What it proves:
//   1. Character 1 gets a story-global marker (FreedSlavesCounter = 41) and a journal stage
//      (fg_rathunt 10), and gold in the pack.
//   2. A second slot is created in-world and switched to: the new character has NEITHER marker
//      (global back at its default, no fg_rathunt stage, no gold from character 1).
//   3. Character 2 gets its own marker (FreedSlavesCounter = 42) and stage (fg_rathunt 50).
//   4. Back on character 1: its marker 41, stage 10 and gold are still there, none of 2's.
//   5. THE SERVER'S RECORD (players.db): two stored characters under the account, one with
//      marker 41 / stage 10 and one with 42 / 50.
//   6. ON A SHARED COMPUTER (findings 1832 and 1837, one VERDICT line each, judged whatever came before): the player leaves the game
//      for the character screen, sees both characters, and presses "Back to sign-in", the only way to sign out. The tab then holds
//      nothing of them: no sign-in, no way back into the game, no chat. The browser's Back and "Morrowind Online" on the front page
//      show nobody's characters (1832), and the server takes the old key no more (1837). Old build: the next person got the list, with
//      Play, Delete and "Delete my account". In the engine page's own tab, against the real gateway.
//   7. A NEWCOMER ON THE WAY BACK (finding 2070), in the same tab: the account, its two characters deleted, comes to the character screen as Exit
//      leads there. The screen stands and waits with "Create character". Old build: it made one and threw them into the game again.
// Before 6 the gateway is made one an operator has finished: [setup] completed in its config, and a first owner. Without both, /play leads to
// /admin (net/admin/routes.ts), and 1832 was red on 65b8c54f for that alone.
// SEAMS of 6 and 7: the first owner, made through the dashboard's own first-run request; the provider's sign-in (the gateway's harness key is put where /join puts one), and a relay from the page server's
// upstream port to this gateway, so that page and gateway are one origin as they are live.
// THE HOOKS, plainly: gvar:, quest: and give: are the harness hooks (the values, not the
// separation, are what they set); charcreate:/charswitch: are the Characters tab's own commands
// (the tab is not driven by clicks here: s53 sends the same commands).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - after a switch (page reload) the client re-syncs the journal and globals mirrors, so the
//     scenario waits for journalSynced and a non-empty globals mirror before reading.
//   - a retail marker global (FreedSlavesCounter) exists for the retail boot.
// GATEWAY + the retail boot, no peer. 1 to 5 ran on 60271e3a and before. On 65b8c54f (24 December) 1837 and 2070 passed;
// 1832 was not judged, and is unrun with the finished gateway.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { connect, createServer } from 'node:net';
import { gatewayRules, grantLockerSession, harnessSession, startGatewayAndClient } from './_gateway.mjs';
import { RETAIL } from './_phase.mjs';
import { GOLD, STEP, LONG, countOf, docByGlobal, give, globalOf, hasExpr, pick, stageOf, storedDocs } from './_journey.mjs';
import { verdicts } from './_verdicts.mjs';

const GW_PORT = 19240;
export const bootTimeoutMs = 420_000;
export const serverRules = `${gatewayRules(GW_PORT)}\n[setup]\ncompleted = true\ndeploymentMode = "multiplayer"`;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const MARK = 'FreedSlavesCounter', QUEST = 'fg_rathunt';
export const CLAIMS = {
  1832: '"Back to sign-in" leaves nothing of the player in the tab, and the next person sees nobody\'s characters',
  1837: 'the server takes the key of the player who signed out no more',
  2070: 'a newcomer who comes back without a character is asked, not thrown into the game',
};
const SAID = 's448 a word before I go';

/** The first owner on the gateway at `home`, whose setup is finished by serverRules: from here on /play is the sign-in page there, as it is live.
 *  The password is random and is never said; of a refusal only the status and the reason are. */
export async function finishGateway(home, runId) {
  const r = await fetch(`${home}/admin/api/setup/owner`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: `owner-${runId}@example.com`, password: randomBytes(24).toString('base64url') }), signal: AbortSignal.timeout(30_000) });
  const said = await r.json().catch(() => ({}));
  assert.equal(r.status, 200, `the gateway made no owner (${r.status}: ${said.error ?? 'no reason'})`);
  const door = await fetch(`${home}/play`, { redirect: 'manual', signal: AbortSignal.timeout(10_000) }), page = await door.text();
  assert.equal(door.status, 200, `/play on the gateway is no sign-in page (${door.status} ${door.headers.get('location') ?? ''})`);
  assert.ok(page.includes('id="options"'), '/play on the gateway is some other page');
}

/** Findings 1832 and 1837, in the tab `a` that has just played `account`. */
async function signedOut(ctx, a, account) {
  const v = verdicts(ctx, CLAIMS), home = `http://127.0.0.1:${GW_PORT}`;
  const shown = (id) => `!!document.getElementById('${id}') && document.getElementById('${id}').classList.contains('show')`;
  const people = "document.querySelectorAll('#cs-grid .cs-tile:not(.new)').length";
  const list = (token) => fetch(`${home}/auth/characters`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  const sockets = new Set();
  const relay = createServer((s) => {
    const [host, port] = home.slice(7).split(':'), up = connect(Number(port), host);
    for (const x of [s, up]) { sockets.add(x); x.on('error', () => { s.destroy(); up.destroy(); }); x.on('close', () => sockets.delete(x)); }
    s.pipe(up).pipe(s);
  });
  try {
    await v.play(async () => {
      let token = '';
      /** Signed in with `key`, the way Exit from the game leads; past the name a first sign-in asks for, until `ready`. */
      const enter = async (who, key, ready, what) => {
        await a.eval(`sessionStorage.setItem('opentes3-mp-session', ${JSON.stringify(JSON.stringify({ account: who, lockerToken: key }))}); window.__omwAllowLeave = true; location.href = '/join#characters'; 1`);
        await a.waitFor(`${shown('ob-bd')} || (${ready})`, STEP, what);
        if (!await a.eval(shown('ob-bd'))) return;
        const name = `Shared${Date.now() % 100_000}`;
        await a.eval(`document.getElementById('ob-username').value = '${name}'; document.getElementById('ob-email').value = '${name}@example.com'; 1`);
        await a.click('#ob-continue');
        await a.waitFor(ready, STEP, what);
      };
      await v.need('a gateway whose setup is finished', async () => {
        await finishGateway(home, ctx.runId);
        ctx.log("SEAM: a first owner is made on the gateway; its /play is the sign-in page");
      });
      await v.need('the character screen, signed in', async () => {
        await a.cmd(`chat:${SAID}`);
        await a.waitFor(`(sessionStorage.getItem('opentes3:chatlog') || '').includes(${JSON.stringify(SAID)})`, 20_000, 'the tab keeps the chat for a reload').catch(async (e) => {
          ctx.log(`SEAM: ${e.message.split('\n')[0]}: a kept chat is put there by hand`);
          await a.eval(`sessionStorage.setItem('opentes3:chatlog', ${JSON.stringify(JSON.stringify({ who: account, lines: [SAID] }))}); 1`);
        });
        const [host, port] = String(process.env.OPENMW_MP_UPSTREAM || '127.0.0.1:8080').split(':');
        await new Promise((res, rej) => { relay.once('error', rej); relay.listen(Number(port), host, res); });
        token = await harnessSession(GW_PORT, account);
        assert.equal((await list(token)).status, 200, 'the key is good before');
        ctx.log("SEAM: the provider's sign-in: the gateway's harness key is put into the tab");
        await enter(account, token, `${shown('cs-bd')} && ${people} >= 2`, 'both characters on the character screen');
        const kept = JSON.parse(await a.eval('JSON.stringify(Object.keys(sessionStorage))'));
        ctx.log(`signed in, the tab holds: ${kept.join(', ')}`);
        assert.ok(kept.includes('opentes3:chatlog'), 'the chat is in the tab before the press, or its going proves nothing');
      });
      await a.click('#cs-back');
      await v.beat([1832], 'the tab after "Back to sign-in"', async () => {
        await a.waitFor("location.pathname === '/play' && document.readyState === 'complete' && !!document.getElementById('options')", 30_000, 'the sign-in page');
        const kept = JSON.parse(await a.eval('JSON.stringify(Object.entries(sessionStorage))'));
        ctx.log(`signed out, the tab holds: ${kept.map(([k]) => k).join(', ') || 'nothing'}`);
        for (const [k, x] of kept) {
          assert.ok(!/^opentes3(-mp-session|:(bootfrag|resume|chatlog|letter|invite|prov|switchAt))$/.test(k), `${k} is still there`);
          for (const [what, mine] of [['the key', token], ['the account', account], ['the chat', SAID]]) assert.ok(!x.includes(mine), `${k} still holds ${what}`);
        }
      });
      await v.beat([1837], 'the old key at the server', async () => {
        let status = 200;
        for (const by = Date.now() + 10_000; Date.now() < by && status !== 401; await ctx.sleep(500)) status = (await list(token)).status;
        assert.equal(status, 401, 'the key of the player who signed out still opens their characters');
      });
      const nobody = async (how) => {
        await ctx.sleep(6_000);
        const at = await a.eval('location.pathname'), n = Number(await a.eval(people));
        ctx.log(`${how}: ${at}, ${n} characters on the page`);
        assert.equal(n, 0, `${how} shows ${n} characters of the player who signed out`);
        assert.ok(at !== '/index.html', `${how} leads back into their game`);
        return at;
      };
      await v.beat([1832], "the browser's Back", async () => { await a.eval('setTimeout(() => history.back(), 0); 1'); await nobody('Back'); });
      await v.beat([1832], '"Morrowind Online" on the front page', async () => {
        await a.eval("setTimeout(() => { location.href = '/'; }, 0); 1");
        await a.waitFor("location.pathname === '/' && !!document.getElementById('chooser') && !document.getElementById('chooser').hidden", STEP, 'the front page');
        await a.click('#card-online');
        assert.equal(await nobody('"Morrowind Online"'), '/play', 'the next person is not asked to sign in');
      });

      // --- 7.
      const key = await harnessSession(GW_PORT, account).catch(() => '');
      const mine = async () => { const r = await list(key); return r.ok ? (await r.json()).characters : [{ id: `http ${r.status}` }]; };
      ctx.log('SEAM: both characters are deleted at the server: an account without a character, as a newcomer has');
      let left = await mine().catch((e) => [{ id: String(e?.message ?? e) }]);
      for (const by = Date.now() + 45_000; left.length > 0 && Date.now() < by; await ctx.sleep(2_000)) { // one still in play is refused
        for (const c of left) await fetch(`${home}/auth/characters?id=${encodeURIComponent(c.id)}`, { method: 'DELETE', headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) }).catch(() => {});
        left = await mine().catch((e) => [{ id: String(e?.message ?? e) }]);
      }
      if (left.length > 0) v.skip(2070, `the account still has ${left.map((c) => c.id).join(', ')}`);
      else await v.beat([2070], 'the character screen without a character', async () => {
        await enter(account, key, `${shown('cs-bd')} || location.pathname === '/index.html'`, "the newcomer's character screen");
        await ctx.sleep(8_000);
        const at = await a.eval('location.pathname'), play = at === '/join' ? await a.eval("(b => `${b.textContent.trim()}${b.disabled ? ', grey' : ''}`)(document.getElementById('cs-play'))") : '';
        ctx.log(`the newcomer after 8 s: ${at}, the button says "${play}", ${(await mine()).length} character(s)`);
        assert.equal(at, '/join', 'thrown out of the character screen');
        assert.equal(play, 'Create character');
        assert.equal((await mine()).length, 0, 'a character was made without a press');
      });
    });
  } finally {
    for (const x of sockets) x.destroy();
    relay.close();
  }
}

async function onCharacter(ctx, a, id, what) {
  await a.waitFor(`(window.omw.state.characterId||'') === ${JSON.stringify(id)}`, LONG, `${what}: the session landed on character ${id}`);
  await a.waitFor('window.omw.state.state === "Joined"', 120_000, `${what}: Joined`);
  await a.waitFor('window.omw.state.journalSynced === "true"', LONG, `${what}: journal synced`);
  await a.waitFor('(window.omw.state.globalVars||"") !== ""', LONG, `${what}: globals mirror live`);
  await ctx.sleep(4_000);
}
async function mark(a, value, stage) {
  await a.cmd(`gvar:${MARK}:${value}`);
  await a.waitFor(hasExpr('globalVars', MARK, value), STEP, `marker global ${value}`);
  await a.cmd(`quest:${QUEST}:${stage}`);
  await a.waitFor(hasExpr('journalEngine', QUEST, stage), STEP, `journal ${QUEST} ${stage}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const gw = await startGatewayAndClient(ctx, { gwPort: GW_PORT, name: 'two-chars', boot: BOOT });
  const a = gw.client;
  let early = null;
  try {
   try {
    await a.waitFor("(window.omw.state.characterId||'') !== ''", STEP, 'Welcome carried a characterId');
    const first = String(await a.eval('window.omw.state.characterId'));
    await a.waitFor('window.omw.state.journalSynced === "true"', LONG, 'journal synced');
    await a.waitFor('(window.omw.state.globalVars||"") !== ""', LONG, 'globals mirror live');

    // --- 1. character 1's own state.
    await mark(a, 41, 10);
    await give(ctx, a, GOLD, 5);
    const gold1 = await countOf(a, GOLD);
    await ctx.sleep(6_000); // the globals, journal and inventory diffs reach the server

    // --- 2. a second character: fresh.
    await a.eval("window.omw.send('charcreate:Drelas Arano')");
    await a.waitFor("window.omw.state.characterCount === '2'", STEP, 'second slot appears');
    const second = JSON.parse(String(await a.eval('window.omw.state.characters'))).find((c) => c.name === 'Drelas Arano');
    assert.ok(second && second.id !== first, 'the created slot is missing from the list');
    await grantLockerSession(a, GW_PORT, gw.account);
    await a.eval(`window.omw.send('charswitch:${second.id}')`);
    await onCharacter(ctx, a, second.id, 'character 2');
    assert.notEqual(await globalOf(a, MARK), 41, "character 2 starts with character 1's marker global");
    assert.equal(await stageOf(a, QUEST), undefined, "character 2 starts with character 1's journal stage");
    assert.ok(await countOf(a, GOLD) < gold1, "character 2 starts with character 1's gold");
    ctx.log('ok: the second character is fresh');

    // --- 3. character 2's own state.
    await mark(a, 42, 50);
    await ctx.sleep(6_000);

    // --- 4. back on character 1.
    await grantLockerSession(a, GW_PORT, gw.account);
    await a.eval(`window.omw.send('charswitch:${first}')`);
    await onCharacter(ctx, a, first, 'character 1 again');
    assert.equal(await globalOf(a, MARK), 41, `character 1 came back with marker ${await globalOf(a, MARK)}, not 41`);
    assert.equal(await stageOf(a, QUEST), 10, `character 1 came back with ${QUEST} at ${await stageOf(a, QUEST)}, not 10`);
    assert.equal(await countOf(a, GOLD), gold1, "character 1's gold changed across the two switches");
    ctx.log('ok: character 1 kept its own marker, stage and gold');

    // --- 5. the server's record.
    const d1 = await docByGlobal(ctx, MARK, 41), d2 = await docByGlobal(ctx, MARK, 42);
    assert.ok(d1, "no stored character holds character 1's marker 41");
    assert.ok(d2, "no stored character holds character 2's marker 42");
    assert.notEqual(d1, d2, 'both markers are in one stored document');
    assert.equal(pick(d1.journal ?? {}, QUEST), 10, "character 1's stored journal is not at 10");
    assert.equal(pick(d2.journal ?? {}, QUEST), 50, "character 2's stored journal is not at 50");
    ctx.log(`stored characters in players.db: ${(await storedDocs(ctx)).length}`);
    assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
    ctx.log('PASS: two characters on one account keep their own marker, journal and pack, in the client and in the server record');
   } catch (e) { early = e; ctx.log(`the two characters: FAIL: ${String(e?.message ?? e).split('\n')[0]}`); }
    // --- 6. By itself: what the two characters did wrong is thrown after it.
    await signedOut(ctx, a, gw.account).catch((e) => { throw early ? new Error(`${e.message}\n  and before that: ${early.message}`, { cause: early }) : e; });
    if (early) throw early;
  } finally {
    gw.stop();
  }
}
