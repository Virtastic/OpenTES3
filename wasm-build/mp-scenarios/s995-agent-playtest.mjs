// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s995 (OT3-159): THE PLAYTEST WITH MIXED-PROGRESS PARTIES, PLAYED BY THE HARNESS'S REAL BROWSER
// CLIENTS. The maintainer's order of 2026-11-28 (the ticket's last comment): Claude runs the
// playtest itself, the clients standing in for the humans, and reviews the report by eye; every
// finding becomes an OT3 ticket. A session, not a gate: it SKIPS unless PLAYTEST_ON=1
// (docs/MEASUREMENTS.md), like the measurement runs. Retail, the managed sim peer, phase tables,
// WebGL2 clients ON THE GPU (HARNESS_GPU=intel; a software renderer fails the run).
//
// THE LAYOUT (wasm-build/playtest.mjs planParties, pinned by server/test/playtest.test.ts):
//   p1 Fighters Guild, FG_RatHunt (stages 10 50 100 105 110):
//      p1-lead joins by real dialogue and plays the contract from the start;
//      p1-ahead in the guild with the contract finished (105); p1-behind in the guild at 10;
//      (PLAYTEST_SIZE=4) p1-fresh in the guild, never started; (5) p1-outside.
//   p2 Mages Guild, MG_BCShrooms (stages 10 100):
//      p2-lead joins and plays it; p2-outside not in the guild, never on it; p2-fresh in the
//      guild, never started; (4) p2-ahead finished (100); (5) p2-behind at 10.
//   Default: PLAYTEST_PARTIES=2 x PLAYTEST_SIZE=3 = 6 retail clients in one lane, both parties at
//   once in the one world (as a playtest evening is). PLAYTEST_SEQUENTIAL=1 plays party 2 after
//   party 1 has logged out: never more than PLAYTEST_SIZE clients at a time, for a box that cannot
//   hold six (the run takes twice as long). Progress is set before the party exists with the test
//   hooks (faction:, quest:), so it credits and pays nobody (s198, s406).
//
// THE BEATS, per party (each a screenshot per member and a JSON line per member, below):
//   setup     progress by role, a 200-gold purse (fares), a potion for the trade, a bigger pool
//   party     the leader invites, each member accepts (social:PartyInvite / PartyAccept)
//   coast     OT3-811: p1 at the Seyda Neen shore (views coast, bay, shore), p2 on the hill over
//             the Bitter Coast (hill-coast, hill-isles; look-ab.mjs): each frame a drawn scene,
//             the client's "[terrain] on" and no "[terrain] land ... not read" line
//   fight     p2 only: a creature in -2,-7 (s198's spot) killed by the leader with REAL swings
//             (_realfight.mjs; hitn: only as a logged seam); kill credit judged per member
//             (playtest.mjs expectKill: the party in a cell that sees the kill +1, others 0)
//   strider   the leader talks to Darvame Hleran, opens Travel and takes Balmora (the quest bot:
//             the window's own handlers); every member is offered the trip, says yes and pays the
//             leader's fare from their own purse (core/social.ts), and lands beside the leader
//   hall      into the guild (SEAM: PositionCell on Selvil Sareloth; the walk across Balmora is
//             not played), the arrival spots the guild's outer doors lead to (Morrowind.esm DODT)
//   join      the leader joins by real dialogue (the faction: hook only when the rank-0 refusal
//             answers: a soft finding)
//   take      the leader takes the contract by real dialogue: a CREDITED WRITE (below)
//   house     p1: everyone into Drarayne Thelas' house (SEAM), Drarayne's "cave rat": 50 credited
//   rats      p1: three rat_cave_fgrh killed by the leader with real swings, the party beside;
//             each kill judged; back to Drarayne: 100 credited (and her 100 gold and +5 guild
//             reputation are the leader's alone: a credited member's journal moves, nothing else)
//   trade     the leader gives the trade partner 30 gold for a potion (the trade card's wire,
//             _journey.mjs trade): both packs move by exactly that
//   downed    PLAYTEST_DOWNED (default on; live has downed = false, OT3-406, said in the report):
//             two members duel, one is downed by the other's blow, the leader holds Activate on
//             the body and stands them up; the reviver is paid REVIVE_GOLD once
//   relog     one member closes the tab and logs in again on a fresh browser mid-session: same
//             journal, same gold, the same cell, still in the party
//   handin    p1: Eydis's "cave rat": 105 credited; p2: four mushrooms (SEAM: given), Ajira's
//             "mushrooms", choice 1: 100 credited, four potions the leader's
//   not-blocked  every member who never started takes the contract themselves after the party
//             finished it (an outside member joins first, by real dialogue): nobody's progress
//             stopped anyone else's
//
// A CREDITED WRITE: before it, every member is made "at the keyboard" (a short walk: creditParty
// skips a member idle for 5 min) and each one's journal stage, gold and cell are read; the
// server's rule is applied to that (playtest.mjs expectWrite: credit / gap / helper / absent,
// helper and mentor gold, the daily cap); the game does the write; each member's OWN engine is
// then read and judged (journal stage exact, gold delta exact, the catch-up line for a gap).
//
// EVERY BEAT records, per member: <OUT>/<party>-<role>-<beat>.png (half-size) and one line in
// <OUT>/beats.jsonl: journal, the globals that changed, gold, tracked items and their delta, the
// UI mode (busy), downed, cell, pose, and the anomaly lines since the last beat. The server log is
// read as it grows and every line classified (playtest.mjs classifyServer: kick / error /
// refusal / anomaly hard; rubber-band, dropped, warn soft; the EXPECTED list with its reasons),
// and attributed to the member it names. The end writes <OUT>/report.json and <OUT>/report.html
// (a contact sheet per party per beat, then every check, block, anomaly line and soft finding,
// and the WebGL renderer of every client). OUT = wasm-build/harness-out/playtest (PLAYTEST_OUT).
//
// PASS only if every credit, kill, fare, trade, revive, relog and coast check holds, no beat
// failed (a failed beat is a BLOCK, with its reason, and the beats that needed it are blocks too),
// nobody was kicked, no hard anomaly appeared and every client rendered on a GPU. Soft findings
// (seams, slow beats, warnings, rubber bands) never fail; the report lists them either way.
//
//   PLAYTEST_ON=1 HARNESS_GPU=intel HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS="s995" \
//     SRC=<wt> HOST_SRC=<wt> ENGINE_TAG=morrowind:h17eabff PEER_TAG=openmw-mp:h17eabff \
//     LOG=<file> bash ci/jenkins/run-harness.sh
//
// WRITTEN WITHOUT A RUN (an authoring agent never runs the harness). Every step is one an
// existing scenario uses (named beside it); what only a run can confirm: six retail clients hold
// in one lane on the Arc; the Balmora arrival is within Selvil Sareloth's reach for the
// PositionCell seam; a party member beside a story kill (the cave rats) gets the tally as one
// beside an open-world kill does (s198); the revive and a duel work in a guild hall.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, quest:, faction:, give:, mwscript:, snapto:,
// face:, equip:, setskill:, stance:, hitn:, hitp:, sethpbase:, count:).
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  QUESTS, budgetOf, classifyClient, classifyServer, createLedger, expectKill, expectRevive, expectWrite, globalsDelta,
  downsWait, gpuModeVerdict, invDelta, judgeFares, judgeKill, judgeWrite, namesIn, pickWildMark, planParties, playtestRules, readConfig,
  leftDown, readEach, regroupWhy, rendererVerdict, reportHtml, sceneVerdict, terrainVerdict, verdict,
} from '../playtest.mjs';
import { SPOTS, VIEWS, faceCommand } from '../look-ab.mjs';
import { BOOT, RETAIL, STEP, acctName, hitUntil, partyUp, realTables } from './_phase.mjs';
import { GOLD, LONG, cellOf, countOf, countUntil, dist, give, mirror, partySizeExpr, poseOf, relogFresh, stageOf, toughen, trade } from './_journey.mjs';
import { closeWindows, raisePool, settledTallyOf, snapTo, tallyAtLeastExpr } from './_dayone.mjs';
import { closeAll, goodbye, openService, stageExpr, talkTo, travelTo } from './_dialogue.mjs';
import { converse, handOver, joined } from './_contract.mjs';
import { runLine } from './_trib.mjs';
import { actorTapOf, armMelee, focus, livingFromTap, probeOf, swingUntil, tapKeyOf } from './_realfight.mjs';
import { rowExpr, rowOf } from './_markpick.mjs';
import { SPACE, bToBody, downA, downedOf, duel, serverEvents } from './_downed.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const CFG = readConfig(process.env);
const OUT = CFG.out || join(ROOT, 'wasm-build', 'harness-out', 'playtest');
const PLAN = planParties(CFG);

