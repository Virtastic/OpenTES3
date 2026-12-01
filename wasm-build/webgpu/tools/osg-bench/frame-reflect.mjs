#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1029 (round 12): the bench's reflections with the frame uniforms in their own block (wgsl-prep
// FRAME_BLOCK), made from another set's (reflect-shared: round 7's shared blocks) by the same split the
// bake makes (frameBlockOf, layoutBlock), so osg-bench measures the same five programs before and after.
//
//   node frame-reflect.mjs <in dir> <out dir>      (pairs.txt is copied)
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRAME_BLOCK, UNIFORM_GROUP, frameBlockOf, layoutBlock } from '../../wgsl-prep.mjs';

// The layout type of a reflected member (wgsl-prep widens scalar/vec2/vec3 arrays to vec4 elements).
const layoutType = (u) => (u.arrayCount && /^(float|int|uint|bool|vec2|vec3|ivec2|ivec3)$/.test(u.type) ? 'vec4' : u.type);

export function splitFrame(text) {
  const lines = text.split('\n');
  const own = lines.map((l) => l.split(' ')).filter((w) => w[0] === 'block' && Number(w[1]) === UNIFORM_GROUP && (w[2] === '0' || w[2] === '1'));
  if (own.length !== 1) return text;
  const binding = own[0][2];
  const members = lines.map((l) => l.split(' ')).filter((w) => w[0] === 'uniform' && w[1] === String(UNIFORM_GROUP) && w[2] === binding)
    .map((w) => ({ offset: Number(w[3]), type: w[4], arrayCount: Number(w[5]), name: w[6] }));
  const frame = frameBlockOf(members);
  if (!frame) return text;
  const rest = members.filter((m) => !frame.taken.has(m.name));
  const l = layoutBlock(rest.map((m) => ({ type: layoutType(m), arrayCount: m.arrayCount })));
  const out = [];
  for (const line of lines) {
    const w = line.split(' ');
    if (w[0] === 'block' && w[1] === String(UNIFORM_GROUP) && w[2] === binding) {
      if (rest.length) {
        out.push(`block ${UNIFORM_GROUP} ${binding} ${l.size}`);
        rest.forEach((m, k) => out.push(`uniform ${UNIFORM_GROUP} ${binding} ${l.offsets[k]} ${m.type} ${m.arrayCount} ${m.name}`));
      }
      continue;
    }
    if (w[0] === 'uniform' && w[1] === String(UNIFORM_GROUP) && w[2] === binding) continue;
    if (w[0] === 'texture' && !out.some((x) => x.startsWith(`block ${UNIFORM_GROUP} ${FRAME_BLOCK.binding} `))) {
      out.push(`block ${UNIFORM_GROUP} ${FRAME_BLOCK.binding} ${frame.size}`);
      for (const f of frame.list) if (!f.pad) out.push(`uniform ${UNIFORM_GROUP} ${FRAME_BLOCK.binding} ${f.offset} ${f.type} 0 ${f.name}`);
    }
    out.push(line);
  }
  if (!out.some((x) => x.startsWith(`block ${UNIFORM_GROUP} ${FRAME_BLOCK.binding} `))) {
    const at = out.findIndex((x) => x.startsWith('input ') || x === '');
    const block = [`block ${UNIFORM_GROUP} ${FRAME_BLOCK.binding} ${frame.size}`,
      ...frame.list.filter((f) => !f.pad).map((f) => `uniform ${UNIFORM_GROUP} ${FRAME_BLOCK.binding} ${f.offset} ${f.type} 0 ${f.name}`)];
    out.splice(at < 0 ? out.length : at, 0, ...block);
  }
  return out.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , inDir, outDir] = process.argv;
  mkdirSync(outDir, { recursive: true });
  for (const f of readdirSync(inDir)) {
    if (f.endsWith('.reflect')) writeFileSync(join(outDir, f), splitFrame(readFileSync(join(inDir, f), 'utf8')));
    else copyFileSync(join(inDir, f), join(outDir, f));
  }
}
