#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Does a shader of today read something the WebGPU engine rebuild has no place for (OT3-2581)? A texture without a place takes
// the shader out of the rebuild without a word: what it draws stays on the old path and nothing gets faster. A value without
// a place stops the rebuild's shader build. ?dryroof= did the first to every solid object with its switch OFF: its shaders
// named the map whether it was asked for or not (OT3-1238).
//
//   node wasm-build/webgpu/rebuildcheck.mjs     no output: everything has its place. Else what has none, and in which shaders
//
// It reads objects.* and terrain*.* as the engine would send them, for every material permutations.mjs lists and every set of
// global defines that is baked: so with every switch as players have it, and with those looks whose shaders are baked beside. rebuild-knows.json is the list it holds them against.
// Not seen here: what naga makes of them (gen-wgsl.mjs says that itself), and the shaders the rebuild leaves alone (water, sky,
// grass, people's own effects).

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { effectiveKey } from './keycheck.mjs';
import { GLOBAL_DEFINE_SETS, GLOBAL_DEFINES, permutations } from './permutations.mjs';
import { SHADER_DIR } from './wgsl-bake.mjs';
import { FRAME_BLOCK, SHARED_BLOCKS, splitTopLevel } from './wgsl-prep.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const readKnows = (path = join(HERE, 'rebuild-knows.json')) => JSON.parse(readFileSync(path, 'utf8'));
const READ_FROM_FRAME = new Set([...FRAME_BLOCK.members, ...SHARED_BLOCKS.flatMap((b) => b.members)].map(([n]) => n));

// ---- a template as ShaderManager sends it, and what is left of it after the #ifs ---------------------------

/** Its text with the #includes and links in place, not yet substituted. A file stands at EVERY place that names it: the first may be
 *  in a branch that is off (the lighting is linked once for each method), and real repeats fall to the files' own #ifndef. */
export function wholeTemplate(name, root = SHADER_DIR) {
  const above = [];
  const visit = (p) => {
    if (above.includes(p)) return ''; // fragment.glsl includes fragment.h.glsl, which links it
    above.push(p);
    const text = readFileSync(p, 'utf8').replace(/^[ \t]*(?:#include|[@$]link)[ \t]+"([^"]+)"(?:[ \t]+if[ \t]+([^\n]+))?[^\n]*$/gm, (line, file, when) => {
      const t = [join(root, file), join(dirname(p), file)].find((x) => existsSync(x));
      if (!t) throw new Error(`${p}: no ${file}`);
      return when ? `#if ${when}\n${visit(t)}\n#endif` : visit(t);
    });
    above.pop();
    return text;
  };
  return visit(existsSync(join(root, name)) ? join(root, name) : join(root, 'compatibility', name));
}

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, ''));

/** Every @name as its value, every @foreach written out. A name nobody defines is an error, as in the engine. */
export function substitute(text, defines) {
  const loops = text.replace(/@foreach\s+(\w+)\s+@(\w+)([\s\S]*?)@endforeach/g, (_, it, list, body) => {
    if (defines[list] === undefined) throw new Error(`undefined @${list}`);
    return defines[list].split(',').filter(Boolean).map((v) => body.replaceAll(new RegExp(`@${it}\\b`, 'g'), v)).join('\n');
  });
  return loops.replace(/@(\w+)/g, (_, n) => { if (defines[n] === undefined) throw new Error(`undefined @${n}`); return defines[n]; });
}

