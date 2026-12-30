#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-257 (WG15): visual parity of two screenshots of the same view, WebGL2 against WebGPU. No
// image library: the harness image has none, and a PNG from Chrome's Page.captureScreenshot is
// 8-bit RGB(A), non-interlaced, which takes zlib and the five row filters.
//
// The score has to ignore what two GPU paths legitimately do differently (antialiasing edges,
// a texel of filtering, rounding in a blend) and catch what a broken renderer does (a missing
// object, black terrain, the sky in the wrong colour, a shifted HUD). So:
//   - both images are box-downscaled by `scale` (default 2) first: single-pixel edge noise
//     averages out, a missing object does not;
//   - diffShare: the share of (downscaled) pixels whose perceptual colour distance (YIQ, the
//     metric pixelmatch uses) is above `threshold` (default 0.1 of the maximum);
//   - ssim: mean structural similarity of the luma over `window` x `window` blocks (default 8):
//     1 for the same picture, near 0 for unrelated ones, and robust to a uniform brightness shift
//     a different tone curve would give;
//   - meanDelta: the mean perceptual distance, 0..1.
// parityVerdict holds them against thresholds (s989: MEASURE_PARITY_MIN_SSIM / _MAX_DIFF).
//
//   node wasm-build/image-diff.mjs a.png b.png [--out diff.png] [--min-ssim 0.8] [--max-diff 0.1]
// prints one JSON line and exits 1 when the pair is outside the thresholds.

import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };

/** PNG bytes -> { width, height, data: RGBA Uint8Array }. 8-bit gray/RGB/gray+alpha/RGBA only. */
export function decodePng(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b.length < 8 || !b.subarray(0, 8).equals(SIG)) throw new Error('not a PNG');
  let off = 8, width = 0, height = 0, depth = 0, type = -1, interlace = 0;
  const idat = [];
  while (off + 8 <= b.length) {
    const len = b.readUInt32BE(off), kind = b.toString('latin1', off + 4, off + 8);
    const body = b.subarray(off + 8, off + 8 + len);
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      depth = body[8]; type = body[9]; interlace = body[12];
    } else if (kind === 'IDAT') idat.push(body);
    else if (kind === 'IEND') break;
    off += 12 + len;
  }
  if (!width || !height) throw new Error('PNG without IHDR');
  if (depth !== 8 || !(type in CHANNELS)) throw new Error(`unsupported PNG: bit depth ${depth}, colour type ${type}`);
  if (interlace) throw new Error('unsupported PNG: interlaced');
  const ch = CHANNELS[type], stride = width * ch;
  const raw = inflateSync(Buffer.concat(idat));
  if (raw.length < height * (stride + 1)) throw new Error(`PNG data short: ${raw.length} < ${height * (stride + 1)}`);
  const px = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[src + x];
      const a = x >= ch ? px[dst + x - ch] : 0;
      const up = y > 0 ? px[dst - stride + x] : 0;
      const c = x >= ch && y > 0 ? px[dst - stride + x - ch] : 0;
      let p;
      switch (f) {
        case 0: p = v; break;
        case 1: p = v + a; break;
        case 2: p = v + up; break;
        case 3: p = v + ((a + up) >> 1); break;
        case 4: {
          const e = a + up - c, pa = Math.abs(e - a), pb = Math.abs(e - up), pc = Math.abs(e - c);
          p = v + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c);
          break;
        }
        default: throw new Error(`PNG row ${y}: unknown filter ${f}`);
      }
      px[dst + x] = p & 255;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < width * height; i++, j += ch) {
    const o = i * 4;
    if (ch === 1 || ch === 2) { data[o] = data[o + 1] = data[o + 2] = px[j]; data[o + 3] = ch === 2 ? px[j + 1] : 255; }
    else { data[o] = px[j]; data[o + 1] = px[j + 1]; data[o + 2] = px[j + 2]; data[o + 3] = ch === 4 ? px[j + 3] : 255; }
  }
  return { width, height, data };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (const x of buf) c = CRC_TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(kind, body) {
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
  const kb = Buffer.from(kind, 'latin1');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([kb, body])));
  return Buffer.concat([len, kb, body, crc]);
}

