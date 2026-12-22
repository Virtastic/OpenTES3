#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-2640: a whole shader bake through the browser's own compiler. The bake (wgsl-bake.mjs) asks naga, and Chrome's
// Tint refuses some of what naga takes. Every module is compiled, and every program made into a pipeline with the
// layout wgpu_scene.cpp programFor() gives it, on a device asked for without limits: the defaults, which every WebGPU
// adapter has. No game and no GPU: Chrome's software adapter, a few minutes.
//
//   node wasm-build/webgpu/tintcheck.mjs [bake dir] [--firefox] [--out result.json] [--browser /path/to/browser]
//
// --firefox: the same through Firefox, whose compiler is naga as in the bake, but of another version, with wgpu's own rules
// for a pipeline. Headless, a profile of its own beside a Firefox that runs, and Mesa's software Vulkan (LVP_ICD).
//
// Exit 1 when a module or a pipeline is refused, 2 when the browser gives no answer in 30 minutes.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PREFS } from '../firefox-cdp.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 ? argv.splice(i, 2)[1] : dflt; };
const firefox = argv.includes('--firefox');
if (firefox) argv.splice(argv.indexOf('--firefox'), 1);
const out = opt('--out', ''), browser = opt('--browser', firefox ? process.env.FIREFOX_BIN || '/snap/bin/firefox' : process.env.CHROME || '/snap/bin/chromium');
const LVP_ICD = process.env.LVP_ICD || (browser.startsWith('/snap/') ? '/snap/firefox/current/gpu-2604/mesa-2604/usr/share/vulkan/icd.d/lvp_icd.json' : '/usr/share/vulkan/icd.d/lvp_icd.json');
const dir = argv[0] ?? join(HERE, 'wgsl', 'out'), tpl = join(HERE, 'wgsl', 'templates');

const man = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const label = Object.fromEntries(man.shaders.map((s) => [`${s.hash}.${s.stage}`, s.template]));
const mods = {};
const add = (name, path) => { mods[name] = { w: readFileSync(path, 'utf8'), r: readFileSync(`${path}.reflect`, 'utf8') }; };
for (const f of readdirSync(dir)) if (f.endsWith('.wgsl')) add(f.slice(0, -5), join(dir, f));
for (const d of ['compatibility', 'core']) for (const f of readdirSync(join(tpl, d))) if (f.endsWith('.wgsl')) add(`T/${d}/${f.slice(0, -5)}`, join(tpl, d, f));
const names = Object.keys(mods);
const programs = man.programs.map(([v, f]) => ({ v: `${v}.vert`, f: `${f}.frag` }));
for (const p of [...programs]) if (mods[`${p.v}.clip`]) programs.push({ v: `${p.v}.clip`, f: p.f }); // the water's clip plane in hardware
programs.push({ v: 'T/compatibility/gui.vert', f: 'T/compatibility/gui.frag' });

