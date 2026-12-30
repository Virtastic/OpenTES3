// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1258: the quality choice in the game's own Options. The page's own code runs here: a choice writes the settings of that tier
// and no others, an integrated card keeps its cap, the address and "reset the settings" win, a browser that stores nothing does no harm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { SCEN_DIR } from './esmfacts';
import { withPageFns } from './pagecut';

const ROOT = join(import.meta.dirname, '..', '..');
const PAGE = join(ROOT, 'play', 'index.html');
const WINDOW = join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui', 'settingswindow.cpp');
const LAYOUT = join('mygui', 'openmw_settings_window.layout');
const DATA = join(ROOT, 'openmw', 'files', 'data');
const PACKED = join(ROOT, 'fsroot', 'resources', 'vfs');
const page = { skip: existsSync(PAGE) ? false : 'play/ is not part of the server image' };
const engine = { skip: existsSync(WINDOW) ? false : 'openmw/ is not part of the server image' };
const html = page.skip ? '' : readFileSync(PAGE, 'utf8');
const DGPU = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)';
const IGPU = 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)';

function storage(quality?: string) {
  const m = new Map<string, string>(quality === undefined ? [] : [['opentes3.quality', quality]]);
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)); }, removeItem: (k: string) => { m.delete(k); } };
}
/** What finding 1211's block of the page leaves behind when the browser killed a run on `tier`. */
const killedOn = (s: ReturnType<typeof storage>, tier: string) => { s.m.set('opentes3.tierKilled', tier); return s; };
/** The first kill was `ms` ago. */
const noted = (s: ReturnType<typeof storage>, ms: number) => { s.m.set('opentes3.quality.killed', `high ${Date.now() - ms}`); };
const blocked = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };

