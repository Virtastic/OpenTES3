// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Shared helpers for the per-character world scenarios (OT3-278: s206 onward). Library, not a
// scenario (leading underscore). Everything here reads the SERVER's side where it can: its
// structured log (one JSON object per line, server/src/log.ts), its /metrics, and the admin API.
import { execSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const RETAIL = existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'));
export const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const STEP = 30_000;
export const NL = String.fromCharCode(10);

// ---------------------------------------------------------------- the server's log
/** Every server log entry named `event` (e.g. 'phase.fork'), parsed, oldest first. */
export function srvEvents(ctx, event, n = 400_000) {
  const out = [];
  for (const line of String(ctx.serverLogTail(n)).split(NL)) {
    const at = line.indexOf('{');
    if (at < 0 || !line.includes(`"event":"${event}"`)) continue;
    try { out.push(JSON.parse(line.slice(at))); } catch { /* a torn line */ }
  }
  return out;
}
/** Waits until `pred(srvEvents(...))` is truthy; returns that value. */
export async function waitSrv(ctx, event, pred, timeoutMs, what) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const v = pred(srvEvents(ctx, event));
    if (v) return v;
    if (Date.now() > until) throw new Error(`timeout (${timeoutMs} ms) waiting for server ${event}: ${what}`);
    await ctx.sleep(500);
  }
}

/** OT3-278 diagnostic for a missing capture: did the server load the tables and re-key them into
 *  the world's content list? (Both are boot/hello lines, far above the FAIL's 40-line tail.) */
export function tablesNote(ctx) {
  const pick = (ev) => JSON.stringify(srvEvents(ctx, ev).at(-1) ?? null);
  return ` [tables: phase_refs=${pick('content_table.phase_refs')} phase_rekeyed=${pick('content_table.phase_rekeyed')}]`;
}

/** The sim peer's "[mp]" narration: a hand-started peer's stdout (ctx.peerLogTail) plus a
 *  server-managed peer's lines, which the server logs as simpeer.output (deduplicated: a line
 *  repeated verbatim is logged once). */
export function peerLines(ctx) {
  const own = String(ctx.peerLogTail ? ctx.peerLogTail(200_000) : '').split(NL);
  return own.concat(srvEvents(ctx, 'simpeer.output').map((e) => String(e.text ?? '')));
}

// ---------------------------------------------------------------- /metrics
export const METRICS_TOKEN = 'ot3-278-metrics';
export const METRICS_RULES = `\n[metrics]\nenabled = true\ntoken = "${METRICS_TOKEN}"\n`;
/** Sum of every sample of metric `name` whose label text matches `labelRe` (null = absent). */
export async function metric(ctx, name, labelRe = /.*/) {
  const r = await fetch(`http://127.0.0.1:${ctx.serverPort}/metrics`, { headers: { authorization: `Bearer ${METRICS_TOKEN}` } });
  if (!r.ok) return null;
  let sum = null;
  for (const l of (await r.text()).split(NL)) {
    if (l.startsWith('#')) continue;
    const m = /^([a-zA-Z_:][\w:]*)(\{[^}]*\})?\s+(\S+)/.exec(l);
    if (!m || m[1] !== name || !labelRe.test(m[2] ?? '')) continue;
    sum = (sum ?? 0) + Number(m[3]);
  }
  return sum;
}

// ---------------------------------------------------------------- phase tables
/** A phase-tables dir holding only the files given ({ 'phase-refs.json': {...} }). Lazily, from
 *  a serverEnv FUNCTION, so the full-suite import that only checks `standalone` writes nothing. */
export function tinyTables(files) {
  const dir = mkdtempSync(join(tmpdir(), 'ot3-278-tables-'));
  for (const [f, body] of Object.entries(files)) writeFileSync(join(dir, f), JSON.stringify(body));
  return dir;
}
let fullTables = null;
/** The scanner's real tables from play/mwdata (server/tools/build-phase-tables.sh, ~5 s), once
 *  per harness process; HARNESS_PHASE_TABLES (a dir) wins. Null without retail data. */
export function realTables() {
  if (process.env.HARNESS_PHASE_TABLES && process.env.HARNESS_PHASE_TABLES !== 'auto') return process.env.HARNESS_PHASE_TABLES;
  if (fullTables) return fullTables;
  if (!RETAIL) return null;
  const out = mkdtempSync(join(tmpdir(), 'ot3-278-real-tables-'));
  execSync(`sh ${JSON.stringify(join(ROOT, 'server', 'tools', 'build-phase-tables.sh'))} ${JSON.stringify(join(ROOT, 'play', 'mwdata'))} ${JSON.stringify(out)}`, { stdio: 'inherit' });
  fullTables = out;
  return out;
}

