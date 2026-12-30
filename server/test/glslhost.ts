// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1065: run a function cut out of a GLSL file on the host. No test machine may have a GPU, so a
// shader's arithmetic is compiled as C++ over a small vector shim: enough GLSL for pure functions
// (vec2/vec3/vec4, the usual built-ins, swizzles as the calls .xy() etc. that glslToCpp writes).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const hasGpp = ((): boolean => { try { execFileSync('g++', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

const SHIM = `#include <cmath>
#include <cstdio>
#include <algorithm>
#define V2 float x=0,y=0
struct vec2 { float x=0,y=0; vec2(){} explicit vec2(float s):x(s),y(s){} vec2(float a,float b):x(a),y(b){} vec2 xy()const{return *this;} };
struct vec3 { union { struct { float x,y,z; }; struct { float r,g,b; }; }; vec3():x(0),y(0),z(0){} explicit vec3(float s):x(s),y(s),z(s){} vec3(float a,float b,float c):x(a),y(b),z(c){} vec3(vec2 a,float c):x(a.x),y(a.y),z(c){} vec3(float a,vec2 b):x(a),y(b.x),z(b.y){}
  vec2 xy()const{return {x,y};} vec2 xz()const{return {x,z};} vec2 yz()const{return {y,z};} vec3 zyx()const{return {z,y,x};} vec3 xyz()const{return *this;} };
struct vec4 { float x=0,y=0,z=0,w=0; vec4(){} explicit vec4(float s):x(s),y(s),z(s),w(s){} vec4(float a,float b,float c,float d):x(a),y(b),z(c),w(d){} vec4(vec3 a,float d):x(a.x),y(a.y),z(a.z),w(d){} vec2 xy()const{return {x,y};} vec2 zw()const{return {z,w};} vec3 xyz()const{return {x,y,z};} };
#define OP(o) inline vec2 operator o(vec2 a,vec2 b){return {a.x o b.x,a.y o b.y};} inline vec3 operator o(vec3 a,vec3 b){return {a.x o b.x,a.y o b.y,a.z o b.z};} inline vec4 operator o(vec4 a,vec4 b){return {a.x o b.x,a.y o b.y,a.z o b.z,a.w o b.w};} \\
 inline vec2 operator o(vec2 a,float b){return a o vec2(b);} inline vec3 operator o(vec3 a,float b){return a o vec3(b);} inline vec4 operator o(vec4 a,float b){return a o vec4(b);} \\
 inline vec2 operator o(float a,vec2 b){return vec2(a) o b;} inline vec3 operator o(float a,vec3 b){return vec3(a) o b;} inline vec4 operator o(float a,vec4 b){return vec4(a) o b;}
OP(+) OP(-) OP(*) OP(/)
inline vec2 operator-(vec2 a){return {-a.x,-a.y};} inline vec3 operator-(vec3 a){return {-a.x,-a.y,-a.z};}
template<class T,class U> T& operator+=(T& a,U b){a=a+b;return a;} template<class T,class U> T& operator*=(T& a,U b){a=a*b;return a;}
#define F1(n,e) inline float n(float v){return e;} inline vec2 n(vec2 a){return {n(a.x),n(a.y)};} inline vec3 n(vec3 a){return {n(a.x),n(a.y),n(a.z)};}
F1(fract,v-std::floor(v)) F1(floor,std::floor(v)) F1(abs,std::fabs(v)) F1(sin,std::sin(v)) F1(cos,std::cos(v)) F1(exp,std::exp(v)) F1(sqrt,std::sqrt(v)) F1(sign,float((v>0)-(v<0)))
inline float max(float a,float b){return a>b?a:b;} inline float min(float a,float b){return a<b?a:b;} inline vec3 max(vec3 a,vec3 b){return {max(a.x,b.x),max(a.y,b.y),max(a.z,b.z)};} inline vec3 min(vec3 a,vec3 b){return {min(a.x,b.x),min(a.y,b.y),min(a.z,b.z)};}
inline float mod(float a,float b){return a-b*std::floor(a/b);} inline float clamp(float v,float a,float b){return min(max(v,a),b);} inline float pow(float a,float b){return std::pow(a,b);}
inline float dot(vec2 a,vec2 b){return a.x*b.x+a.y*b.y;} inline float dot(vec3 a,vec3 b){return a.x*b.x+a.y*b.y+a.z*b.z;}
template<class T> float length(T a){return std::sqrt(dot(a,a));} template<class T> T normalize(T a){return a/length(a);} template<class T> float distance(T a,T b){return length(a-b);}
inline float smoothstep(float a,float b,float v){float t=clamp((v-a)/(b-a),0.f,1.f);return t*t*(3.f-2.f*t);}
template<class T> T mix(T a,T b,float t){return a*(1.f-t)+b*t;}
`;

/** GLSL to the shim's C++: float literals, const, swizzle reads. */
export function glslToCpp(glsl: string): string {
  return glsl
    .replace(/\/\/[^\n]*/g, '')
    .replace(/(?<![\w.])(\d+\.\d*|\.\d+)(?![\w.])/g, '$1f')
    .replace(/\.(xy|xz|yz|zw|xyz|zyx)\b(?!\s*=[^=])/g, '.$1()');
}

/** The source between the start of `from` and the end of the function `last` (brace matched). */
export function glslCut(src: string, from: string, last: string): string {
  const at = src.indexOf(from), fn = src.search(new RegExp(`\\b\\w+ ${last}\\(`));
  if (at < 0 || fn < at) throw new Error(`no ${from} .. ${last}`);
  let i = src.indexOf('{', fn), depth = 0;
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) return src.slice(at, i + 1); }
  throw new Error(`${last} is not closed`);
}

/** Compile `glsl` (as cut) with `main` (C++, prints) and return its output's lines. */
export function runGlsl(glsl: string, main: string, args: string[] = []): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'glslhost-'));
  writeFileSync(join(dir, 't.cpp'), `${SHIM}\n${glslToCpp(glsl)}\nint main(int argc, char** argv) {\n${main}\n}\n`);
  execFileSync('g++', ['-std=c++17', '-O2', '-w', join(dir, 't.cpp'), '-o', join(dir, 't')]);
  return execFileSync(join(dir, 't'), args, { encoding: 'utf8', maxBuffer: 1 << 26 }).trim().split('\n');
}