const page = `<!doctype html><script type=module>
const post=(p,o)=>fetch(p,{method:'POST',body:JSON.stringify(o)});
try{
 const {names,programs}=await (await fetch('/list')).json();
 const ad=await navigator.gpu?.requestAdapter({forceFallbackAdapter:${firefox}}); if(!ad) throw new Error(navigator.gpu?'the browser gives no WebGPU adapter':'the browser has no WebGPU');
 const want=['clip-distances','float32-filterable','depth32float-stencil8'].filter(f=>ad.features.has(f));
 const dev=await ad.requestDevice({requiredFeatures:want});
 const lim={}; for(const k of ['maxSampledTexturesPerShaderStage','maxSamplersPerShaderStage','maxUniformBuffersPerShaderStage','maxDynamicUniformBuffersPerPipelineLayout','maxUniformBufferBindingSize','maxStorageBuffersPerShaderStage','maxInterStageShaderVariables','maxVertexAttributes','maxVertexBuffers']) lim[k]=dev.limits[k];
 const info={ua:navigator.userAgent,adapter:{v:ad.info?.vendor,a:ad.info?.architecture,d:ad.info?.description||ad.info?.device},want,lim};
 await post('/progress',info);
 // The control: a shader with a mistake in it has to be refused.
 dev.pushErrorScope('validation'); dev.createShaderModule({code:'@fragment fn main() -> @location(0) vec4<f32> { return nothing; }'});
 if(!await dev.popErrorScope()) throw new Error('the browser took a shader with a mistake in it: this check says nothing');
 const M={},bad=[]; let warn=0;
 const clipOk=want.includes('clip-distances');
 for(let i=0;i<names.length;i+=40){
  const part=await (await fetch('/mods?i='+i)).json();
  await Promise.all(Object.entries(part).map(async([n,x])=>{
   if(n.endsWith('.clip')&&!clipOk) return;
   dev.pushErrorScope('validation'); const m=dev.createShaderModule({code:x.w}); const ep=dev.popErrorScope();
   const ci=await m.getCompilationInfo(); const e=await ep;
   const errs=ci.messages.filter(q=>q.type==='error'); warn+=ci.messages.filter(q=>q.type==='warning').length;
   if(errs.length||e) bad.push({module:n,error:(errs.map(q=>q.lineNum+': '+q.message).join(' | ')||e.message).slice(0,600)});
   M[n]={m,r:x.r,outs:(()=>{const s=/struct FragmentOutput \\{([\\s\\S]*?)\\}/.exec(x.w); return s?(s[1].match(/@location/g)||[]).length:(/->\\s*@location\\(0\\)/.test(x.w)?1:0);})()};
  }));
  if(i%400===0) await post('/progress',{mods:i,bad:bad.length});
 }
 const parse=(t)=>t.split('\\n').map(l=>l.trim().split(/\\s+/));
 const VF={vec4:'float32x4',vec3:'float32x3',vec2:'float32x2',float:'float32'};
 const badP=[]; let done=0,okP=0;
 async function prog(p){
  const v=M[p.v],f=M[p.f]; if(!v||!f){ if(!(p.v.endsWith('.clip')&&!clipOk)) badP.push({program:p,error:'module missing'}); return; }
  const g=new Map(); const add=(gr,b,st,e)=>{const k=gr+':'+b; const o=g.get(k); if(o){o.visibility|=st; if(e.buffer) o.buffer.minBindingSize=Math.max(o.buffer.minBindingSize,e.buffer.minBindingSize);} else g.set(k,{gr,binding:b,visibility:st,...e});};
  for(const [x,st] of [[v,1],[f,2]]) for(const w of parse(x.r)){
   if(w[0]==='block') add(+w[1],+w[2],st,{buffer:{type:'uniform',hasDynamicOffset:true,minBindingSize:+w[3]}});
   if(w[0]==='texture') add(+w[1],+w[2],st,{texture:{viewDimension:{'2d':'2d','2darray':'2d-array','cube':'cube','3d':'3d'}[w[4]],sampleType:{float:'float',depth:'depth',unfilterable:'unfilterable-float','unfilterable-float':'unfilterable-float',sint:'sint',uint:'uint'}[w[5]]??w[5]}});
   if(w[0]==='sampler') add(+w[1],+w[2],st,{sampler:{type:{filtering:'filtering',comparison:'comparison',nonfiltering:'non-filtering'}[w[4]]}});
  }
  const n=Math.max(-1,...[...g.values()].map(e=>e.gr))+1;
  dev.pushErrorScope('validation');
  const layout=dev.createPipelineLayout({bindGroupLayouts:Array.from({length:n},(_,i)=>dev.createBindGroupLayout({entries:[...g.values()].filter(e=>e.gr===i).map(({gr,...e})=>e)}))});
  const attrs=parse(v.r).filter(w=>w[0]==='input').map(w=>+w[1]);
  let e=null;
  const mk=()=>dev.createRenderPipelineAsync({layout,vertex:{module:v.m,entryPoint:'main',buffers:attrs.map(l=>({arrayStride:16,attributes:[{shaderLocation:l,offset:0,format:'float32x4'}]})).slice(0,8)},
   fragment:{module:f.m,entryPoint:'main',targets:Array.from({length:Math.max(1,f.outs)},()=>({format:'rgba16float',writeMask:f.outs?15:0}))},primitive:{topology:'triangle-list'},depthStencil:{format:'depth24plus',depthWriteEnabled:true,depthCompare:'always'}});
  const pr=mk().catch(x=>{e=x.message;}); const se=await dev.popErrorScope(); await pr;
  if(se||e) badP.push({program:p,attrs:attrs.length,error:((se?.message||'')+' '+(e||'')).slice(0,700)}); else okP++;
 }
 const q=[...programs]; await Promise.all(Array.from({length:6},async()=>{while(q.length){await prog(q.shift()); if(++done%200===0) await post('/progress',{programs:done,bad:badP.length});}}));
 await post('/done',{info,modules:Object.keys(M).length,bad,warn,programs:programs.length,okP,badP});
}catch(e){await post('/done',{fatal:String(e)});}
</script>`;