/** { width, height, data: RGBA } -> PNG bytes (RGBA, filter 0). For the diff heat maps. */
export function encodePng({ width, height, data }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Box-downscale by an integer factor; returns RGB floats { width, height, rgb: Float32Array }. */
export function downscale(img, scale) {
  const w = Math.max(1, Math.floor(img.width / scale)), h = Math.max(1, Math.floor(img.height / scale));
  const rgb = new Float32Array(w * h * 3), n = scale * scale;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const o = ((y * scale + dy) * img.width + (x * scale + dx)) * 4;
          r += img.data[o]; g += img.data[o + 1]; b += img.data[o + 2];
        }
      }
      const o = (y * w + x) * 3;
      rgb[o] = r / n; rgb[o + 1] = g / n; rgb[o + 2] = b / n;
    }
  }
  return { width: w, height: h, rgb };
}

export const MAX_YIQ = 35215; // the YIQ distance of black against white (pixelmatch)
/** The squared YIQ distance of two RGB colours (0..MAX_YIQ), pixelmatch's metric. */
export function yiqDelta(r1, g1, b1, r2, g2, b2) {
  const y = (r1 - r2) * 0.29889531 + (g1 - g2) * 0.58662247 + (b1 - b2) * 0.11448223;
  const i = (r1 - r2) * 0.59597799 - (g1 - g2) * 0.27417610 - (b1 - b2) * 0.32180189;
  const q = (r1 - r2) * 0.21147017 - (g1 - g2) * 0.52261711 + (b1 - b2) * 0.31114694;
  return 0.5053 * y * y + 0.299 * i * i + 0.1957 * q * q;
}

/**
 * The perceptual difference of two decoded images of the same size. Returns
 * { width, height, scale, diffShare, meanDelta, ssim, mask } (mask: one byte per downscaled
 * pixel, 255 where it differs, for diffImage).
 */