export const retailWorld = true;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = CFG.timeoutMin * 60_000;
export const serverRules = playtestRules(CFG);
// The 'adjacent' rule needs the stage list (s406): the scanner's real tables. Not built for a skip.
export const serverEnv = () => { if (!CFG.on) return {}; const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };

const NL = String.fromCharCode(10);
const SEYDA = '-2,-9';
const CARAVANER = 'darvame hleran'; // Seyda Neen's silt strider (-8604,-70205)
const BALMORA_CARAVANER = 'selvil sareloth'; // Balmora's, in -3,-3 (-21227,-18292); the trip lands at (-21319,-18232)
const WILD_SPOT = { x: -12500, y: -53100, z: 512 }; // s198: inside -2,-7, the Bitter Coast's levelled spawns
const PURSE = 200;
const POTION = 'p_restore_health_c';
const SHROOMS = ["ingred_bc_bungler's_bane", 'ingred_bc_hypha_facia', 'ingred_coprinus_01', 'ingred_russula_01'];
const RAT = 'rat_cave_fgrh';
const CATCH_UP = 'Catch up on your own'; // l10n srv.party.quest_behind

// Where each place's outer door lands a player (Morrowind.esm: the DODT of the exterior door, read
// for this scenario), and the record a PositionCell runs on there (mwscript: seam, s489).
const reEscape = (t) => t.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
/** A place, and the cell mirror's name for it (lower-cased; any apostrophe matched loosely, s489). */
const room = (cell, at) => ({ cell, at, re: new RegExp(`^${reEscape(cell.toLowerCase()).replace(/'/g, '.')}$`, 'i') });
const FG_HALL = room('Balmora, Guild of Fighters', { x: 255, y: 242, z: 215 });
const MG_HALL = room('Balmora, Guild of Mages', { x: -253, y: 8, z: 97 });
const HOUSE = room("Balmora, Drarayne Thelas' House", { x: 57, y: -221, z: 128 });
const STORAGE = room("Balmora, Drarayne Thelas' Storage", { x: 110, y: -30, z: 152 });
const HOUSE_RATS = [{ x: 755, y: 3, z: 27 }];
const STORAGE_RATS = [{ x: 123, y: -170, z: 73 }, { x: 245, y: -119, z: 73 }];
const positionLine = (r, i) => `Player->PositionCell ${r.at.x + 45 * i} ${r.at.y} ${r.at.z} 0 "${r.cell}"`;

// What each party plays (the INFO ids are s489's and s480's, read from Morrowind.esm).
const PLAY = {
  p1: {
    hall: FG_HALL, track: [GOLD, POTION, 'key_drarayne_thelas', 'iron longsword'],
    joiner: 'eydis fire-eye', join: [{ topic: 'join the fighters guild' }, { choice: 1 }],
    giver: 'eydis fire-eye', take: [{ topic: 'orders' }, { topic: 'cave rat', expectInfo: '234178531192911823' }],
    hand: { npc: 'eydis fire-eye', steps: [{ topic: 'cave rat', expectInfo: '298932640111666' }], stage: 105 },
  },
  p2: {
    hall: MG_HALL, track: [GOLD, POTION, ...SHROOMS],
    joiner: 'ranis athrys', join: [{ topic: 'join the mages guild' }, { choice: 1 }],
    giver: 'ajira', take: [{ topic: 'duties' }, { topic: 'mushrooms' }],
    hand: { npc: 'ajira', steps: [{ topic: 'mushrooms' }, { choice: 1, expectInfo: '2599357752391912393' }], stage: 100 },
  },
};