// ---------------------------------------------------------------- Seyda Neen (-2,-9), Morrowind.esm
// Content refs as the scanner keys them (`ref`: phase-refs.json "c:<refnum>:<file index>", for
// tables a scenario writes) and as the wire, the server's log and the facts name them (`key`).
// They differ (OT3-278): the engine's content list starts with builtin.omwscripts, so
// Morrowind.esm is file 0 to the scanner and contentFile 1 everywhere else; the server re-keys
// the tables into the world's list (ContentTable.adoptContentList).
export const SEYDA = '-2,-9';
/** OT3-278 (editions): a content ref by record id + cell instead of a hard-coded key, from the
 *  real tables (phase-refs.json: phase-relevant refs only). `ref` = the scanner's key, `key` =
 *  the wire's (the scanner's file index + `offset`, 1 = builtin.omwscripts before the masters).
 *  Null without tables or when the record has no phase-relevant ref in that cell; throws when it
 *  has several (pass `nth`). */
export function resolveRef(recordId, cellKey, { tables = realTables(), offset = 1, nth } = {}) {
  if (!tables) return null;
  const refs = JSON.parse(readFileSync(join(tables, 'phase-refs.json'), 'utf8'));
  const cell = Object.entries(refs).find(([c]) => c.toLowerCase() === String(cellKey).toLowerCase())?.[1] ?? {};
  const hits = Object.entries(cell).filter(([, row]) => String(row?.id ?? '').toLowerCase() === String(recordId).toLowerCase()).map(([k]) => k).sort();
  if (hits.length > 1 && nth === undefined) throw new Error(`resolveRef ${recordId} in ${cellKey}: ${hits.length} refs (${hits.join(', ')}); pass nth`);
  const ref = hits[nth ?? 0];
  if (!ref) return null;
  const [, num, idx] = /^c:(\d+):(\d+)$/.exec(ref) ?? [];
  return { ref, key: num !== undefined ? `c:${num}:${Number(idx) + offset}` : ref };
}
/** OT3-278 (editions): fail a retail scenario early when the constants below are not this data's. */
export function checkVanillaRefs() {
  for (const r of [VODUNIUS, FARGOTH]) {
    const got = resolveRef(r.id, SEYDA);
    if (got && got.ref !== r.ref) throw new Error(`unsupported data edition: ${r.id} is ${got.ref} in these tables, the scenarios expect ${r.ref}`);
  }
}
export const VODUNIUS = { id: 'vodunius nuccius', ref: 'c:128962:0', key: 'c:128962:1', quest: 'ms_nuccius', stage: 100 };
export const FARGOTH = { id: 'fargoth', ref: 'c:128964:0', key: 'c:128964:1' };
// Peaceful unique townsfolk no quest names (Fight 30-40, not Respawn-flagged): a player's blow
// FORKS (forkrule.lua). In order of preference; none is a guard or behind a counter.
export const PEACEFUL = ['darvame hleran', 'eldafire', 'erene llenim', 'teleri helvi', 'indrele rathryon'];
/** OT3-907: IS A SHARED GUARD A WITNESS OF A BLOW STRUCK HERE? The engine looks for witnesses
 *  within fAlarmRadius (2000) of the CRIMINAL (mechanicsmanagerimp.cpp commitCrime), in 3D; a
 *  scene that means to show "the shared guard did not report it" needs a guard that close to the
 *  victim and to the striker. `guard`, `victim`, `me` are probe rows / a pose ({x, y, z}).
 *  Returns the two distances, `ok`, and, when not ok, `fetchTo`: a spot `near` u from the guard
 *  on the victim's side, at the guard's height, to bring the victim to (Seyda Neen's guards and
 *  peaceful townsfolk all Wander 2000 u, so no placement keeps a guard near anyone). */
