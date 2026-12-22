// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2480: the drawn-face repairs of the mesh fix list (tools/mesh-fixlist.mjs, mesh-smear.mjs,
// mesh-repairs.mjs) and the block they wrote, checked against the player's own BSAs when they are here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain ESM tool, no types
import { applyGeometryFixes, entryLines, parseGeometryFixes, parsePatch, patchText, shippedEditor } from '../tools/mesh-fixlist.mjs';
// @ts-expect-error plain ESM tool, no types
import { drawnModel, DRAWN, openWorld, Scene, trianglesOf } from '../tools/mesh-scene.mjs';
// @ts-expect-error plain ESM tool, no types
import { smearPlan, stretch } from '../tools/mesh-smear.mjs';
// @ts-expect-error plain ESM tool, no types
import { backSteps, BEGIN, cleanedAway, coveredFaces, END, patchable } from '../tools/mesh-repairs.mjs';
// @ts-expect-error plain ESM tool, no types
import { nifHashHex, replaceBlock } from '../tools/mesh-cost.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Shape = { verts: number[][]; uvs: number[][]; tris: number[][]; normals?: number[][] };
/** A parsed NIF with one shape under one node, as parseNif gives it. */
function nifOf({ verts, uvs, tris, normals }: Shape) {
  const shape = { type: 'NiTriShape', kind: 'shape', name: 'Tri Wall 01', flags: 0, trans: [0, 0, 0], rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: 1, props: [3], ctrl: -1, extra: -1, data: 2, skin: -1 };
  const data = { type: 'NiTriShapeData', kind: 'tridata', nv: verts.length, verts: Float32Array.from(verts.flat()), normals: Float32Array.from((normals ?? verts.map(() => [0, 0, 1])).flat()), colors: null, uvSets: 1, uvs: Float32Array.from(uvs.flat()), tris: Uint16Array.from(tris.flat()) };
  return { roots: [0], blocks: [{ type: 'NiNode', kind: 'node', name: 'root', flags: 0, trans: [0, 0, 0], rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: 1, props: [], ctrl: -1, extra: -1, children: [1] }, shape, data,
    { type: 'NiTexturingProperty', kind: 'prop', slots: [{ slot: 0, src: 4, clamp: 3, uvSet: 0 }] }, { type: 'NiSourceTexture', external: true, file: 'tx_wall.tga' }] } as any;
}
const quad = (z = 0) => [[0, 0, z], [100, 0, z], [100, 100, z], [0, 100, z]];
const square = [[0, 0], [1, 0], [1, 1], [0, 1]];

test('a patch reads and writes as the engine takes it', () => {
  const text = 'uv 3 0.5 -0.25; copy 7; copy 8 1 2; back 2; tri 1 0 2 4; add 1 2 3; drop 9';
  assert.equal(patchText(parsePatch(text)), text);
  for (const bad of ['', 'uv 1', 'uv 1 2 3 4', 'uv -1 0 0', 'uv 70000 0 0', 'copy 1 0.5', 'tri 0 1 2', 'add 1 2 3 4', 'drop x', 'move 1', 'uv 1 0 0;'])
    assert.throws(() => parsePatch(bad), /patch step/, bad);
  const list = ['version: 1', 'meshes:', ...entryLines({ path: 'meshes\\x\\a.nif', hash: '01', why: ['w'], patches: [{ shape: 'Tri Wall 01', steps: parsePatch('drop 0') }] })].join('\n');
  assert.deepEqual(parseGeometryFixes(list).map(({ mesh, drawnOnly, fixes }: any) => ({ mesh, drawnOnly, fixes })), [{ mesh: 'meshes/x/a.nif', drawnOnly: true, fixes: [{ shape: 'Tri Wall 01', patch: [['drop', 0]] }] }]);
  assert.throws(() => parseGeometryFixes(list.replace('    drawn_only: true\n', '')), /drawn_only/);
});

test('a face seen from behind gets a back that looks the other way and keeps its front', () => {
  const nif = nifOf({ verts: quad(), uvs: square, tris: [[0, 1, 2], [0, 2, 3]] });
  const behind = (M: any) => new Scene([{ model: M, m: [1, 0, 0, 0, 1, 0, 0, 0, 1], p: [0, 0, 0], s: 1, ref: null }]).trace([70, 30, -50], [0, 0, 1], DRAWN, 0, 500);
  const M = drawnModel(nif);
  assert.equal(behind(M), null, 'nothing is drawn from behind');
  assert.ok(patchable(nif, M.shapes[0]));
  const { backs, adds } = backSteps(M.shapes[0], [0], 4);
  applyGeometryFixes(nif, [{ shape: 'tri wall 01', patch: [...backs, ...adds] }]);
  assert.ok(behind(drawnModel(nif)), 'the back is drawn');
  const d = nif.blocks[2];
  assert.equal(d.nv, 7);
  assert.deepEqual([...d.tris], [0, 1, 2, 0, 2, 3, 4, 5, 6]);
  assert.deepEqual([...d.normals.slice(12)], [-0, -0, -1, -0, -0, -1, -0, -0, -1]);
});