const firstLines = (s, n = 14) => String(s ?? '').split(NL).slice(0, n).join(NL);
const cut = (s, n = 600) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}…` : t; };

// ---------------------------------------------------------------- the session's record
function newSession(ctx) {
  const labels = PLAN.flatMap((p) => p.members.map((m) => m.label));
  const S = {
    ctx, labels, clients: new Map(), prev: new Map(), ledger: createLedger(), phase: {}, beatNow: {},
    srvLine: 0, clientLine: new Map(), anCursor: new Map(), worldCursor: 0, home: {}, stages: {}, dropped: 0,
    report: {
      scenario: 's995', ticket: 'OT3-159', runId: ctx.runId, startedAt: new Date().toISOString(), finishedAt: null,
      config: { parties: CFG.parties, size: CFG.size, sequential: CFG.sequential, downed: CFG.downed, timeoutMin: CFG.timeoutMin },
      rules: serverRules.trim().replace(/\n/g, '; '), layout: PLAN, gpu: null, renderers: {}, coast: [],
      beats: [], checks: [], blocks: [], anomalies: [], soft: [], verdict: null,
    },
  };
  S.c = (label) => { const c = S.clients.get(label); if (!c) throw new Error(`${label} has no client`); return c; };
  // A tab closed for a relog answers no read until its successor is in S.clients (OT3-159): the
  // other party's judges leave it out meanwhile (relogBeat marks it).
  S.away = new Set();
  S.present = () => [...S.clients.keys()].filter((label) => !S.away.has(label));
  S.partyOf = (label) => PLAN.find((p) => p.members.some((m) => m.label === label))?.id ?? null;
  S.check = (P, beat, rows) => { for (const r of [].concat(rows)) S.report.checks.push({ party: P?.id ?? null, beat, ...r }); };
  S.ok = (P, beat, id, ok, why, label = null) => S.check(P, beat, { id, label, kind: 'check', ok: !!ok, why });
  S.block = (P, beat, who, why) => { S.report.blocks.push({ party: P?.id ?? null, beat, who, why }); ctx.log(`BLOCK ${P?.id ?? ''}/${beat} ${who}: ${firstLines(why, 3)}`); };
  S.soft = (P, beat, kind, text) => { S.report.soft.push({ party: P?.id ?? null, beat, kind, text }); ctx.log(`soft ${P?.id ?? ''}/${beat} ${kind}: ${cut(text, 300)}`); };
  S.anomaly = (a) => {
    if (S.report.anomalies.length >= 3000 && !a.hard) { S.dropped++; return; }
    S.report.anomalies.push(a);
  };
  return S;
}

/** Every new server log line, classified and attributed (the last, maybe torn, line waits). */
function scanServer(S) {
  const lines = String(S.ctx.serverLogTail(1e9)).split(NL);
  const end = lines.length - 1;
  // Only the parties already booted (PLAYTEST_SEQUENTIAL boots party 2 after party 1 is done).
  const booted = PLAN.filter((p) => S.phase[p.id] !== undefined);
  const allPlaying = booted.length > 0 && booted.every((p) => S.phase[p.id] === 'play');
  for (let i = S.srvLine; i < end; i++) {
    const line = lines[i];
    const at = line.indexOf('{');
    if (at < 0 || !line.includes('"event"')) continue;
    let e;
    try { e = JSON.parse(line.slice(at)); } catch { continue; }
    const k = classifyServer(e);
    if (!k || k.cls === 'expected') continue;
    const who = namesIn(line, S.labels, S.ctx.runId);
    const party = who.length ? S.partyOf(who[0]) : null;
    let { hard, why } = k;
    // The test-hook setup (faction:, quest: on characters that never played) is not the session.
    if (hard && ((party && S.phase[party] !== 'play') || (!party && !allPlaying))) { hard = false; why += ' (during the test-hook setup, not judged)'; }
    S.anomaly({ source: 'server', cls: k.cls, hard, party, who: who.join(','), beat: party ? S.beatNow[party] ?? null : null, ts: e.ts ?? null, text: cut(line.slice(at)), why });
  }
  S.srvLine = Math.max(S.srvLine, end);
}

/** The client's console lines since the last read, classified; returns the classified ones. */
function scanClient(S, label) {
  const c = S.clients.get(label);
  if (!c) return [];
  const lines = c.logMatches(/./);
  const from = S.clientLine.get(label) ?? 0;
  const out = [];
  for (let i = from; i < lines.length; i++) {
    const k = classifyClient(lines[i]);
    if (!k) continue;
    const party = S.partyOf(label);
    const a = { source: 'client', cls: k.cls, hard: k.hard, party, who: label, beat: S.beatNow[party] ?? null, ts: new Date().toISOString(), text: cut(lines[i], 400), why: k.why };
    S.anomaly(a);
    out.push(`${k.cls}: ${cut(lines[i], 200)}`);
  }
  S.clientLine.set(label, lines.length);
  return out;
}

// ---------------------------------------------------------------- the GPU
/** Runs IN THE PAGE (stringified): the renderer of the engine's own WebGL2 context (the game
 *  canvas's getContext('webgl2') returns the context the engine made), the page's "[gl] renderer:"
 *  line from its DOM log when still there, and a throwaway context's, each through
 *  WEBGL_debug_renderer_info. */
function pageRenderer() {
  const q = (g) => { try { const d = g.getExtension('WEBGL_debug_renderer_info'); return String(g.getParameter(d ? d.UNMASKED_RENDERER_WEBGL : g.RENDERER) || ''); } catch (e) { return ''; } };
  const out = { engine: '', page: '', fresh: '' };
  try { const cv = document.getElementById('canvas'); const g = cv && cv.getContext('webgl2'); if (g) out.engine = q(g); } catch (e) { /* not a WebGL2 canvas */ }
  try {
    const t = (document.getElementById('log') || {}).textContent || '';
    const at = t.lastIndexOf('[gl] renderer: ');
    if (at >= 0) out.page = t.slice(at + 15).split(String.fromCharCode(10))[0].replace(/ \(powerPreference.*$/, '').trim();
  } catch (e) { /* no DOM log */ }
  try { const g2 = document.createElement('canvas').getContext('webgl2'); if (g2) { out.fresh = q(g2); const l = g2.getExtension('WEBGL_lose_context'); if (l) l.loseContext(); } } catch (e) { /* none */ }
  return JSON.stringify(out);
}
/** The WebGL renderer this client drew with: the page's own "[gl] renderer:" line (the context the
 *  engine got), else a throwaway context's WEBGL_debug_renderer_info. Fails the run on software. */
async function checkRenderer(S, key, c) {
  let r = { engine: '', page: '', fresh: '' };
  try { r = JSON.parse(await c.eval(`(${pageRenderer.toString()})()`)); } catch { /* unreadable: judged empty */ }
  const renderer = r.engine || r.page || r.fresh;
  const v = rendererVerdict(renderer);
  // Every string must name the GPU: a page that drew on software while a fresh context got the GPU
  // (or the reverse) is not a GPU run either.
  const bad = [r.engine, r.page, r.fresh].filter(Boolean).map(rendererVerdict).find((x) => !x.ok);
  const ok = v.ok && !bad;
  S.report.renderers[key] = { renderer, engine: r.engine || null, page: r.page || null, fresh: r.fresh || null, harness: c.renderer?.tag ?? null, ok, why: bad ? bad.why : v.why };
  S.ctx.log(`renderer ${key}: ${renderer || '(none)'} (engine "${r.engine}", page "${r.page}", fresh "${r.fresh}") -> ${ok ? 'GPU' : 'NOT A GPU'}`);
  if (!ok) throw new Error(`${key} does not render on a GPU: ${(bad ?? v).why}. The playtest runs on the GPU only (HARNESS_GPU=intel).`);
}

// ---------------------------------------------------------------- per-member readings
async function shoot(c, path) {
  const vp = await c.eval('JSON.stringify({w: innerWidth, h: innerHeight})').then(JSON.parse).catch(() => ({ w: 1280, h: 720 }));
  const shot = await c.cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: vp.w, height: vp.h, scale: 0.5 } });
  writeFileSync(path, Buffer.from(shot.data, 'base64'));
}

async function counts(c, ids) {
  const out = {};
  for (const id of ids) out[id] = await countOf(c, id);
  return out;
}

/** The server's anomaly lines naming `label` since its last reading. */
function serverLinesOf(S, label) {
  const all = S.report.anomalies;
  const from = S.anCursor.get(label) ?? 0;
  S.anCursor.set(label, all.length);
  return all.slice(from).filter((a) => a.source === 'server' && String(a.who).split(',').includes(label))
    .map((a) => `${a.hard ? 'HARD ' : ''}${a.cls}: ${cut(a.text, 240)}`);
}

/** One member's reading at the end of a beat, and its line in beats.jsonl. */
async function reading(S, P, beat, m) {
  const c = S.c(m.label);
  const file = `${P.id}-${m.role}-${beat}.png`;
  let shot = file;
  await shoot(c, join(OUT, file)).catch((e) => { shot = null; S.soft(P, beat, 'screenshot', `${m.label}: ${e.message}`); });
  const journal = await mirror(c, 'journalEngine').catch(() => ({}));
  const globals = await mirror(c, 'globalVars').catch(() => ({}));
  const inv = await counts(c, PLAY[P.id].track).catch(() => ({}));
  const prev = S.prev.get(m.label) ?? { globals: {}, inv: {} };
  const d = await downedOf(c).catch(() => ({}));
  const rec = {
    party: P.id, beat, member: m.label, role: m.role, t: new Date().toISOString(),
    cell: await cellOf(c).catch(() => '?'), pose: await poseOf(c).catch(() => null), journal,
    globals: globalsDelta(prev.globals, globals), gold: inv[GOLD], inv, invDelta: invDelta(prev.inv, inv),
    busy: String(await c.eval('String(window.omw.state.uiMode||"none")').catch(() => '?')), downed: !!d.self,
    lines: scanClient(S, m.label).concat(serverLinesOf(S, m.label)), shot,
  };
  S.prev.set(m.label, { globals, inv });
  appendFileSync(join(OUT, 'beats.jsonl'), JSON.stringify(rec) + NL);
  return rec;
}

/** A beat: run it (a throw is a BLOCK naming who, when the message names them), then a reading of
 *  every member. A beat that needs one that failed is not played and is a block itself. */
async function beat(S, P, name, fn, { needs = [] } = {}) {
  const { ctx } = S;
  S.beatNow[P.id] = name;
  const t0 = Date.now();
  let ok = true;
  const missing = needs.filter((n) => P.done[n] !== true);
  if (missing.length) {
    ok = false;
    S.block(P, name, 'party', `not played: it needs ${missing.join(', ')}, which did not complete`);
  } else {
    ctx.log(`[${P.id}] beat ${name} ...`);
    try { await fn(); } catch (e) {
      ok = false;
      P.dirty = name; // the world it left (a live foe, someone down) is cleared by regroup first
      const who = namesIn(e.message, S.labels, ctx.runId);
      const named = P.members.filter((m) => e.message.includes(m.label)).map((m) => m.label);
      S.block(P, name, (who.length ? who : named).join(',') || 'party', firstLines(e.message));
    }
  }
  const ms = Date.now() - t0;
  if (ms > budgetOf(name)) S.soft(P, name, 'slow', `${name} took ${Math.round(ms / 1000)} s (soft budget ${Math.round(budgetOf(name) / 1000)} s)`);
  scanServer(S);
  const members = {};
  for (const m of P.members) {
    members[m.label] = await reading(S, P, name, m).catch((e) => ({ error: firstLines(e.message, 3) }));
  }
  // OT3-159 (playtest 5 on 644b6c49): a beat that passed can still leave a member down (the third
  // rat downed p1-behind; nobody revived). Say so; the next beat's regroup waits for the stand-up.
  const down = leftDown(members);
  if (ok && down.length) S.soft(P, name, 'down', `${down.join(', ')} ${down.length > 1 ? 'were' : 'was'} down at the end of ${name} (the beat passed; nobody revived): the next beat regroups first`);
  // The lines that name nobody (the world's, the peer's) since the last beat of any party.
  const world = S.report.anomalies.slice(S.worldCursor).filter((a) => a.source === 'server' && !a.who).map((a) => `${a.hard ? 'HARD ' : ''}${a.cls}: ${cut(a.text, 240)}`);
  S.worldCursor = S.report.anomalies.length;
  if (world.length) appendFileSync(join(OUT, 'beats.jsonl'), JSON.stringify({ party: P.id, beat: name, member: null, t: new Date().toISOString(), world }) + NL);
  S.report.beats.push({ party: P.id, beat: name, ok, ms, at: new Date(t0).toISOString(), members, world });
  P.done[name] = ok;
  ctx.log(`[${P.id}] beat ${name}: ${ok ? 'ok' : 'FAILED'} in ${Math.round(ms / 1000)} s`);
  return ok;
}

// ---------------------------------------------------------------- shared steps
const lead = (S, P) => S.c(P.members[0].label);
const others = (P, except) => P.members.filter((m) => m.label !== except);
let walkSign = 1;
/** Every member but `except` shows input (creditParty skips a member idle for 5 min). */
async function keepPresent(S, P, except) {
  walkSign = -walkSign;
  await Promise.all(others(P, except).map((m) => S.c(m.label).walk(0, walkSign, 500, 1, 1).catch(() => {})));
  await S.ctx.sleep(1_000);
}

/** The engine's "<rank>|<reputation>|<expelled>" for `faction`, as numbers. */
const standingOf = async (c, faction) => {
  const fs = await mirror(c, 'factions');
  const k = Object.keys(fs).find((x) => x.toLowerCase() === faction);
  const [rank, rep] = String(k === undefined ? '' : fs[k]).split('|').map(Number);
  return { rank, rep };
};

/**
 * One journal write the party shares, judged. `idx` is the stage `act` makes the writer reach.
 * Returns { rows, observed, before } (before: each member's { stage, gold }).
 */
async function creditedWrite(S, P, beatName, writerLabel, idx, act) {
  const { ctx } = S;
  const quest = P.quest;
  await keepPresent(S, P, writerLabel);
  const writer = S.c(writerLabel);
  const before = {}, members = [], chat0 = {};
  for (const m of P.members) {
    const c = S.c(m.label);
    const stage = await stageOf(c, quest);
    before[m.label] = { stage, gold: await countOf(c, GOLD) };
    members.push({ label: m.label, cell: await cellOf(c), stage, level: 1 });
    chat0[m.label] = String(await c.eval('String(window.omw.state.chatLog||"")')).length;
  }
  const w = members.find((m) => m.label === writerLabel);
  const rows = expectWrite({ quest, idx, stages: S.stages[quest], writer: w, members, ledger: S.ledger });
  ctx.log(`[${P.id}] ${beatName}: ${writerLabel} -> ${quest} ${idx}; expected ${rows.map((r) => `${r.label} ${r.kind}${r.gold ? ` +${r.gold}` : ''}`).join(', ')}`);
  await act();
  await writer.waitFor(stageExpr(quest, idx), STEP, `${writerLabel}'s own journal reached ${quest} ${idx} (now ${await stageOf(writer, quest)})`);
  const read = async () => {
    const o = {};
    for (const m of P.members) {
      const c = S.c(m.label);
      const chat = String(await c.eval('String(window.omw.state.chatLog||"")'));
      o[m.label] = { stage: await stageOf(c, quest), goldDelta: (await countOf(c, GOLD)) - before[m.label].gold, told: chat.slice(chat0[m.label]).includes(CATCH_UP) };
    }
    return o;
  };
  let observed = await read();
  const met = (o) => rows.every((r) => (o[r.label]?.stage ?? null) === (r.stageAfter ?? null) && (r.gold === null || o[r.label]?.goldDelta >= r.gold) && (!r.told || o[r.label]?.told));
  for (const until = Date.now() + STEP; Date.now() < until && !met(observed); await ctx.sleep(1_500)) observed = await read();
  await ctx.sleep(4_000); // what must NOT arrive has had its chance (s406's settle)
  observed = await read();
  S.check(P, beatName, judgeWrite(quest, idx, rows, observed));
  return { rows, observed, before };
}

