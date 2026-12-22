// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1602: SINGLE-CLIENT BOOT BISECT for the hotfix 13 boot hang (OT3-1065,
// docs/graphics-overhaul/hotfix13-boot-hang.md). Boots ONE retail client at Seyda Neen with the
// page query from BISECT_QUERY (or S1602_QUERY, which run-harness.sh passes into the container;
// default empty = baseline), waits up to 180 s for Joined, and logs the boot timeline while it
// waits: the loading screen's title/status, window.__omwBoot marks (incl. the first frame), and
// the GL counters (programsNew / linkMs / linkMaxMs, as the [telemetry] line prints them).
// Every eval is bounded (a main thread spinning in a link or a call_once cannot answer).
// The last line is the verdict the driver ~/opentes3-work/bin/boot-bisect.sh greps:
//   [bisect] verdict query=<q> joined in N s   |   [bisect] verdict query=<q> hung (...)
// OT3-1688 measure-first probe: SHADOWCAST_PROBE (installed before the page's scripts) wraps
// WebGL2RenderingContext.prototype.linkProgram and counts the linked programs whose fragment
// source is shadowcasting.frag (marker: its useDiffuseMapForShadowAlpha uniform; the 8 programs
// differ only in @alphaFunc, recorded per link), with their link ms (link + first LINK_STATUS).
// The verdict is followed by `[bisect] shadowcast links=N of 8 linkMs=X`.
// RETAIL DATA REQUIRED. Run alone: HARNESS_LANES=1 HARNESS_RETRY=0.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const JOIN_TIMEOUT_MS = 180_000;
export const POLL_MS = 5_000;
export const bootTimeoutMs = JOIN_TIMEOUT_MS + 60_000;
export const managedPeer = true;

/** The bisect query, without a leading ? or &. BISECT_QUERY wins over S1602_QUERY. */
export function bisectQuery(env) {
  const q = String(env.BISECT_QUERY || env.S1602_QUERY || '').trim();
  return q.replace(/^[?&]+/, '');
}
/** As launchClient's extraParams (appended to the page's own query). */
export function extraParams(q) { return q ? '&' + q : ''; }
export function verdictLine(q, joinedMs, lastScreen) {
  const label = q || '(baseline)';
  return joinedMs != null
    ? `[bisect] verdict query=${label} joined in ${(joinedMs / 1000).toFixed(1)} s`
    : `[bisect] verdict query=${label} hung (no Joined in ${JOIN_TIMEOUT_MS / 1000} s; last screen: ${lastScreen || '?'})`;
}

/** The shadowcasting.frag marker: a uniform only that shader declares (compatibility/shadowcasting.frag). */
export const SHADOWCAST_MARKER = 'useDiffuseMapForShadowAlpha';
export const SHADOWCAST_VARIANTS = 8;

/** Page script (Page.addScriptToEvaluateOnNewDocument). Never throws into the page. */
export const SHADOWCAST_PROBE = `(() => {
  try {
    const P = window.WebGL2RenderingContext && WebGL2RenderingContext.prototype;
    if (!P || P.__omwShadowProbe) return;
    P.__omwShadowProbe = true;
    const st = window.__omwShadowcast = { links: 0, linkMs: 0, funcs: [] };
    const link = P.linkProgram, getParam = P.getProgramParameter, pend = new WeakMap();
    P.linkProgram = function (prog) {
      let hit = false, func = null;
      try {
        for (const sh of this.getAttachedShaders(prog) || []) {
          if (this.getShaderParameter(sh, this.SHADER_TYPE) !== this.FRAGMENT_SHADER) continue;
          const src = this.getShaderSource(sh) || '';
          if (src.indexOf(${JSON.stringify(SHADOWCAST_MARKER)}) >= 0) {
            hit = true;
            const m = /#\\s*if\\s+(\\d+)\\s*==\\s*FUNC_NEVER/.exec(src);
            func = m ? Number(m[1]) : null;
          }
        }
      } catch (e) {}
      const t = performance.now();
      const r = link.apply(this, arguments);
      if (hit) { st.links++; st.linkMs += performance.now() - t; st.funcs.push(func); pend.set(prog, true); }
      return r;
    };
    P.getProgramParameter = function (prog, pname) {
      if (!pend.has(prog) || pname !== this.LINK_STATUS) return getParam.apply(this, arguments);
      const t = performance.now();
      const r = getParam.apply(this, arguments);
      pend.delete(prog);
      st.linkMs += performance.now() - t;
      return r;
    };
  } catch (e) {}
})();`;