export function compareImages(a, b, { scale = 2, threshold = 0.1, window = 8 } = {}) {
  if (a.width !== b.width || a.height !== b.height) throw new Error(`size differs: ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  const A = downscale(a, scale), B = downscale(b, scale);
  const n = A.width * A.height, limit = MAX_YIQ * threshold * threshold;
  const mask = new Uint8Array(n);
  let differ = 0, sum = 0;
  const la = new Float32Array(n), lb = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    const d = yiqDelta(A.rgb[o], A.rgb[o + 1], A.rgb[o + 2], B.rgb[o], B.rgb[o + 1], B.rgb[o + 2]);
    sum += Math.sqrt(Math.min(1, d / MAX_YIQ));
    if (d > limit) { differ++; mask[i] = 255; }
    la[i] = 0.299 * A.rgb[o] + 0.587 * A.rgb[o + 1] + 0.114 * A.rgb[o + 2];
    lb[i] = 0.299 * B.rgb[o] + 0.587 * B.rgb[o + 1] + 0.114 * B.rgb[o + 2];
  }
  const C1 = (0.01 * 255) ** 2, C2 = (0.03 * 255) ** 2;
  let ssimSum = 0, blocks = 0;
  const win = Math.max(2, Math.min(window, A.width, A.height));
  for (let by = 0; by + win <= A.height; by += win) {
    for (let bx = 0; bx + win <= A.width; bx += win) {
      let ma = 0, mb = 0;
      for (let y = by; y < by + win; y++) for (let x = bx; x < bx + win; x++) { ma += la[y * A.width + x]; mb += lb[y * A.width + x]; }
      const m = win * win; ma /= m; mb /= m;
      let va = 0, vb = 0, cov = 0;
      for (let y = by; y < by + win; y++) {
        for (let x = bx; x < bx + win; x++) {
          const da = la[y * A.width + x] - ma, db = lb[y * A.width + x] - mb;
          va += da * da; vb += db * db; cov += da * db;
        }
      }
      va /= m - 1; vb /= m - 1; cov /= m - 1;
      ssimSum += ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
      blocks++;
    }
  }
  const r4 = (x) => Number(x.toFixed(4));
  // lumShift: the median per-pixel luminance change (b - a, 0..255). A change of the whole
  // picture's tone (a gamma or contrast pass switched on or off) moves it; a local change (an NPC
  // walking, clouds drifting) leaves most pixels as they were and the median at ~0 (OT3-252).
  const shift = new Float32Array(n);
  for (let i = 0; i < n; i++) shift[i] = lb[i] - la[i];
  shift.sort();
  const lumShift = n ? r4(n % 2 ? shift[(n - 1) / 2] : (shift[n / 2 - 1] + shift[n / 2]) / 2) : 0;
  return { width: A.width, height: A.height, scale, diffShare: r4(differ / n), meanDelta: r4(sum / n), ssim: r4(blocks ? ssimSum / blocks : 1), lumShift, mask };
}

/** A heat map of compareImages' mask over a dimmed copy of `base` (downscaled size). */
export function diffImage(base, cmp) {
  const { width, height, scale, mask } = cmp;
  const S = downscale(base, scale);
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const l = (0.299 * S.rgb[i * 3] + 0.587 * S.rgb[i * 3 + 1] + 0.114 * S.rgb[i * 3 + 2]) * 0.35;
    data[i * 4] = mask[i] ? 255 : l; data[i * 4 + 1] = mask[i] ? 0 : l; data[i * 4 + 2] = mask[i] ? 255 : l; data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

/**
 * Is this a rendered scene (s65/s988's test, on a decoded image): many colours (4 bits a
 * channel), none dominating, neither black nor white. A pair of black frames would otherwise
 * be in perfect parity.
 * `fineDominant` (OT3-966) is the largest share at 5 bits a channel: a dark night frame puts half
 * its pixels in the one 4-bit bucket every channel < 16 falls in (s992 on 79e64d78: 54% at lum
 * 15.6, a real Balmora street), while a frame that really is one colour (a void or a fog fill
 * behind the HUD) stays above 90% at any of these widths. `scene` keeps the 4-bit rule.
 */
export function sceneStats(img, { maxDominant = 0.5 } = {}) {
  const counts = new Map(); const fine = new Uint32Array(1 << 15); let lum = 0;
  const n = img.width * img.height;
  for (let i = 0; i < n; i++) {
    const o = i * 4, r = img.data[o], g = img.data[o + 1], b = img.data[o + 2];
    const k = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4);
    counts.set(k, (counts.get(k) || 0) + 1);
    fine[(r >> 3) << 10 | (g >> 3) << 5 | (b >> 3)]++;
    lum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  let top = 0; for (const c of counts.values()) if (c > top) top = c;
  let fineTop = 0; for (const c of fine) if (c > fineTop) fineTop = c;
  const colours = counts.size, dominant = Number((top / n).toFixed(4)), meanLum = Number((lum / n).toFixed(1));
  const fineDominant = Number((fineTop / n).toFixed(4));
  return { colours, dominant, fineDominant, meanLum, scene: colours > 200 && dominant < maxDominant && meanLum > 8 && meanLum < 245 };
}

/**
 * A DARK ROOM IS A SCENE TOO (s2165 on 65b8c54f, 24 December). The count of colours calls the hold of the prison ship "no scene": 134 colours
 * on high, 46 on low, all of them brown, and rightly drawn. What a black, one-coloured or fogged-over frame lacks is detail EVERYWHERE: the
 * frame is cut into 16 x 9 tiles, and a tile counts when its brightness spreads by `least` or more (standard deviation, of 255).
 * All 24 pictures of that run have 0.965 or more of their tiles so; a black frame with the HUD and a window on it does not come to ROOM_MIN_DETAIL (s2165plan.test.ts).
 */
export function detailShare(img, { cols = 16, rows = 9, least = 2 } = {}) {
  let n = 0;
  for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) {
    const x0 = Math.floor(tx * img.width / cols), x1 = Math.floor((tx + 1) * img.width / cols);
    const y0 = Math.floor(ty * img.height / rows), y1 = Math.floor((ty + 1) * img.height / rows);
    let sum = 0, sq = 0, c = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const o = (y * img.width + x) * 4, l = 0.2126 * img.data[o] + 0.7152 * img.data[o + 1] + 0.0722 * img.data[o + 2];
      sum += l; sq += l * l; c++;
    }
    if (c && Math.sqrt(Math.max(0, sq / c - (sum / c) ** 2)) >= least) n++;
  }
  return Number((n / (cols * rows)).toFixed(3));
}
/** Is this a rendered room, however dark? `stats` of sceneStats, `share` of detailShare. */
export const ROOM_MIN_DETAIL = 0.8;
export const isRoom = (stats, share) => stats.meanLum > 4 && stats.meanLum < 245 && stats.fineDominant < 0.5 && share >= ROOM_MIN_DETAIL;

/**
 * OT3-811: LAND DRAWN BLACK. s989 on b7c67860 (WebGL2, Arc A750) drew stretches of land around
 * Balmora as pure (0,0,0) with lit rocks and trees standing on them, and the fog fading over the
 * top: 1-3% of the frame. A rendered scene has almost no exact black (every shot of that run and of
 * 0ed264dd's s992, night included, stays under 0.2%; the WebGPU pass of the same views under 0.12%),
 * so the share of exact-black pixels above the HUD (the top `top` of the frame; the HUD's black
 * boxes sit lower) is the check: `black` when it is over `maxShare`.
 * Returns { share, pixels, black }.
 */
export function blackLand(img, { top = 0.78, maxShare = 0.005 } = {}) {
  const rows = Math.max(0, Math.min(img.height, Math.floor(img.height * top)));
  const n = rows * img.width;
  // A black pixel counts only inside a solid 3x3 black patch (s992 on 4af9ae17: night canopy
  // speckle reached 0.55% exact black with no pixel whose 8 neighbours are black; land drawn
  // black is a solid stretch).
  const w = img.width, d = img.data;
  const isB = (x, y) => { const o = (y * w + x) * 4; return d[o] === 0 && d[o + 1] === 0 && d[o + 2] === 0; };
  let pixels = 0;
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      if (!isB(x, y)) continue;
      let solid = true;
      for (let b = -1; b <= 1 && solid; b++) for (let a = -1; a <= 1; a++) if (!isB(x + a, y + b)) { solid = false; break; }
      if (solid) pixels++;
    }
  }
  const share = n ? Number((pixels / n).toFixed(4)) : 0;
  return { share, pixels, black: share > maxShare };
}

/**
 * Up to `most` points in the middle of black land (blackLand's, 9 x 9 of pure black), far from each other, as shares of the
 * picture's width and height from its upper left: where black-probe.mjs asks which draw made it so.
 */
export function blackPoints(img, { top = 0.78, most = 5 } = {}) {
  const w = img.width, d = img.data, rows = Math.floor(img.height * top), found = [];
  const isB = (x, y) => { const o = (y * w + x) * 4; return d[o] === 0 && d[o + 1] === 0 && d[o + 2] === 0; };
  for (let y = 8; y < rows - 8; y += 8) {
    for (let x = 8; x < w - 8; x += 8) {
      let solid = isB(x, y);
      for (let b = -4; b <= 4 && solid; b += 2) for (let a = -4; a <= 4 && solid; a += 2) solid = isB(x + a, y + b);
      if (solid) found.push([x, y]);
    }
  }
  const out = [];
  while (found.length && out.length < most) { // the one farthest from those taken
    let best = found[found.length >> 1], far = -1;
    if (out.length) for (const p of found) { const near = out.reduce((m, q) => Math.min(m, Math.hypot(p[0] - q[0], p[1] - q[1])), Infinity); if (near > far) { far = near; best = p; } }
    if (out.length && far < 24) break;
    out.push(best);
  }
  return out.map(([x, y]) => [(x + 0.5) / w, (y + 0.5) / img.height]);
}

/**
 * OT3-966: MISSING TEXTURES. A texture OpenMW cannot load is drawn with its warning image
 * (components/resource/imagemanager.cpp createWarningImage): flat (255,0,255). Lit and fogged it
 * stays a colour whose red and blue are alike and whose green is near nothing; Morrowind's own
 * purples (heather, Telvanni, magic) carry green. A pixel counts when min(r,b) >= 24 (a moonlit
 * magenta is ~(38,0,64)), green < a third of min(r,b), and min(r,b) >= 0.55 x max(r,b). Every shot
 * of webgpu-b7c6786's s989, s992, s1000, s1001, s1002 and s1010-s1013, both renderers, night
 * included, has 0 such pixels above the HUD. Returns { share, pixels } over the top `top` of the frame.
 */
export function warningMagenta(img, { top = 0.78 } = {}) {
  const rows = Math.max(0, Math.min(img.height, Math.floor(img.height * top)));
  const n = rows * img.width;
  let pixels = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const r = img.data[o], g = img.data[o + 1], b = img.data[o + 2];
    const lo = r < b ? r : b, hi = r < b ? b : r;
    if (lo >= 24 && g * 3 < lo && lo * 100 >= hi * 55) pixels++;
  }
  return { share: n ? Number((pixels / n).toFixed(5)) : 0, pixels };
}

/**
 * OT3-1104: NIGHT POSTERIZATION. The web scene is written to an 8-bit target and the adjustments
 * pass lifts it with pow(rgb, 1 / gamma) (1.2 on the web), so the screen's dark levels are only
 * the images of whole scene levels: scene 0..4 -> 0, 3, 4, 6, 8. A night still of 88b3e8a1's s992
 * has NO pixel at green levels 1, 2, 5, 7, 9, 12, 15, 18 and 22, against 8,000-62,000 at each
 * neighbour. This counts, over the top `top` of the frame (the HUD sits lower), the green levels
 * from `from` to `to` that no pixel has, and the histogram of that range. `gaps` empty is a frame
 * whose dark end has every level (the dither's pass: none from 3 to 30). A frame with no pixel in
 * the range at all says nothing (`empty`).
 * Returns { gaps: [levels], counts: [count per level from..to], pixels (in range), empty }.
 */
export function levelGaps(img, { top = 0.78, from = 1, to = 30 } = {}) {
  const rows = Math.max(0, Math.min(img.height, Math.floor(img.height * top)));
  const n = rows * img.width;
  const counts = new Array(to - from + 1).fill(0);
  let pixels = 0;
  for (let i = 0; i < n; i++) {
    const g = img.data[i * 4 + 1];
    if (g >= from && g <= to) { counts[g - from]++; pixels++; }
  }
  const gaps = [];
  for (let l = from; l <= to; l++) if (counts[l - from] === 0) gaps.push(l);
  return { gaps, counts, pixels, empty: pixels === 0 };
}

/** The pair against the thresholds: { pass, reasons[] }. */
export function parityVerdict(cmp, { minSsim = 0.8, maxDiffShare = 0.1 } = {}) {
  const reasons = [];
  if (!(cmp.ssim >= minSsim)) reasons.push(`ssim ${cmp.ssim} < ${minSsim}`);
  if (!(cmp.diffShare <= maxDiffShare)) reasons.push(`${Math.round(cmp.diffShare * 1000) / 10}% of pixels differ > ${Math.round(maxDiffShare * 1000) / 10}%`);
  return { pass: reasons.length === 0, reasons };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
  const out = opt('--out', null), minSsim = Number(opt('--min-ssim', 0.8)), maxDiffShare = Number(opt('--max-diff', 0.1));
  if (args.length !== 2) { console.error('usage: node wasm-build/image-diff.mjs a.png b.png [--out diff.png] [--min-ssim 0.8] [--max-diff 0.1]'); process.exit(2); }
  const [a, b] = args.map((p) => decodePng(readFileSync(p)));
  const cmp = compareImages(a, b);
  const v = parityVerdict(cmp, { minSsim, maxDiffShare });
  if (out) writeFileSync(out, encodePng(diffImage(a, cmp)));
  const { mask, ...rest } = cmp;
  console.log(JSON.stringify({ ...rest, a: sceneStats(a), b: sceneStats(b), ...v }));
  process.exit(v.pass ? 0 : 1);
}
