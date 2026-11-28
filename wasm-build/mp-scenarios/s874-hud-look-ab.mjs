// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s874 (OT3-296): THE IN-PLAY HUD, PAGE AGAINST ENGINE, side by side, for the look the ticket asks
// before the HTML versions go. A measurement, not a gate: it SKIPS unless MEASURE_ON=1
// (docs/MEASUREMENTS.md), like s990. Retail, the managed sim peer, TEST_HOOKS clients.
//
// Three partied players in Seyda Neen (A leads, so the party is in A's story). Each state below is
// shot as a PAIR on the same client a moment apart: first with the page's HUD (the default: the
// hud switches off), then with all three engine pieces on (partyui.lua frame and compass,
// reviveui.lua revive HUD; the page's own text visually hidden), then the switches go back off.
// Switched exactly as Social > Settings does (index.html setHud: localStorage, the body class,
// hud:<what>:on|off). One boot rather than two: the same world a second apart, so the pair's diff
// is the HUD, not NPCs and a different spawn.
//   healthy   A: frame with B and C and their bars; compass, A facing north, B 45 deg right, C 90 deg left
//   downed    B downs C (a duel, then the blow: _downed.mjs). A: C "DOWN n s", the compass "+ C";
//             C: the downed panel (bleed-out ring / bar and seconds, Help, Give up)
//   help      C calls for help: A's compass ping and the notice "C calls for help" (fast: 4-6 s)
//   prompt    B at the body: "Hold Activate to revive C"
//   holding   B holds Activate (a MEASURE_HUD_HOLD_S hold, 40 s, so every shot lands mid-hold):
//             B the ring / bar mid-hold, C "<B> is reviving you" with the hold, A "being revived"
//   revived   C: "<B> revived you" and the protection; B: "You revived C" (fast: the notice lasts 4 s)
//   apart     C snapped two cells north (then back): A's frame "apart" with C's cell, no compass mark
//   giveup    C downed again, holding G 1.2 s (of the 2 s): the page's button fill, the engine's bar
//   offline   C closes: A's frame "offline"
// Per pair, in wasm-build/harness-out/hud-ab/: <state>-<client>-html.png, -engine.png, -diff.png
// (wasm-build/image-diff.mjs: ssim, share of pixels perceptually different, heat map), and
// <state>-<client>.json: the page HUD's own state read from its DOM (texts, bar values, compass
// marks and their positions, ring numbers, what is visible), the engine HUD's (the hud*Drawn
// mirrors, the switches), and the Lua state both draw from (downed, partyFrame, partyWorld, pose).
// index.json lists every pair; index.html is the contact sheet (per state, a row per client:
// page | engine | diff, and the two HUDs' texts side by side).
// PASS: every pair shot, and each engine piece a state needs drew something. NOT judged: which
// looks better or whether the HTML versions can go. That is the look the sheet is for.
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
import { compareImages, decodePng, diffImage, encodePng } from '../image-diff.mjs';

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
const KEYS = { party: 'opentes3.hudParty', compass: 'opentes3.hudCompass', revive: 'opentes3.hudRevive' };

// index.html setHud(what, on) for all three pieces (it is inside the page's closure).
const setHudExpr = (on) => `(function(){var K=${JSON.stringify(KEYS)};Object.keys(K).forEach(function(w){`
  + `try{localStorage.setItem(K[w],'${on ? 1 : 0}')}catch(e){}document.body.classList.toggle('omw-hud-'+w,${on});`
  + `window.omw.send('hud:'+w+':${on ? 'on' : 'off'}');});return 1;})()`;
const switchedExpr = (on) => Object.keys(KEYS).map((w) => `window.omw.state.hud_${w}===${JSON.stringify(on ? 'on' : 'off')}`).join('&&');