export const SHADOWCAST_SAMPLE = 'JSON.stringify(window.__omwShadowcast || null)';

/** The probe line printed after the verdict; s is the page's __omwShadowcast (or null). */
export function shadowcastLine(s) {
  if (!s) return `[bisect] shadowcast links=? of ${SHADOWCAST_VARIANTS} linkMs=? (probe absent or page blocked)`;
  const funcs = [...new Set((s.funcs || []).filter((f) => f != null))].sort((x, y) => x - y);
  return `[bisect] shadowcast links=${s.links} of ${SHADOWCAST_VARIANTS} linkMs=${Math.round(s.linkMs)}` +
    (funcs.length ? ` alphaFuncs=${funcs.join(',')}` : '');
}

const SAMPLE = `JSON.stringify({
  st: String((window.omw && window.omw.state && window.omw.state.state) || ''),
  title: String((document.getElementById('ld-title') || {}).textContent || ''),
  status: String((document.getElementById('ld-status') || {}).textContent || ''),
  boot: window.__omwBoot || null,
  gl: window.__omwGlPerf ? { programsNew: window.__omwGlPerf.programsNew || 0, linkMs: Math.round(window.__omwGlPerf.linkMs || 0), linkMaxMs: Math.round(window.__omwGlPerf.linkMaxMs || 0) } : null,
  tier: (window.__omwTier && window.__omwTier.tier) || null,
  engine: String(window.__ENGINE_VER || '')
})`;

function bounded(p, ms) {
  return Promise.race([p.catch((e) => `ERR ${e.message}`), new Promise((r) => setTimeout(() => r(null), ms))]);
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const q = bisectQuery(process.env);
  ctx.log(`[bisect] query=${q || '(baseline)'} SMOKE_GL=${process.env.SMOKE_GL || '-'}`);
  const t0 = Date.now();
  // noJoin: return once the page has loaded; this scenario polls for Joined itself so it can log
  // the timeline of a boot that never gets there.
  const a = await ctx.launchClient('bisect', extraParams(q), { retail: true, noJoin: true, joinTimeoutMs: 60_000, newDocScript: SHADOWCAST_PROBE });
  let joinedMs = null, lastScreen = '', prev = '';
  while (Date.now() - t0 < JOIN_TIMEOUT_MS) {
    const raw = await bounded(a.eval(SAMPLE), 4_000);
    const t = ((Date.now() - t0) / 1000).toFixed(0);
    if (raw == null) { ctx.log(`[bisect] t=${t}s no answer in 4 s (main thread blocked)`); }
    else if (String(raw).startsWith('ERR ')) { ctx.log(`[bisect] t=${t}s ${raw}`); }
    else {
      const s = JSON.parse(raw);
      lastScreen = [s.title, s.status].filter(Boolean).join(' / ') || s.st;
      const line = `state=${s.st} screen="${lastScreen}" boot=${JSON.stringify(s.boot)} gl=${JSON.stringify(s.gl)} tier=${s.tier}`;
      if (line !== prev) ctx.log(`[bisect] t=${t}s ${line}${s.engine ? ' engine=' + s.engine : ''}`);
      prev = line;
      if (s.st === 'Joined') { joinedMs = Date.now() - t0; break; }
      if (s.st === 'Failed') break;
    }
    await ctx.sleep(POLL_MS);
  }
  for (const l of a.logMatches(/\[(boot|telemetry)\]/).slice(-6)) ctx.log(`[bisect] page ${l}`);
  const v = verdictLine(q, joinedMs, lastScreen);
  ctx.log(v);
  const sc = await bounded(a.eval(SHADOWCAST_SAMPLE), 4_000);
  let scObj = null;
  try { scObj = sc && !String(sc).startsWith('ERR ') ? JSON.parse(sc) : null; } catch { scObj = null; }
  ctx.log(shadowcastLine(scObj));
  if (joinedMs == null) throw new Error(`${v}\n--- last logs ---\n${a.logTail(30)}`);
  ctx.log('ok: joined');
}