export function witnessScene(guard, victim, me, { sight = 2_000, near = 150 } = {}) {
  const d3 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, (p.z ?? 0) - (q.z ?? 0));
  if (!guard || guard.dead || !victim) return { ok: false, toVictim: Infinity, toMe: Infinity, fetchTo: null };
  const toVictim = d3(guard, victim);
  const toMe = me ? d3(guard, me) : toVictim;
  const ok = toVictim < sight && toMe < sight;
  if (ok) return { ok, toVictim, toMe, fetchTo: null };
  const flat = Math.hypot(victim.x - guard.x, victim.y - guard.y);
  const [ux, uy] = flat > 1 ? [(victim.x - guard.x) / flat, (victim.y - guard.y) / flat] : [1, 0];
  return { ok, toVictim, toMe, fetchTo: { x: Math.round(guard.x + ux * near), y: Math.round(guard.y + uy * near), z: Math.round(guard.z ?? 0) } };
}
/** OT3-908: DID THE CHARACTER REALLY LEAVE `from`? `samples` are [{t, cell}] readings of
 *  omw.state.cell, oldest first. True only when the trailing run of readings that are not `from`
 *  (and not empty) has lasted `settleMs`, and, with `exterior`, the last one is an exterior key
 *  ("x,y"). A single reading off `from` is not a walk out: on f8a771dc A died in the shop at the
 *  very moment of door:enter, the client read "-2,-9" for a moment, and the respawn "where they
 *  fell" put A back in the shop, where s654 then waited 120 s for a guard. */
export function walkedOut(samples, from, { settleMs = 5_000, exterior = true } = {}) {
  const want = String(from ?? '').toLowerCase();
  const list = Array.isArray(samples) ? samples : [];
  let start = null;
  for (const s of list) {
    const cell = String(s?.cell ?? '').toLowerCase();
    if (!cell || cell === want) start = null;
    else if (start === null) start = Number(s.t);
  }
  const last = list.length ? String(list[list.length - 1]?.cell ?? '').toLowerCase() : '';
  if (start === null || !last) return false;
  if (exterior && !/^-?\d+,-?\d+$/.test(last)) return false;
  return Number(list[list.length - 1].t) - start >= settleMs;
}
// Hostile unique (Fight 83, not Respawn, no quest): a SHARED death that stands again after 72 h.
export const SHARED_MARK = 'mudcrab';

// ---------------------------------------------------------------- client probes
export const probeAll = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
export const rowOf = async (c, rec) => (await probeAll(c))[rec] ?? null;
export const deadExpr = (rec) => `((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]||{}).dead === true)`;
/** Not on this screen any more: absent from the active actors (disabled / hidden by a fact). An empty list is no proof of it: a page that has not
 *  drawn the cell yet, or stands between two, shows nobody. So others are in it, or the person is listed as disabled here (alone in a room). */
export const goneExpr = (rec) => `(function(){var s=window.omw.state,p=JSON.parse(s.actorProbe||"{}"),r=${JSON.stringify(rec)};return !p[r]&&(Object.keys(p).length>0||!!JSON.parse(s.actorProbeOff||"{}")[r]);})()`;
/** Killed on this screen: a corpse, or already hidden by the viewer's `dead` fact (a fork's end
 *  writes it, and the fact delta can take the body away before a probe tick sees the corpse). */
export const deadOrGoneExpr = (rec) => `((${deadExpr(rec)}) || (${goneExpr(rec)}))`;
/** OT3-278: DISABLED on this screen (not merely absent): out of the active actors and listed as a
 *  disabled content actor of the player's cell (actorProbeOff, test builds). */
export const disabledExpr = (rec) => `(${goneExpr(rec)} && ((JSON.parse(window.omw.state.actorProbeOff||"{}")[${JSON.stringify(rec)}]||{}).enabled === false))`;
export const standingExpr = (rec) => `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}];return !!r&&r.dead!==true;})()`;
export const killTally = async (c) => {
  const m = String(await c.eval('window.omw.state.killCountOf||""')).match(/^(.*)=(\d+)$/);
  return m ? { rec: m[1].toLowerCase(), n: Number(m[2]) } : null;
};

/** Both clients in Seyda Neen with the peer holding it and the cell's actors puppeted. */
export async function seydaPair(ctx, names = ['pw-a', 'pw-b']) {
  const a = await ctx.launchClient(names[0], '', BOOT);
  const b = await ctx.launchClient(names[1], '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors (the peer holds Seyda Neen)`);
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, `${c.name}: the cell has a holder`);
  }
  return [a, b];
}

