// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1258 (OT3-1258): THE QUALITY PICKED IN OPTIONS IS THE PAGE'S OWN TIER AT THE NEXT START.
//   Boot 1: the machine's own tier. The choice is made through window.__omwQuality.set, the call the box in Options makes: low, or
//     medium where the machine is low already. It must be kept, ask for a new start, and change nothing in this one.
//   Boot 2, after a reload: the [tier] line names the chosen tier, "chosen", and what the machine would get.
//   Boot 3, with the choice taken back to Auto and ?tier=<the same> in the address: every line of /settings.cfg is that of boot 2.
//     (Not asked on an integrated card, where only the address lifts the cap.)
//   Boots 4 to 8, on a page that is told of 4 GB (its own tier is then low): High is chosen and runs; the tab is as good as crashed
//     (its run's mark is left without an end; after Page.crash no page came back to this harness, 28 December) and the next start is Auto, once, and says so; the one after that is High again; crashed again, and the choice is gone.
// NOT ASSERTED: the box itself. Look at Options, Video, Detail Level by hand: "Quality" on top, Auto (<tier>), Low, Medium, High,
// nothing overlapping, and the sentence that says to reload the page after a pick.
// One client, eight boots, about 20 minutes, estimated. RETAIL DATA; an engine image with OT3-1258 for the box, any for this. Unrun at commit time.
import assert from 'node:assert/strict';
import { KEEP_PAGE_LINES, RETAIL, pageLines, reloadJoined } from './_wgproof.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
export const windowSize = '1280,720';

// What a killed tab leaves: the mark of its run, never ended. The page being left ends it, and this puts it back before the next page's first script.
const KILLED = `try { var kk = JSON.parse(localStorage.getItem('s1258.killed') || 'null'); if (kk) { localStorage.removeItem('s1258.killed'); localStorage.setItem(kk[0], kk[1]); } } catch (e) {}`;
const WEAK = `try { if (localStorage.getItem('s1258.weak')) Object.defineProperty(navigator, 'deviceMemory', { get: function(){ return 4; } }); } catch (e) {}`;
/** The kept mark of the run in this tab: on High, in the world. */
const MARKED = `(function(){ for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i);
  if (k.indexOf('opentes3.run.') === 0) { var m = JSON.parse(localStorage.getItem(k)); if (!m.end && m.q === 'high' && /^(world|crossing)$/.test(m.w)) return true; } } return false; })()`;