/** Join the party's faction by the real dialogue; the faction: hook only when that did not do it. */
async function joinFaction(S, P, beatName, label) {
  const c = S.c(label), spec = PLAY[P.id];
  if (await joined(c, P.faction)) return 'already';
  await converse(S.ctx, c, spec.joiner, spec.join, { keepOpen: true }).catch((e) => S.soft(P, beatName, 'dialogue', `${label}: the join conversation stopped: ${firstLines(e.message, 2)}`));
  for (const until = Date.now() + 10_000; Date.now() < until && !(await joined(c, P.faction));) await S.ctx.sleep(500);
  await goodbye(c).catch(() => {});
  if (await joined(c, P.faction)) return 'dialogue';
  S.soft(P, beatName, 'seam', `${label}: the real join did not make them a member of ${P.faction} (the rank-0 requirement refusal?): joined through the faction: hook`);
  await c.cmd(`faction:${P.faction}:1`);
  for (const until = Date.now() + STEP; Date.now() < until && !(await joined(c, P.faction));) await S.ctx.sleep(500);
  if (!(await joined(c, P.faction))) throw new Error(`${label} is not a member of ${P.faction} even after the faction: hook`);
  return 'hook';
}

/** One member into `r` by a PositionCell run on the nearest ref of the first of `vias` this
 *  member's engine has loaded (the mwscript: seam, s489's scriptMove; any content ref will do: an
 *  NPC, the strider, a load door). A move the client's restore undoes (OT3-511) is made again. */
async function placeInto(S, label, vias, r, i, viaBudgetMs = 20_000) {
  const { ctx } = S;
  const c = S.c(label);
  await c.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, `${label}: the restore hold lapsed`).catch(() => {});
  const here = `${r.re}.test(String(window.omw.state.cell||""))`;
  const tried = [];
  for (const via of vias) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const ran = await runLine(ctx, c, via, positionLine(r, i), viaBudgetMs).then(() => true, (e) => { tried.push(`${via}: ${firstLines(e.message, 1)}`); return false; });
      if (!ran) break; // no ref of this record here: the next one
      if (await c.waitFor(here, 60_000, 'placed').then(() => true, () => false)) {
        await ctx.sleep(3_000);
        if (await c.eval(here)) return via;
        tried.push(`${via}: moved, then back in "${await cellOf(c)}"`);
        await ctx.sleep(9_000);
        continue;
      }
      tried.push(`${via}: the line ran, no move (cell "${await cellOf(c)}")`);
    }
  }
  throw new Error(`${label} could not be placed in ${r.cell}: ${tried.join(' | ')}`);
}

/** Everyone of the party into `r` (a SEAM, logged: the walk there is not played). */
async function allInto(S, P, beatName, vias, r, why) {
  S.soft(P, beatName, 'seam', `into "${r.cell}" by PositionCell (${why})`);
  await Promise.all(P.members.map((m, i) => placeInto(S, m.label, vias, r, i)));
}

// ---------------------------------------------------------------- the beats
async function setup(S, P) {
  const { ctx } = S;
  await Promise.all(P.members.map(async (m) => {
    const c = S.c(m.label);
    await c.dismissTour().catch(() => {});
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${m.label}: JournalSync consumed`);
    if (m.inFaction) {
      await c.cmd(`faction:${P.faction}:1`);
      for (const until = Date.now() + STEP; Date.now() < until && !(await joined(c, P.faction));) await ctx.sleep(500);
      if (!(await joined(c, P.faction))) throw new Error(`${m.label}: the faction: hook did not make them a member of ${P.faction}`);
    }
    if (m.stage !== undefined) {
      await c.cmd(`quest:${P.quest}:${m.stage}`);
      await c.waitFor(stageExpr(P.quest, m.stage), STEP, `${m.label}: the quest: hook wrote ${P.quest} ${m.stage}`);
    }
    // The purse for the fares (s407): one frame drains the whole queue; the server must hold it.
    const had = await countOf(c, GOLD);
    await c.evalAsync(`Promise.all(Array.from({ length: ${PURSE} }, () => window.omw.send('give:gold_001'))).then(() => 'sent')`);
    const now = await countUntil(ctx, c, GOLD, (n) => n >= had + PURSE, 30_000);
    if (now < had + PURSE) throw new Error(`${m.label}: the ${PURSE}-gold purse did not arrive (${had} -> ${now})`);
    if (m.label === P.jobs.tradeWith) await give(ctx, c, POTION, 1);
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${m.label}'s purse`);
    if (m.role === 'lead') await toughen(ctx, c, 2);
    else await raisePool(c).catch((e) => S.soft(P, 'setup', 'pool', `${m.label}: the bigger health pool did not take: ${firstLines(e.message, 2)}`));
  }));
  await ctx.sleep(2_000); // the inventory declaration lag (s465)
  S.home[P.id] = await poseOf(lead(S, P));
  for (const m of P.members) {
    const c = S.c(m.label);
    const st = await stageOf(c, P.quest), inF = await joined(c, P.faction);
    S.ok(P, 'setup', `role ${m.label}`, (st ?? null) === (m.stage ?? null) && inF === m.inFaction,
      `${m.role}: ${P.quest} ${st ?? 'none'} (want ${m.stage ?? 'none'}), ${inF ? 'in' : 'not in'} ${P.faction} (want ${m.inFaction ? 'in' : 'not in'})`, m.label);
  }
}

async function formParty(S, P) {
  const L = lead(S, P);
  await partyUp(S.ctx, L, others(P, P.members[0].label).map((m) => [S.c(m.label), m.label]));
  for (const m of P.members) S.ok(P, 'party', `party size ${m.label}`, await S.c(m.label).eval(partySizeExpr(P.members.length)), `sees a party of ${P.members.length}`, m.label);
}

