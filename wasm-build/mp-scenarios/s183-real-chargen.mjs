// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s183: A REAL NEW CHARACTER. Every other scenario boots with ?start=, which the engine takes as
// "bypass": chargenstate -1, no prison ship, no character creation. This one boots a fresh slot
// the way the launcher does (#mpnew=1 -> --new-game) and answers the real chargen windows with
// real input: the name typed on the keyboard, a race, a class and a birthsign clicked in their
// MyGUI lists, each OK button clicked.
//
// Morrowind opens those windows from the ship's and the office's dialogues, which a headless
// client cannot talk through, so each is opened by its UI mode -- the same window the dialogue
// result script (Enable*Menu) opens. The last step writes chargenstate -1, exactly what the
// census office's exit script does. Asserted: the choices land on the character, the server
// is told chargen is over, and a relog brings back the SAME character, out of chargen.
//
// RETAIL DATA REQUIRED: the chargen classes, races and signs are Morrowind.esm's.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scriptMove } from './_contract.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const windowSize = '1280,720'; // the race window alone is 640x433
export const bootTimeoutMs = 420_000;
// OT3-766: the server's own sim peer, as production runs: the short-health bug lives in the hand-off
// from the client-ruled chargen rooms to the peer-ruled world, which a peerless run never reaches.
export const managedPeer = true;
const NAME = 'Vivia';
// OT3-766: one character's stored bars (players.db, read-only, as s138 reads it).
function recordOf(ctx, charId) {
  try {
    const db = new DatabaseSync(join(ctx.serverDataDir, 'players.db'), { readOnly: true });
    const row = db.prepare('SELECT doc FROM players WHERE key = ?').get(charId);
    db.close();
    const d = row ? JSON.parse(row.doc) : null;
    return d?.stats?.dynamic ?? null;
  } catch (e) { ctx.log(`(players.db: ${e.message})`); return null; }
}
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
const ENTER = { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' };

const whoami = async (c) => {
  await c.cmd('whoami');
  const raw = String(await c.eval('window.omw.state.whoami||""'));
  assert.ok(raw.startsWith('{'), `whoami answered ${raw}`);
  return JSON.parse(raw);
};
const modeOf = async (c) => String(await c.eval('window.omw.state.uiMode||"none"'));

// A point inside a centred MyGUI window, in page coordinates.
const at = (c, winW, winH, x, y) => c.eval(`(function(){ var cv = document.getElementById('canvas'),
  r = cv.getBoundingClientRect(), sx = r.width / cv.width, sy = r.height / cv.height;
  var L = Math.floor((cv.width - ${winW}) / 2), T = Math.floor((cv.height - ${winH}) / 2);
  return { x: r.left + (L + ${x}) * sx, y: r.top + (T + ${y}) * sy }; })()`);

async function openMode(ctx, c, mode) {
  for (let i = 0; i < 3 && (await modeOf(c)) !== mode; i++) {
    await c.cmd(`ui:${mode}`);
    await c.waitFor(`window.omw.state.uiMode === ${JSON.stringify(mode)}`, 10_000, `${mode} opened`).catch(() => {});
  }
  assert.equal(await modeOf(c), mode, `the ${mode} window never opened`);
  await ctx.sleep(800);
}

// Click the first row of a list, then OK. OK sits bottom-right in the button box (or at a fixed
// spot); sweep from the right edge inward so OK -- the rightmost button -- is met before Back.
async function pickAndOk(ctx, c, mode, win, row, okFixed) {
  await openMode(ctx, c, mode);
  const r = await at(c, win.w, win.h, row.x, row.y);
  await c.clickAt(r.x, r.y);
  await ctx.sleep(600);
  const tries = okFixed ? [okFixed, { x: okFixed.x, y: okFixed.y + 6 }, { x: okFixed.x - 8, y: okFixed.y }]
    : [14, 22, 30, 38].flatMap((dx) => [12, 18, 24].map((dy) => ({ x: win.w - dx, y: win.h - dy })));
  for (const p of tries) {
    const q = await at(c, win.w, win.h, p.x, p.y);
    await c.clickAt(q.x, q.y);
    await ctx.sleep(1000);
    const now = await modeOf(c);
    if (now !== mode) { ctx.log(`  ${mode}: OK at ${p.x},${p.y} -> ${now}`); return; }
  }
  throw new Error(`no click on ${mode}'s OK button closed it`);
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  // A PROVISIONAL ID (#mpchar), as the launcher gives every new character (frontdoor
  // character_provisional, then mpchar=<id>&mpnew=1). It is what tells the SERVER this player
  // is in creation (conn.chargen_state inChargen=true). Without it the register auto-creates a
  // slot the server treats as a finished test character (every ?start= scenario relies on
  // that), and since OT3-278 (3f5c65c4) a finished character's race/sign/head/hair are the
  // stored ones: the picks below were put back (state.appearance_frozen) and the relog came
  // back as the template's dark elf with no sign. A launcher-booted player never takes that path.
  const charId = 'c' + randomBytes(12).toString('hex');
  const a = await ctx.launchClient('newbie', '', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId });
  await a.dismissTour(15_000); // the first-join tour sits over the canvas and takes every click
  const cell0 = String(await a.eval('window.omw.state.cell||""'));
  ctx.log(`a new game starts in "${cell0}", chargenDone=${await a.eval('window.omw.state.chargenDone')}`);
  // WHAT A NEW GAME READS TO GET HERE: every chunk the engine touched before the loading screen
  // let go (StreamFS records them through the boot). The list play/ preloads for a first visit.
  ctx.log('[preload] ' + await a.eval('JSON.stringify(window.__omwPreload || null)'));
  ctx.log('[store] ' + await a.eval('JSON.stringify(window.StreamFS ? { store: StreamFS.stats().store, preMem: StreamFS.stats().preMem } : null)'));
  ctx.log('[bootset] ' + await a.eval('JSON.stringify(window.StreamFS && StreamFS.bootSet ? StreamFS.bootSet() : null)'));
  assert.notEqual(await a.eval('window.omw.state.chargenDone'), '1', 'a fresh slot must start IN character creation');
  assert.match(ctx.serverLogTail(400), new RegExp(`"conn\\.chargen_state".*"charId":"${charId}","inChargen":true`),
    'the server must see this slot IN creation, as it does a launcher-booted new character');
  const before = await whoami(a);
  ctx.log(`template: ${JSON.stringify(before)}`);

  // Whatever the opening has up (a forced greeting, a message box) is closed first.
  for (let i = 0; i < 4 && (await modeOf(a)) !== 'none'; i++) {
    await a.eval(`document.getElementById('canvas').focus()`);
    await a.key(ESC);
    await ctx.sleep(1000);
  }

  // NAME: typed, then Enter.
  await openMode(ctx, a, 'ChargenName');
  for (const ch of NAME) await a.key({ key: ch, code: `Key${ch.toUpperCase()}`, keyCode: ch.toUpperCase().charCodeAt(0), text: ch });
  await a.key(ENTER);
  await a.waitFor(`window.omw.state.uiMode !== 'ChargenName'`, 10_000, 'the name was accepted').catch(async () => {
    const q = await at(a, 320, 97, 285, 71); await a.clickAt(q.x, q.y); // or the OK button
  });

  // RACE (640x433, list at 264,39; OK at 532,397), CLASS PICK (491x316, list at 8,8),
  // BIRTHSIGN (527x378, list at 8,8): the first row of each list.
  await pickAndOk(ctx, a, 'ChargenRace', { w: 640, h: 433 }, { x: 344, y: 49 }, { x: 557, y: 412 });
  await pickAndOk(ctx, a, 'ChargenClassPick', { w: 491, h: 316 }, { x: 100, y: 17 });
  await pickAndOk(ctx, a, 'ChargenBirth', { w: 527, h: 378 }, { x: 120, y: 17 });

  const made = await whoami(a);
  ctx.log(`created: ${JSON.stringify(made)}`);
  assert.equal(made.name, NAME, 'the typed name is the character\'s');
  assert.ok(made.race && made.class && made.sign, 'race, class and birthsign are all set');
  assert.ok(made.race !== before.race || made.class !== before.class, 'the windows changed nothing on the character');

  // The census office's exit script: chargenstate -1. The client reports it to the server.
  await a.cmd('gvar:chargenstate:-1');
  await a.waitFor('window.omw.state.chargenDone === "1"', 30_000, 'the client saw chargen end');
  await ctx.sleep(4000); // the identity upload and ChargenComplete reach the server
  const log = ctx.serverLogTail(2000);
  ctx.log(`server saw chargen end: ${/chargen/i.test(log)}`);
  assert.ok(!/state\.appearance_frozen/.test(log), 'choices made IN creation were put back as if creation were over');
  // OT3-766: A NEW CHARACTER STARTS AT FULL HEALTH (vanilla). The record ChargenComplete left:
  // health at its new maximum (magicka is only logged: below a raised maximum is vanilla until rest).
  const rec0 = recordOf(ctx, charId);
  ctx.log(`the record after chargen: hp ${JSON.stringify(rec0?.hp)} mp ${JSON.stringify(rec0?.mp)}`);
  assert.ok(rec0?.hp && rec0.hp.b > 0 && rec0.hp.c >= rec0.hp.b - 1, `the new character's record is short of health after chargen (${JSON.stringify(rec0?.hp)})`);

  // RELOG: the same character, out of chargen.
  a.close();
  await ctx.sleep(3000);
  // The launcher boots the slot ChargenComplete wrote (same id, now a real slot, no mpnew).
  const a2 = await ctx.launchClient('newbie', '', { retail: true, joinTimeoutMs: 420_000, charId });
  await a2.waitFor('window.omw.state.restored === "1"', 60_000, 'rejoin restore applied');
  await ctx.sleep(3000);
  const back = await whoami(a2);
  ctx.log(`after relog: ${JSON.stringify(back)} chargenDone=${await a2.eval('window.omw.state.chargenDone')}`);
  assert.deepEqual({ name: back.name, race: back.race, class: back.class, sign: back.sign },
    { name: made.name, race: made.race, class: made.class, sign: made.sign }, 'the relog brought back a different character');
  // OUT OF CHARACTER CREATION, wherever they stood: this character was made on the ship and is
  // restored there (#154 -- where the player was is where they come back), so the cell is not
  // the test. Chargen starting over would be: the ship's scripts, the name prompt again.
  assert.equal(String(await a2.eval('window.omw.state.chargenDone||""')), '1', 'the relog put the character back into character creation');
  // OT3-724: RESTORED ONTO THE SHIP, THE OPENING DOES NOT PLAY AGAIN. The fresh engine's ship
  // actors start at state 0 (Jiub: Say, then EnableNameMenu; the escort: AiTravel and the
  // movement box). chargenseal.lua puts them in their finished state while chargenstate is -1:
  // the escort reads -1 (unsealed he is still at 0..30 this soon: 8 s wait, a walk, a line) and
  // no creation window comes up over 15 s (a box is only logged: the hatch's may beat the first scan).
  const cellBack = String(await a2.eval('window.omw.state.cell||""'));
  if (/imperial prison ship/i.test(cellBack)) {
    const modes = new Set();
    for (const t0 = Date.now(); Date.now() - t0 < 15_000;) { modes.add(await modeOf(a2)); await ctx.sleep(400); }
    const sealed = String(await a2.eval('window.omw.state.chargenSealed||""'));
    ctx.log(`back on the ship: ui modes seen ${JSON.stringify([...modes])}, chargenSealed=${sealed}`);
    let escort = null;
    try {
      const nonce = randomBytes(4).toString('hex');
      await a2.cmd(`lscript:chargen boat guard 2:${nonce}`);
      await a2.waitFor(`(function(){try{return JSON.parse(window.omw.state.localScript||"{}").nonce===${JSON.stringify(nonce)};}catch(e){return false;}})()`, 10_000, 'lscript answered');
      escort = JSON.parse(await a2.eval('window.omw.state.localScript'));
    } catch (e) { ctx.log(`(no lscript: answer: ${e.message})`); }
    if (escort) ctx.log(`escort script: ${JSON.stringify(escort)}`);
    assert.ok(Number(sealed) >= 2, `no opening actor was put in its finished state on the ship (chargenSealed=${sealed || 'unset'})`);
    if (escort && escort.scripted) assert.equal(escort.vars.state, -1, `the escort's CharGenWalkNPC is at state ${escort.vars.state}: the opening is replaying`);
    for (const m of ['ChargenName', 'ChargenRace', 'ChargenClass', 'ChargenClassPick', 'ChargenBirth'])
      assert.ok(!modes.has(m), `${m} came up on the ship after the relog: the finished character is replaying the opening`);
  } else ctx.log(`relog restored to "${cellBack}", not the ship: the OT3-724 check needs the ship`);
  // OT3-766 (live, 1d545cd5): out into the world the PEER holds, the body there rules the bars;
  // it was seeded at join and stood frozen through the client-ruled chargen rooms, and its first
  // report (the join-time current under chargen's maximum) became the player's. Seyda Neen is
  // where a new character steps out: health must still be full there, by the peer's own report.
  // snapto: moves only within the current cell, and after the relog A is on the prison ship (an
  // interior), so it stood A in the void (d28601ee, diag/s183.md). A script Position from the ship
  // takes A out to the census office's exit arrival, as s630 does.
  await scriptMove(ctx, a2, 'chargen boat guard 2', 'Player->Position -10199 -71534 232 0', /^-2,-9$/, 'the new character stands in Seyda Neen');
  await a2.waitFor('/^[0-9.]+\\/[0-9.]+$/.test(String(window.omw.state.selfStats||""))', 60_000, "the peer reports the new character's bars");
  await ctx.sleep(3_000); // past the reseed of the body (playerstate.ts barsReseed) and a report or two
  const [hpC, hpB] = String(await a2.eval('window.omw.state.selfStats')).split('/').map(Number);
  ctx.log(`in Seyda Neen after the relog: peer bars ${hpC}/${hpB}, magicka ${await a2.eval('String(window.omw.state.selfMagicka||"")')}`);
  assert.ok(hpB > 0 && hpC >= hpB - 1, `the new character is short of health in the world after chargen and a relog (peer bars ${hpC}/${hpB})`);
  assert.deepEqual(a2.luaErrors(), [], 'no Lua error along the way');
  ctx.log('ok: a real new character was named, given a race, class and sign, and came back as themselves');
}