test('a face covered by others of its texture goes, one that shows somewhere stays', () => {
  const twin = nifOf({ verts: [...quad(), ...quad()], uvs: [...square, ...square.map(([u, v]) => [v!, u!])], tris: [[0, 1, 2], [0, 2, 3], [4, 5, 7], [5, 6, 7]] });
  assert.equal(coveredFaces(drawnModel(twin)).length, 2);
  const half = nifOf({ verts: [...quad(), [50, 10, 0], [150, 10, 0], [50, 90, 0]], uvs: [...square, [0, 0], [1, 0], [0, 1]], tris: [[0, 1, 2], [0, 2, 3], [4, 5, 6]] });
  assert.deepEqual(coveredFaces(drawnModel(half)), []);
  const apart = nifOf({ verts: [...quad(), ...quad(0.5)], uvs: [...square, ...square], tris: [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7]] });
  assert.deepEqual(coveredFaces(drawnModel(apart)), []);
});

test('of two faces in one place the one lit from outside stays, else the one drawn last', () => {
  const up = [0, 0, 1], down = [0, 0, -1], side = [1, 0, 0], four = (n: number[]) => [n, n, n, n];
  const pair = (first: number[], second: number[]) => { const nif = nifOf({ verts: [...quad(), ...quad()], uvs: [...square, ...square.map(([u, v]) => [v!, u!])], normals: [...four(first), ...four(second)], tris: [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7]] }); return coveredFaces(drawnModel(nif), { nif }).sort(); };
  assert.deepEqual(pair(up, up), [0, 1], 'the later one is what the original shows');
  assert.deepEqual(pair(up, side), [2, 3]);
  assert.deepEqual(pair(side, up), [0, 1]);
  assert.deepEqual(pair(up, down), [0, 1], 'the cleanup turns the inverted one round, so it is as good');
  // A small sound face in a big one that is lit from the side: either loss shows, so both stay.
  const small = nifOf({ verts: [...quad(), [10, 10, 0], [50, 10, 0], [10, 50, 0]], uvs: [...square, [0, 0], [1, 0], [0, 1]], normals: [...four(side), up, up, up], tris: [[0, 1, 2], [0, 2, 3], [4, 5, 6]] });
  assert.deepEqual(coveredFaces(drawnModel(small), { nif: small }), []);
});

const noise = { w: 32, h: 32, rgba: Uint8Array.from({ length: 4 * 32 * 32 }, (_, i) => ((i >> 2) * 2654435761 >>> 7) % 251) };
test('a smeared face is laid out like the rest; sound faces and every position stay', () => {
  // A big sound floor, and a wall on its edge whose texture has no height.
  const nif = nifOf({ verts: [[0, 0, 0], [400, 0, 0], [400, 400, 0], [0, 400, 0], [100, 0, -100], [0, 0, -100]], uvs: [[0, 0], [4, 0], [4, 4], [0, 4], [1, 0], [0, 0]], tris: [[0, 1, 2], [0, 2, 3], [0, 5, 4], [0, 4, 1]] });
  const s = drawnModel(nif).shapes[0], plan = smearPlan(s, noise);
  assert.deepEqual(plan.smeared.map((t: any) => t.tri).sort(), [2, 3]);
  assert.deepEqual([...plan.fixed].sort(), [2, 3]);
  const before = corners(nif);
  applyGeometryFixes(nif, [{ shape: s.name, patch: plan.steps }]);
  const after = corners(nif);
  for (let t = 0; t < 4; t++) assert.deepEqual(after[t].p, before[t].p, `triangle ${t} stays where it is`);
  for (const t of [0, 1]) assert.deepEqual(after[t].uv, before[t].uv, `triangle ${t} keeps its texture`);
  for (const t of [2, 3]) { const q = stretch(after[t].p, after[t].uv)!; assert.ok(q.min > q.max / 4, `triangle ${t}: ${q.min} to ${q.max}`); }
  // A border that runs along its texture on purpose shows nothing.
  const strips = { w: 32, h: 32, rgba: Uint8Array.from({ length: 4 * 32 * 32 }, (_, i) => (((i >> 2) >> 5) * 97) % 251) };
  assert.deepEqual(smearPlan(drawnModel(nifOf({ verts: [[0, 0, 0], [400, 0, 0], [400, 400, 0], [0, 400, 0], [100, 0, -100]], uvs: [[0, 0], [4, 0], [4, 4], [0, 4], [0, -1]], tris: [[0, 1, 2], [0, 2, 3], [0, 4, 1]] })).shapes[0], strips).smeared.length, 0);
});

/** Every triangle of the one patched shape: its corners and their texture coordinates. */
function corners(nif: any, name = 'Tri Wall 01') {
  const s = nif.blocks.find((b: any) => b.type === 'NiTriShape' && b.name.toLowerCase() === name.toLowerCase()), d = nif.blocks[s.data];
  return trianglesOf(d).map((t: number[]) => ({ p: t.slice(0, 3).map((v) => [...d.verts.slice(3 * v, 3 * v + 3)] as number[]), uv: t.slice(0, 3).map((v) => (d.uvs ? [d.uvs[2 * v], d.uvs[2 * v + 1]] : [0, 0]) as number[]) }));
}