async function coast(S, P) {
  const { ctx } = S;
  const seyda = P.coast === 'seyda-shore';
  const spot = seyda ? S.home[P.id] : SPOTS.hill;
  const views = seyda ? ['coast', 'bay', 'shore'] : ['hill-coast', 'hill-isles'];
  await Promise.all(P.members.map((m, i) => snapTo(ctx, S.c(m.label), { x: spot.x + 90 * i, y: spot.y, z: spot.z }, { within: 700, what: `the ${P.coast} coast stop` })));
  await ctx.sleep(10_000); // the distant land and its composite maps
  await Promise.all(P.members.map(async (m) => {
    const c = S.c(m.label);
    const pose = await poseOf(c);
    for (const v of views) {
      await c.cmd(faceCommand(pose, VIEWS[v].yaw, VIEWS[v].pitch));
      await ctx.sleep(4_000);
      const file = `${P.id}-${m.role}-coast-${v}.png`;
      const f = await c.frameStats(undefined, join(OUT, file));
      const band = await c.frameStats({ x: 0.1, y: 0.5, w: 0.8, h: 0.15 });
      const sc = sceneVerdict(f);
      S.report.coast.push({ party: P.id, member: m.label, view: v, file, cell: await cellOf(c), pose, colours: f.colours, dominant: f.dominant, meanLum: f.meanLum, bandLum: band.meanLum });
      S.ok(P, 'coast', `coast scene ${v} ${m.label}`, sc.ok, `${v}: ${sc.why} -> ${file}`, m.label);
    }
    const tv = terrainVerdict(c.logMatches(/\[terrain\]/));
    S.ok(P, 'coast', `coast land drawn ${m.label}`, tv.ok,
      `terrain ${tv.state ?? 'unknown'}${tv.last ? ` (${cut(tv.last, 160)})` : ''}; ${tv.notRead.length} land read(s) failed${tv.notRead.length ? `: ${cut(tv.notRead.join(' | '), 300)}` : ''}`, m.label);
    if (tv.soft) S.soft(P, 'coast', 'terrain', `${m.label}: ${tv.soft}`);
  }));
}

/** p2: a creature in -2,-7 killed for real by the leader with the party beside it. */
async function wildFight(S, P) {
  const { ctx } = S;
  const L = lead(S, P);
  await Promise.all(P.members.map((m, i) => snapTo(ctx, S.c(m.label), { x: WILD_SPOT.x + (i - 1) * 120, y: WILD_SPOT.y, z: WILD_SPOT.z }, { within: 700, what: 'the fight spot in -2,-7' })));
  const netObjs = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));
  for (const m of P.members) await S.c(m.label).waitFor('Object.keys(JSON.parse(window.omw.state.netObjects||"{}")).length > 0', 120_000, `${m.label} built a named creature in -2,-7`);
  await L.waitFor('Number(window.omw.state.puppetedActors||0) > 0', STEP, `${P.members[0].label} puppets the cell's actors`);
  // A creature IN THE LEADER'S CELL, read off the leader's probe (pickWildMark, OT3-159): a net id
  // the relay names may stand a cell away, where neither the aim nor the death check can see it.
  let mark = null;
  for (const until = Date.now() + 90_000; Date.now() < until && !mark; await ctx.sleep(2_000)) {
    const nets = await Promise.all(P.members.map((m) => netObjs(S.c(m.label))));
    mark = pickWildMark(nets, JSON.parse(await L.eval('window.omw.state.actorProbe||"{}"')), await poseOf(L));
  }
  if (!mark) throw new Error(`${P.members[0].label}: no living named creature in the leader's cell (${await cellOf(L)}) that every member of ${P.id} sees: probe ${await L.eval('window.omw.state.actorProbe||"{}"')}`);
  const victim = mark.rec;
  ctx.log(`  the mark: "${victim}" in ${await cellOf(L)}, ${Math.round(mark.d)} u off` + (mark.n > 1 ? ` (one of ${mark.n}, pinned to body ${mark.id})` : ''));
  const markRow = async () => rowOf(JSON.parse(await L.eval('window.omw.state.actorProbe||"{}"')), mark);
  const r0 = await readTallies(S, S.present(), victim, 4_000);
  const before = r0.got;
  if (before[P.members[0].label] === undefined) before[P.members[0].label] = await settledTallyOf(L, victim, 4_000);
  // Dead: the pinned body's row says so, or the leader's own tally of the record rose (a corpse
  // the probe stops listing before a read sees it dead).
  const markDead = `(((${rowExpr(mark)})||{}).dead === true) || (${tallyAtLeastExpr(victim, before[P.members[0].label] + 1)})`;
  const cells = (await readEach(Object.keys(before), (label) => cellOf(S.c(label)), READ_MS)).got;
  await focus(L); await armMelee(L);
  const fight = await swingUntil(ctx, L, markRow, async () => (await L.eval(markDead)) === true, { budgetMs: 240_000 });
  ctx.log(`[${P.id}] fight: ${victim} (${mark.id}): ${fight.swings} real swing(s), ${fight.snaps} snap(s), done=${fight.done}${fight.died ? ', the leader DIED' : ''}`);
  if (!fight.done) {
    S.soft(P, 'fight', 'seam', `the ${victim} did not fall to ${fight.swings} real swings: finished with hitn: blows`);
    const n = await hitUntil(ctx, L, victim, markDead, { dmg: 60, budgetMs: 90_000 });
    if (n < 0) throw new Error(`${P.members[0].label}: the ${victim} never died (real swings and hitn: blows)`);
  }
  await L.waitFor(tallyAtLeastExpr(victim, before[P.members[0].label] + 1), STEP, `${P.members[0].label}'s own kill tally for ${victim}`).catch(() => {});
  await ctx.sleep(3_000);
  S.check(P, 'fight', await judgeKillOn(S, P, 'fight', victim, victim, P.members[0].label, before, cells, r0.missed));
  await L.cmd('stance:none').catch(() => {});
}

/** The leader takes the strider to Balmora by the real Travel window; every member follows. */
async function strider(S, P) {
  const { ctx } = S;
  const L = lead(S, P), lLabel = P.members[0].label;
  const home = S.home[P.id];
  await Promise.all(P.members.map((m, i) => snapTo(ctx, S.c(m.label), { x: home.x + 90 * i, y: home.y, z: home.z }, { cell: SEYDA, within: 700, what: 'Seyda Neen, by the strider' })));
  await ctx.sleep(3_000);
  const seq0 = {}, gold0 = {};
  for (const m of P.members) {
    const c = S.c(m.label);
    seq0[m.label] = Number((await mirror(c, 'partyFollow')).seq || 0);
    gold0[m.label] = await countOf(c, GOLD);
    await closeWindows(ctx, c).catch(() => {});
  }
  await talkTo(ctx, L, CARAVANER, { side: P.id === 'p1' ? 0 : Math.PI });
  await openService(L, 'Travel');
  await travelTo(L, 'Balmora');
  await goodbye(L).catch(() => {});
  await closeAll(L);
  await L.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(SEYDA)}`, LONG, `${lLabel} never left Seyda Neen by strider`);
  await ctx.sleep(3_000);
  const cellL = await cellOf(L);
  const fare = gold0[lLabel] - await countUntil(ctx, L, GOLD, (n) => n < gold0[lLabel], 10_000);
  S.ok(P, 'strider', 'the leader paid a fare', fare > 0, `${lLabel} travelled ${SEYDA} -> ${cellL} for ${fare} gold`, lLabel);
  const paid = {};
  for (const m of others(P, lLabel)) {
    const c = S.c(m.label);
    await c.waitFor(`Number(JSON.parse(window.omw.state.partyFollow||'{}').seq||0) > ${seq0[m.label]}`, STEP, `${m.label} was offered to follow the leader's trip (PartyFollowPrompt)`);
    const ask = await mirror(c, 'partyFollow');
    S.ok(P, 'strider', `follow offer ${m.label}`, Number(ask.fare) === fare, `offered ${ask.fare} by ${ask.name}; the leader paid ${fare}`, m.label);
    await c.cmd(`social:PartyFollow:${ask.acct}`);
    await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(cellL)}`, LONG, `${m.label} arrived in the leader's cell ${cellL} after saying yes`);
    paid[m.label] = gold0[m.label] - await countUntil(ctx, c, GOLD, (n) => n <= gold0[m.label] - fare, 10_000);
    const d = dist(await poseOf(c), await poseOf(L));
    S.ok(P, 'strider', `arrived beside the leader ${m.label}`, d < 1_500, `${Math.round(d)} u from the leader`, m.label);
  }
  S.check(P, 'strider', judgeFares(fare, paid));
  await ctx.sleep(8_000);
  for (const m of P.members) S.ok(P, 'strider', `still in ${cellL} ${m.label}`, (await cellOf(S.c(m.label))) === cellL, `in ${await cellOf(S.c(m.label))} 8 s after the trip`, m.label);
}

