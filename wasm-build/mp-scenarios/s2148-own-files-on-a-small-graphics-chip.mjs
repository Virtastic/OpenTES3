// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2148 (OT3-2375): SINGLE PLAYER WITH THE PLAYER'S OWN MORROWIND, on a graphics chip without S3TC textures (most phones,
// many small boards, some Brave). Findings 663 and 1085, one VERDICT line each (_verdicts.mjs). Before the fixes:
//   1085  The player chooses a folder three above "Data Files" (a Steam library). It was "not found there"; now the game
//         starts from it. A folder without the game still gets that text, and the panel stays open for another try.
//   663   Every texture of the game is stored in a format the chip does not take: the world was black. Now the engine
//         decodes them: no such upload is tried, and Seyda Neen by day is a picture.
// SEAMS (logged): the folders are made in the browser's own storage from the harness's copy of the game (the two files the
// game needs), and the folder picker, a window of the system, answers with them. The format is hidden from the page and the
// engine by taking the extension's name off the context, before either asks: an upload in it is then refused by the
// browser itself, on any graphics card. The start is Seyda Neen (?start=), not the title menu.
// NOT HERE: Windows and its Program Files; Firefox's own picker; a real Mali. WebGPU on such a chip (OT3-2037).
// NEEDS retail data, no peer; an engine with OT3-1151 and the page with OT3-2258. WebGL2 whatever the run's renderer is.
// About 4 minutes.
import assert from 'node:assert/strict';
import { RETAIL } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;
export const CLAIMS = {
  663: 'on a chip without S3TC the world has its textures',
  1085: 'the game starts from a folder up to three above Data Files',
};
const STEP = 60_000;
/** The folders the "picker" hands over, and what lies in them. */
export const ABOVE = ['Games', 'Steam', 'Morrowind', 'Data Files'], WITHOUT = ['Pictures', 'Holiday'];
export const FILES = ['Morrowind.esm', 'Morrowind.bsa'];
export const PAGE = `/index.html?src=local&renderer=webgl2&skipintro=1&novid&start=${encodeURIComponent('Seyda Neen')}`;
/** The hill in front of the start. Measured in Chromium: none of it black with the decoder, 86% without (__omwGlNoS3tc held at false). */
export const HILL = { x: 0.3, y: 0.45, w: 0.45, h: 0.2 }, MAX_BLACK = 0.35, MIN_COLOURS = 20;

// ---------------------------------------------------------------- the judges: what was seen, in; an error, out
export const JUDGE = {
  1085({ wrong, first, picks, mounted, content }) {
    assert.match(wrong, /not found there/, `a folder without the game was answered with "${wrong}"`);
    assert.ok(picks >= 2, 'nothing was tested: the picker was not asked twice');
    assert.equal(first, '', `the folder above the game was refused: "${first}"`);
    assert.ok(mounted, 'the game did not start from the folder');
    assert.match(content, /Morrowind\.esm/i, `the game started with "${content}"`);
  },
  663({ asked, tried, uploads, pic }) {
    assert.ok(asked > 0, 'nothing was tested: nobody asked for the format');
    assert.ok(uploads > 50, `nothing was tested: ${uploads} textures were made`);
    assert.equal(tried, 0, `${tried} textures were handed over in the format the chip does not take: they are black`);
    const black = Math.max(...pic.dominantRgb) === 0 ? pic.dominant : 0;
    assert.ok(black <= MAX_BLACK && pic.colours >= MIN_COLOURS, `the ground has no textures: ${Math.round(black * 100)}% of it black, ${pic.colours} colours`);
  },
};