const repo = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const LIST = repo('openmw/files/data/meshfixes/meshfixes.yaml');
const DATA = process.env['OMW_MWDATA'] ?? repo('play/mwdata');
const retail = existsSync(`${DATA}/Morrowind.bsa`) && existsSync(LIST);

test('the shipped repairs: each entry is for the retail file, moves nothing, and opens no hole', { skip: retail ? false : 'no retail data' }, () => {
  const text = readFileSync(LIST, 'utf8'), a = text.indexOf(BEGIN), b = text.indexOf(END);
  assert.ok(a > 0 && b > a);
  const mine: Map<string, any> = new Map(parseGeometryFixes(text.slice(a, b)).map((e: any) => [e.mesh.replace(/\//g, '\\'), e]));
  assert.ok(mine.size >= 30, `${mine.size} meshes`);
  const earlier = shippedEditor(replaceBlock(text, [], BEGIN, END, 'mesh fix list')), bad: string[] = [];
  const W = openWorld(DATA, { edit: (path: string, nif: any, buf: Buffer) => {
    const e = mine.get(path); if (!e) return;
    if (nifHashHex(buf) !== e.hash) { bad.push(`${path}: not this file`); return; }
    earlier(path, nif, buf);
    const M = drawnModel(nif), was: Map<string, any[]> = new Map(e.fixes.map((f: any) => [f.shape, corners(nif, f.shape)]));
    const covered = new Set<string>(); if (e.fixes.some((f: any) => f.patch.some(([w]: any) => w === 'drop'))) for (const k of coveredFaces(M, { nif })) covered.add(`${M.shapes[M.shape[k]].name}|${M.tri[k]}`);
    for (const f of e.fixes) if (!M.shapes.some((s: any) => s.name === f.shape && patchable(nif, s))) bad.push(`${path}: ${f.shape} cannot be patched`);
    // A repeat is a step only where its first copy goes too; else the cleanup drops it.
    for (const f of e.fixes) { const drops = f.patch.filter(([w]: any) => w === 'drop').map(([, t]: any) => t), away = cleanedAway(nif, M.shapes.find((s: any) => s.name === f.shape)), was0 = was.get(f.shape)!;
      for (const t of drops) if (away.has(t) && !drops.some((q: number) => !away.has(q) && key(was0[q].p) === key(was0[t].p))) bad.push(`${path}: ${f.shape} ${t} is a repeat the cleanup drops by itself`); }
    applyGeometryFixes(nif, e.fixes);
    const made = drawnModel(nif);
    const away = covered.size ? made.shapes.map((x: any) => cleanedAway(nif, x)) : [], sure = (m: any, k: number) => away[m.shape[k]].has(m.tri[k]);
    if (covered.size) for (const k of coveredFaces(made, { nif, gone: Array.from({ length: made.n }, (_, q) => q).filter((q) => sure(made, q)) })) if (e.fixes.some((f: any) => f.shape === made.shapes[made.shape[k]].name) && !sure(made, k)) bad.push(`${path}: ${made.shapes[made.shape[k]].name} ${made.tri[k]} still lies in others`);
    for (const f of e.fixes) {
      const old = was.get(f.shape)!, now = corners(nif, f.shape), dropped = new Set(f.patch.filter(([w]: any) => w === 'drop').map(([, t]: any) => t));
      for (const t of dropped) if (!covered.has(`${f.shape}|${t}`)) bad.push(`${path}: ${f.shape} ${t} is not covered by others`);
      const left = old.filter((_: any, t: number) => !dropped.has(t));
      left.forEach((o: any, i: number) => { if (JSON.stringify(o.p) !== JSON.stringify(now[i].p)) bad.push(`${path}: ${f.shape} ${i} moved`); });
      const fronts = new Set(left.map((o: any) => key(o.p)));
      for (const n of now.slice(left.length)) if (!fronts.has(key([n.p[0], n.p[2], n.p[1]]))) bad.push(`${path}: ${f.shape} got a face that is no back of one it has`);
      left.forEach((o: any, i: number) => {
        if (JSON.stringify(o.uv) === JSON.stringify(now[i].uv)) return;
        const p = stretch(o.p, o.uv), q = stretch(now[i].p, now[i].uv); if (p && q && q.area > 24 && q.min / q.max < Math.min(0.1, p.min / p.max)) bad.push(`${path}: ${f.shape} ${i} is smeared worse than before`);
      });
    }
  } });
  try { for (const path of mine.keys()) W.model(path); } finally { W.close(); }
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} faults`);
});
/** A triangle by its corners, whichever comes first, the winding kept. */
function key(p: number[][]) { const s = p.map((v) => v.join()), i = s.indexOf([...s].sort()[0]!); return [s[i], s[(i + 1) % 3], s[(i + 2) % 3]].join('|'); }
