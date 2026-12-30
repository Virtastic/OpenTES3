// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Draws a shipped post effect (its own passes, assembled as the engine does) over a small known scene, on the CPU
// (wasm-build/fx-hosttest/render.py: Mesa's software GLES, never the GPU). The camera is the browser's: reverse-Z with
// a 0..1 clip range.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const tool = join(root, 'wasm-build', 'fx-hosttest', 'render.py');
export type Vec = [number, number, number];
type Mat = number[]; // column-major, as GLSL reads it

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: Vec): Vec => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };

export interface Camera { eye: Vec; at: Vec; width: number; height: number; fovY: number; near: number; far: number }

export function cameraUniforms(c: Camera): Record<string, number | number[]> {
  const f = unit(sub(c.at, c.eye)), r = unit(cross(f, [0, 0, 1])), u = cross(r, f);
  const view: Mat = [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, c.eye), -dot(u, c.eye), dot(f, c.eye), 1];
  const invView: Mat = [...r, 0, ...u, 0, -f[0], -f[1], -f[2], 0, ...c.eye, 1];
  const y = 1 / Math.tan((c.fovY * Math.PI) / 360), x = (y * c.height) / c.width;
  const a = c.near / (c.far - c.near), b = (c.near * c.far) / (c.far - c.near);
  return {
    omw_viewMatrix: view, omw_invViewMatrix: invView,
    omw_projectionMatrix: [x, 0, 0, 0, 0, y, 0, 0, 0, 0, a, -1, 0, 0, b, 0],
    omw_invProjectionMatrix: [1 / x, 0, 0, 0, 0, 1 / y, 0, 0, 0, 0, 0, 1 / b, 0, 0, -1, a / b],
    omw_eyePos: [...c.eye, 1], omw_near: c.near, omw_far: c.far,
    omw_fogNear: 1e6, omw_fogFar: 2e6, // clear air
    omw_resolution: [c.width, c.height], omw_rcpResolution: [1 / c.width, 1 / c.height],
  };
}

// Where a world point is in the picture (0..1).
export function project(c: Camera, p: Vec): [number, number] {
  const u = cameraUniforms(c), v = u.omw_viewMatrix as Mat, m = u.omw_projectionMatrix as Mat;
  const at = (k: number): number => v[k]! * p[0] + v[4 + k]! * p[1] + v[8 + k]! * p[2] + v[12 + k]!;
  return [(m[0]! * at(0)) / -at(2) / 2 + 0.5, (m[5]! * at(1)) / -at(2) / 2 + 0.5];
}

// Ground at z = 0 (or a closed room) and upright boxes [min, max], lit by `toSun` and an even sky; nothing casts a shadow.
export function boxScene(boxes: [Vec, Vec][], toSun: Vec, sky = 'vec3(0.4, 0.6, 0.9)'): string {
  const v = (a: Vec): string => `vec3(${a.map((x) => x.toFixed(4)).join(',')})`;
  return `
uniform mat4 omw_invViewMatrix, omw_viewMatrix, omw_projectionMatrix, omw_invProjectionMatrix;
void scene(vec2 at, out vec4 color, out float depth) {
  vec4 h = omw_invProjectionMatrix * vec4(at * 2.0 - 1.0, 0.5, 1.0);
  vec3 eye = omw_invViewMatrix[3].xyz, way = normalize(mat3(omw_invViewMatrix) * (h.xyz / h.w));
  float best = 1e9; vec3 n = vec3(0.0);
  if (way.z < 0.0) { best = -eye.z / way.z; n = vec3(0.0, 0.0, 1.0); }
  ${boxes.map(([lo, hi]) => `{ vec3 a = (${v(lo)} - eye) / way, b = (${v(hi)} - eye) / way, s = min(a, b), e = max(a, b);
    float t = max(max(s.x, s.y), s.z), o = min(min(e.x, e.y), e.z);
    if (t > 0.0 && t < o && t < best) { best = t; n = -sign(way) * vec3(equal(s, vec3(t))); } }`).join('\n  ')}
  if (best > 1e8) { color = vec4(${sky}, 1.0); depth = 0.0; return; }
  vec4 clip = omw_projectionMatrix * omw_viewMatrix * vec4(eye + way * best, 1.0);
  color = vec4(vec3(0.3 + 0.6 * max(dot(n, ${v(toSun)}), 0.0)), 1.0);
  depth = max(clip.z / clip.w, 0.0);
}`;
}

export interface ShadowMap { size: number; scene: string }

