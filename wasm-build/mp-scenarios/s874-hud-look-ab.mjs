// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s874 (OT3-296): THE IN-PLAY HUD, ENGINE ONLY, through nine states, with what a screen reader
// hears. Until OT3-296 this shot each state as a page/engine PAIR for the look before the HTML
// versions went (judged on 833e1eaf and 01d9ab99: the same state in every pair). The HTML party
// frame, compass and revive HUD are gone now, so each state is ONE shot of the engine HUD
// (partyui.lua frame and compass, reviveui.lua revive HUD: on by default), and it ASSERTS what each
// piece draws (the hud*Drawn mirrors) and what the page's live regions said (omw-party-live: the
// party's changes; omw-dn-live: down / reviving / revived and the notices). A measurement run
// (MEASURE_ON=1, docs/MEASUREMENTS.md: three clients, 20-30 min), like s990; s873 is the sweep's
// check of the same HUD. Retail, the managed sim peer, TEST_HOOKS clients.
//
// Three partied players in Seyda Neen (A leads, so the party is in A's story):
//   healthy   A: frame with B and C and their bars; compass, A facing north, B 45 deg right, C 90 deg left
//   downed    B downs C (a duel, then the blow: _downed.mjs). A: C "DOWN n s", the compass "+ C",
//             A's party region "C is down."; C: the downed panel, C's region "You are down. ..."
//   help      C calls for help: A's compass ping and the notice "C calls for help!" (fast: 4-6 s)
//   prompt    B at the body: "Hold Activate to revive C", said by B's region
//   holding   B holds Activate (a MEASURE_HUD_HOLD_S hold, 40 s, so every shot lands mid-hold):
//             B "Reviving C", C "<B> is reviving you" (said), A "being revived" ("C is being revived.")
//   revived   C: "<B> revived you." and the protection; B: "You revived C" (fast: the notice lasts 4 s)
//   apart     C snapped two cells north (then back): A's frame "apart" with C's cell
//   giveup    C downed again, holding G 1.2 s (of the 2 s): the engine's give-up bar (hud_giveup on)
//   offline   C closes: A's frame "offline", A's region "C went offline."
// Out, in wasm-build/harness-out/hud-ab/: <state>-<client>.png, <state>-<client>.json (the engine
// HUD's texts and switches, the page's live regions, the Lua state both draw from), index.json
// and index.html (the contact sheet: a shot per state and client, with the texts).
// PASS: every shot taken, each piece a state needs drew what it should, the live regions said
// it, and the page has none of its old HTML HUD.
//
//   MEASURE_ON=1 HARNESS_LANES=1 SCENARIOS="s874" SRC=<wt> HOST_SRC=<wt> ENGINE_TAG=<engine> PEER_TAG=<peer> \
//     LOG=<file> bash ci/jenkins/run-harness.sh
//   (MEASURE_WINDOW=1280,720, MEASURE_HUD_SETTLE_S=1.5, MEASURE_HUD_HOLD_S=40, MEASURE_HUD_STATES=healthy,downed,...)
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num } from './_measure.mjs';
import { DOWNED_RULES, BOOT, SPACE, G, STEP, downA, bToBody, serverEvents, reviverState } from './_downed.mjs';
import { partyUp } from './_phase.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 'hud-ab');
const HOLD_S = num('MEASURE_HUD_HOLD_S', 40);
const SETTLE_MS = num('MEASURE_HUD_SETTLE_S', 1.5) * 1000;
const PROTECT_S = 20;
const GIVE_MS = 1200; // under the page's 2 s give-up hold (DN_GIVEUP_MS), so it never fires
const STATES = ['healthy', 'downed', 'help', 'prompt', 'holding', 'revived', 'apart', 'giveup', 'offline'];
const WANT = new Set((process.env.MEASURE_HUD_STATES ?? '').split(',').map((s) => s.trim()).filter(Boolean));
const want = (st) => WANT.size === 0 || WANT.has(st);

export const serverRules = DOWNED_RULES
  .replace('reviveHoldSec = 5', `reviveHoldSec = ${HOLD_S}`)
  .replace('bleedOutSec = [30, 30, 30, 30]', 'bleedOutSec = [300, 300, 300, 300]')
  .replace('reviveProtectSec = 3', `reviveProtectSec = ${PROTECT_S}`);