/** The first of `list` both clients see standing, alone of its record in the cell. */
export async function pickShared(ctx, clients, list, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  let probes = [];
  for (;;) {
    probes = await Promise.all(clients.map(probeAll));
    const hit = list.find((r) => probes.every((p) => p[r] && !p[r].dead && (p[r].n ?? 1) === 1));
    if (hit) return hit;
    if (Date.now() > until) throw new Error(`none of ${JSON.stringify(list)} stands for every client: ${JSON.stringify(probes.map((p) => Object.keys(p)))}`);
    await ctx.sleep(2_000);
  }
}

/** Hits `rec` from `c` (hitn: relay hook) until `doneExpr` holds on `c` or the budget runs out. */
export async function hitUntil(ctx, c, rec, doneExpr, { dmg = 60, every = 1_500, budgetMs = 90_000 } = {}) {
  const until = Date.now() + budgetMs;
  let n = 0;
  while (Date.now() < until) {
    if (await c.eval(doneExpr)) return n;
    await c.cmd(`hitn:${rec}:${dmg}`);
    n++;
    await ctx.sleep(every);
  }
  return (await c.eval(doneExpr)) ? n : -1;
}

// OT3-756: A KILL THE STRIKER MAY NEVER SEE AS A CORPSE. A private kill of a story actor with quest
// loot leaves the striker's screen about 1 s after the death (OT3-758: the server pays the loot and
// hides the copy's body); the probe lists only enabled actors, every 0.5 s, and hitUntil looks
// every 1.5 s, so the row usually goes straight from alive to absent and deadExpr never holds
// (s460 on 468af73c: the kill missed, 180 s of "no victim" blows, a murder bounty left standing).
/** Killed on this screen as its STRIKER saw it: a corpse, or absent after this page saw it alive
 *  (the page remembers, window.__omwSeenAlive). Absent before it was ever seen is NOT a kill. A
 *  bystander's "does not see the death" checks keep deadExpr / standingExpr. */
export const killedExpr = (rec) => `(function(){var k=${JSON.stringify(rec)};`
  + 'var r=JSON.parse(window.omw.state.actorProbe||"{}")[k];var s=(window.__omwSeenAlive=window.__omwSeenAlive||{});'
  + 'if(r&&r.dead===true)return true;if(r){s[k]=true;return false;}return s[k]===true;})()';
/** The server-side marks a private kill's proof is read after (privateKillProof). */
export const killMarks = (ctx) => ({ hidden: srvEvents(ctx, 'phase.private_corpse_hidden').length, paid: srvEvents(ctx, 'quest.corpse_loot').length,
  copied: srvEvents(ctx, 'phase.phase_copy_death').length, fell: srvEvents(ctx, 'phase.fork_killed').length, granted: srvEvents(ctx, 'quest.ondeath_grant').length });
/** hitUntil to killedExpr, the page's memory of `rec` reset first. Returns { n, how, marks }: n the
 *  blows (-1 = never killed), how 'corpse' (seen dead) or 'gone' (seen alive, then absent), and
 *  the server marks taken before the first blow, for privateKillProof. */
export async function killUntil(ctx, c, rec, opts = {}) {
  const marks = killMarks(ctx);
  // cd895b59 (diag/s713.md, s718.md): THE STRIKER'S OWN DEATH IS NOT A KILL. A striker killed and
  // respawned elsewhere stops seeing the actor, and "seen alive, then gone" read as a kill
  // (s713: B died to warchief 2; s718: A died to Almalexia). 'gone' counts only when the striker
  // is still in the cell it started in and no player.death names it since; otherwise n = -1,
  // how 'striker left', and `why` says what happened.
  const cellOfC = async () => String(await c.eval('window.omw.state.cell||""')).toLowerCase();
  const deathsOfC = () => srvEvents(ctx, 'player.death').filter((e) => e.name === c.name).length;
  const cell0 = await cellOfC(), deaths0 = deathsOfC();
  await c.eval(`(function(){var s=(window.__omwSeenAlive=window.__omwSeenAlive||{});delete s[${JSON.stringify(rec)}];return 1;})()`);
  const n = await hitUntil(ctx, c, rec, killedExpr(rec), opts);
  let how = n < 0 ? 'missed' : (await c.eval(deadExpr(rec))) ? 'corpse' : 'gone';
  if (how === 'gone') {
    const [cell1, died] = [await cellOfC(), deathsOfC() - deaths0];
    if (cell1 !== cell0 || died > 0) {
      const why = `${c.name} ${died > 0 ? `died ${died}x` : 'did not die'} and is in "${cell1}" (started in "${cell0}"): ${rec} went from its screen with it, not by a kill`;
      ctx.log(`  killUntil ${rec}: ${why}`);
      return { n: -1, how: 'striker left', why, marks };
    }
  }
  return { n, how, marks };
}
/** A "gone" is a kill only with a witness: the server hid the private corpse from `c`
 *  (phase.private_corpse_hidden naming c), wrote the death of a copy only c's world holds as c's
 *  (phase.phase_copy_death naming c), paid `c` the body's quest loot (quest.corpse_loot
 *  naming c, `item` when given), granted `c` the OnDeath of `rec`'s private death (quest.ondeath_grant), or `item` is in c's pack. Resolves with what it found; throws
 *  naming everything it looked at. */
