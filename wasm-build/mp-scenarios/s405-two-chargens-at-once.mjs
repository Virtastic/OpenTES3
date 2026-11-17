// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s405: TWO FRIENDS CREATE THEIR CHARACTERS AT THE SAME TIME (OT3-429; the audit's missing
// scenario 3; package N03). Every character-creation scenario has ONE new character: s183 names
// one and relogs, s187 walks one out of the ship, s313 puts one beside an established player.
// The playtest starts with two people on the prison ship together.
//
// Two fresh slots boot the way the launcher boots them (#mpnew=1, a provisional #mpchar id each,
// so the SERVER has both in creation), and both are in creation at once throughout. PROVES:
//   1. each answers the real chargen windows with real input (name typed, race / class /
//      birthsign clicked in their MyGUI lists and OK'd: s183's steps), interleaved A, B, A, B,
//      and each ends up with THEIR OWN name and their own race, class and sign: nothing one
//      typed or picked lands on the other, and the server refuses neither name;
//   2. both leave the ship into the Seyda Neen exterior while still in creation, side by side,
//      and each keeps the private view of the opening (told no holder, puppets nothing): one
//      creating player does not hand the other the peer's stream;
//   3. A finishes (chargenstate -1, what the census office's exit script writes) while B is
//      STILL creating beside them: A joins the shared view (a holder, the peer's town), B stays
//      private and stays in creation; then B finishes and joins too;
//   4. each then puppets the other (two bodies, one town), the server filed both characters
//      (character.created per account), and whoami still answers each their own identity;
//   5. NO CELL PIN: each walks, and the walk is not dragged back (no reconciliation snap, the
//      avatar's divergence stays under 32 u: s155's tell of a frozen avatar pinning the player).
//
// NOT REAL, and said so: the race, class and birthsign windows are opened by UI mode
// (ui:Chargen*), not by the dock guard and the census officer (s590 walks those), and creation is
// ended by writing chargenstate, not by walking the office. What IS real is every window's input
// and the whole server/peer side of two creations.
// THE NAME WINDOW IS JIUB'S OWN (OT3-671). Until then the name window was opened by the hook and
// the race window's "OK" click (557,412) was its BACK button, which opens the name window again:
// a ChargenName window stayed up from the race step to the end (MenuMode 1, every chargen script
// frozen, for both players, through every check below). Jiub's own window cannot be pre-empted
// either: his script opens it after his first line whatever is up, and once creation is past the
// name its Enter opens the race window. So each player waits for HIS window (the page's audio is
// resumed by a DevTools gesture, and from the OT3-682 bake a line on silent audio ends by itself),
// types the name, and it closes to nothing; then the hooked race (OK at 616,411; landing in the
// name window again fails at once), class and sign, after which no creation window may be up.
// THE WALK GUARD'S BOX (sweeps of 177300fd and 1d545cd5): once the name is in, CharGenWalkNPC walks
// up and puts up the interactive "^ActionForward ... move" box ("Ok"), which is modal and took
// every click on the hooked race window (uiMode still read ChargenRace). The helper answers any
// such box before each window and between click rounds (_dayone.mjs answerBoxes, bot:msgbox).
// Others see a player by their HANDLE (the roster name, global.lua spawnPuppet), not by the
// character's typed name, so the cross-view asserts the body, not the typed name.
//
// SERVER CONFIG: harness defaults + `managedPeer` (the creator's private view only matters where
// a peer holds the town). windowSize 1280x720: the race window alone is 640x433.
//
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run; s183, s187 and s313, whose
// steps these are, have not passed on this head either):
//   - s183's window geometry (list and OK positions) holds at 1280x720, and a click 36 GUI
//     units below the first row selects a DIFFERENT row in each of the three lists (row height
//     16-18), so A and B differ in race; class and sign may coincide only if a list is short;
//   - door:enter climbs out of the ship within six tries, for both, and the two arrive in the
//     same exterior cell (-2,-9);
//   - the server logs character.created {account} once per new character on ChargenComplete;
//   - after creation was ended by the global alone, the body can walk (the ship's own script
//     may have left the player controls disabled; the walk: hook writes the controls directly).
//     A body that does not move at all WITHOUT divergence or a snap is reported as its own
//     failure, distinct from a pin.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { RETAIL, STEP, srvEvents, waitSrv } from './_phase.mjs';
import { cellOf, chargenNameOwn, chargenPicks, escapeWindows, leaveShip, poseOf, whoami, withEvidence } from './_dayone.mjs';