if (!serverRules.includes(`reviveHoldSec = ${HOLD_S}`) || !serverRules.includes('bleedOutSec = [300') || !serverRules.includes(`reviveProtectSec = ${PROTECT_S}`)) {
  throw new Error('s874: DOWNED_RULES changed shape');
}
export const windowSize = process.env.MEASURE_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
const PIECES = { party: 'hudPartyDrawn', compass: 'hudCompassDrawn', revive: 'hudReviveDrawn' };
// The page's old HTML HUD, none of which may be left (OT3-296).
const GONE = ['omw-party', 'omw-compass', 'omw-protect', 'omw-rv-ring', 'omw-rv-msg', 'omw-dn-hold', 'omw-dn-who', 'omw-dn-why'];

// What the engine's HUD drew (player.lua's mirrors), what the page's live regions last said, and
// the Lua state both draw from.
const ENGINE_STATE = `JSON.stringify({ party: JSON.parse(window.omw.state.hudPartyDrawn||'[]'), compass: JSON.parse(window.omw.state.hudCompassDrawn||'[]'),
  revive: JSON.parse(window.omw.state.hudReviveDrawn||'[]'), switches: { party: window.omw.state.hud_party||null, compass: window.omw.state.hud_compass||null,
  revive: window.omw.state.hud_revive||null, giveup: window.omw.state.hud_giveup||null } })`;
const LIVE_STATE = `(function(){ function tx(id){ var e = document.getElementById(id); return e ? String(e.textContent || '').replace(/\\s+/g, ' ').trim() : null; }
  var b = document.getElementById('omw-dn-bleed');
  return JSON.stringify({ party: tx('omw-party-live'), downed: tx('omw-dn-live'), story: tx('omw-pw-live'), bleedTimer: b ? b.getAttribute('aria-label') : null,
    gone: ${JSON.stringify(GONE)}.filter(function(id){ return !!document.getElementById(id); }) }); })()`;
const LUA_STATE = `JSON.stringify({ downed: JSON.parse(window.omw.state.downed||'null'), partyFrame: JSON.parse(window.omw.state.partyFrame||'null'),
  partyWorld: JSON.parse(window.omw.state.partyWorld||'null'), pose: JSON.parse(window.omw.state.pose||'null'), cell: window.omw.state.cell||null })`;
const evalJson = async (c, expr) => JSON.parse(String(await c.eval(expr)));
// Whether a piece's drawn lines (a hud*Drawn mirror: one entry per line it drew) match a regex.
// Tried on the lines joined by ' | ', where a row starts at (^|\| ) -- the mirror is never one
// text with newlines, so /^name/m only ever saw the first line (healthy on 644b6c49: A's frame
// drew "s874b-..." as its second line and /^s874b/im missed it) -- and joined by ' ', where a
// text the panel wrapped reads as one (reviveui.layout wraps a line wider than its panel: holding
// on 644b6c49 drew "291 s until you bleed out (paused while you" | "are being revived)").
// Runs in the page too (drawsExpr), so ES5 and self-contained.
export function drawnMatches(lines, re) {
  var a = Array.isArray(lines) ? lines.map(String) : [];
  return re.test(a.join(' | ')) || re.test(a.join(' '));
}
export const drawsExpr = (piece, re) => `(${drawnMatches.toString()})(JSON.parse(window.omw.state.${PIECES[piece]}||'[]'), ${re})`;
// What the healthy and holding shots wait for (exported for server/test/hud874.test.ts).
export const HEALTHY_PARTY = ['/(^|\\| )s874b/i', '/s874c/i'];
export const HOLDING_REVIVE = ['/is reviving you/', '/paused while you are being revived/'];

// The give-up shot's hold: G down for `ms` (under the page's 2 s), and the shot taken in the
// middle of it. Returns { done, on, atMs } -- NOT the key's promise itself: an async function that
// returns a promise resolves with it, so the old `during` (`... return h`) made shot() await the
// whole hold and the key-up before the shot (giveup on 644b6c49: no bar drawn, hud_giveup read as
// "off" -- the page had sent on and then off). `on`: the engine said hud_giveup on during the hold
// (the page told it the hold started), read while the key is still down.
export async function giveUpHold(ctx, c, ms, key = G) {
  const t0 = Date.now();
  const done = c.keyHold(key, ms);
  const on = await c.waitFor("window.omw.state.hud_giveup === 'on'", Math.round(ms * 0.6), `${c.name}: the page told the engine the give-up hold started (hud_giveup on)`)
    .then(() => true, () => false);
  const rest = Math.round(ms / 2) - (Date.now() - t0);
  if (rest > 0) await ctx.sleep(rest);
  return { done, on, atMs: Date.now() - t0 };
}
const saysExpr = (id, re) => `(function(){ var e = document.getElementById(${JSON.stringify(id)}); return !!e && ${re}.test(String(e.textContent || '')); })()`;
const LIVE_IDS = { party: 'omw-party-live', downed: 'omw-dn-live' };