// What the page's HUD shows, read from its DOM: texts, bar values, marks, ring numbers, visibility.
const PAGE_STATE = `(function(){
  function $(id){ return document.getElementById(id); }
  function vis(e){ if (!e) return false; var r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    return r.width > 2 && r.height > 2 && cs.display !== 'none' && cs.visibility !== 'hidden'; }
  function tx(e){ return e ? String(e.textContent || '').replace(/\\s+/g, ' ').trim() : ''; }
  function box(e){ if (!e) return null; var r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }
  var pf = $('omw-party'), cp = $('omw-compass'), dn = $('omw-downed'), hold = $('omw-dn-hold'), ring = $('omw-rv-ring'), pr = $('omw-protect');
  var party = { on: !!pf && pf.classList.contains('on'), visible: vis(pf), box: box(pf), line: tx(pf && pf.querySelector('.pw-line')),
    rows: pf ? Array.prototype.map.call(pf.querySelectorAll('.pm'), function(m){ return { text: tx(m),
      bars: Array.prototype.map.call(m.querySelectorAll('.bar'), function(b){ return b.className.replace('bar ', '') + ':' + b.getAttribute('aria-valuenow'); }) }; }) : [] };
  var compass = { on: !!cp && cp.classList.contains('on'), visible: vis(cp), box: box(cp),
    marks: cp ? Array.prototype.map.call(cp.querySelectorAll('.mk'), function(k){ return { text: tx(k), left: k.style.left,
      down: k.classList.contains('dn'), help: k.classList.contains('help') }; }) : [] };
  var downed = { on: !!dn && dn.classList.contains('on'), panelVisible: vis(dn && dn.querySelector('.panel')), title: tx($('omw-downed-title')),
    titleVisible: vis($('omw-downed-title')), bleed: tx($('omw-dn-bleed') && $('omw-dn-bleed').querySelector('.num')),
    bleedPaused: !!$('omw-dn-bleed') && $('omw-dn-bleed').classList.contains('paused'), bleedLabel: $('omw-dn-bleed') ? $('omw-dn-bleed').getAttribute('aria-label') : null,
    hold: hold && hold.style.display !== 'none' ? tx(hold.querySelector('.num')) : null, who: tx($('omw-dn-who')), why: tx($('omw-dn-why')),
    help: tx($('omw-dn-help')), helpDisabled: !!$('omw-dn-help') && $('omw-dn-help').disabled, giveup: tx($('omw-dn-giveup')),
    giveupFill: $('omw-dn-giveup') ? $('omw-dn-giveup').querySelector('.fill').style.width : null, buttonsVisible: vis($('omw-dn-giveup')) };
  var revive = { visible: vis($('omw-revive')), text: tx($('omw-rv-txt')), textVisible: vis($('omw-rv-txt')),
    ring: ring && ring.style.display !== 'none' ? ring.querySelector('.fg').style.strokeDashoffset : null, msg: tx($('omw-rv-msg')), msgVisible: vis($('omw-rv-msg')) };
  var protect = { on: !!pr && pr.classList.contains('on'), visible: vis(pr), text: tx(pr) };
  return JSON.stringify({ party: party, compass: compass, downed: downed, revive: revive, protect: protect,
    live: { downed: tx($('omw-dn-live')), story: tx($('omw-pw-live')) }, body: document.body.className });
})()`;
// What the engine's HUD drew (player.lua's mirrors), and the Lua state both HUDs draw from.
const ENGINE_STATE = `JSON.stringify({ party: JSON.parse(window.omw.state.hudPartyDrawn||'[]'), compass: JSON.parse(window.omw.state.hudCompassDrawn||'[]'),
  revive: JSON.parse(window.omw.state.hudReviveDrawn||'[]'), switches: { party: window.omw.state.hud_party||null, compass: window.omw.state.hud_compass||null,
  revive: window.omw.state.hud_revive||null, giveup: window.omw.state.hud_giveup||null } })`;
const LUA_STATE = `JSON.stringify({ downed: JSON.parse(window.omw.state.downed||'null'), partyFrame: JSON.parse(window.omw.state.partyFrame||'null'),
  partyWorld: JSON.parse(window.omw.state.partyWorld||'null'), pose: JSON.parse(window.omw.state.pose||'null'), cell: window.omw.state.cell||null })`;
const evalJson = async (c, expr) => JSON.parse(String(await c.eval(expr)));

async function setHud(c, on) {
  await c.eval(setHudExpr(on));
  await c.waitFor(switchedExpr(on), 15_000, `${c.name}: the engine HUD switched ${on ? 'on' : 'off'}`);
}

function compare(a, b, diffPath) {
  if (!existsSync(a) || !existsSync(b)) return { error: 'a screenshot is missing' };
  try {
    const ia = decodePng(readFileSync(a)), ib = decodePng(readFileSync(b));
    const cmp = compareImages(ia, ib);
    writeFileSync(diffPath, encodePng(diffImage(ia, cmp)));
    return { ssim: cmp.ssim, diffShare: cmp.diffShare, meanDelta: cmp.meanDelta };
  } catch (e) {
    return { error: errMsg(e) };
  }
}