/** '[tier] low (...) gpu=dgpu cap=... chosen auto=high' taken apart. Pure. */
export function tierLine(line) {
  const m = /^\[tier\] (low|mid|high) /.exec(line || '');
  return m && { tier: m[1], gpu: (/ gpu=(\S+)/.exec(line) || [])[1], auto: (/ chosen auto=(\w+)(?: |$)/.exec(line) || [])[1] ?? null };
}
/** The box's row for the choice of this run: low, or medium where low is what the machine has. Pure. */
export const pick = (running) => (running === 'low' ? { row: 2, tier: 'mid' } : { row: 1, tier: 'low' });
/** The lines of two settings files that differ, at most `n`, as "was | is". Pure. */
export function differing(a, b, n = 8) {
  const x = String(a).split('\n'), y = String(b).split('\n'), out = [];
  for (let i = 0; i < Math.max(x.length, y.length) && out.length < n; i++) if (x[i] !== y[i]) out.push(`${x[i] ?? '(none)'} | ${y[i] ?? '(none)'}`);
  return out;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const c = await ctx.launchClient('quality', '', { ...RETAIL, newDocScript: `${KEEP_PAGE_LINES}\n${WEAK}\n${KILLED}` });
  const tier = async () => {
    const t = tierLine((await pageLines(c)).filter((l) => l.startsWith('[tier] ')).pop());
    assert.ok(t, 'no [tier] line on the page');
    ctx.log(JSON.stringify(t));
    return t;
  };
  const cfg = async () => {
    const s = String(await c.eval(`(function(){var fs=(typeof FS!=='undefined')?FS:Module.FS;return fs.readFile('/settings.cfg',{encoding:'utf8'})})()`));
    assert.ok(s.length > 1000, `/settings.cfg is ${s.length} characters`);
    return s;
  };
  const own = await tier(), want = pick(own.tier);
  assert.equal(own.auto, null, 'a fresh profile has no choice');
  assert.equal(await c.eval(`window.__omwQuality.set(${want.row})`), 1, 'kept, and it needs a new start');
  assert.equal(await c.eval('window.__omwTier.tier'), own.tier, 'this start goes on as it was');
  await c.dismissTour?.();
  await reloadJoined(ctx, c, { what: 'joined with the chosen quality' });
  const chosen = await tier(), wrote = await cfg();
  assert.deepEqual([chosen.tier, chosen.auto], [want.tier, own.tier]);
  assert.equal(await c.eval(`window.__omwQuality.set(${want.row})`), 0, 'picked again: nothing to start anew for');
  assert.equal(await c.eval('window.__omwQuality.set(0)'), 1, 'back to Auto');
  if (chosen.gpu === 'igpu') ctx.log('an integrated card: ?tier= lifts its cap, the choice does not; the two files are not compared');
  else {
    await reloadJoined(ctx, c, { search: { tier: want.tier }, what: 'joined with ?tier=' });
    const forced = await tier();
    assert.deepEqual([forced.tier, forced.auto], [want.tier, null]);
    assert.deepEqual(differing(await cfg(), wrote), [], 'the address (left) and the choice (right) write the same settings');
  }
  // A choice that is too much for the machine.
  const crash = async (what) => {
    await c.waitFor(MARKED, 60_000, `${what}: the page keeps a mark of this run`);
    assert.equal(await c.eval(`(function(){ for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i), v = localStorage.getItem(k);
      if (k.indexOf('opentes3.run.') === 0 && !JSON.parse(v).end) { localStorage.setItem('s1258.killed', JSON.stringify([k, v])); return 1; } } return 0; })()`), 1, `${what}: the mark is kept`);
    await reloadJoined(ctx, c, { what: `${what}: joined after it` });
    return { tier: await tier(), said: (await pageLines(c)).filter((l) => l.startsWith('[boot] quality ')), state: await c.eval('window.__omwQuality.state()') };
  };
  const high = async (what) => { const t = await tier(); assert.deepEqual([t.tier, t.auto], ['high', 'low'], what); };
  await c.eval(`localStorage.setItem('s1258.weak', '1'); window.__omwQuality.set(3); 1`);
  await reloadJoined(ctx, c, { search: { tier: null }, what: 'joined with High on a weak machine' });
  await high('High chosen');
  const once = await crash('the first crash');
  assert.deepEqual([once.tier.tier, once.tier.auto, once.state], ['low', null, 4], 'this start is Auto, and the box says Auto (Low)');
  assert.match(once.said.join(' | '), /high left out once/);
  await reloadJoined(ctx, c, { what: 'joined with High again' });
  await high('a page the player reloaded is no killed one');
  await ctx.sleep(65_000); // within a minute it is the same end (omwQualityHeld): a browser that dies with two game tabs in it
  const gone = await crash('the second crash');
  assert.deepEqual([gone.tier.tier, gone.tier.auto, gone.state], ['low', null, 4]);
  assert.match(gone.said.join(' | '), /high dropped/);
  await reloadJoined(ctx, c, { what: 'joined with Auto' });
  assert.deepEqual([(await tier()).tier, await c.eval(`localStorage.getItem('opentes3.quality')`)], ['low', null], 'and it stays Auto');
  ctx.log(`PASS: ${own.tier} by itself, ${want.tier} by choice; High on a weak machine set aside once, then dropped`);
  c.close();
}
