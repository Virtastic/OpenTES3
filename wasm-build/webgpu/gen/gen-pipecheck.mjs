#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-2589: every shader pair of the new WebGPU path made into a pipeline by a real browser, with the fixed bind group
// layouts that gen_gpu.cpp uses. No game and no graphics card: Chromium's software adapter, asked for without limits, so
// what passes here needs only WebGPU's defaults. (Today's whole bake: ../tintcheck.mjs.)
//
//   gen_pack_test layouts > layouts.txt          (test/gen_pack_test.cpp; the C++ tables, not a copy of them)
//   node gen-pipecheck.mjs <folder written by gen-wgsl.mjs --out> layouts.txt [--browser /path]
//
// Exit 1 when a module or a pipeline is refused, 2 when the browser gives no answer in 10 minutes.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const argv = process.argv.slice(2), at = argv.indexOf('--browser');
const browser = at >= 0 ? argv.splice(at, 2)[1] : process.env.CHROME || '/snap/bin/chromium';
const [dir, layoutFile] = argv;
if (!dir || !layoutFile) { console.error('usage: gen-pipecheck.mjs <folder of copies> <layouts.txt> [--browser /path]'); process.exit(2); }

const ENTRY = {
  uniform: (n) => ({ buffer: { type: 'uniform', minBindingSize: n } }), storage: (n) => ({ buffer: { type: 'read-only-storage', minBindingSize: n } }),
  texture: () => ({ texture: { sampleType: 'float' } }), depth: () => ({ texture: { sampleType: 'depth' } }),
  sampler: () => ({ sampler: { type: 'filtering' } }), compare: () => ({ sampler: { type: 'comparison' } }),
};
const groups = [[], [], []];
for (const l of readFileSync(layoutFile, 'utf8').trim().split('\n')) {
  const [group, binding, visibility, kind, size] = l.split(' ');
  groups[Number(group)].push({ binding: Number(binding), visibility: Number(visibility), ...ENTRY[kind](Number(size)) });
}
const programs = readFileSync(join(dir, 'gen-programs.txt'), 'utf8').trim().split('\n').map((l) => l.split(' ')), modules = {};
for (const [v, f] of programs) for (const id of [`${v}.vert`, `${f}.frag`]) modules[id] ??= readFileSync(join(dir, `${id}.gen.wgsl`), 'utf8');
const inputs = Object.fromEntries(programs.map(([v]) => [v, readFileSync(join(dir, `${v}.vert.gen.wgsl.reflect`), 'utf8').split('\n').filter((l) => l.startsWith('input ')).map((l) => Number(l.split(' ')[1]))]));

const page = `<!doctype html><script type=module>
const post=(o)=>fetch('/done',{method:'POST',body:JSON.stringify(o)});
try{
 const {groups,programs,modules,inputs}=await (await fetch('/all')).json();
 const ad=await navigator.gpu?.requestAdapter(); if(!ad) throw new Error('no WebGPU adapter');
 const dev=await ad.requestDevice(), bad=[];
 const scoped=async(fn)=>{dev.pushErrorScope('validation'); let r,t; try{r=fn();}catch(e){t=e;} const e=await dev.popErrorScope(); if(t||e) throw t??e; return r;};
 let refused=false; try{ await scoped(()=>dev.createShaderModule({code:'fn x( {'})); }catch(e){refused=true;}
 if(!refused) throw new Error('the browser took a broken shader: this check says nothing');
 const layout=await scoped(()=>dev.createPipelineLayout({bindGroupLayouts:groups.map(entries=>dev.createBindGroupLayout({entries}))}));
 const M={}; for(const [id,code] of Object.entries(modules)) try{ M[id]=await scoped(()=>dev.createShaderModule({code})); }catch(e){bad.push(id+': '+e.message.slice(0,600));}
 let good=0;
 for(const samples of [1,4]) for(const [v,f] of programs){
  if(!M[v+'.vert']||!M[f+'.frag']) continue;
  const all=inputs[v], own=all.filter(l=>l!==7);
  // As gen_gpu.cpp: slot 0 the mesh's own, 2 the constant for what it lacks (here: the last one), 3 the group's number.
  const buffers=[{arrayStride:64,attributes:own.slice(0,-1).map((l,i)=>({shaderLocation:l,offset:16*i%64,format:'float32x4'}))},null,
   {arrayStride:16,stepMode:'instance',attributes:own.slice(-1).map(l=>({shaderLocation:l,offset:0,format:'float32x4'}))},{arrayStride:4,stepMode:'instance',attributes:[{shaderLocation:7,offset:0,format:'uint32'}]}];
  try{ await dev.createRenderPipelineAsync({layout,vertex:{module:M[v+'.vert'],entryPoint:'main',buffers},primitive:{topology:'triangle-list',cullMode:'back'},
    depthStencil:{format:'depth32float',depthWriteEnabled:true,depthCompare:'greater-equal'},multisample:{count:samples},fragment:{module:M[f+'.frag'],entryPoint:'main',targets:[{format:'rgba8unorm'}]}}); good++; }
  catch(e){bad.push(v+' + '+f+' ('+samples+' samples): '+e.message.slice(0,600));}
 }
 await post({ua:navigator.userAgent,adapter:ad.info?.architecture||ad.info?.description,modules:Object.keys(M).length,good,want:2*programs.length,bad});
}catch(e){await post({fatal:String(e)});}
</script>`;

let child = null, profile = '';
function finish(code) {
  if (child?.pid) try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } // its own process group, no other browser
  setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch { /* still going */ } process.exit(code); }, 1000);
}
const server = http.createServer((q, s) => {
  if (q.method === 'POST') {
    const parts = [];
    q.on('data', (c) => parts.push(c)).on('end', () => {
      s.end();
      const o = JSON.parse(Buffer.concat(parts).toString('utf8'));
      if (o.fatal) { console.error(`gen-pipecheck: ${o.fatal}`); return finish(2); }
      for (const b of o.bad.slice(0, 20)) console.log(`REFUSED ${b}`);
      console.log(`gen-pipecheck: ${o.modules} modules, ${o.good} of ${o.want} pipelines accepted by ${/(?:Chrome|Firefox)\/[\d.]+/.exec(o.ua)?.[0]} (${o.adapter}), default limits, ${o.bad.length} refused`);
      finish(o.bad.length || o.good !== o.want ? 1 : 0);
    });
    return;
  }
  s.setHeader('content-type', q.url === '/all' ? 'application/json' : 'text/html');
  s.end(q.url === '/all' ? JSON.stringify({ groups, programs, modules, inputs }) : q.url === '/' ? page : '');
}).listen(0, '127.0.0.1', () => {
  const root = join(homedir(), 'snap', 'chromium', 'common'); // where the snap's browser may write
  mkdirSync(root, { recursive: true });
  profile = mkdtempSync(join(root, 'pipecheck-'));
  child = spawn(browser, ['--headless=new', '--no-first-run', `--user-data-dir=${profile}`, '--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader',
    '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore', detached: true });
  child.on('error', (e) => { console.error(`gen-pipecheck: ${browser}: ${e.message}`); finish(2); });
  setTimeout(() => { console.error('gen-pipecheck: no answer from the browser in 10 minutes'); finish(2); }, 600_000);
});