// One shot on one client. draws: {piece: [regex source, ...]} the engine piece must draw (waited
// for); says: {party|downed: regex source} what the live region must have said (waited for);
// hope: the same shape, a note when missing (a notice that may have aged out). fast: no settle
// (a notice lasts 4 s). during(): run before the shot; it resolves to { done } (giveUpHold), and
// done is awaited after the shot (a promise returned bare would be awaited BEFORE it).
async function shot(ctx, rows, state, c, { draws = {}, says = {}, hope = {}, fast = false, during = null, what = '' } = {}) {
  const base = `${state}-${c.name}`;
  const row = { state, client: c.name, what, png: `${base}.png`, json: `${base}.json`, problems: [], notes: [] };
  const rec = { state, client: c.name, what };
  const wait = fast ? 5_000 : 10_000;
  try {
    const checks = [];
    for (const [p, res] of Object.entries(draws)) for (const re of res) checks.push(c.waitFor(drawsExpr(p, re), wait, `${c.name}: the engine ${p} drew ${re}`).then(() => null, () => `the engine ${p} did not draw ${re}`));
    for (const [k, re] of Object.entries(says)) checks.push(c.waitFor(saysExpr(LIVE_IDS[k], re), wait, `${c.name}: the ${k} live region said ${re}`).then(() => null, () => `the ${k} live region did not say ${re}`));
    const hopes = [];
    for (const [p, res] of Object.entries(hope)) for (const re of [].concat(res)) {
      hopes.push(c.waitFor(LIVE_IDS[p] ? saysExpr(LIVE_IDS[p], re) : drawsExpr(p, re), wait, `${c.name}: ${p} ${re}`).then(() => null, () => `${p}: no ${re}`));
    }
    row.problems.push(...(await Promise.all(checks)).filter(Boolean));
    row.notes.push(...(await Promise.all(hopes)).filter(Boolean));
    if (!fast) await ctx.sleep(SETTLE_MS);
    const held = during ? await during() : null;
    rec.atMs = Date.now();
    await c.screenshot(join(OUT, row.png));
    rec.engineDrawn = await evalJson(c, ENGINE_STATE);
    rec.live = await evalJson(c, LIVE_STATE);
    rec.lua = await evalJson(c, LUA_STATE);
    if (held) { row.during = { on: held.on, atMs: held.atMs }; await held.done; }
    for (const p of Object.keys(PIECES)) if (rec.engineDrawn.switches[p] !== 'on') row.problems.push(`hud_${p} is ${rec.engineDrawn.switches[p]}, not on (the default)`);
    if (rec.live.gone.length) row.problems.push(`the page still has its HTML HUD: ${rec.live.gone.join(', ')}`);
  } catch (e) {
    row.problems.push(`ERROR ${errMsg(e)}`);
  }
  Object.assign(row, { engineTexts: rec.engineDrawn ?? null, live: rec.live ?? null });
  rec.problems = row.problems; rec.notes = row.notes;
  writeFileSync(join(OUT, row.json), JSON.stringify(rec, null, 2) + '\n');
  ctx.log(`${state} ${c.name}: ${row.problems.length ? `PROBLEMS ${row.problems.join('; ')}` : 'ok'}${row.notes.length ? ` (notes: ${row.notes.join('; ')})` : ''}`
    + `; engine ${JSON.stringify(rec.engineDrawn ? { p: rec.engineDrawn.party, c: rec.engineDrawn.compass, r: rec.engineDrawn.revive } : null)}`
    + `; live ${JSON.stringify(rec.live ? { party: rec.live.party, downed: rec.live.downed } : null)}`);
  rows.push(row);
  return row;
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
function contactSheet(rows, meta) {
  const list = (o) => (o ? ['party', 'compass', 'revive'].map((k) => `<b>${k}</b>: ${(o[k] ?? []).map(esc).join(' &middot; ') || '&ndash;'}`).join('<br>') : '&ndash;');
  const liveList = (l) => (l ? ['party', 'downed', 'story'].map((k) => `<b>${k}</b>: ${esc(l[k]) || '&ndash;'}`).join('<br>') : '&ndash;');
  const sections = STATES.filter((st) => rows.some((r) => r.state === st)).map((st) => {
    const trs = rows.filter((r) => r.state === st).map((r) => `<tr><th>${esc(r.client)}<br><small>${esc(r.what)}</small>`
      + `${r.problems.length ? `<br><span class="bad">${r.problems.map(esc).join('<br>')}</span>` : ''}${r.notes.length ? `<br><span class="note">${r.notes.map(esc).join('<br>')}</span>` : ''}</th>`
      + `<td><a href="${esc(r.png)}"><img src="${esc(r.png)}" loading="lazy" alt="${esc(`${st} ${r.client}`)}"></a></td>`
      + `<td class="tx">${list(r.engineTexts)}<br><br>${liveList(r.live)}<br><a href="${esc(r.json)}">${esc(r.json)}</a></td></tr>`).join('\n');
    return `<h2>${esc(st)}</h2>\n<table><tr><th></th><th>engine HUD (openmw.ui)</th><th>drawn texts / live regions</th></tr>\n${trs}\n</table>`;
  }).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>HUD states</title><style>
body{font:14px/1.4 system-ui,sans-serif;margin:16px;background:#111;color:#ddd}a{color:#9cf}table{border-collapse:collapse;width:100%}
td,th{border:1px solid #333;padding:4px;vertical-align:top;text-align:left}th{width:9em}img{width:100%;display:block}
td.tx{width:30%;font-size:12px;color:#bbb}.bad{color:#f77}.note{color:#fc6}h2{margin-top:28px}
</style></head><body><h1>s874: the in-play HUD, engine only (OT3-296)</h1>
<p>${esc(meta)}</p><p>Each row is one client in one state: the engine's HUD (party frame, compass, revive HUD), the texts each piece
drew (the hud*Drawn mirrors) and what the page's screen-reader live regions last said.</p>
${sections}</body></html>
`;
}

// A's PartyUpdate row of the member whose character name starts with `label`.
const rowExpr = (label) => `(JSON.parse(window.omw.state.partyFrame||'[]').filter(function(x){return String(x.name||'').toLowerCase().indexOf(${JSON.stringify(label)})===0;})[0])`;
async function launch(ctx, name) {
  const c = await ctx.launchClient(name, '', BOOT);
  await c.dismissTour().catch(() => {});
  await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, `${name}: the peer reports the bars (driving)`);
  await c.waitFor('Number(window.omw.state.playerId||0) > 0', STEP, `${name}: knows its id`);
  return c;
}
async function snapNear(ctx, c, x, y, z) {
  const tx = Math.round(x), ty = Math.round(y);
  await c.cmd(`snapto:${tx},${ty},${Math.round(z + 8)}`);
  await c.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${tx}),p.y-(${ty}))<60;})()`, 30_000, `${c.name} stands at ${tx},${ty}`);
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  mkdirSync(OUT, { recursive: true });
  const rows = [], problems = [];
  const [a, b, c] = await Promise.all(['s874a', 's874b', 's874c'].map((n) => launch(ctx, n)));
  const idA = Number(await a.eval('window.omw.state.playerId'));
  const idB = Number(await b.eval('window.omw.state.playerId'));
  const idC = Number(await c.eval('window.omw.state.playerId'));
  const puppets = (x, id) => `Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(String(${id}))`;
  for (const [x, ids] of [[a, [idB, idC]], [b, [idA, idC]], [c, [idA, idB]]]) for (const id of ids) await x.waitFor(puppets(x, id), STEP, `${x.name} puppets ${id}`);
  await b.waitFor('window.omw.state.pvp === "true"', STEP, 'pvp on (the down is a player blow)');
  await partyUp(ctx, a, [[b, 's874b'], [c, 's874c']]);
  const pc = { a: c, b, idA: idC }; // C is the one who goes down, B the one who revives

  // Placement: A faces north; B 45 deg to A's right, C 90 deg to A's left, both ~10 m.
  const pa = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  assert.ok(pa, 'A has a pose');
  await snapNear(ctx, b, pa.x + 500, pa.y + 500, pa.z);
  await snapNear(ctx, c, pa.x - 700, pa.y, pa.z);
  await a.cmd(`face:${Math.round(pa.x)},${Math.round(pa.y + 3000)},${Math.round(pa.z)}`);
  await a.waitFor(`(function(){var f=JSON.parse(window.omw.state.partyFrame||'[]');return f.length===2&&f.every(function(r){return typeof r.x==='number';});})()`, STEP, "A's frame has B and C, placed");
  await ctx.sleep(4_000); // a PartyUpdate (2 s) after the snaps
  const meta = `window ${windowSize}; hold ${HOLD_S} s, protection ${PROTECT_S} s; settle ${SETTLE_MS} ms; A ${idA} (leads), B ${idB}, C ${idC}; ${new Date().toISOString()}`;
  ctx.log(meta);

  if (want('healthy')) {
    await shot(ctx, rows, 'healthy', a, { draws: { party: HEALTHY_PARTY, compass: ['/s874b/i', '/s874c/i'] },
      says: { party: '/s874c/i' }, what: 'A: frame + compass, all up' });
  }

  // C goes down.
  await downA(ctx, pc);
  await a.waitFor(`(function(){var d=JSON.parse(window.omw.state.downed||"{}");return (d.others||[]).some(function(o){return o.id===${idC};});})()`, 15_000, 'A sees C downed');
  await ctx.sleep(2_500);
  if (want('downed')) {
    await Promise.all([
      shot(ctx, rows, 'downed', a, { draws: { party: ['/DOWN \\d+ s/'], compass: ['/\\+ s874c/i'] }, says: { party: '/s874c\\S* is down\\./i' },
        what: 'A: C down with its countdown' }),
      shot(ctx, rows, 'downed', c, { draws: { revive: ['/You are down/', '/\\d+ s until you bleed out/', '/Hold G to give up/'] },
        says: { downed: '/^You are down\\./' }, what: 'C: the downed panel' }),
    ]);
  }
  if (want('help')) {
    // The help ping on A's compass lasts 6 s and the notice 4 s: a fast pair right after the call.
    await c.eval("window.omw.send('downed:help'); 1");
    await a.waitFor(`(function(){var d=JSON.parse(window.omw.state.downed||"{}");return (d.others||[]).some(function(o){return o.id===${idC}&&typeof o.helpAgoMs==='number';});})()`, 10_000, "A hears C's call for help")
      .catch((e) => problems.push(`help: ${errMsg(e)}`));
    await shot(ctx, rows, 'help', a, { draws: { party: ['/s874c/i'], compass: ['/\\+ s874c/i'] }, says: { downed: '/calls for help/' },
      hope: { revive: '/calls for help/' }, fast: true, what: "A: C's help ping and the notice" });
  }

  // B at the body.
  await bToBody(ctx, pc);
  if (want('prompt')) {
    await shot(ctx, rows, 'prompt', b, { draws: { revive: ['/(Hold|Press) Activate to revive s874c/i'], party: ['/s874c/i'], compass: ['/s874c/i'] },
      says: { downed: '/to revive s874c/i' }, what: 'B: the revive prompt' });
  }

  // B holds Activate through a long hold; every shot lands mid-hold.
  const revived0 = serverEvents(ctx, 'downed.revived', idC).length;
  const starts = () => (ctx.serverLogTail(1e9).match(new RegExp(`"event":"downed\\.revive_start","id":${idC}[,}]`, 'g')) || []).length;
  const starts0 = starts();
  await b.eval("document.getElementById('canvas').focus(); 1").catch(() => {});
  const hold = b.keyHold(SPACE, (HOLD_S + 20) * 1000, { until: () => serverEvents(ctx, 'downed.revived', idC).length > revived0 });
  for (const until = Date.now() + 15_000; starts() <= starts0;) {
    if (Date.now() > until) throw new Error(`the server never started B's hold on C (downed.revive_start)\n${await reviverState(b)}`);
    await ctx.sleep(200);
  }
  await c.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.self&&d.self.held);})()', 10_000, 'C sees the hold');
  await ctx.sleep(3_000);
  if (want('holding')) {
    const t = Date.now();
    await Promise.all([
      shot(ctx, rows, 'holding', b, { draws: { revive: ['/Reviving s874c/i'] }, what: 'B: the hold mid-way' }),
      shot(ctx, rows, 'holding', c, { draws: { revive: HOLDING_REVIVE }, says: { downed: '/is reviving you\\./' },
        what: 'C: being revived' }),
      shot(ctx, rows, 'holding', a, { draws: { party: ['/being revived/'], compass: ['/s874c/i'] }, says: { party: '/s874c\\S* is being revived\\./i' },
        what: 'A: C being revived' }),
    ]);
    const used = (Date.now() - t) / 1000;
    if (used > HOLD_S - 5) problems.push(`the holding pairs took ${Math.round(used)} s of a ${HOLD_S} s hold: the last shots may be after it (MEASURE_HUD_HOLD_S)`);
  }
  await hold;
  await c.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return d.on&&!d.self;})()', 30_000, 'C is up');
  const upAt = Date.now();
  if (want('revived')) {
    await Promise.all([
      shot(ctx, rows, 'revived', c, { draws: { revive: ['/Protected \\d+ s/'] }, says: { downed: '/revived you/' }, hope: { revive: '/revived you/' },
        fast: true, what: 'C: revived by B, protected' }),
      shot(ctx, rows, 'revived', b, { hope: { revive: '/You revived/', downed: '/You revived/' }, fast: true, what: 'B: "You revived C"' }),
    ]);
  }

  // C two cells north of A (exterior to exterior: snapto keeps the cell type), then back.
  await c.cmd('snapto:-12300,-53100,512'); // cell -2,-7 (as the retired s872 did)
  await a.waitFor(`(function(){var r=${rowExpr('s874c')};return !!r&&typeof r.cell==='string'&&r.cell!==String(window.omw.state.cell||'');})()`, 60_000, "A's frame has C in another cell");
  await ctx.sleep(3_000);
  if (want('apart')) {
    const w = JSON.parse(await a.eval("window.omw.state.partyWorld||'null'"));
    if (!w?.anchorId) problems.push(`apart: no story anchor in A's partyWorld (${JSON.stringify(w)}), so neither HUD can say "apart"`);
    await shot(ctx, rows, 'apart', a, { draws: { party: w?.anchorId ? ['/apart/'] : ['/s874c/i'] }, what: 'A: C two cells away (apart)' });
  }
  await snapNear(ctx, c, pa.x - 700, pa.y, pa.z);

  // Downed again (past the protection), then G held part of the way.
  const rest = (PROTECT_S + 2) * 1000 - (Date.now() - upAt);
  if (rest > 0) await ctx.sleep(rest);
  await downA(ctx, pc);
  await ctx.sleep(2_000);
  if (want('giveup')) {
    await c.eval("document.getElementById('canvas').focus(); 1").catch(() => {});
    const ends0 = serverEvents(ctx, 'downed.end', idC).length;
    const r = await shot(ctx, rows, 'giveup', c, { draws: { revive: ['/Hold G to give up/'] }, what: `C: G held ${GIVE_MS} ms of 2 s`,
      during: () => giveUpHold(ctx, c, GIVE_MS) });
    if (!r.during?.on) {
      const gj = JSON.parse(readFileSync(join(OUT, r.json), 'utf8'));
      r.problems.push(`the page did not tell the engine the give-up hold started (hud_giveup never on in the hold's first ${Math.round(GIVE_MS * 0.6)} ms; ${gj.engineDrawn?.switches?.giveup ?? 'unset'} at the read)`);
    }
    if (serverEvents(ctx, 'downed.end', idC).length > ends0) problems.push('giveup: the partial G hold gave up (the event clock saw 2 s)');
  }

  // C leaves (still down: the server ends the down with the session).
  await c.close();
  await a.waitFor(`(function(){var r=${rowExpr('s874c')};return !!r&&r.cell===undefined&&r.playerId===undefined;})()`, 60_000, "A's frame has C offline");
  await ctx.sleep(1_000);
  if (want('offline')) await shot(ctx, rows, 'offline', a, { draws: { party: ['/offline/'] }, says: { party: '/s874c\\S* went offline\\./i' }, what: 'A: C offline' });

  const failures = [...problems, ...rows.flatMap((r) => r.problems.map((p) => `${r.state} ${r.client}: ${p}`))];
  const index = { measure: 'hud-ab', ticket: 'OT3-296', window: windowSize, holdS: HOLD_S, protectS: PROTECT_S, settleMs: SETTLE_MS, smokeGl: process.env.SMOKE_GL ?? null,
    ids: { a: idA, b: idB, c: idC }, shots: rows, pass: failures.length === 0, failures };
  writeFileSync(join(OUT, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  writeFileSync(join(OUT, 'index.html'), contactSheet(rows, meta));
  for (const x of [a, b]) for (const e of x.luaErrors()) failures.push(`${x.name} Lua error: ${e.slice(0, 200)}`);
  ctx.log(`RESULT: ${failures.length ? 'FAIL' : 'PASS'}: ${rows.length} shots -> ${join(OUT, 'index.json')} (contact sheet index.html)${failures.length ? `: ${failures.slice(0, 8).join('; ')}` : ''}`);
  assert.equal(failures.length, 0, failures.join('; '));
}