/** What the compiler sees: { text: the lines of the branches that are on, macros: name -> its text, not put in place }. */
export function preprocess(text, given = {}) {
  const macros = new Map(Object.entries(given)), all = new Map(macros), out = [], stack = [];
  const expand = (s, deep = 0) => s.replace(/\b[A-Za-z_]\w*\b/g, (n) => (macros.has(n) && deep < 20 ? `(${expand(macros.get(n), deep + 1)})` : '0'));
  const value = (e) => {
    const s = expand(e.replace(/\bdefined\s*(?:\(\s*(\w+)\s*\)|(\w+))/g, (_, a, b) => (macros.has(a ?? b) ? '1' : '0')));
    if (!/^[\d\s.()!&|<>=+*/%-]+$/.test(s)) throw new Error(`#if not understood: ${e} -> ${s}`);
    return !!Number(new Function(`return (${s});`)());
  };
  const on = () => stack.every((f) => f.on);
  for (const line of text.split('\n')) {
    const m = /^\s*#\s*(if|ifdef|ifndef|elif|else|endif|define|undef)\b\s*(.*)$/.exec(line);
    if (!m) { if (on() && !/^\s*#/.test(line)) out.push(line); continue; }
    const [, word, rest] = m, top = stack.at(-1);
    if (word === 'if' || word === 'ifdef' || word === 'ifndef') {
      const yes = on() && (word === 'if' ? value(rest) : macros.has(rest.trim()) === (word === 'ifdef'));
      stack.push({ on: yes, done: yes || !on() });
    } else if (word === 'elif' || word === 'else') {
      if (!top) throw new Error(`#${word} without #if`);
      top.on = false;
      top.on = !top.done && (word === 'else' || value(rest));
      top.done ||= top.on;
    } else if (word === 'endif') { if (!stack.pop()) throw new Error('#endif without #if'); } else if (on()) {
      const d = /^(\w+)(\([^)]*\))?\s*(.*)$/.exec(rest);
      if (word === 'undef') macros.delete(d[1]);
      else { all.set(d[1], `${all.get(d[1]) ?? ''} ${d[3]}`); if (!d[2]) macros.set(d[1], d[3]); }
    }
  }
  if (stack.length) throw new Error('#if without #endif');
  return { text: out.join('\n'), macros: all };
}

/** { textures, values }: the samplers that main() reads, itself or in what it calls (the bake drops the rest), and the values
 *  the shader declares: one that nobody reads has its place in the block too. A function that is called and has no body here is an
 *  error: then a part of the shader is missing, and "nothing found" would mean nothing. */
export function uniformsOf({ text: source, macros = new Map() }) {
  const textures = new Set(), values = new Set();
  const rest = source.replace(/(?:\blayout\s*\([^)]*\)\s*)?\buniform\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+([^;{]+);/g, (_, type, names) => {
    for (const n of names.split(',')) (/sampler/.test(type) ? textures : values).add(/\w+/.exec(n)[0]);
    return '';
  });
  const parts = new Map([...macros].map(([n, t]) => [n, [t]])), read = new Set(), promised = new Set(), bodies = new Set(), todo = ['main'];
  for (const i of splitTopLevel(rest)) {
    if (i.kind === 'func') bodies.add(i.name);
    const proto = i.kind === 'decl' && /^\s*(?:\w+\s+)+(\w+)\s*\([^()]*\)\s*;/.exec(i.text);
    if (proto) promised.add(proto[1]);
    // a global that is set where it is declared is read by whoever names it
    const names = i.kind === 'func' ? [i.name] : /=/.test(i.text) ? [/(\w+)\s*(?:\[[^\]]*\]\s*)?=/.exec(i.text)?.[1]] : [];
    for (const n of names) if (n) parts.set(n, [...(parts.get(n) ?? []), i.kind === 'func' ? i.body : i.text]);
  }
  while (todo.length) {
    const n = todo.pop();
    if (read.has(n)) continue;
    read.add(n);
    for (const t of parts.get(n) ?? []) for (const [w] of t.matchAll(/[A-Za-z_]\w*/g)) if (!read.has(w) && (parts.has(w) || textures.has(w) || promised.has(w))) todo.push(w);
  }
  if (!bodies.has('main')) throw new Error('no main()');
  const missing = [...promised].filter((n) => read.has(n) && !bodies.has(n));
  if (missing.length) throw new Error(`called, but its body is not in the text: ${missing.join(', ')}`);
  for (const t of textures) if (!read.has(t)) textures.delete(t);
  return { textures, values };
}

// ---- the check ---------------------------------------------------------------------------------------------

const TEMPLATES = /^(?:compatibility\/)?(objects|terrain|terrain_layers)\.(vert|frag)$/;

/** What has no place: [{ name, kind: 'texture' | 'value', shaders: [template], count, of }], and how many shaders were read. */
export function check({ root = SHADER_DIR, knows = readKnows(), perms = permutations(), sets = GLOBAL_DEFINE_SETS } = {}) {
  const found = new Map(), done = new Set(), texts = new Map(), counts = {};
  for (const [template, defines, , , osgDefines = ''] of perms) {
    const t = TEMPLATES.exec(template);
    if (!t) continue;
    const surface = t[1] === 'objects' ? 'objects' : 'terrain', osg = Object.fromEntries([...osgDefines.matchAll(/#define (\w+) (\S+)/g)].map((m) => [m[1], m[2]]));
    if (!texts.has(template)) texts.set(template, stripComments(wholeTemplate(template, root)));
    for (const set of sets) {
      const all = { ...GLOBAL_DEFINES, ...set, ...defines }, key = effectiveKey(template, all, osgDefines);
      if (done.has(key)) continue;
      done.add(key);
      counts[template] = (counts[template] ?? 0) + 1;
      const { textures, values } = uniformsOf(preprocess(substitute(texts.get(template), all), osg));
      const old = (n) => n !== 'note' && String(knows.old[n] ?? '').split(' ').some((d) => ({ ...all, ...osg }[d] ?? '0') !== '0');
      const say = (name, kind) => {
        const f = found.get(name) ?? found.set(name, { name, kind, shaders: {} }).get(name);
        f.shaders[template] = (f.shaders[template] ?? 0) + 1;
      };
      for (const n of textures) if (![...knows.textures[surface], ...knows.textures.both].includes(n) && !old(n)) say(n, 'texture');
      for (const n of values) if (!READ_FROM_FRAME.has(n) && ![...knows.values.frame, ...knows.values.both, ...(knows.values[surface] ?? [])].includes(n) && !old(n)) say(n, 'value');
    }
  }
  return { found: [...found.values()], counts };
}

export function report({ found, counts }) {
  return found.map((f) => {
    const where = Object.entries(f.shaders).map(([t, n]) => `${n} of ${counts[t]} ${t}`).join(', ');
    return f.kind === 'texture'
      ? `the texture ${f.name} has no place in the WebGPU rebuild, and shaders of the bake read it (${where}): what these draw would stay on the old path without a word. Read it behind a define that is off, or give it a place (rebuild-knows.json)`
      : `the value ${f.name} has no place in the WebGPU rebuild, and shaders of the bake have it (${where}): the rebuild's shader build would stop, whether the look is on or not. Declare it behind a define that is off, or give it a place (rebuild-knows.json)`;
  }).join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const at = process.argv.indexOf('--shaders'), text = report(check(at > 0 ? { root: process.argv[at + 1] } : {}));
  if (text) console.log(text);
  process.exitCode = text ? 1 : 0;
}
