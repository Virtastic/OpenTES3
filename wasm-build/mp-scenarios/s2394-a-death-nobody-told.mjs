// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2394: A DEATH NOBODY TOLD (OT3-3518, finding 2600). A character falls while its page hears nothing. That is a death like any other: "You have died.", the wait that began with the
// fall, one line for whoever stands there, one respawn. Two friends in Arrille's Tradehouse; [rules] downed = false, the wait is 120 s here so that a login falls into it.
//   260001  A's line is silent both ways and not closed. B wins their duel meanwhile. Then the line drops and the same page is back.
//   260002  Hrisskar hits A, A's page is closed, and the body that stays behind for some seconds is killed. Then A logs in.
//   260003  A record from before: 0 health and no wait on it. Its owner logs in alive, and for 40 s nothing dies again.
// CONTROL, 260001 and 260002 on images without the mend (server) must be red: "stands there with N health and nobody said a word". 260003 holds there too; it guards the mend, not the fault.
// 260002 is NOT JUDGED when Hrisskar was too quick or too slow twice (each time with two new characters): only `combat.logout_death` in the server's log says that the body was killed.
// SEAMS (logged): the silent line, the duel's last blow by hitp:, the start of the fight by a script's line, A's health brought low before the page is closed, the old record written while the
// server is down. PLAYED: the falls, the way back in, the wait, the respawn.
// THE MEND IS ON ot3-jan-walk: until it is in this tree 260001 and 260002 are played only when named, S2394_ONLY=260001,260002.
// RETAIL DATA, managed peer, TEST_HOOKS. About 14 minutes. Unrun at commit time. Pinned by server/test/s2394plan.test.ts.
import { join } from 'node:path';
import { rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { STEP } from './_journey.mjs';
import { duel } from './_downed.mjs';
import { snapTo } from './_dayone.mjs';
import { fallSilent, sameBack } from './_deadline.mjs';
import { seam } from './_trib.mjs';
import { loseHealth } from './_orders.mjs';
import { Unjudged, hurtWithin, inTree, ofPlayer, players, recordOf, runParts, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const WAIT_S = 120;
export const serverRules = `
[rules]
pvp = true
downed = false
respawnDelaySeconds = ${WAIT_S}
`;
export const CELL = "Seyda Neen, Arrille's Tradehouse", FIGHTER = 'hrisskar flat-foot', SCRIPT = 'matchmakefons';
export const CLAIMS = {
  260001: 'whoever falls while the line is silent takes the death when the line is back, once',
  260002: 'whoever is killed after the page was closed takes the death at the next login, once',
  260003: 'an old record at 0 health is no death',
};
const MEND = ['server/src/core/deathwait.ts', 'noteHealth(doc: HealthDoc, hp: number): void {'];
export const NEEDS = { 260001: MEND, 260002: MEND };
export const { ORDER, EXTRA } = inTree([260001, 260002, 260003], NEEDS);
export const LIMIT_MS = { 260001: 12 * 60_000, 260002: 17 * 60_000, 260003: 9 * 60_000 };
const LINES = /deathwait\.|player\.death|respawn\.|combat\.logout|pvp\.duel|conn\.close/;
export const LOOKS = { 260001: [[], [], LINES], 260002: [[], [FIGHTER], LINES], 260003: [[], [], LINES] };
export const WATCH_MS = 40_000;

/** What is wrong with the way a fall came out, or null. `waited`: the page showed the wait; `late`: the wait was over before the page was back, so it may have shown nothing;
 *  `told`, `deaths`, `respawns`: the server's lines for this fall (player.death, deathwait.end); `early`: seconds the respawn came before the end of the stored wait. */
export function judgeFall({ waited, late, health, told, deaths, respawns, early, up }) {
  if (!waited && !told) return `stands there with ${health} health and nobody said a word of a death`;
  if (!waited && !late) return 'the server knew of the death and the page never showed the wait';
  if (waited && health > 0) return `"You have died." over a body on its feet (${health} health)`;
  if (deaths !== 1) return `one fall and ${deaths} deaths in the server's log`;
  if (respawns !== 1) return `one fall and ${respawns} respawns`;
  if (early > 2) return `up again ${Math.round(early)} s before the wait was over`;
  return up ? null : 'the respawn was sent and the body did not get up';
}
/** The same for the record from before. `lines`: the names of the server's lines about a death since the login. */
export function judgeOld({ lines, waited, low }) {
  if (waited || lines.length) return `a death was made of an old record (${waited ? 'the page waits' : lines.join(', ')})`;
  return low > 0 ? null : `not alive after the login (${low} health)`;
}

const WAITING = 'JSON.parse(window.omw.state.deathWait||"{}").waiting === true';
const hpOf = async (c) => Number(await c.eval('Number(window.omw.state.hp||"0")'));
const waits = async (c) => await c.eval(WAITING) === true;
const linesOf = (ctx, event, name) => srvEvents(ctx, event, 1e9).filter((e) => e.name === name);
const idOf = async (c) => Number(await c.eval('window.omw.state.playerId'));
/** How often B's chat says that `name` fell. */
const readBy = async (b, name) => String(await b.eval('String(window.omw.state.chatLog||"")')).split(`${name} has fallen`).length - 1;

/** The page `a` is back in the world after a fall it knows nothing of (`fell`: the stored record at the fall). A line for A and one for B, who stood there. */
async function comesOut(ctx, P, n, a, b, fell, deaths0, ends0) {
  const w = fell?.deathWait, late = w ? Date.now() > w.until - 2_000 : false; // an old server stores no wait
  const waited = !!await until(ctx, () => waits(a), 20_000, 200);
  const drawn = String(await a.eval('window.omw.state.deathWaitDrawn||""'));
  if (waited) await until(ctx, async () => (await hpOf(a)) <= 0 || !(await waits(a)), 10_000, 200);
  const seen = { waited, late, health: waited && !(await waits(a)) ? 0 : await hpOf(a), told: linesOf(ctx, 'deathwait.untold', a.name).length > 0, deaths: 0, respawns: 0, early: 0, up: false };
  // The end of a wait, not respawn.sent: the server answers a page that says the same death again just after the respawn with one more of those, and that is no second death (finding 722).
  const sent = () => linesOf(ctx, 'deathwait.end', a.name).slice(ends0);
  if (waited || seen.told) {
    ctx.log(`   ${a.name} reads ${drawn || 'nothing yet'}; the wait goes on until ${w ? new Date(w.until).toISOString() : '? (the record had none)'}`);
    seen.up = !!await until(ctx, async () => sent().length > 0 && !(await waits(a)) && (await hpOf(a)) > 0, (WAIT_S + 40) * 1000);
    await ctx.sleep(15_000); // a second one of either would come now
    seen.up &&= (await hpOf(a)) > 0;
    seen.early = w && sent()[0] ? (w.until - Date.parse(sent()[0].ts)) / 1000 : 0;
  }
  seen.deaths = linesOf(ctx, 'player.death', a.name).length - deaths0;
  seen.respawns = sent().length;
  ctx.log(`   what came of the fall: ${JSON.stringify(seen)}`);
  ofPlayer(ctx, P, n, a, judgeFall(seen), `one death, ${waited ? 'the wait seen' : 'the wait was over before the page was back'}, one respawn`);
  const read = await readBy(b, a.name);
  ofPlayer(ctx, P, n, b, read === 1 ? null : `read ${read} times that ${a.name} has fallen, not once`, 'one line of it');
}

export const PARTS = {
  260001: async (ctx, P) => {
    let deaths0 = 0, ends0 = 0, fell;
    const { cs: [a, b] } = await P.setup('two friends in the tradehouse', async () => {
      const r = await players(ctx, P, 'silent', CELL);
      await r.cs[1].waitFor('window.omw.state.pvp === "true"', STEP, 'pvp is on');
      await r.cs[0].waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 120_000, 'the simulator reports the health');
      return r;
    });
    const id0 = await idOf(a);
    await P.setup('A falls on a silent line', async () => {
      await duel(ctx, { a, b });
      deaths0 = linesOf(ctx, 'player.death', a.name).length;
      ends0 = linesOf(ctx, 'deathwait.end', a.name).length;
      seam(ctx, a, 'the line is silent both ways; the socket stays open');
      await fallSilent(a);
      await b.cmd(`hitp:${id0}:500`);
      fell = await recordOf(ctx, a.name, (d) => d.stats?.dynamic?.hp?.c <= 0, 25_000);
      if (!fell) throw new Unjudged('the simulator never reported the fall');
      if (await waits(a) || (await hpOf(a)) <= 0) throw new Unjudged('the page knows of its death: the line was not silent');
      ctx.log(`   the record: ${JSON.stringify({ hp: fell.stats.dynamic.hp, deathWait: fell.deathWait ?? null })}; the page still has ${await hpOf(a)} health`);
    });
    await P.setup('the same page is back', async () => {
      const how = await sameBack(a, id0);
      if (how !== 'resume') throw new Unjudged(`A came back by "${how}", not as the same page`);
    });
    await comesOut(ctx, P, 260001, a, b, fell, deaths0, ends0);
  },

  260002: async (ctx, P) => {
    let why = '';
    for (let round = 1; round <= 2; round++) {
      const { cs: [a, b], boot } = await P.setup(`round ${round}: two friends in the tradehouse`, async () => {
        const r = await players(ctx, P, `body${round}`, CELL);
        await r.cs[0].waitFor(standingExpr(FIGHTER), 120_000, `A sees ${FIGHTER}`);
        await r.cs[0].waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 120_000, 'the simulator reports the health');
        return r;
      });
      const fell = await P.setup(`round ${round}: the body left behind is killed`, async () => {
        const at = await rowOf(a, FIGHTER);
        await snapTo(ctx, a, { x: at.x + 90, y: at.y, z: at.z }, { what: `beside ${FIGHTER}` });
        seam(ctx, a, `${SCRIPT}: ${FIGHTER}->StartCombat Player`);
        await a.cmd(`mwscriptas:${SCRIPT}:${FIGHTER}:StartCombat Player`);
        if (!await hurtWithin(ctx, a, 60_000)) { why = `${FIGHTER} did not touch A in a minute`; return undefined; }
        if (!await loseHealth(ctx, a, 'arrille', 4)) { why = `the simulator never had A at 4 health (${await a.eval('window.omw.state.selfStats')})`; return undefined; }
        if (await waits(a) || linesOf(ctx, 'player.death', a.name).length) { why = 'A fell before the page was closed'; return undefined; }
        P.off(a);
        a.close();
        if (!await until(ctx, () => linesOf(ctx, 'combat.logout_death', a.name).length > 0, 25_000)) { why = 'the body that stayed was not killed in its seconds'; return undefined; }
        return await recordOf(ctx, a.name, (d) => d.stats?.dynamic?.hp?.c <= 0, 10_000);
      });
      if (!fell) {
        ctx.log(`   round ${round} proves nothing: ${why || 'no 0 in the record after the body was killed'}`);
        for (const c of [a, b]) { P.off(c); c.close(); }
        continue;
      }
      const deaths0 = linesOf(ctx, 'player.death', a.name).length;
      ctx.log(`   the record: ${JSON.stringify({ hp: fell.stats.dynamic.hp, deathWait: fell.deathWait ?? null })}`);
      const a2 = await P.setup('A logs in', async () => { const c = await ctx.launchClient(`body${round}-a`, '', boot); P.on(c); return c; });
      await comesOut(ctx, P, 260002, a2, b, fell, deaths0, linesOf(ctx, 'deathwait.end', a.name).length);
      return;
    }
    throw new Unjudged(`twice no body killed after its page was closed: ${why}`);
  },

  260003: async (ctx, P) => {
    const { cs: [a], boot } = await P.setup('somebody in the tradehouse', () => players(ctx, P, 'old', CELL, 1));
    await P.setup('the record of an older version', async () => {
      await ctx.sleep(6_000); // its health is in the record
      P.off(a);
      a.close();
      await ctx.sleep(3_000);
      const stops = srvEvents(ctx, 'server.stop', 1e9).length, back = ctx.serverRestart({ downMs: 15_000 });
      back.catch(() => {});
      await until(ctx, () => srvEvents(ctx, 'server.stop', 1e9).length > stops, 60_000);
      await ctx.sleep(6_000); // its last writes
      await writeOld(ctx, a.name);
      ctx.log('SEAM: 0 health and no wait written into the record while the server was down');
      await back;
      const d = await recordOf(ctx, a.name);
      if (!d || d.stats.dynamic.hp.c !== 0 || d.deathWait !== undefined) throw new Unjudged('the record did not stay as written');
    });
    const from = Date.now(), since = (ev) => srvEvents(ctx, ev, 1e9).filter((e) => Date.parse(e.ts) >= from);
    const c = await P.setup('its owner logs in', async () => { const p = await ctx.launchClient('old-a', '', boot); P.on(p); return p; });
    await P.setup('the character is there', () => c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'the restore is done'));
    // What could kill it again is the simulator's body, and after a restart that stands only later.
    await P.setup("the simulator's body stands", () => c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 180_000, 'the simulator reports the health'));
    let waited = false, low = await hpOf(c);
    for (const end = Date.now() + WATCH_MS; Date.now() < end; await ctx.sleep(500)) { waited ||= await waits(c); low = await hpOf(c); if (waited) break; }
    const lines = ['deathwait.untold', 'deathwait.start', 'deathwait.resume', 'deathwait.end', 'player.death', 'respawn.sent'].filter((e) => since(e).length > 0);
    ofPlayer(ctx, P, 260003, c, judgeOld({ lines, waited, low }), `${low} health ${WATCH_MS / 1000} s after the login, no death, no respawn`);
  },
};
/** The record of `name`: 0 health, no wait. Only while the server is down. */
async function writeOld(ctx, name) {
  const { DatabaseSync } = await import('node:sqlite');
  const doc = await recordOf(ctx, name), same = JSON.stringify(doc), db = new DatabaseSync(join(ctx.serverDataDir, 'players.db'));
  try {
    const rows = db.prepare('SELECT key, doc FROM players').all().filter((r) => doc && JSON.stringify(JSON.parse(r.doc)) === same);
    if (rows.length !== 1 || !doc.stats?.dynamic?.hp) throw new Unjudged(`${rows.length} records are this character's, or it has no health yet`);
    doc.stats.dynamic.hp.c = 0;
    delete doc.deathWait;
    db.prepare('UPDATE players SET doc = ? WHERE key = ?').run(JSON.stringify(doc), rows[0].key);
  } finally { db.close(); }
}

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2394', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2394_ONLY);