async function intoHall(S, P) {
  const spec = PLAY[P.id];
  await allInto(S, P, 'hall', [BALMORA_CARAVANER, 'ex_hlaalu_striderport_01', 'a_siltstrider'], spec.hall, 'the walk across Balmora from the strider is not played');
  await lead(S, P).waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(spec.joiner)}]`, 180_000, `${P.members[0].label} sees ${spec.joiner} in ${spec.hall.cell}`);
}

async function leadJoins(S, P) {
  const how = await joinFaction(S, P, 'join', P.members[0].label);
  S.ok(P, 'join', `the leader joined ${P.faction}`, true, `by ${how === 'dialogue' ? 'real dialogue' : how}`, P.members[0].label);
}

async function takeContract(S, P, beatName, label) {
  const spec = PLAY[P.id], first = S.stages[P.quest][0];
  await creditedWrite(S, P, beatName, label, first, () => converse(S.ctx, S.c(label), spec.giver, spec.take));
}

/** p1: Drarayne's house, her "cave rat": 50. */
async function house(S, P) {
  await allInto(S, P, 'house', ['eydis fire-eye', 'in_hlaalu_loaddoor_01'], HOUSE, "the walk to Drarayne Thelas' house is not played");
  await creditedWrite(S, P, 'house', P.members[0].label, 50, () => converse(S.ctx, lead(S, P), 'drarayne thelas', [{ topic: 'cave rat', expectInfo: '19239116422101919048' }]));
}

const READ_MS = 8_000; // one client read (a closed or frozen tab is left out, readEach)

/** Every present client's settled tally of `rec`, side by side, each capped (OT3-159). */
async function readTallies(S, labels, rec, settleMs) {
  return readEach(labels, (label) => settledTallyOf(S.c(label), rec, settleMs), settleMs + READ_MS);
}

/** The kill judged on every client read before AND after; one that did not answer is said, not judged. */
async function judgeKillOn(S, P, beatName, rec, what, killer, before, cells, missed0) {
  const labels = Object.keys(before).filter((label) => !S.away.has(label) && S.clients.has(label));
  const r1 = await readTallies(S, labels, rec, 10_000);
  const read = labels.filter((label) => r1.got[label] !== undefined);
  const unread = [...new Set([...missed0, ...labels.filter((label) => r1.got[label] === undefined)])];
  if (unread.length) S.soft(P, beatName, 'unread', `${what}: no tally read from ${unread.join(', ')} (a tab closed for a relog, or frozen): not judged there`);
  const observed = {};
  for (const label of read) observed[label] = r1.got[label] - before[label];
  const rows = expectKill({ killer, killCell: cells[killer] ?? '?', party: P.members.map((m) => m.label), clients: read.map((label) => ({ label, cell: cells[label] ?? '?' })) });
  return judgeKill(what, rows, observed);
}

/** p1: one rat, real swings, the party beside; the kill judged for every client. */
async function killRat(S, P, n, spawns, corpses) {
  const { ctx } = S;
  const L = lead(S, P), lLabel = P.members[0].label;
  const r0 = await readTallies(S, S.present(), RAT, 4_000);
  const before = r0.got;
  if (before[lLabel] === undefined) before[lLabel] = await settledTallyOf(L, RAT, 4_000);
  const cells = (await readEach(Object.keys(before), (label) => cellOf(S.c(label)), READ_MS)).got;
  if (before[lLabel] >= n) { S.soft(P, 'rats', 'note', `cave rat ${n} was already on the leader's tally`); return; }
  const done = async () => !!(await L.eval(tallyAtLeastExpr(RAT, n)));
  // The probe's row while it is a living rat; while it is a corpse (the nearest body, OT3-897),
  // the living one from the page's tap (livingFromTap); only with neither, a placement.
  let aim = '';
  const say = (how, why) => { if (aim !== how) { aim = how; ctx.log(`  (cave rat ${n}: aiming at ${why})`); } };
  const target = async () => {
    const r = await probeOf(L, RAT);
    if (r && r.dead !== true) { say('probe', `the probe's living ${RAT} row`); return r; }
    const k = tapKeyOf(r);
    if (r && k) corpses.add(k);
    const v = await actorTapOf(L).catch(() => null);
    const live = v && livingFromTap(v.last, { now: v.now, corpses: [...corpses], homes: spawns, me: await poseOf(L) });
    if (live) { say(`tap:${live.key}`, `the tap's living body ${live.key} (the probe row is ${r ? `the corpse ${k}` : 'absent'})`); return live; }
    say('placement', `a placement (the probe row is ${r ? 'a corpse' : 'absent'} and the tap has no living ${RAT})`);
    return r ? spawns.reduce((best, p) => (Math.hypot(p.x - r.x, p.y - r.y) > Math.hypot(best.x - r.x, best.y - r.y) ? p : best)) : spawns[0];
  };
  await focus(L);
  const fight = await swingUntil(ctx, L, target, done, { budgetMs: 150_000 });
  ctx.log(`[${P.id}] cave rat ${n}: ${fight.swings} real swing(s), ${fight.snaps} snap(s), done=${fight.done}${fight.died ? ', the leader DIED' : ''}`);
  if (fight.died) throw new Error(`${lLabel} died to the cave rats (toughened first)`);
  if (!(await done())) {
    S.soft(P, 'rats', 'seam', `cave rat ${n} did not fall to ${fight.swings} real swings: finished with hitn: blows`);
    const k = await hitUntil(ctx, L, RAT, tallyAtLeastExpr(RAT, n), { dmg: 40, budgetMs: 90_000 });
    if (k < 0) throw new Error(`${lLabel}: cave rat ${n} never counted on the leader's tally (killCountOf "${await L.eval('String(window.omw.state.killCountOf||"")')}")`);
  }
  await ctx.sleep(3_000);
  S.check(P, 'rats', await judgeKillOn(S, P, 'rats', RAT, `${RAT} #${n}`, lLabel, before, cells, r0.missed));
}

/** p1: the three rats, then Drarayne's 100 (her gold and reputation are the leader's alone). */
async function rats(S, P) {
  const { ctx } = S;
  const L = lead(S, P), lLabel = P.members[0].label;
  await armMelee(L);
  const corpses = new Set(); // tap keys of the rats seen dead (livingFromTap leaves them out)
  await killRat(S, P, 1, HOUSE_RATS, corpses);
  await allInto(S, P, 'rats', ['drarayne thelas', 'in_hlaalu_loaddoor_01'], STORAGE, "the storage's locked outer door is not walked");
  await killRat(S, P, 2, STORAGE_RATS, corpses);
  await killRat(S, P, 3, STORAGE_RATS, corpses);
  await L.cmd('stance:none').catch(() => {});
  await allInto(S, P, 'rats', ['in_hlaalu_loaddoor_01', 'barrel_02_ingred', 'de_p_chest_02_pos4', RAT], HOUSE, "back to Drarayne's house");
  const rep0 = {};
  for (const m of P.members) rep0[m.label] = await standingOf(S.c(m.label), P.faction);
  const w = await creditedWrite(S, P, 'rats', lLabel, 100, () => converse(ctx, L, 'drarayne thelas', [{ topic: 'cave rat' }]));
  const paidL = w.observed[lLabel].goldDelta;
  S.ok(P, 'rats', "Drarayne's 100 gold is the leader's", paidL >= 100, `the leader +${paidL} gold`, lLabel);
  for (const m of P.members) {
    const now = await standingOf(S.c(m.label), P.faction);
    const want = m.label === lLabel ? (rep0[m.label].rep || 0) + 5 : rep0[m.label].rep;
    S.ok(P, 'rats', `guild reputation ${m.label}`, (now.rep || 0) === (want || 0) && now.rank === rep0[m.label].rank,
      `${P.faction} rank ${now.rank} rep ${now.rep} (was ${rep0[m.label].rank}/${rep0[m.label].rep}; want rep ${want}: ModPCFacRep 5 is the speaker's)`, m.label);
  }
  await allInto(S, P, 'rats', ['drarayne thelas', 'in_hlaalu_loaddoor_01'], FG_HALL, 'back to the guild');
}