let chrome = null, profile = '';
function finish(code) {
  if (chrome?.pid) try { process.kill(-chrome.pid, 'SIGKILL'); } catch { /* gone */ } // its own process group, no other browser
  setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch { /* the browser is still going */ } process.exit(code); }, 1000);
}
function verdict(o) {
  if (out) writeFileSync(out, JSON.stringify(o, null, 1));
  if (o.fatal) { console.error(`tintcheck: ${o.fatal}`); return 2; }
  for (const x of o.bad) console.log(`REFUSED ${x.module} (${label[x.module.replace(/\.clip$/, '')] ?? 'template'}): ${x.error}`);
  for (const x of o.badP) console.log(`REFUSED pipeline ${x.program.v} + ${x.program.f} (${label[x.program.f] ?? 'template'}): ${x.error}`);
  console.log(`tintcheck: ${o.modules - o.bad.length}/${o.modules} modules and ${o.okP}/${o.programs} pipelines accepted by ${/(?:Chrome|Firefox)\/[\d.]+/.exec(o.info.ua)?.[0]} (${o.info.adapter.a || o.info.adapter.d || 'adapter without a name'}), features ${o.info.want.join(' ') || 'none'}, default limits`);
  return o.bad.length || o.badP.length ? 1 : 0;
}
const server = http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x');
  if (q.method === 'POST') {
    const parts = [];
    q.on('data', (c) => parts.push(c));
    q.on('end', () => { s.end('ok'); const o = JSON.parse(Buffer.concat(parts).toString('utf8')); if (u.pathname === '/done') finish(verdict(o)); else if (process.env.TINTCHECK_VERBOSE) console.log(JSON.stringify(o)); });
    return;
  }
  if (u.pathname === '/list') return void s.end(JSON.stringify({ names, programs }));
  if (u.pathname === '/mods') { const i = Number(u.searchParams.get('i')); return void s.end(JSON.stringify(Object.fromEntries(names.slice(i, i + 40).map((n) => [n, mods[n]])))); }
  s.setHeader('content-type', 'text/html');
  s.end(u.pathname === '/' ? page : '');
}).listen(0, '127.0.0.1', () => {
  const root = join(homedir(), 'snap', firefox ? 'firefox' : 'chromium', 'common'); // where a snap's browser may write
  mkdirSync(root, { recursive: true });
  profile = mkdtempSync(join(root, 'tintcheck-'));
  // gpu-modes.mjs webgpu-swiftshader
  const url = `http://127.0.0.1:${server.address().port}/`;
  if (firefox) {
    const prefs = { ...PREFS.always, ...PREFS.webgpu };
    writeFileSync(join(profile, 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});\n`).join(''));
    chrome = spawn(browser, ['--headless', '--no-remote', '--profile', profile, url], { stdio: 'ignore', detached: true,
      env: { ...process.env, VK_DRIVER_FILES: LVP_ICD, VK_ICD_FILENAMES: LVP_ICD, MOZ_CRASHREPORTER_DISABLE: '1' } });
  } else chrome = spawn(browser, ['--headless=new', '--no-first-run', `--user-data-dir=${profile}`, '--enable-unsafe-webgpu', '--enable-dawn-features=allow_unsafe_apis',
    '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', url], { stdio: 'ignore', detached: true });
  chrome.on('error', (e) => { console.error(`tintcheck: ${browser}: ${e.message}`); finish(2); });
  setTimeout(() => { console.error('tintcheck: no answer from the browser in 30 minutes'); finish(2); }, 1800_000);
});