export const managedPeer = true;
export const windowSize = '1280,720';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const NEW = { retail: true, newGame: true, joinTimeoutMs: 420_000 };
const WHO = [{ label: 'new-a', name: 'Vivia', rowDy: 0 }, { label: 'new-b', name: 'Nelsa', rowDy: 36 }];
const st = async (c, k) => String(await c.eval(`String(window.omw.state.${k}||'')`));
const SHARED = '(window.omw.state.authorityHolder||"none") !== "none" && Number(window.omw.state.puppetedActors||0) > 0';
const CHARGEN_LINES = /chargen|character\.created|authority\.|simpeer\.anchors|state\.(appearance_incomplete|character_name_refused)/;

async function assertPrivate(c, what) {
  assert.equal((await st(c, 'authorityHolder')) || 'none', 'none', `${c.name} (in creation) was told the cell has a holder ${what}`);
  assert.equal(Number(await st(c, 'puppetedActors') || 0), 0, `${c.name} (in creation) puppets the peer's actors over its own opening ${what}`);
}

// s155's walk: four directions, the best distance covered, the worst divergence, any snap.
async function walkAbout(ctx, c) {
  await c.eval("window.omw.state.selfSnap = ''; 'cleared'");
  let moved = 0, maxDiv = 0;
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const p0 = await poseOf(c);
    await c.cmd(`walk:${dx},${dy},3000`);
    await ctx.sleep(3_500); // the walk's own duration: the measurement, not a wait for state
    const p1 = await poseOf(c);
    const d = p0 && p1 ? Math.hypot(p1.x - p0.x, p1.y - p0.y) : 0;
    const div = Number(await c.eval('window.omw.state.selfDivergence||0'));
    ctx.log(`  ${c.name} walk ${dx},${dy}: covered ${d.toFixed(0)} u, divergence ${div.toFixed(0)}`);
    moved = Math.max(moved, d); maxDiv = Math.max(maxDiv, div);
  }
  return { moved, maxDiv, snapped: String(await c.eval("window.omw.state.selfSnap||''")) !== '' };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  // Two fresh slots, each with the provisional id the launcher hands a new character.
  const clients = [];
  for (const w of WHO) {
    const c = await ctx.launchClient(w.label, '', { ...NEW, charId: 'c' + randomBytes(12).toString('hex') });
    await c.dismissTour(15_000).catch(() => {}); // the intro tour sits over the canvas and takes every click
    assert.notEqual(await st(c, 'chargenDone'), '1', `${c.name}: a fresh slot must start IN character creation`);
    clients.push(c);
  }
  const [a, b] = clients;
  const before = [await whoami(a), await whoami(b)];
  ctx.log(`templates: ${JSON.stringify(before)}`);
  const inCreation = srvEvents(ctx, 'conn.chargen_state').filter((e) => e.inChargen === true).map((e) => String(e.player));
  for (const w of WHO) assert.ok(inCreation.some((n) => n.toLowerCase().includes(w.label)), `the server does not have ${w.label} in creation (conn.chargen_state inChargen=true): ${JSON.stringify(inCreation)}`);

  // --- 1. the windows, interleaved: both are mid-creation the whole time.
  for (const c of clients) await escapeWindows(ctx, c);
  const nameBy = [];
  for (const [i, c] of clients.entries()) nameBy.push(await chargenNameOwn(ctx, c, WHO[i].name));
  for (const [i, c] of clients.entries()) await chargenPicks(ctx, c, WHO[i].rowDy);
  for (const c of clients) assert.doesNotMatch(await st(c, 'uiMode'), /^Chargen/, `${c.name}: a creation window is still up after creation's windows (MenuMode 1 freezes every chargen script)`);
  const made = [await whoami(a), await whoami(b)];
  ctx.log(`created: ${JSON.stringify(made)} (name windows: ${nameBy.join(', ')}; 'hook' = Jiub's never came, a seam)`);
  for (const [i, c] of clients.entries()) {
    assert.equal(made[i].name, WHO[i].name, `${c.name} typed "${WHO[i].name}" and is called "${made[i].name}"`);
    assert.ok(made[i].race && made[i].class && made[i].sign, `${c.name}: race, class and birthsign are not all set: ${JSON.stringify(made[i])}`);
  }
  assert.notEqual(made[0].name, made[1].name, 'the two characters share a name');
  assert.notEqual(made[0].race, made[1].race, `both ended up ${made[0].race}: B clicked a different row (36 GUI units lower) and got A's race, or the row offset selects the same row`);

  // --- 2. out of the ship, side by side, each still in their own opening.
  const cells = [];
  for (const c of clients) cells.push(await leaveShip(ctx, c));
  assert.equal(cells[0], cells[1], `the two new characters left the ship into different cells (${cells.join(' / ')})`);
  for (const c of clients) assert.notEqual(await st(c, 'chargenDone'), '1', `${c.name} is no longer in creation after leaving the ship`);
  await ctx.sleep(8_000); // long enough for a holder announcement or a peer stream to arrive, if one were sent
  for (const c of clients) await assertPrivate(c, 'with another creating player beside them');
  ctx.log(`ok: both outdoors in ${cells[0]}, both still in creation, both private`);

  // --- 3. A finishes while B is still creating; then B.
  await withEvidence(ctx, clients, CHARGEN_LINES, async () => {
    await a.cmd('gvar:chargenstate:-1');
    await a.waitFor('window.omw.state.chargenDone === "1"', STEP, 'A saw creation end');
    await a.waitFor(SHARED, 90_000, 'A joined the shared view (told the holder, puppets the peer\'s town) while B is still creating in the same cell');
    assert.notEqual(await st(b, 'chargenDone'), '1', 'A finishing ended B\'s creation');
    await assertPrivate(b, 'after the player beside them finished');
    await b.cmd('gvar:chargenstate:-1');
    await b.waitFor('window.omw.state.chargenDone === "1"', STEP, 'B saw creation end');
    await b.waitFor(SHARED, 90_000, 'B joined the shared view');
  });
  ctx.log('ok: A finished first and joined the town while B was still creating; then B');

  // --- 4. two bodies in one town, two characters on the server, each still themselves.
  await withEvidence(ctx, clients, CHARGEN_LINES, async () => {
    for (const c of clients) await c.waitFor('Number(window.omw.state.playerId||0) > 0', STEP, `${c.name} knows its id`);
    const ids = [Number(await a.eval('window.omw.state.playerId')), Number(await b.eval('window.omw.state.playerId'))];
    await a.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(${JSON.stringify(String(ids[1]))})`, 60_000, 'A sees B\'s body (puppets mirror)');
    await b.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(${JSON.stringify(String(ids[0]))})`, 60_000, 'B sees A\'s body (puppets mirror)');
    for (const w of WHO) {
      await waitSrv(ctx, 'character.created', (es) => es.find((e) => String(e.account ?? '').toLowerCase().includes(w.label)), STEP,
        `the server filed ${w.label}'s new character (character.created on ChargenComplete)`);
    }
    const refusedNames = srvEvents(ctx, 'state.character_name_refused');
    assert.equal(refusedNames.length, 0, `the server refused a typed character name: ${JSON.stringify(refusedNames)}`);
    const incomplete = srvEvents(ctx, 'state.appearance_incomplete');
    assert.equal(incomplete.length, 0, `the server rejected an appearance (the character would not be restored on the next join): ${JSON.stringify(incomplete)}`);
  });
  const after = [await whoami(a), await whoami(b)];
  for (const i of [0, 1]) {
    assert.deepEqual({ name: after[i].name, race: after[i].race, class: after[i].class, sign: after[i].sign },
      { name: made[i].name, race: made[i].race, class: made[i].class, sign: made[i].sign }, `${clients[i].name} is not who they created once both joined the shared town`);
  }
  ctx.log('ok: each sees the other, the server filed both, each is still who they made');

  // --- 5. no cell pin, for either.
  for (const c of clients) {
    await escapeWindows(ctx, c);
    const w = await walkAbout(ctx, c);
    const diag = `best ${w.moved.toFixed(0)} u, divergence ${w.maxDiv.toFixed(0)}, snap=${w.snapped}, cell=${await cellOf(c)}, uiMode=${await st(c, 'uiMode')}, selfStale=${await st(c, 'selfStale')}`;
    assert.ok(!(w.maxDiv > 32 || w.snapped), `${c.name} is PINNED after creation (${diag}): the peer's avatar and the player disagree and reconciliation drags the player back`);
    assert.ok(w.moved >= 15, `${c.name} did not move at all after creation, with no divergence and no snap (${diag}): not a pin -- the body's controls are still held `
      + '(the ship\'s script state, since creation was ended by the global alone?) or a window owns the keys');
  }
  for (const c of clients) assert.deepEqual(c.luaErrors(), [], `no Lua error on ${c.name}`);
  ctx.log('PASS: two characters were created at the same time, each their own, joined the same town one after the other and walk freely');
}