export async function privateKillProof(ctx, c, rec, marks, { item = null, timeoutMs = 30_000 } = {}) {
  const until = Date.now() + timeoutMs;
  let held = 0;
  for (;;) {
    const hidden = srvEvents(ctx, 'phase.private_corpse_hidden').slice(marks.hidden).find((e) => (e.viewers ?? []).includes(c.name));
    const paid = srvEvents(ctx, 'quest.corpse_loot').slice(marks.paid)
      .find((e) => e.name === c.name && (!item || String(e.item).toLowerCase() === item.toLowerCase()));
    // OT3-1602 (s1263 on bada13b8, WebGPU): a copy only the striker's world holds (Farvyn Oreyn, enabled
    // by A's statue; his fight not forkable) dies as the striker's `dead` fact (phase.phase_copy_death):
    // the body is shown, then hidden DEATH_SHOW_MS later by the fact's delta, not by hideCorpseFor. A
    // probe tick that missed the corpse read 'gone' and waited 30 s for a line this path never writes.
    const copied = srvEvents(ctx, 'phase.phase_copy_death').slice(marks.copied ?? 0)
      .find((e) => String(e.recordId ?? '').toLowerCase() === rec.toLowerCase() && (e.names ?? []).includes(c.name));
    // Dagoth Ur's first form (s2059 on 109ab210, 24 December): his own OnDeath takes the body away within the second and it holds
    // nothing, so neither line above is ever written. The fight's death of `rec`, and in the same cell the grant of its OnDeath to `c`.
    const fell = srvEvents(ctx, 'phase.fork_killed').slice(marks.fell ?? Infinity).find((e) => String(e.refId ?? '').toLowerCase() === rec.toLowerCase());
    const granted = fell && srvEvents(ctx, 'quest.ondeath_grant').slice(marks.granted ?? Infinity).find((e) => e.cellKey === fell.cellKey && Math.abs(Date.parse(e.ts) - Date.parse(fell.ts)) < 1_000 && (e.to ?? []).includes(c.name));
    if (hidden || paid || copied || granted) return { hidden: hidden ?? null, paid: paid ?? null, ...(copied ? { copied } : {}), ...(granted ? { granted } : {}) };
    if (item) {
      await c.eval('window.omw.state.count = null; 1');
      await c.cmd(`count:${item}`);
      await c.waitFor("typeof window.omw.state.count === 'string'", 15_000, `${c.name} reported its count of ${item}`).catch(() => {});
      held = Number(await c.eval('window.omw.state.count')) || 0;
      if (held > 0) return { held };
    }
    if (Date.now() > until) {
      throw new Error(`${rec} left ${c.name}'s screen but nothing says ${c.name} killed it: no phase.private_corpse_hidden naming ${c.name}, `
        + `no quest.corpse_loot naming ${c.name}${item ? ` for ${item}` : ''}, no phase.phase_copy_death naming ${c.name}${item ? `, ${held} ${item} in the pack` : ''} (it may have walked out of range or been hidden by something else)`);
    }
    await ctx.sleep(1_000);
  }
}

/** Relog the way s203 does: the tab closed, the same account back in. `puppets: false` when the
 *  cell may hold no actor this character can see (s660: the palace's only NPC is the one this
 *  character killed, so the peer streams nothing to it and puppetedActors stays 0, correctly). */