// AFTER A FAILED BEAT, BACK ON SAFE GROUND (OT3-159, s995 on 833e1eaf). The rats beat ended with
// the third rat alive and the whole party in its storage; trade, downed and relog need only the
// hall, so they ran there: the rat bit the reviver 2.3 s into the hold (downed.revive_cancel
// clientCause "knocked", 04:48:22.791 "hit on peer: Generated:0x10 by rat_cave_fgrh"), the hold
// was never taken up again, the victim bled out -- "no downed.revived" and "+0 gold" were the
// rat's. A beat after a failure first waits for every member to stand (a down bleeds out within
// the longest bleed), then puts the party back in its hall (a SEAM, logged); what cannot be
// re-established throws a "not played: ..." the beat reports as its block.
const REGROUP_VIAS = ['in_hlaalu_loaddoor_01', 'drarayne thelas', 'barrel_02_ingred', RAT, BALMORA_CARAVANER, 'ex_hlaalu_striderport_01', 'eydis fire-eye', 'ajira', 'ranis athrys', CARAVANER];
const BLEED_MAX_MS = 180_000; // playtestRules: bleedOutSec = [180, 120, 60]
const UP_EXPR = '(function(){var d=JSON.parse(window.omw.state.downed||"{}");var b=String(window.omw.state.selfStats||"").split("/");return !d.self&&!(Number(b[0])<=0);})()';
// OT3-159 (playtest 5 on 644b6c49): who is down right now. Not only after a failed beat: the rats
// beat PASSED with p1-behind down (the third rat's bite), and the downed beat's duel then had a
// downed striker whose blow the server dropped ("attacker is downed").
async function downNow(S, P) {
  const labels = P.members.map((m) => m.label).filter((l) => !S.away.has(l) && S.clients.has(l));
  const { got } = await readEach(labels, async (l) => !(await S.c(l).eval(UP_EXPR)), 15_000);
  return labels.filter((l) => got[l] === true);
}
async function regroup(S, P, beatName) {
  const down = await downNow(S, P);
  const why = regroupWhy(P.dirty, down);
  if (!why) return;
  const spec = PLAY[P.id];
  if (down.length) S.soft(P, beatName, 'down', `${why}: waiting for the stand-up (a revive, or the bleed-out's respawn) before ${beatName}`);
  for (const m of P.members) {
    const stood = await S.c(m.label).waitFor(UP_EXPR, BLEED_MAX_MS + 20_000, `${m.label} is up`).then(() => true, () => false);
    if (!stood) throw new Error(`not played: ${m.label} is still down ${why} (no stand-up within the longest bleed)`);
  }
  const cells = await Promise.all(P.members.map((m) => cellOf(S.c(m.label)).catch(() => '?')));
  if (!cells.every((cell) => spec.hall.re.test(cell))) {
    S.soft(P, beatName, 'seam', `back into "${spec.hall.cell}" by PositionCell ${why} (from ${[...new Set(cells)].join(', ')})`);
    await Promise.all(P.members.map((m, i) => placeInto(S, m.label, REGROUP_VIAS, spec.hall, i, 8_000)));
  }
  P.dirty = null;
}

async function tradeBeat(S, P) {
  const { ctx } = S;
  await regroup(S, P, 'trade');
  const lLabel = P.members[0].label, pLabel = P.jobs.tradeWith;
  const L = lead(S, P), B = S.c(pLabel);
  for (const c of [L, B]) await closeWindows(ctx, c).catch(() => {});
  const b0 = { lg: await countOf(L, GOLD), lp: await countOf(L, POTION), bg: await countOf(B, GOLD), bp: await countOf(B, POTION) };
  await trade(ctx, L, B, acctName(ctx, lLabel), acctName(ctx, pLabel), [{ id: GOLD, n: 30 }], [{ id: POTION, n: 1 }]);
  await ctx.sleep(4_000);
  const b1 = { lg: await countOf(L, GOLD), lp: await countOf(L, POTION), bg: await countOf(B, GOLD), bp: await countOf(B, POTION) };
  S.ok(P, 'trade', `trade ${lLabel}`, b1.lg - b0.lg === -30 && b1.lp - b0.lp === 1, `gold ${b1.lg - b0.lg}, potion ${b1.lp - b0.lp} (want -30, +1)`, lLabel);
  S.ok(P, 'trade', `trade ${pLabel}`, b1.bg - b0.bg === 30 && b1.bp - b0.bp === -1, `gold ${b1.bg - b0.bg}, potion ${b1.bp - b0.bp} (want +30, -1)`, pLabel);
}

async function downedBeat(S, P) {
  const { ctx } = S;
  const { downed: vLabel, striker: sLabel, reviver: rLabel } = P.jobs;
  await regroup(S, P, 'downed');
  const v = S.c(vLabel), s = S.c(sLabel), r = S.c(rLabel);
  for (const c of [v, s, r]) await closeWindows(ctx, c).catch(() => {});
  const idV = Number(await v.eval('window.omw.state.playerId'));
  if (!(idV > 0)) throw new Error(`${vLabel} knows no player id`);
  // Three downs in downsWindowMin and the next death is a straight respawn, no down to revive
  // (core/downed.ts): wait for the window to let one go, or say why the beat is not played.
  const wait = downsWait(serverEvents(ctx, 'downed.down', idV).map((e) => e.t), Date.now());
  if (wait > 150_000) throw new Error(`not played: ${vLabel} was downed 3 times in the last 5 min (a failed beat's foe), the duel's down would be a straight respawn for another ${Math.round(wait / 1000)} s`);
  if (wait > 0) { S.soft(P, 'downed', 'wait', `${vLabel} was downed 3 times in the last 5 min: waiting ${Math.round(wait / 1000)} s for the window`); await ctx.sleep(wait + 1_000); }
  await s.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(String(${idV}))`, STEP, `${sLabel} puppets ${vLabel}`);
  // A downed striker's blow is dropped ("attacker is downed") and a downed victim cannot go down
  // again: regroup waited for everyone, so one down here is a new down -- say whose, not 60 s later.
  const still = await downNow(S, P);
  if (still.length) throw new Error(`not played: ${still.join(', ')} ${still.length > 1 ? 'are' : 'is'} down at the duel (${sLabel} strikes, ${vLabel} goes down, ${rLabel} revives)`);
  await duel(ctx, { a: v, b: s });
  const gold0 = await countOf(r, GOLD);
  await downA(ctx, { a: v, b: s, idA: idV }, { duel: false });
  S.ok(P, 'downed', `downed, not dead ${vLabel}`, true, `${sLabel}'s blow in a duel downed ${vLabel}`, vLabel);
  await bToBody(ctx, { a: v, b: r, idA: idV });
  const revived0 = serverEvents(ctx, 'downed.revived', idV).length;
  await r.keyHold(SPACE, 45_000, { until: () => serverEvents(ctx, 'downed.revived', idV).length > revived0 });
  await v.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !d.self;})()', STEP, `${vLabel} stood up (no downed overlay)`);
  const want = expectRevive(S.ledger, rLabel, vLabel, Date.now());
  const gold1 = await countUntil(ctx, r, GOLD, (n) => n >= gold0 + want, STEP);
  S.ok(P, 'downed', `revived ${vLabel}`, serverEvents(ctx, 'downed.revived', idV).length > revived0, `the server logged downed.revived for ${vLabel} after ${rLabel}'s hold`, vLabel);
  S.ok(P, 'downed', `revive gold ${rLabel}`, gold1 - gold0 === want, `the reviver +${gold1 - gold0} gold (want +${want}: REVIVE_GOLD once per pair per 10 min, under the daily cap)`, rLabel);
  if (!CFG.downed) S.soft(P, 'downed', 'config', 'downed is off');
  await ctx.sleep(4_000); // the protection window, before anything else touches the victim
}

async function relogBeat(S, P) {
  const { ctx } = S;
  await regroup(S, P, 'relog');
  const label = P.jobs.relog;
  const c = S.c(label);
  const b = { stage: await stageOf(c, P.quest), gold: await countOf(c, GOLD), cell: await cellOf(c), inF: await joined(c, P.faction) };
  scanClient(S, label);
  S.away.add(label); // its tab closes now: the other party's judges leave it out until c2 is in
  const c2 = await relogFresh(ctx, c, label, BOOT);
  S.clients.set(label, c2);
  S.away.delete(label);
  S.clientLine.set(label, 0);
  await checkRenderer(S, `${label}#relog`, c2);
  await c2.dismissTour().catch(() => {});
  await c2.waitFor(partySizeExpr(P.members.length), STEP, `${label} is in the party of ${P.members.length} again after the relog`).catch(() => {});
  const a = { stage: await stageOf(c2, P.quest), gold: await countOf(c2, GOLD), cell: await cellOf(c2), inF: await joined(c2, P.faction) };
  S.ok(P, 'relog', `relog journal ${label}`, (a.stage ?? null) === (b.stage ?? null), `${P.quest} ${a.stage ?? 'none'} (was ${b.stage ?? 'none'})`, label);
  S.ok(P, 'relog', `relog gold ${label}`, a.gold === b.gold, `gold ${a.gold} (was ${b.gold})`, label);
  S.ok(P, 'relog', `relog cell ${label}`, a.cell.toLowerCase() === b.cell.toLowerCase(), `in "${a.cell}" (logged out in "${b.cell}")`, label);
  S.ok(P, 'relog', `relog faction ${label}`, a.inF === b.inF, `${a.inF ? 'in' : 'not in'} ${P.faction} (was ${b.inF ? 'in' : 'not in'})`, label);
  S.ok(P, 'relog', `relog party ${label}`, await c2.eval(partySizeExpr(P.members.length)), `sees a party of ${P.members.length}`, label);
  await raisePool(c2).catch(() => {});
}