// One pair on one client. need: engine pieces the state must draw (a failure when one draws
// nothing); hope: pieces that draw only with the newer HUD Lua (a note, not a failure). fast: no
// settle before the shots (a notice lasts 4 s). during(): run before each shot, its promise
// awaited after it (the give-up hold).
async function pair(ctx, rows, state, c, { need = [], hope = [], fast = false, during = null, what = '' } = {}) {
  const base = `${state}-${c.name}`;
  const row = { state, client: c.name, what, html: `${base}-html.png`, engine: `${base}-engine.png`, diff: `${base}-diff.png`, json: `${base}.json`, problems: [], notes: [] };
  const t0 = Date.now();
  const rec = { state, client: c.name, what };
  try {
    await setHud(c, false);
    if (!fast) await ctx.sleep(SETTLE_MS);
    let held = during ? await during() : null;
    rec.htmlAtMs = Date.now() - t0;
    await c.screenshot(join(OUT, row.html));
    rec.page = await evalJson(c, PAGE_STATE);
    rec.lua = await evalJson(c, LUA_STATE);
    if (held) { await held; await ctx.sleep(1500); }

    await setHud(c, true);
    for (const p of [...need, ...hope]) {
      const ok = await c.waitFor(`JSON.parse(window.omw.state.${PIECES[p]}||'[]').length > 0`, fast ? 5_000 : 10_000, `${c.name}: the engine ${p} drew`)
        .then(() => true, () => false);
      if (!ok) (need.includes(p) ? row.problems : row.notes).push(`the engine ${p} drew nothing`);
    }
    if (!fast) await ctx.sleep(SETTLE_MS);
    held = during ? await during() : null;
    rec.engineAtMs = Date.now() - t0;
    await c.screenshot(join(OUT, row.engine));
    rec.engineDrawn = await evalJson(c, ENGINE_STATE);
    rec.pageWhileEngine = await evalJson(c, PAGE_STATE);
    rec.luaWhileEngine = await evalJson(c, LUA_STATE);
    if (held) await held;
  } catch (e) {
    row.problems.push(`ERROR ${errMsg(e)}`);
  } finally {
    await setHud(c, false).catch((e) => row.problems.push(`switching back off: ${errMsg(e)}`));
  }
  rec.compare = compare(join(OUT, row.html), join(OUT, row.engine), join(OUT, row.diff));
  Object.assign(row, { ssim: rec.compare.ssim ?? null, diffShare: rec.compare.diffShare ?? null, diffError: rec.compare.error ?? null,
    pageTexts: pageTexts(rec.page), engineTexts: rec.engineDrawn ?? null });
  if (rec.compare.error) row.problems.push(`diff: ${rec.compare.error}`);
  rec.problems = row.problems; rec.notes = row.notes;
  writeFileSync(join(OUT, row.json), JSON.stringify(rec, null, 2) + '\n');
  ctx.log(`${state} ${c.name}: ${row.problems.length ? `PROBLEMS ${row.problems.join('; ')}` : 'ok'}${row.notes.length ? ` (notes: ${row.notes.join('; ')})` : ''}`
    + `; ssim ${row.ssim}, ${Math.round((row.diffShare ?? 0) * 1000) / 10}% differ; engine ${JSON.stringify(rec.engineDrawn ? { p: rec.engineDrawn.party, c: rec.engineDrawn.compass, r: rec.engineDrawn.revive } : null)}`);
  rows.push(row);
  return row;
}