export async function relog(ctx, c, label, boot = BOOT, { puppets = true } = {}) {
  c.close();
  await ctx.sleep(3_000);
  const c2 = await ctx.launchClient(label, '', boot);
  await c2.waitFor('window.omw.state.restored === "1"', 120_000, `${label} rejoin restore applied`);
  if (puppets) await c2.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${label} puppets the cell actors again`);
  return c2;
}

// ---------------------------------------------------------------- party (s198's handshake)
export const acctName = (ctx, label) => `${label}-${ctx.runId}`;
/** `lead` invites each of `others` (by their launch label) and they accept. */
/** `size`: the party's size afterwards (a late joiner invited into a party that already has members). */
export async function partyUp(ctx, lead, others, size = others.length + 1) {
  for (const [x, label] of others) {
    await lead.eval("window.omw.state.socialResult = ''; 'cleared'");
    await lead.cmd(`social:PartyInvite:${acctName(ctx, label)}`);
    await lead.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, STEP, `the invite to ${label} was answered`);
    const res = JSON.parse(await lead.eval('window.omw.state.socialResult'));
    if (!res.ok) throw new Error(`PartyInvite ${label} refused: ${res.detail}`);
    await x.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, STEP, `${label} got the invite`);
    const from = JSON.parse(await x.eval("window.omw.state.partyInvites||'[]'"))[0].acct;
    await x.cmd(`social:PartyAccept:${from}`);
  }
  const n = size;
  for (const x of [lead, ...others.map(([c]) => c)]) {
    await x.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === ${n}`, STEP, `${x.name} sees a party of ${n}`);
  }
}
/** The party member's account key as PartyState lists it (by display name). */
export async function memberAcct(c, displayName) {
  const p = JSON.parse(await c.eval("window.omw.state.party||'{}'"));
  const m = (p.members || []).find((x) => String(x.name).toLowerCase() === displayName.toLowerCase());
  return m ? m.acct : null;
}

// ---------------------------------------------------------------- staff (admin API, s93's route)
/** First-run owner on this server's own admin API (loopback needs no setup key); the token. A server takes one owner only: asked a second time in a run, the same token. */
const owners = new Map();
export async function ownerToken(ctx) {
  const mine = `${ctx.runId} ${ctx.serverPort}`;
  if (owners.has(mine)) return owners.get(mine);
  const base = `http://127.0.0.1:${ctx.serverPort}/admin/api`;
  const r = await fetch(`${base}/setup/owner`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: `owner-${ctx.runId}@example.com`, password: 'a-long-enough-passphrase' }) });
  if (r.status !== 200) throw new Error(`owner creation on the admin API answered ${r.status}: ${await r.text()}`);
  owners.set(mine, (await r.json()).token);
  return owners.get(mine);
}
/** One console line through POST /admin/api/command (the one door operator commands use). */
export async function staffCommand(ctx, token, line) {
  const r = await fetch(`http://127.0.0.1:${ctx.serverPort}/admin/api/command`, { method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ line }) });
  const body = await r.json().catch(() => ({}));
  return { status: r.status, ...body };
}
/** GET /admin/api/facts?who= -- a character's facts as the dashboard lists them. */
export async function factsOf(ctx, token, who) {
  const r = await fetch(`http://127.0.0.1:${ctx.serverPort}/admin/api/facts?who=${encodeURIComponent(who)}`,
    { headers: { authorization: `Bearer ${token}` } });
  return r.ok ? r.json() : { error: `HTTP ${r.status}` };
}
/** True when `facts` (factsOf's answer) holds a fact of kind `t` on `refKey` in `cellKey`. */
export function hasFact(facts, cellKey, refKey, t) {
  const s = JSON.stringify(facts ?? {});
  // Shape-tolerant: the listing nests cells -> facts; match the triple anywhere in it.
  for (const c of (facts?.cells ?? [])) {
    if (c.cellKey !== cellKey) continue;
    for (const f of (c.facts ?? [])) if (f.refKey === refKey && (!t || f.fact?.t === t)) return true;
  }
  return t ? false : s.includes(refKey);
}

// ---------------------------------------------------------------- [sharing] scriptClasses (OT3-282)
// The switch is OFF in config.default.toml; these scenarios turn it on for their own server and
// hand it the scanner's real script-class table (script-classes.json), without which the switch
// does nothing ("no table in the image = every engine runs every script").
export const SCRIPT_CLASSES_RULES = '\n[sharing]\nscriptClasses = true\n';
export const scriptClassesEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
/** The client logged the class table it applied ("[mp] script classes: N world ..."). */
export async function waitClasses(c, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const l = c.logMatches(/\[mp\] script classes: \d+ world/);
    if (l.length) return l[l.length - 1];
    if (Date.now() > until) throw new Error(`${c.name} never applied a script-class table: is [sharing] scriptClasses on and script-classes.json in OMW_PHASE_TABLES?`);
    await new Promise((r) => setTimeout(r, 500));
  }
}
