// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-256 (WG14): the WebGPU renderer modes for headless Chrome, shared by mp-harness.mjs,
// smoke.mjs and perf-ab.mjs. Only the two webgpu-* values of SMOKE_GL are handled here; every
// existing mode (angle-gpu, swiftshader, angle-swiftshader, metal, unset) returns null and the
// caller keeps its own flags, so a WebGL2 run launches exactly the Chrome it always did.
//
// Headless Linux Chrome has no WebGPU adapter by default. Measured 2026-11-23 with
// wasm-build/webgpu-probe.mjs (adapter + device, a WebGPU canvas cleared and read back through a
// 2D canvas, a WebGL2 clear read back), google-chrome 158 in the harness image plus Ubuntu 24.04's
// mesa-vulkan-drivers 25.2.8 (what Dockerfile.harness-peer WEBGPU=1 installs):
//
//  webgpu-gpu, /dev/dri of the laptop's Arc A750 (HARNESS_GPU=auto/intel):
//    adapter intel/gen-12hp (Mesa ANV), not a fallback, 27 features incl. texture-compression-bc,
//    timestamp-query; the canvas presents; WebGL2 stays "ANGLE (Intel, Mesa Intel(R) Arc(tm) A750
//    Graphics (DG2), OpenGL ES 3.2)" -- the angle-gpu path of every WebGL2 sweep, because the WG4
//    engine still draws its scene with OSG on WebGL2 (docs/WEBGPU.md) and the two renderers must
//    be compared on the same GL. --enable-features=Vulkan is what gives Dawn the real GPU: without
//    it the adapter is SwiftShader (fallback). The first cut copied --use-angle=vulkan from Dawn CI:
//    it also works once the image has a Vulkan ICD (WebGL2 then runs on ANGLE-Vulkan instead), but
//    it moves WebGL2 off the measured gl-egl path for no gain, so it is gone. --disable-vulkan-surface
//    (in Chrome's headless WebGPU guidance) breaks presentation here: the canvas reads back 0,0,0,0.
//    Without a GPU this mode gets SwiftShader and the probe fails it, as it should.
//  webgpu-swiftshader, no GPU device:
//    --use-webgpu-adapter=swiftshader alone gets an adapter but the canvas never presents ("Could not
//    find SharedImageBackingFactory ... WebgpuSwapChainTexture"); --enable-features=Vulkan plus
//    --use-vulkan=swiftshader gives the compositor a Vulkan to share images with, and it presents.
// --enable-dawn-features=allow_unsafe_apis exposes timestamp-query for WG15's GPU timing.

const COMMON = ['--enable-unsafe-webgpu', '--enable-dawn-features=allow_unsafe_apis'];

