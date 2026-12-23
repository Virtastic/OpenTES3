// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// A film of a client's page, for the eye: the browser's own screencast (as s866 takes it), a JPEG at most every `everyMs`, each named by the
// milliseconds since the film's zero, and a page that shows them in a row. The compositor sends a frame only when the picture changes, so a
// gap between two pictures is a screen that stood still. The pure parts are pinned by server/test/film.test.ts.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Whether a frame at `t` is kept, `last` being the one kept before (null: none). 15 ms of grace, or every other one would fall out. */
export const keeps = (t, last, everyMs) => last === null || t - last >= everyMs - 15;
/** The stretches of `leastMs` or more in which the screen did not change: [{ from, ms }], in ms since zero. */
export const stills = (times, leastMs = 1000) => times.slice(1).map((t, i) => ({ from: Math.round(times[i]), ms: Math.round(t - times[i]) })).filter((g) => g.ms >= leastMs);
export const frameName = (name, ms) => `${name}-${ms < 0 ? 'm' : ''}${String(Math.abs(Math.round(ms))).padStart(5, '0')}.jpg`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** films: [{ name, what, look, frames: [{ file, ms }] }] */
export const filmSheet = (title, films) => `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{font:14px system-ui,sans-serif;margin:16px;background:Canvas;color:CanvasText}
.r{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:6px}figure{margin:0}img{width:100%;display:block}</style>
<h1>${esc(title)}</h1>
${films.map((f) => `<h2>${esc(f.name)}: ${esc(f.what)}</h2><p>${esc(f.look ?? '')}</p>${stills(f.frames.map((x) => x.ms)).map((g) => `<p>The picture stood still for ${g.ms} ms from ${g.from} ms.</p>`).join('')}<div class="r">${
  f.frames.map((x) => `<figure><a href="${esc(x.file)}"><img loading="lazy" src="${esc(x.file)}" alt="${esc(`${f.name} at ${x.ms} ms`)}"></a><figcaption>${x.ms} ms</figcaption></figure>`).join('')}</div>`).join('\n')}
`;

/** Starts filming; `zero()` sets the zero (else the start is), what is more than -fromMs before it is thrown away; `stop()` ends it, writes the pictures and answers { name, what, look, frames }. */
export async function film(c, dir, { name, what = '', look = '', everyMs = 200, fromMs = -Infinity, maxWidth = 960, maxHeight = 540 }) {
  const shots = [];
  let last = null, zero = Date.now();
  const off = c.onCdp('Page.screencastFrame', (p) => {
    c.cdp('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
    const t = p.metadata?.timestamp ? p.metadata.timestamp * 1000 : Date.now();
    if (!keeps(t, last, everyMs)) return;
    last = t;
    shots.push({ t, data: p.data });
  });
  await c.cdp('Page.startScreencast', { format: 'jpeg', quality: 75, maxWidth, maxHeight, everyNthFrame: 1 });
  return {
    zero() { zero = Date.now(); },
    async stop() {
      await c.cdp('Page.stopScreencast').catch(() => {});
      off();
      mkdirSync(dir, { recursive: true });
      const frames = shots.map((s) => ({ ms: Math.round(s.t - zero), data: s.data })).filter((s) => s.ms >= fromMs).map(({ ms, data }) => {
        const file = frameName(name, ms);
        writeFileSync(join(dir, file), Buffer.from(data, 'base64'));
        return { file, ms };
      });
      return { name, what, look, frames };
    },
  };
}