// The page HUD's visible words, per piece, for the sheet (the JSON has everything).
function pageTexts(p) {
  if (!p) return null;
  const out = { party: [], compass: [], revive: [] };
  if (p.party?.on) { if (p.party.line) out.party.push(p.party.line); for (const r of p.party.rows) out.party.push(`${r.text}${r.bars.length ? ` [${r.bars.join(' ')}]` : ''}`); }
  if (p.compass?.on) for (const k of p.compass.marks) out.compass.push(`${k.text} @${k.left}${k.help ? ' (help)' : ''}`);
  if (p.downed?.on) out.revive.push(p.downed.title, `ring ${p.downed.bleed}${p.downed.bleedPaused ? ' II' : ''}`, ...(p.downed.hold !== null ? [`hold ring ${p.downed.hold}`] : []),
    p.downed.who, p.downed.why, p.downed.help, `${p.downed.giveup}${p.downed.giveupFill && p.downed.giveupFill !== '0%' ? ` (fill ${p.downed.giveupFill})` : ''}`);
  if (p.revive?.text) out.revive.push(`${p.revive.text}${p.revive.ring !== null ? ` (ring ${p.revive.ring})` : ''}`);
  if (p.revive?.msg) out.revive.push(p.revive.msg);
  if (p.protect?.on) out.revive.push(p.protect.text);
  out.revive = out.revive.filter(Boolean);
  return out;
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
function contactSheet(rows, meta) {
  const list = (o) => (o ? ['party', 'compass', 'revive'].map((k) => `<b>${k}</b>: ${(o[k] ?? []).map(esc).join(' &middot; ') || '&ndash;'}`).join('<br>') : '&ndash;');
  const sections = STATES.filter((st) => rows.some((r) => r.state === st)).map((st) => {
    const trs = rows.filter((r) => r.state === st).map((r) => `<tr><th>${esc(r.client)}<br><small>${esc(r.what)}</small>`
      + `<br><small>ssim ${r.ssim ?? '?'} / ${r.diffShare === null ? '?' : Math.round(r.diffShare * 1000) / 10 + '%'}</small>`
      + `${r.problems.length ? `<br><span class="bad">${r.problems.map(esc).join('<br>')}</span>` : ''}${r.notes.length ? `<br><span class="note">${r.notes.map(esc).join('<br>')}</span>` : ''}</th>`
      + ['html', 'engine', 'diff'].map((k) => `<td><a href="${esc(r[k])}"><img src="${esc(r[k])}" loading="lazy" alt="${esc(`${st} ${r.client} ${k}`)}"></a></td>`).join('')
      + `</tr><tr class="tx"><td></td><td>${list(r.pageTexts)}</td><td>${list(r.engineTexts)}</td><td><a href="${esc(r.json)}">${esc(r.json)}</a></td></tr>`).join('\n');
    return `<h2>${esc(st)}</h2>\n<table><tr><th></th><th>page HUD (HTML)</th><th>engine HUD (openmw.ui)</th><th>diff</th></tr>\n${trs}\n</table>`;
  }).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>HUD look A/B</title><style>
body{font:14px/1.4 system-ui,sans-serif;margin:16px;background:#111;color:#ddd}a{color:#9cf}table{border-collapse:collapse;width:100%}
td,th{border:1px solid #333;padding:4px;vertical-align:top;text-align:left}th{width:9em}img{width:100%;display:block}
tr.tx td{font-size:12px;color:#bbb}.bad{color:#f77}.note{color:#fc6}h2{margin-top:28px}
</style></head><body><h1>s874: the in-play HUD, page vs engine (OT3-296)</h1>
<p>${esc(meta)}</p><p>Each row is one client a moment apart: the page's HUD (switches off), the engine's (party, compass and revive on), and the
perceptual difference. The texts under each pair are what each HUD reported (the page: its DOM; the engine: the hud*Drawn mirrors).</p>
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

  if (want('healthy')) await pair(ctx, rows, 'healthy', a, { need: ['party', 'compass'], what: 'A: frame + compass, all up' });

  // C goes down.
  await downA(ctx, pc);
  await a.waitFor(`(function(){var d=JSON.parse(window.omw.state.downed||"{}");return (d.others||[]).some(function(o){return o.id===${idC};});})()`, 15_000, 'A sees C downed');
  await ctx.sleep(2_500);
  if (want('downed')) {
    await Promise.all([
      pair(ctx, rows, 'downed', a, { need: ['party', 'compass'], what: 'A: C down with its countdown' }),
      pair(ctx, rows, 'downed', c, { need: ['revive'], what: 'C: the downed panel' }),
    ]);
  }
  if (want('help')) {
    // The help ping on A's compass lasts 6 s and the notice 4 s: a fast pair right after the call.
    await c.eval("window.omw.send('downed:help'); 1");
    await a.waitFor(`(function(){var d=JSON.parse(window.omw.state.downed||"{}");return (d.others||[]).some(function(o){return o.id===${idC}&&typeof o.helpAgoMs==='number';});})()`, 10_000, "A hears C's call for help")
      .catch((e) => problems.push(`help: ${errMsg(e)}`));
    await pair(ctx, rows, 'help', a, { need: ['party', 'compass'], hope: ['revive'], fast: true, what: "A: C's help ping and the notice" });
  }

  // B at the body.
  await bToBody(ctx, pc);
  if (want('prompt')) await pair(ctx, rows, 'prompt', b, { need: ['revive', 'party', 'compass'], what: 'B: the revive prompt' });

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
      pair(ctx, rows, 'holding', b, { need: ['revive'], what: 'B: the hold mid-way' }),
      pair(ctx, rows, 'holding', c, { need: ['revive'], what: 'C: being revived' }),
      pair(ctx, rows, 'holding', a, { need: ['party', 'compass'], what: 'A: C being revived' }),
    ]);
    const used = (Date.now() - t) / 1000;
    if (used > HOLD_S - 5) problems.push(`the holding pairs took ${Math.round(used)} s of a ${HOLD_S} s hold: the last shots may be after it (MEASURE_HUD_HOLD_S)`);
  }
  await hold;
  await c.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return d.on&&!d.self;})()', 30_000, 'C is up');
  const upAt = Date.now();
  if (want('revived')) {
    await Promise.all([
      pair(ctx, rows, 'revived', c, { need: ['revive'], fast: true, what: 'C: revived by B, protected' }),
      pair(ctx, rows, 'revived', b, { hope: ['revive'], fast: true, what: 'B: "You revived C"' }),
    ]);
  }

  // C two cells north of A (exterior to exterior: snapto keeps the cell type), then back.
  await c.cmd('snapto:-12300,-53100,512'); // cell -2,-7, as s872
  await a.waitFor(`(function(){var r=${rowExpr('s874c')};return !!r&&typeof r.cell==='string'&&r.cell!==String(window.omw.state.cell||'');})()`, 60_000, "A's frame has C in another cell");
  await ctx.sleep(3_000);
  if (want('apart')) {
    const w = JSON.parse(await a.eval("window.omw.state.partyWorld||'null'"));
    if (!w?.anchorId) problems.push(`apart: no story anchor in A's partyWorld (${JSON.stringify(w)}), so neither HUD can say "apart"`);
    await pair(ctx, rows, 'apart', a, { need: ['party'], what: 'A: C two cells away (apart)' });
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
    await pair(ctx, rows, 'giveup', c, { need: ['revive'], what: `C: G held ${GIVE_MS} ms of 2 s`,
      during: async () => { const h = c.keyHold(G, GIVE_MS); await ctx.sleep(Math.round(GIVE_MS / 2)); return h; } });
    if (serverEvents(ctx, 'downed.end', idC).length > ends0) problems.push('giveup: the partial G hold gave up (the event clock saw 2 s)');
  }

  // C leaves (still down: the server ends the down with the session).
  await c.close();
  await a.waitFor(`(function(){var r=${rowExpr('s874c')};return !!r&&r.cell===undefined&&r.playerId===undefined;})()`, 60_000, "A's frame has C offline");
  await ctx.sleep(1_000);
  if (want('offline')) await pair(ctx, rows, 'offline', a, { need: ['party'], what: 'A: C offline' });

  const failures = [...problems, ...rows.flatMap((r) => r.problems.map((p) => `${r.state} ${r.client}: ${p}`))];
  const index = { measure: 'hud-ab', ticket: 'OT3-296', window: windowSize, holdS: HOLD_S, protectS: PROTECT_S, settleMs: SETTLE_MS, smokeGl: process.env.SMOKE_GL ?? null,
    ids: { a: idA, b: idB, c: idC }, pairs: rows, pass: failures.length === 0, failures };
  writeFileSync(join(OUT, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  writeFileSync(join(OUT, 'index.html'), contactSheet(rows, meta));
  for (const x of [a, b]) for (const e of x.luaErrors()) failures.push(`${x.name} Lua error: ${e.slice(0, 200)}`);
  ctx.log(`RESULT: ${failures.length ? 'FAIL' : 'PASS'}: ${rows.length} pairs -> ${join(OUT, 'index.json')} (contact sheet index.html)${failures.length ? `: ${failures.slice(0, 8).join('; ')}` : ''}`);
  ctx.log('NOT JUDGED: which HUD looks better, or whether the HTML versions can go. Read harness-out/hud-ab/index.html.');
  assert.equal(failures.length, 0, failures.join('; '));
}