async function handIn(S, P) {
  const { ctx } = S;
  const spec = PLAY[P.id], lLabel = P.members[0].label, L = lead(S, P);
  if (P.id === 'p2') for (const s of SHROOMS) await handOver(ctx, L, s, 1, 'the four mushrooms Ajira asks for are not gathered on the Bitter Coast');
  const pot0 = await countOf(L, POTION);
  await creditedWrite(S, P, 'handin', lLabel, spec.hand.stage, () => converse(ctx, L, spec.hand.npc, spec.hand.steps));
  if (P.id === 'p2') {
    const pot1 = await countUntil(ctx, L, POTION, (n) => n >= pot0 + 4, STEP);
    S.ok(P, 'handin', "Ajira's potions are the leader's", pot1 - pot0 === 4, `the leader +${pot1 - pot0} ${POTION} (want +4)`, lLabel);
    for (const s of SHROOMS) S.ok(P, 'handin', `${s} handed in`, (await countOf(L, s)) === 0, `the leader holds ${await countOf(L, s)} ${s}`, lLabel);
  }
}

/** Everyone who never started the contract takes it now (an outside member joins first). */
async function notBlocked(S, P) {
  for (const m of P.members.filter((x) => x.role === 'outside' || x.role === 'fresh')) {
    const c = S.c(m.label);
    if (m.role === 'outside') {
      const how = await joinFaction(S, P, 'not-blocked', m.label);
      S.ok(P, 'not-blocked', `${m.label} could join ${P.faction}`, true, `joined by ${how === 'dialogue' ? 'real dialogue' : how}`, m.label);
    }
    const st = await stageOf(c, P.quest);
    if (st !== undefined) { S.ok(P, 'not-blocked', `${m.label} never on ${P.quest}`, false, `already at ${P.quest} ${st} before taking it: someone else's progress was written into this journal`, m.label); continue; }
    await takeContract(S, P, 'not-blocked', m.label);
    S.ok(P, 'not-blocked', `${m.label} took ${P.quest} after the party finished it`, (await stageOf(c, P.quest)) === S.stages[P.quest][0], `${P.quest} ${await stageOf(c, P.quest)}`, m.label);
  }
}

// ---------------------------------------------------------------- the session
async function bootParty(S, P) {
  for (const m of P.members) {
    S.phase[P.id] = 'setup';
    const c = await S.ctx.launchClient(m.label, '', BOOT);
    S.clients.set(m.label, c);
    await checkRenderer(S, m.label, c);
  }
}

async function playParty(S, P) {
  P.done = {};
  S.phase[P.id] = 'setup';
  await beat(S, P, 'setup', () => setup(S, P));
  await beat(S, P, 'party', () => formParty(S, P), { needs: ['setup'] });
  scanServer(S);
  S.phase[P.id] = 'play';
  await beat(S, P, 'coast', () => coast(S, P), { needs: ['party'] });
  if (P.id === 'p2') await beat(S, P, 'fight', () => wildFight(S, P), { needs: ['party'] });
  await beat(S, P, 'strider', () => strider(S, P), { needs: ['party'] });
  await beat(S, P, 'hall', () => intoHall(S, P), { needs: ['strider'] });
  await beat(S, P, 'join', () => leadJoins(S, P), { needs: ['hall'] });
  await beat(S, P, 'take', () => takeContract(S, P, 'take', P.members[0].label), { needs: ['join'] });
  if (P.id === 'p1') {
    await beat(S, P, 'house', () => house(S, P), { needs: ['take'] });
    await beat(S, P, 'rats', () => rats(S, P), { needs: ['house'] });
  }
  await beat(S, P, 'trade', () => tradeBeat(S, P), { needs: ['hall'] });
  if (CFG.downed) await beat(S, P, 'downed', () => downedBeat(S, P), { needs: ['hall'] });
  await beat(S, P, 'relog', () => relogBeat(S, P), { needs: ['hall'] });
  await beat(S, P, 'handin', () => handIn(S, P), { needs: P.id === 'p1' ? ['rats'] : ['take'] });
  if (P.members.some((m) => m.role === 'outside' || m.role === 'fresh')) await beat(S, P, 'not-blocked', () => notBlocked(S, P), { needs: ['handin'] });
}

/** The stage lists the server reads (the run's phase tables), else playtest.mjs's. */
function stageLists(S) {
  const dir = realTables();
  let table = null;
  try { if (dir && existsSync(join(dir, 'phase-quests.json'))) table = JSON.parse(readFileSync(join(dir, 'phase-quests.json'), 'utf8')); } catch { table = null; }
  for (const [q, def] of Object.entries(QUESTS)) {
    const live = table?.[q]?.stages;
    S.stages[q] = Array.isArray(live) && live.length ? live : def.stages;
    if (!Array.isArray(live)) S.soft(null, 'boot', 'tables', `no stage list for ${q} in the run's phase tables (${dir ?? 'none'}): using ${JSON.stringify(def.stages)}`);
    else if (JSON.stringify(live) !== JSON.stringify(def.stages)) S.soft(null, 'boot', 'tables', `${q}: the tables list ${JSON.stringify(live)}, playtest.mjs ${JSON.stringify(def.stages)} (the tables are used)`);
  }
}

function writeReport(S) {
  const r = S.report;
  r.finishedAt = new Date().toISOString();
  if (S.dropped) r.soft.push({ party: null, beat: null, kind: 'report', text: `${S.dropped} soft anomaly lines past the first 3000 were not kept` });
  if (CFG.downed) r.soft.push({ party: null, beat: null, kind: 'config', text: 'the downed/revive beat ran with [rules] downed = true; live (deploy/config.playtest.example.toml) has downed = false (OT3-406)' });
  r.verdict = verdict(r);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(r, null, 2) + NL);
  writeFileSync(join(OUT, 'report.html'), reportHtml(r));
  return r.verdict;
}

export default async function run(ctx) {
  if (!CFG.on) { ctx.log('SKIP: the playtest runs only with PLAYTEST_ON=1 (docs/MEASUREMENTS.md)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const S = newSession(ctx);
  ctx.log(`playtest: ${PLAN.map((p) => `${p.id} ${p.quest} [${p.members.map((m) => m.label).join(', ')}]`).join('; ')}; ${CFG.sequential ? 'one party after the other' : 'both parties at once'}; rules: ${S.report.rules}`);
  let fatal = null;
  try {
    S.report.gpu = gpuModeVerdict(process.env.SMOKE_GL);
    if (!S.report.gpu.ok) throw new Error(`the playtest runs on the GPU only: ${S.report.gpu.why}`);
    stageLists(S);
    const parties = PLAN.map((p) => ({ ...p, done: {} }));
    if (CFG.sequential) {
      for (const P of parties) {
        await bootParty(S, P);
        await playParty(S, P);
        for (const m of P.members) { scanClient(S, m.label); await S.clients.get(m.label)?.close?.(); S.clients.delete(m.label); }
      }
    } else {
      for (const P of parties) await bootParty(S, P);
      await Promise.all(parties.map((P) => playParty(S, P).catch((e) => S.block(P, 'party', 'party', `the party's play stopped: ${firstLines(e.message)}`))));
    }
  } catch (e) {
    fatal = e;
    S.block(null, S.report.beats.length ? 'session' : 'boot', 'session', firstLines(e.message));
  } finally {
    try { scanServer(S); for (const label of S.clients.keys()) scanClient(S, label); } catch { /* the report still goes out */ }
    const v = writeReport(S);
    ctx.log(`playtest report: ${join(OUT, 'report.html')} (${S.report.checks.length} checks, ${S.report.checks.filter((c) => !c.ok).length} failed; `
      + `${S.report.blocks.length} blocks; ${S.report.anomalies.filter((a) => a.hard).length} hard / ${S.report.anomalies.filter((a) => !a.hard).length} soft anomaly lines; ${S.report.soft.length} soft findings): ${v.pass ? 'PASS' : 'FAIL'}`);
    for (const s of S.report.soft.slice(0, 60)) ctx.log(`  soft ${s.party ?? ''}/${s.beat ?? ''} ${s.kind}: ${cut(s.text, 240)}`);
  }
  if (fatal && !S.report.verdict) throw fatal;
  const v = S.report.verdict;
  if (!v.pass) throw new Error(`the playtest found ${v.reasons.length} problem(s) (report.html has them all):${NL}${v.reasons.slice(0, 30).map((r) => `  - ${cut(r, 300)}`).join(NL)}`);
  ctx.log('PASS: every party credit, kill, fare, trade, revive, relog and coast check held; nobody blocked or kicked; no hard anomaly; every client on a GPU');
}