export const WEBGPU_MODES = {
  'webgpu-gpu': [...COMMON, '--enable-features=Vulkan', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist'],
  'webgpu-swiftshader': [...COMMON, '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
};

/** null for every WebGL2 mode; otherwise { name, chromeArgs } for a WebGPU one. */
export function webgpuMode(smokeGl) {
  const args = Object.prototype.hasOwnProperty.call(WEBGPU_MODES, smokeGl || '') ? WEBGPU_MODES[smokeGl] : null;
  return args ? { name: smokeGl, chromeArgs: [...args] } : null;
}

// OT3-960: the page refuses a software WebGPU adapter unless the URL says ?gpufallback=1. Only the
// SwiftShader mode, which runs WebGPU on the CPU on purpose (a box with no GPU), asks for it; a
// webgpu-gpu client that lands on SwiftShader falls back to WebGL2 and rendererVerdict stops it.
const FORCES_SOFTWARE = new Set(['webgpu-swiftshader']);

/**
 * Adds renderer=webgpu to a game URL (before any #fragment), plus gpufallback=1 for the software
 * mode. Unchanged when mode is null or the URL already names a renderer.
 */
export function withRenderer(url, mode) {
  if (!mode || /[?&]renderer=/.test(url)) return url;
  const i = url.indexOf('#');
  const base = i < 0 ? url : url.slice(0, i), frag = i < 0 ? '' : url.slice(i);
  return base + (base.includes('?') ? '&' : '?') + 'renderer=webgpu'
    + (FORCES_SOFTWARE.has(mode.name) && !/[?&]gpufallback=/.test(base) ? '&gpufallback=1' : '') + frag;
}

/**
 * OT3-960: why the decision's adapter is a software one ('fallback', 'swiftshader', ...), or ''.
 * Reads the page's own verdict (software/softwareWhy), the adapter's fallback flag and, for an
 * older page, the names (SOFTWARE_ADAPTER) in the adapter name and description. The engine's
 * adapter (engineAdapter, play/index.html omwWebGpuEngineAdapter) counts too.
 */
export function softwareAdapterOf(decision) {
  if (!decision) return '';
  if (decision.software) return decision.softwareWhy || 'software';
  for (const a of [decision.adapterInfo, decision.engineAdapter]) {
    if (!a) continue;
    if (a.fallback || a.isFallbackAdapter) return 'fallback';
    const m = SOFTWARE_ADAPTER.exec([a.vendor, a.architecture, a.device, a.description].join(' '));
    if (m) return m[0].toLowerCase();
  }
  const m = SOFTWARE_ADAPTER.exec(String(decision.adapter || ''));
  return m ? m[0].toLowerCase() : '';
}

/** The adapter's words for a log: vendor/architecture plus the description, or '?'. */
export function adapterWords(decision) {
  const a = (decision && (decision.engineAdapter || decision.adapterInfo)) || null;
  const name = String((decision && decision.adapter) || '') || (a ? [a.vendor, a.architecture].filter(Boolean).join('/') : '');
  const desc = a && a.description ? String(a.description) : '';
  return (name || '?') + (desc && desc !== name ? ` (${desc})` : '');
}

/**
 * OT3-960: the GPU vendor a run requires of its WebGPU clients, from run-harness.sh's
 * HARNESS_GPU_VENDOR (HARNESS_GPU=intel -> intel, nvidia -> nvidia; auto requires none), or null.
 * OT3-1733: and none of Firefox, which names no adapter; run-harness.sh hides the software one from it.
 */
export function requiredVendor(env = process.env) {
  if (env.HARNESS_BROWSER === 'firefox') return null;
  const v = String(env.HARNESS_GPU_VENDOR || '').trim().toLowerCase();
  return /^[a-z0-9-]+$/.test(v) ? v : null;
}

/** The page expression that reads the renderer decision (play/index.html window.__omwRenderer). */
export const RENDERER_EXPR = 'JSON.stringify(window.__omwRenderer && window.__omwRenderer.chosen ? window.__omwRenderer : null)';

/**
 * Fail-fast verdict for a WebGPU run, given the page's decision (parsed RENDERER_EXPR) once it
 * exists: null when the client really is on WebGPU, else the one-line reason to stop the run.
 * A run that silently fell back would otherwise pass every scenario on WebGL2.
 */
export function rendererVerdict(mode, decision, { vendor = null } = {}) {
  // A WebGL2 run never waits for a decision (an older page has none) and never checks the adapter,
  // but a page that answered a WebGL2 run with WebGPU (a saved setting or a policy flipped on) ran
  // the wrong renderer as surely as a fallback does (OT3-256 HARNESS_RENDERER=both).
  if (!mode) {
    return decision && decision.chosen === 'webgpu'
      ? `webgl2: the client chose webgpu (${decision.source || decision.reason || '?'}) on a WebGL2 run`
        + ' -- a saved opentes3.renderer setting or OMW_RENDERER_POLICY in play/index.html'
      : null;
  }
  if (!decision) return `${mode.name}: the page made no renderer decision (is play/index.html older than OT3-255?)`;
  const noGpu = ' -- no Vulkan ICD for the GPU in the harness image (WEBGPU=1: mesa-vulkan-drivers) or no /dev/dri in the container';
  if (decision.chosen !== 'webgpu') {
    // OT3-960: the page (or the engine, failed-this-tab:software-adapter) refused a software adapter.
    if (/software-adapter/.test(String(decision.reason || ''))) {
      return `${mode.name}: the client's WebGPU adapter is a software one (${adapterWords(decision)}), so the page fell back to ${decision.chosen} (${decision.reason})` + noGpu;
    }
    return `${mode.name}: the client fell back to ${decision.chosen} (${decision.reason || '?'})`
      + (decision.adapter ? ` adapter=${decision.adapter}` : '')
      + (/wgsl-miss/.test(String(decision.reason || '')) ? " -- the page asked for a shader the bake does not hold: a page switch of keycheck.json's dev group in the URL, or a gap in the bake"
        : ' -- no WebGPU adapter in this Chrome (check the Vulkan loader/ICD in the harness image) or an engine baked without OMW_WEBGPU=1');
  }
  // OT3-960: a WebGPU client on a software adapter fails, unless the run is the SwiftShader mode
  // (no GPU on the box: WebGPU on the CPU on purpose, ?gpufallback=1). The page already refuses one
  // without ?gpufallback=1; this also catches an older page, a scenario that forced it, and the
  // engine's own adapter.
  const sw = softwareAdapterOf(decision);
  if (sw && !FORCES_SOFTWARE.has(mode.name)) {
    return `${mode.name}: the client is on a software adapter (${adapterWords(decision)}) [${sw}], not the box's GPU` + noGpu;
  }
  // OT3-960: HARNESS_GPU=intel (or nvidia) names the GPU: a WebGPU client on any other adapter
  // did not run on it (on the laptop: the Arc A750, adapter intel/gen-12hp).
  if (vendor && !FORCES_SOFTWARE.has(mode.name)) {
    const a = decision.engineAdapter || decision.adapterInfo || {};
    const words = [a.vendor, a.architecture, a.description, decision.adapter].join(' ').toLowerCase();
    if (!words.includes(vendor)) {
      return `${mode.name}: HARNESS_GPU=${vendor} but the client's WebGPU adapter is ${adapterWords(decision)}, not ${vendor}`;
    }
  }
  return null;
}

/**
 * OT3-1065 pass 270 (s1613): the verdict for ONE client that is meant to fall back (launchClient
 * opts.allowRendererFallback, a RegExp on the page's reason). null when the page fell back to WebGL2
 * for a matching reason, else why the run stops. Every other client keeps rendererVerdict: the
 * default still stops a client that falls back.
 */
export function fallbackVerdict(allow, decision) {
  if (!(allow instanceof RegExp)) return 'allowRendererFallback must be a RegExp on the fallback reason';
  if (!decision) return 'the page made no renderer decision, so there was no fallback to check';
  if (decision.chosen !== 'webgl2' || !decision.fellBack) return `expected a WebGL2 fallback (${allow}), the client ran ${rendererTag(decision)}`;
  if (!allow.test(String(decision.reason || ''))) return `the client fell back for ${decision.reason || '?'}, expected ${allow}`;
  return null;
}

// Same names, same order as OMW_SOFTWARE_ADAPTER in play/index.html and kSoftwareNames in
// wasm-build/webgpu/wg_adapter.hpp (server/test/renderer-select.test.ts pins all three).
export const SOFTWARE_ADAPTER = /swiftshader|llvmpipe|lavapipe|softpipe|microsoft basic render|basic render driver/i;

// OT3-256 HARNESS_RENDERER=both and per-client renderers (mp-harness launchClient opts.renderer):
// the SMOKE_GL that runs `renderer` on the same box as the container's SMOKE_GL. GPU modes map to
// GPU modes, software to software, so a WebGL2 client beside a webgpu-gpu one is angle-gpu (ANGLE
// gl-egl on the same Mesa: the path every WebGL2 sweep measured, docs/WEBGPU.md WG14) and a WebGPU
// client beside angle-swiftshader is webgpu-swiftshader. Unset (a developer Mac: ANGLE Metal) asks
// for webgpu-gpu (Chrome's WebGPU is Metal there; the Vulkan feature flag is ignored).
const TO_WEBGPU = { 'angle-gpu': 'webgpu-gpu', metal: 'webgpu-gpu', '': 'webgpu-gpu',
  swiftshader: 'webgpu-swiftshader', 'angle-swiftshader': 'webgpu-swiftshader',
  'webgpu-gpu': 'webgpu-gpu', 'webgpu-swiftshader': 'webgpu-swiftshader' };
const TO_WEBGL2 = { 'webgpu-gpu': 'angle-gpu', 'webgpu-swiftshader': 'angle-swiftshader' };
export const RENDERERS = ['webgl2', 'webgpu'];
export function smokeGlFor(smokeGl, renderer) {
  const s = smokeGl || '';
  if (renderer === undefined || renderer === null || renderer === '') return smokeGl;
  if (renderer === 'webgpu') {
    if (!Object.prototype.hasOwnProperty.call(TO_WEBGPU, s)) throw new Error(`no WebGPU mode for SMOKE_GL=${s}`);
    return TO_WEBGPU[s];
  }
  if (renderer === 'webgl2') return Object.prototype.hasOwnProperty.call(TO_WEBGL2, s) ? TO_WEBGL2[s] : smokeGl;
  throw new Error(`renderer must be webgl2 or webgpu (got ${renderer})`);
}

/**
 * The one-word-and-detail tag of what a client really ran, from the page's decision (parsed
 * RENDERER_EXPR): 'webgpu adapter=intel/gen-12hp', 'webgl2', 'webgl2 fallback=no-navigator-gpu',
 * or 'unknown' for a page with no decision. The harness prints it per client and on the
 * scenario's verdict line, and run-harness.sh counts it per pass.
 */
export function rendererTag(decision) {
  if (!decision || !decision.chosen) return 'unknown';
  if (decision.chosen === 'webgpu' && softwareAdapterOf(decision)) return `webgpu adapter=${String(decision.adapter || '?').replace(/\s+/g, '_')}+software`;
  if (decision.chosen === 'webgpu') return `webgpu adapter=${String(decision.adapter || '?').replace(/\s+/g, '_')}`;
  return decision.fellBack ? `webgl2 fallback=${decision.reason || '?'}` : String(decision.chosen);
}

/**
 * OT3-960: the rest of what a client ran on, for its '[harness] <client>: renderer ...' line after
 * the tag: ' gpu=<description>' and ' software=<why>' (empty for a WebGL2 client without one).
 */
export function rendererDetail(decision) {
  if (!decision) return '';
  const a = decision.engineAdapter || decision.adapterInfo;
  const sw = softwareAdapterOf(decision);
  return (a && a.description ? ` gpu=${String(a.description).replace(/\s+/g, '_').slice(0, 80)}` : '')
    + (sw ? ` software=${sw}` : '') + (decision.engineAdapter ? ' from=engine' : '');
}

/**
 * OT3-2467: the WebGPU validation errors that have a ticket and a fix. A build older than the fix
 * still prints them; they are counted apart, so any OTHER error stands out. Match the whole fault,
 * not only the object's name. Take an entry out once no build in use has the fault.
 */
export const KNOWN_GPU_ERRORS = [
  { ticket: 'OT3-2457', re: /\[Buffer "omw-gpu-time-read"\] used in submit while mapped/ }, // fixed in bf63ab424
];

/**
 * The validation errors of a scenario's clients, for its verdict line beside the renderer:
 * ' [WebGPU errors: A 0; B 3 + 12 known (OT3-2457), first: <text>]'. Every line counts, repeats too;
 * the text is the first error that is not known. Only a note: it fails nothing. A client that asked
 * for or ran WebGPU is always named, any other only when it has errors ('' when none is named).
 * clients: [{ name, renderer: { asked, chosen } | null, logs: [console line] }].
 */
export function gpuErrorNote(clients) {
  const parts = [];
  for (const { name, renderer, logs } of clients) {
    let other = 0, first = '';
    const known = new Map();
    for (const l of logs) {
      const text = /\[gpu\] error type=\d+: ([^\r\n]*)/.exec(l)?.[1];
      if (text === undefined) continue;
      const k = KNOWN_GPU_ERRORS.find((e) => e.re.test(text));
      if (k) known.set(k.ticket, (known.get(k.ticket) ?? 0) + 1);
      else if (!other++) first = text.slice(0, 160);
    }
    if (!other && !known.size && renderer?.asked !== 'webgpu' && renderer?.chosen !== 'webgpu') continue;
    parts.push(`${name} ${other}` + [...known].map(([t, n]) => ` + ${n} known (${t})`).join('') + (first ? `, first: ${first}` : ''));
  }
  return parts.length ? ` [WebGPU errors: ${parts.join('; ')}]` : '';
}

// ---------------------------------------------------------------- pages a scenario opens as they are (launchClient opts.rawPath)
/** What the live server answers on GET /worlds as `renderer`: WebGPU for every browser. The front page and the game page read it, so a
 *  single player gets WebGPU without a word in the address. server/test/webgpu-harness.test.ts compares the list with the server's. */
export const PLAYER_POLICY = { webgpu: 'default', webgpuFor: ['chrome-desktop', 'chrome-android', 'edge', 'firefox', 'safari', 'other'] };
/** Does this page of its own come to its renderer as a player's does? Not one that names it in its address, nor one that draws no game. */
export const comesAsPlayer = (mode, opts) => !!mode && opts.rawPath !== undefined && !opts.anyRenderer && !/[?&]renderer=/.test(opts.rawPath);
/** The look effects the run's own config switches off for everybody ([fx] off, HARNESS_EXTRA_CONFIG): the last one wins, as in the config the
 *  harness writes. The world's server cannot tell the page, only a gateway's GET /worlds does, and most scenarios have none. */
export function fxOffOf(toml) {
  let table = '', off = [];
  for (const line of String(toml ?? '').replace(/\\n/g, '\n').split('\n').map((l) => l.trim())) {
    const head = /^\[([^\]]+)\]$/.exec(line);
    if (head) table = head[1]; else if (table === 'fx' && /^off\s*=/.test(line)) off = [...line.matchAll(/["']([a-z0-9]+)["']/gi)].map((m) => m[1]);
  }
  return off;
}
/** The decision of a page that has drawn a frame, with a number for the document (a reload is another one); null before. */
export const DRAWN_EXPR = `(window.__omwBoot && window.__omwBoot.firstFrame !== undefined && window.__omwRenderer && window.__omwRenderer.chosen)
  ? JSON.stringify({ doc: Math.round(performance.timeOrigin), d: window.__omwRenderer }) : null`;
/**
 * Judges what such a page drew with. `any`: the scenario says that it does not matter (an upload page, a door). `fallbackOk`: only the
 * first game is judged, because the scenario then takes the graphics card away.
 */
export function drawnWatch({ mode, vendor = null, any = false, fallbackOk = false, say = () => {} }) {
  const docs = new Set();
  let bad = null;
  return {
    see(read) {
      if (!read || !read.d || docs.has(read.doc)) return;
      docs.add(read.doc);
      say(read.d, docs.size);
      if (any || bad || (fallbackOk && docs.size > 1)) return;
      const why = rendererVerdict(mode, read.d, { vendor });
      if (why) bad = `game page ${docs.size}: ${why}`;
    },
    bad: () => bad,
    /** Once the scenario is over: why its verdict does not count, or null. */
    end: () => bad ?? (!any && docs.size === 0 ? 'no page of this client ever drew a game: say anyRenderer: true in launchClient if none is meant to' : null),
  };
}

/**
 * Finding 1771: what the graphics of a scenario's clients refused, a FAIL. The browser writes a refused WebGL2 draw into its
 * own log ('[log] [.WebGL-0x..] GL_INVALID_OPERATION: glDrawElements: ...', 256 of any kind at most), the page counts what it
 * hears (index.html GLREFUSED, '[gl] refused: ...'), the WebGPU engine prints '[gpu] error type=...'. '' when there is none, else
 * '<client>: <text> (x<n>)' for the first two kinds of each. Errors with a ticket (KNOWN_GPU_ERRORS) and WebGL calls that are not
 * draws do not count. clients as for gpuErrorNote.
 */
// OT3-3276: a WebGPU page keeps its WebGL2 context hidden, and four draws of each page load are refused there (60271e3a and 65b8c54f5,
// Chromium on the Arc): nobody can see them. Known on a client that RAN WebGPU, for this text alone, and no more than HIDDEN_GL_DRAWS.
const HIDDEN_GL = /GL_INVALID_OPERATION: glDrawArrays: Mismatch between texture format and sampler type/;
export const HIDDEN_GL_DRAWS = 24;
export function refusedDraws(clients) {
  const out = [];
  for (const { name, renderer, logs } of clients) {
    const seen = new Map();
    for (const l of logs) {
      const m = /\bGL_INVALID(?:_FRAMEBUFFER)?_OPERATION: glDraw[^\r\n]*|\bINVALID_(?:FRAMEBUFFER_)?OPERATION: draw[^\r\n]*|\[gl\] refused: [^\r\n]*|\[gpu\] error type=\d+: [^\r\n]*/.exec(l);
      if (!m || KNOWN_GPU_ERRORS.some((e) => e.re.test(m[0]))) continue;
      const text = m[0].trim().slice(0, 200);
      seen.set(text, (seen.get(text) ?? 0) + 1);
    }
    if (renderer?.chosen === 'webgpu') for (const [text, n] of seen) if (n <= HIDDEN_GL_DRAWS && HIDDEN_GL.test(text)) seen.delete(text);
    for (const [text, n] of [...seen].slice(0, 2)) out.push(`${name}: ${text} (x${n})`);
  }
  return out.join('; ');
}

/**
 * Finding 1771: IS THE WORLD IN THE PICTURE? s1481 took six pictures of nothing and passed. For every picture of a client, of the
 * middle of the frame (0.3 to 0.7 both ways): v = { range: the widest channel's 2nd to 98th percentile, lum: mean brightness,
 * state: window.omw.state, up: the loading screen is gone }. 'flat', 'ok', or why it does not count: a flat middle is honest indoors,
 * in a menu, in ash, blight and blizzard, in the water, and with the eye on the sky or the ground. A wall has a grain, so it is not flat.
 */
// Measured on s1481's own pictures: rain over nothing 2 to 20; honest outdoor views 69 and more by day, 27 and more on a moonless night.
export const FLAT_RANGE = 24, FLAT_PICTURES = 3;
export function pictureVerdict(v) {
  const s = v.state || {}, json = (t) => { try { return JSON.parse(t || '{}') || {}; } catch { return {}; } };
  if (!v.up) return 'loading';
  if (!/^-?\d+,-?\d+$/.test(String(s.cell || ''))) return 'indoors';
  if (s.uiMode && s.uiMode !== 'none') return 'menu';
  const sky = json(s.skyWeather), pose = json(s.pose);
  if ([6, 7, 9].some((w) => sky.current === w || sky.next === w)) return 'storm';
  if (pose.z < 0) return 'water';
  if (Math.abs(pose.cam?.pitch ?? pose.pitch ?? 0) > 0.35) return 'looks up or down';
  return v.range <= (v.lum < 32 ? 4 : FLAT_RANGE) ? 'flat' : 'ok'; // a dark night has less range
}
/** The longest run of flat pictures. One that does not count neither ends a run nor makes it longer. */
export function flatRun(verdicts) {
  let run = 0, most = 0;
  for (const v of verdicts) { if (v === 'flat') most = Math.max(most, ++run); else if (v === 'ok') run = 0; }
  return most;
}