// ---------------------------------------------------------------- in the page
export const CHIP = `(() => {
  const S = window.__s2148 = { asked: 0, tried: 0, uploads: 0, picks: 0 }, G = WebGL2RenderingContext.prototype, no = /s3tc/i;
  const get = G.getExtension, list = G.getSupportedExtensions, dxt = (f) => (f >= 0x83F0 && f <= 0x83F3) || (f >= 0x8C4C && f <= 0x8C4F);
  G.getExtension = function (n) { if (no.test(n)) { S.asked++; return null; } return get.apply(this, arguments); };
  G.getSupportedExtensions = function () { return (list.call(this) || []).filter((n) => !no.test(n)); };
  for (const [fn, at] of [['compressedTexImage2D', 2], ['compressedTexSubImage2D', 6], ['texStorage2D', 2]]) {
    const f = G[fn]; G[fn] = function () { if (dxt(arguments[at])) S.tried++; return f.apply(this, arguments); };
  }
  for (const fn of ['texImage2D', 'texSubImage2D']) { const f = G[fn]; G[fn] = function () { S.uploads++; return f.apply(this, arguments); }; }
  let next = ${JSON.stringify([WITHOUT[0], ABOVE[0]])};
  window.showDirectoryPicker = async () => (S.picks++, (await navigator.storage.getDirectory()).getDirectoryHandle(next.length > 1 ? next.shift() : next[0]));
})();`;
const FOLDERS = `(async () => {
  const dir = async (names) => { let d = await navigator.storage.getDirectory(); for (const n of names) d = await d.getDirectoryHandle(n, { create: true }); return d; };
  await dir(${JSON.stringify(WITHOUT)});
  await dir(${JSON.stringify([...ABOVE.slice(0, 2), 'Another game'])});
  const data = await dir(${JSON.stringify(ABOVE)}); let n = 0;
  for (const f of ${JSON.stringify(FILES)}) { const r = await fetch('/mwdata/' + f); if (!r.ok) throw new Error(f + ': ' + r.status); const h = await data.getFileHandle(f, { create: true }); await r.body.pipeTo(await h.createWritable()); n += (await h.getFile()).size; }
  return n; })()`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    const c = await v.need('the first page', () => ctx.launchClient('own-files', '', { rawPath: '/import-save.html', renderer: 'webgl2', noAuto: true, noJoin: true, newDocScript: CHIP }));
    const S = async () => JSON.parse(await c.eval('JSON.stringify(window.__s2148)'));
    const bytes = await v.need('the folders', () => c.evalAsync(FOLDERS));
    ctx.log(`SEAM: ${ABOVE.join('/')} holds ${FILES.join(' and ')} (${Math.round(bytes / 1e6)} MB); the picker hands over ${WITHOUT[0]}, then ${ABOVE[0]}`);
    await c.eval(`window.__omwAllowLeave = true; location.href = ${JSON.stringify(PAGE)}; 1`);
    await v.beat([1085], 'the folder above the game', async () => {
      const note = () => c.eval("(document.getElementById('omw-local-note') || {}).textContent || ''");
      const pick = async () => {
        await c.waitFor("(() => { const b = document.getElementById('omw-local-pick'); return !!b && !b.disabled; })()", STEP, 'the panel "Use your Morrowind files"');
        await c.click('#omw-local-pick');
      };
      await pick();
      await c.waitFor("!!(document.getElementById('omw-local-note') || {}).textContent", STEP, 'an answer to the folder without the game').catch(() => {});
      const wrong = await note();
      await c.eval("(document.getElementById('omw-local-note') || {}).textContent = ''; 1");
      await pick();
      await c.waitFor("!document.getElementById('omw-local') || !!document.getElementById('omw-local-note').textContent", STEP, 'an answer to the folder above the game').catch(() => {});
      const first = await note();
      let mounted = false;
      if (!first) mounted = await c.waitFor('window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'the first frame').then(() => true, () => false);
      JUDGE[1085]({ wrong, first, picks: (await S()).picks, mounted, content: mounted ? await c.eval("FS.readFile('/openmw.cfg', { encoding: 'utf8' }).split('\\n').filter((l) => /^content=/.test(l)).join(' ')") : '' });
    });
    await v.need('the game runs', () => c.waitFor('!!(window.Module && Module.__omwRunning) && window.__omwBoot.released !== undefined', STEP, 'the loading screen is gone'));
    await v.beat([663], 'Seyda Neen by day', async () => {
      await c.dismissTour(2_000).catch(() => {}); // no card is due here; if one comes up it is not the picture
      await ctx.sleep(10_000);
      const s = await S(), pic = await c.frameStats(HILL, '/repo/wasm-build/harness-out/s2148-no-s3tc.png');
      ctx.log(`the picture: ${JSON.stringify(pic)}; ${JSON.stringify(s)}`);
      JUDGE[663]({ asked: s.asked, tried: s.tried, uploads: s.uploads, pic });
    });
  });
}