// The sun's map over the boxes and the ground, as the engine makes one: a square of `half` units each way round `centre`
// seen along the sunlight. `space` takes a view-space point into it (0..1 on every axis), as shadowSpaceMatrix does.
export function sunMap(boxes: [Vec, Vec][], toSun: Vec, centre: Vec, half: number, c: Camera, size = 1024): { map: ShadowMap; space: Mat } {
  const r = unit(cross([0, 0, 1], toSun)), u = cross(toSun, r), deep = 4096, k = 0.5 / half, d = 0.5 / deep;
  const v = (a: Vec): string => `vec3(${a.map((x) => x.toFixed(6)).join(',')})`;
  const world: Mat = [r[0] * k, u[0] * k, -toSun[0] * d, 0, r[1] * k, u[1] * k, -toSun[1] * d, 0, r[2] * k, u[2] * k, -toSun[2] * d, 0,
    0.5 - dot(r, centre) * k, 0.5 - dot(u, centre) * k, 0.5 + dot(toSun, centre) * d, 1];
  const inv = cameraUniforms(c).omw_invViewMatrix as Mat;
  const space = world.map((_, i) => [0, 1, 2, 3].reduce((sum, j) => sum + world[j * 4 + (i % 4)]! * inv[Math.floor(i / 4) * 4 + j]!, 0));
  const scene = `
float shadow(vec2 at) {
  vec3 way = -${v(toSun)}, eye = ${v(centre)} + ${v(r)} * ((at.x - 0.5) * ${(2 * half).toFixed(1)}) + ${v(u)} * ((at.y - 0.5) * ${(2 * half).toFixed(1)}) - way * ${deep.toFixed(1)};
  float best = -eye.z / way.z;
  ${boxes.map(([lo, hi]) => `{ vec3 a = (${v(lo)} - eye) / way, b = (${v(hi)} - eye) / way, s = min(a, b), e = max(a, b);
    float t = max(max(s.x, s.y), s.z), o = min(min(e.x, e.y), e.z); if (t > 0.0 && t < o) best = min(best, t); }`).join('\n  ')}
  return clamp((best + 2.0) / ${(2 * deep).toFixed(1)}, 0.0, 1.0); // two units further off: the engine's polygon offset
}`;
  return { map: { size, scene }, space };
}

// Shadows off: what SceneUtil::PostSunShadow holds then.
const one = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], lit: ShadowMap = { size: 1, scene: 'float shadow(vec2 at) { return 1.0; }' };
export const noSunMap = { uniforms: { omwSunSpace0: one, omwSunSpace1: one, omwSunReach: [0, 0, 0, 1] }, shadows: { omwSunMap0: lit, omwSunMap1: lit } };

export interface Shot { before: number[][]; after: number[][]; targets: Record<string, number[][]> }
export interface PassUse { target?: string; scale?: number; format?: string; nearest?: boolean; reads?: Record<string, string> } // nearest: the effect says so of the target; else linear

// null: no software GLES (or no python3) on this machine. Throws on a shader that does not compile.
export async function renderEffect(file: string, use: Record<string, PassUse>, camera: Camera, scene: string,
  uniforms: Record<string, number | number[]>, probes: [number, number][], png?: string,
  shadows: Record<string, ShadowMap> = {}, pictures: Record<string, { size: number; scene: string }> = {},
  sceneSize?: [number, number]): Promise<Shot | null> { // sceneSize: a world with fewer points than the picture (a render scale)
  if (!existsSync(tool)) return null;
  const perms = await import(join(root, 'wasm-build', 'webgpu', 'permutations.mjs'));
  // The flat omw_* uniforms StateUpdater declares, by the names and types of its own table.
  const flat = flatUniforms();
  const passes = perms.assembleTechnique(file, flat).passes.map((p: { name: string; vert: string; frag: string }) => ({ ...p, ...use[p.name] }));
  const job = { width: camera.width, height: camera.height, scene, ...(sceneSize && { sceneWidth: sceneSize[0], sceneHeight: sceneSize[1] }),
    uniforms: { ...cameraUniforms(camera), ...(sceneSize && { omw_resolution: sceneSize, omw_rcpResolution: sceneSize.map((n) => 1 / n) }), ...uniforms }, passes, probes, png, shadows, pictures };
  const run = spawnSync('python3', [tool], { input: JSON.stringify(job), encoding: 'utf8', maxBuffer: 1 << 24, timeout: 120_000 });
  if (run.error || run.status === 3) return null;
  if (run.status !== 0) throw new Error(`${file}: ${run.stderr.slice(0, 2000)}`);
  return JSON.parse(run.stdout) as Shot;
}

function flatUniforms(): string {
  const types: Record<string, string> = {
    projectionMatrix: 'mat4', invProjectionMatrix: 'mat4', viewMatrix: 'mat4', invViewMatrix: 'mat4', prevViewMatrix: 'mat4',
    eyePos: 'vec4', eyeVec: 'vec4', fogColor: 'vec4', ambientColor: 'vec4', skyColor: 'vec4', sunColor: 'vec4', sunPos: 'vec4', sunVec: 'vec4',
    resolution: 'vec2', rcpResolution: 'vec2',
    fogNear: 'float', fogFar: 'float', near: 'float', far: 'float', fov: 'float', gameHour: 'float', sunVis: 'float', waterHeight: 'float',
    simulationTime: 'float', deltaSimulationTime: 'float', frameNumber: 'int', windSpeed: 'float', weatherTransition: 'float', weatherID: 'int',
    nextWeatherID: 'int', isUnderwater: 'bool', isInterior: 'bool',
  };
  return Object.entries(types).map(([k, t]) => `uniform ${t} omw_${k};`).join('\n');
}

// The defaults of an effect's own uniform_float blocks.
export function effectDefaults(text: string): Record<string, number> {
  return Object.fromEntries([...text.matchAll(/uniform_float\s+(\w+)\s*\{[^}]*?\bdefault\s*=\s*([\d.]+);/g)].map((m) => [m[1]!, Number(m[2])]));
}