/** The page's settings block, run as at a start. */
function boot({ gpu = DGPU, mem = 8, cores = 8, search = '', store = storage() as object, tab = storage() as object } = {}) {
  const at = html.indexOf('var rW = (typeof window!=='), end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const lines: string[] = [];
  const ctx: Record<string, any> = {
    window: { __omwGlRenderer: gpu, __omwFxOff: [] }, omwGl: { renderer: gpu }, OMW_HDR_TIER_DEFAULTS: true, localStorage: store, sessionStorage: tab,
    navigator: { deviceMemory: mem, hardwareConcurrency: cores }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: (l: string) => { lines.push(String(l)); }, StreamFS: { engineOpts: () => [], applySetting: (c: string) => c },
  };
  const renderer = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html)![1];
  vm.runInNewContext(`${renderer}\n${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  return { cfg: String(ctx.__out).split('\n'), tier: ctx.window.__omwTier.tier as string, lru: ctx.window.__omwLruDefault as number, box: ctx.window.__omwQuality, line: lines.find((l) => l.startsWith('[tier] ')) ?? '', held: lines.filter((l) => l.startsWith('[boot] quality ')) };
}
/** The first line that differs, so that a failure stays small. */
const differs = (a: string[], b: string[]) => { const i = a.findIndex((l, n) => l !== b[n]); return i < 0 && a.length === b.length ? '' : `${i}: ${a[i]} | ${b[i]}`; };

test('a chosen tier writes exactly the settings that tier writes, and the cache still follows the memory', page, () => {
  for (const tier of ['low', 'mid', 'high']) {
    const chosen = boot({ mem: tier === 'high' ? 4 : 8, store: storage(tier) }), forced = boot({ mem: tier === 'high' ? 4 : 8, search: `?tier=${tier}` });
    assert.equal(chosen.tier, tier);
    assert.equal(differs(chosen.cfg, forced.cfg), '', tier);
    assert.equal(chosen.lru, tier === 'high' ? 48 : 192, `${tier}: the memory decides the cache`);
    assert.match(chosen.line, tier === 'high' ? / chosen auto=low$/ : / chosen auto=high$/);
  }
  const auto = boot();
  assert.equal(auto.tier, 'high');
  assert.doesNotMatch(auto.line, /chosen/);
  assert.notEqual(differs(auto.cfg, boot({ store: storage('low') }).cfg), '', 'the choice does change the settings');
});

test('an integrated card keeps its cap under a chosen High; only the address lifts it', page, () => {
  const high = boot({ gpu: IGPU, store: storage('high') });
  assert.equal(differs(high.cfg, boot({ gpu: IGPU }).cfg), '');
  assert.match(high.line, / cap=shadow2048,vd12288\S* chosen auto=high$/);
  const weak = boot({ gpu: IGPU, cores: 4, store: storage('mid') });
  assert.equal(weak.tier, 'mid', 'a player on a weak machine may ask for more');
  assert.match(weak.line, / chosen auto=low$/);
});

test('the address wins, "reset the settings" goes back to Auto, nonsense and a closed storage are Auto', page, () => {
  const s = storage('low');
  assert.equal(boot({ search: '?tier=mid', store: s }).tier, 'mid');
  assert.equal(s.m.get('opentes3.quality'), 'low', 'and the choice is still there without the address');
  assert.equal(boot({ search: '?resetcfg=1', store: s }).tier, 'high');
  assert.equal(s.m.size, 0);
  assert.equal(boot({ store: storage('ultra') }).tier, 'high');
  assert.equal(boot({ store: blocked }).tier, 'high');
});

test('a choice above Auto that the browser killed: Auto once, then the choice again; a second time it is dropped', page, () => {
  const s = storage('high'), weak = { mem: 4, store: s };
  assert.equal(boot(weak).tier, 'high', 'nothing died: the choice stands');
  killedOn(s, 'high');
  const once = boot(weak);
  assert.equal(once.tier, 'low');
  assert.equal(differs(once.cfg, boot({ mem: 4 }).cfg), '', 'all of Auto');
  assert.doesNotMatch(once.line, /chosen/);
  assert.deepEqual(once.held, ['[boot] quality high left out once: the browser killed the last run on it; auto=low']);
  assert.equal(once.box.state(), 0 + 4 * 1, 'the box says what runs: Auto (Low)');
  assert.equal(once.box.set(3), 1, 'High picked anew: at the next start');
  assert.equal(once.box.state(), 3 + 4 * 1);
  const again = boot(weak);
  assert.equal(again.tier, 'high', 'once only'); assert.equal(again.box.state(), 3 + 4 * 1);
  noted(s, 61_000);
  killedOn(s, 'high');
  const gone = boot(weak);
  assert.equal(gone.tier, 'low'); assert.equal(gone.box.state(), 0 + 4 * 1);
  assert.match(gone.held[0] ?? '', /quality high dropped/);
  assert.equal(s.m.size, 0, 'nothing is left of it');
  assert.equal(boot(weak).tier, 'low', 'and it stays Auto');
});

test('a browser that dies with two game tabs counts once: the second tab drops nothing, a later kill does', page, () => {
  const s = storage('high'), weak = { mem: 4, store: s };
  for (const tab of ['first', 'second']) {
    killedOn(s, 'high');
    const b = boot(weak);
    assert.equal(b.tier, 'low', tab);
    assert.match(b.held[0] ?? '', /left out once/, tab);
    assert.equal(s.m.get('opentes3.quality'), 'high', `${tab}: the choice is kept`);
  }
  noted(s, 40_000); // the second tab's word does not begin the minute anew
  const at = s.m.get('opentes3.quality.killed');
  killedOn(s, 'high'); boot(weak);
  assert.equal(s.m.get('opentes3.quality.killed'), at);
  noted(s, 61_000);
  assert.match(boot({ mem: 4, store: killedOn(s, 'high') }).held[0] ?? '', /quality high dropped/);
  // A clock that was set back is no fresh note.
  const back = storage('high'); noted(back, -3_600_000);
  assert.match(boot({ mem: 4, store: killedOn(back, 'high') }).held[0] ?? '', /quality high dropped/);
});

test('a killed run says nothing against another choice, one at or below Auto, or ?tier=; a week forgives', page, () => {
  for (const [choice, died, mem] of [['mid', 'high', 4], ['low', 'low', 8], ['high', 'high', 8], ['high', 'low', 4]] as const) {
    const s = killedOn(storage(choice), died);
    assert.equal(boot({ mem, store: s }).tier, choice, `${choice} chosen, killed on ${died}`);
    assert.equal(s.m.size, 1, 'and it is not kept for later');
  }
  const s = killedOn(storage('high'), 'high');
  assert.equal(boot({ mem: 4, search: '?tier=high', store: s }).tier, 'high');
  assert.equal(boot({ mem: 4, store: s }).tier, 'low');
  s.m.set('opentes3.quality.killed', `high ${Date.now() - 8 * 86400000}`);
  assert.match(boot({ mem: 4, store: killedOn(s, 'high') }).held[0] ?? '', /left out once/);
  assert.equal(s.m.get('opentes3.quality'), 'high');
});

test('the start waits for the word on the last run on every start, and at most a second', page, () => {
  const at = html.indexOf('if (window.__omwRunLooked)');
  assert.ok(at > 0 && at < html.indexOf("if (sel && typeof sel.then === 'function') sel.then(load, load);"));
  assert.match(html.slice(at, at + 250), /setTimeout\(r, 1000\)/);
  const tier = html.indexOf('window.__omwTier = {');
  assert.ok(tier > 0);
  assert.match(html.slice(tier, tier + 200), /__omwRunMark\(\)/, 'the mark has the tier before the engine starts');
});

test('with ?tier= the box still says what Auto means here; a choice outlives a reset that stays in the address', page, () => {
  assert.equal(boot({ search: '?tier=low' }).box.state(), 0 + 4 * 3);
  assert.equal(boot({ search: '?x=1&tier=high', mem: 4 }).box.state(), 0 + 4 * 1);
  const s = storage('low'), tab = storage(), at = { search: '?resetcfg=1', store: s, tab };
  assert.equal(boot(at).tier, 'high');
  s.m.set('opentes3.quality', 'mid');
  assert.equal(boot(at).tier, 'mid');
  assert.equal(boot({ ...at, search: '' }).tier, 'mid');
  assert.equal(boot(at).tier, 'high', 'a later reset is one again');
});

test('what the box is told: its row, what Auto means here, and whether a new start is needed', page, () => {
  const s = storage(), b = boot({ store: s });
  assert.equal(b.box.state(), 0 + 4 * 3, 'Auto (High)');
  assert.equal(b.box.set(1), 1, 'Low: at the next start');
  assert.equal(s.m.get('opentes3.quality'), 'low');
  assert.equal(b.box.state(), 1 + 4 * 3);
  assert.equal(b.box.set(3), 0, 'High is what runs already: nothing to say');
  assert.equal(b.box.set(0), 0);
  assert.equal(s.m.size, 0, 'Auto leaves nothing behind');
  const low = boot({ store: storage('low') });
  assert.equal(low.box.state(), 1 + 4 * 3, 'a start by choice still knows what the machine would get');
  assert.equal(low.box.set(0), 1, 'back to Auto: at the next start');
  assert.equal(boot({ search: '?tier=low', store: storage() }).box.set(2), 0, 'the address decides the next start too');
  assert.equal(boot({ store: blocked }).box.set(1), -1, 'not kept: nothing is promised');
});

test('the window and the page mean the same rows, and it is asked at every opening', engine, () => {
  const src = readFileSync(WINDOW, 'utf8');
  const names = /names\[\] = \{ ("Quality[^}]*) \}/.exec(src)?.[1]?.match(/\w+/g);
  assert.deepEqual(names, ['QualityAuto', 'QualityLow', 'QualityMedium', 'QualityHigh']);
  if (html) assert.match(html, /OMW_QUALITY = \['', 'low', 'mid', 'high'\]/);
  const open = src.slice(src.indexOf('void SettingsWindow::onOpen()'));
  assert.ok(open.slice(0, open.indexOf('\n    }')).includes('updateQuality();'));
});

test('the Detail Level page: Quality on top, no row on another, all of it inside; the words are in every language', engine, () => {
  const all = readFileSync(join(DATA, LAYOUT), 'utf8');
  if (existsSync(PACKED)) assert.ok(readFileSync(join(PACKED, LAYOUT), 'utf8') === all, 'the packed layout is the same');
  const tab = all.slice(all.indexOf('#{OMWEngine:DetailLevel}'), all.indexOf('#{OMWEngine:Water}'));
  const rows = [...tab.matchAll(/^ {24}<Widget [^>]*position="0 (\d+) \d+ (\d+)"[^>]*>/gm)].map((m) => ({ top: Number(m[1]), bottom: Number(m[1]) + Number(m[2]), name: /name="(\w+)"/.exec(m[0])?.[1] ?? '' }));
  assert.equal(rows.length, 14);
  assert.deepEqual(rows.slice(0, 3).map((r) => r.name), ['QualityLabel', 'QualityList', 'TextureFilteringLabel']);
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1]!, b = rows[i]!;
    // The two view distance sliders and the two words under them share their line.
    assert.ok(b.top >= a.bottom || (a.top === b.top && a.bottom === b.bottom), `${a.name} ends at ${a.bottom}, ${b.name} starts at ${b.top}`);
  }
  assert.ok(rows.at(-1)!.bottom <= 352, `the last row ends at ${rows.at(-1)!.bottom}`);
  for (const lang of ['de', 'en', 'fr', 'pl', 'ru', 'sv']) {
    const text = readFileSync(join(DATA, 'l10n', 'OMWEngine', `${lang}.yaml`), 'utf8');
    for (const key of ['Quality', 'QualityAuto', 'QualityLow', 'QualityMedium', 'QualityHigh', 'QualityNextStart'])
      assert.equal([...text.matchAll(new RegExp(`^${key}: "[^"]+"$`, 'gm'))].length, 1, `${lang}: ${key}`);
    if (existsSync(PACKED)) assert.ok(readFileSync(join(PACKED, 'l10n', 'OMWEngine', `${lang}.yaml`), 'utf8') === text, `${lang}: the packed copy is the same`);
  }
});

const SCEN = join(SCEN_DIR, 's1258-quality-from-options.mjs');
test('s1258: the pure parts, and its row in the list', { skip: !existsSync(SCEN) }, async () => {
  const { tierLine, pick, differing } = await import(SCEN);
  assert.deepEqual(tierLine('[tier] low (navigator.deviceMemory=8, cores=8, lru=192) gpu=dgpu chosen auto=high'), { tier: 'low', gpu: 'dgpu', auto: 'high' });
  assert.deepEqual(tierLine('[tier] high (x) gpu=igpu cap=vd12288'), { tier: 'high', gpu: 'igpu', auto: null });
  assert.equal(tierLine(undefined), null);
  assert.deepEqual([pick('high').tier, pick('mid').tier, pick('low').tier], ['low', 'low', 'mid']);
  assert.deepEqual(differing('a\nb', 'a\nc\nd'), ['b | c', '(none) | d']);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes('\n| s1258 | s1258-quality-from-options.mjs |'));
});

test('OT3-3599: a run that died on High before anybody picked it does not take the first pick away', page, () => {
  const s = storage(), first = boot({ mem: 4, store: s }); // was High by itself until yesterday; the page's word of that run comes late
  assert.equal(first.tier, 'low');
  killedOn(s, 'high');
  assert.equal(first.box.set(3), 1);
  const then = boot({ mem: 4, store: s });
  assert.deepEqual([then.tier, then.held.length, s.m.get('opentes3.quality'), s.m.has('opentes3.quality.killed')], ['high', 0, 'high', false]);
  assert.match(boot({ mem: 4, store: killedOn(s, 'high') }).held[0] ?? '', /left out once/, 'a picked one that dies is still left out');
});
