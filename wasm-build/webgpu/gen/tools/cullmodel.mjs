// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Part cull of the WebGPU rebuild (docs/webgpu-engine/cull.md): how many parts, triangles, clusters and draws a view has.
// Reads the retail files in place and prints counts only; no mesh, texture or record data is written.
import { basename, join } from 'node:path';
const W=new URL('../../../../server/tools/',import.meta.url).href;
const { openArchives, parseNif, textureInfo, resolveTexture, analyseNif } = await import(W+'mesh-cost.mjs');
const { readRecords, sub, zstr } = await import(W+'esm-reader.mjs');
const at0=process.argv.indexOf('--data-dir'); if(at0<0){console.error('usage: ci/capped.sh 6 -- node wasm-build/webgpu/gen/tools/cullmodel.mjs --data-dir <Data Files>');process.exit(2);} const D=process.argv[at0+1];
const vfs=openArchives(['Morrowind.bsa','Tribunal.bsa','Bloodmoon.bsa'].map(n=>join(D,n)));
const TYPES=new Set(['STAT','ACTI','DOOR','CONT']);
const model=new Map(), type=new Map(), ext=new Map(), inter=new Map(), names=new Map();
for(const f of ['Morrowind.esm','Tribunal.esm','Bloodmoon.esm']) for(const rec of readRecords(join(D,f))){
  if(rec.type!=='CELL'){ const n=sub(rec,'NAME'), m=sub(rec,'MODL'); if(n&&['STAT','ACTI','DOOR','CONT','LIGH','NPC_','CREA'].includes(rec.type)){const id=zstr(n).toLowerCase(); type.set(id,rec.type); if(m) model.set(id,'meshes\\'+zstr(m).toLowerCase().replace(/\//g,'\\').replace(/^meshes\\/,''));} continue; }
  let cell=null, cur=null, name=zstr(sub(rec,'NAME')); const list=[];
  const flush=()=>{ if(cur&&cur.id&&!cur.del&&cur.pos) list.push(cur); cur=null; };
  for(const [k,d] of rec.subs){
    if(k==='DATA'&&!cur&&!cell) cell={flags:d.readUInt32LE(0),x:d.readInt32LE(4),y:d.readInt32LE(8)};
    else if(k==='FRMR'){flush(); cur={id:'',scale:1};}
    else if(cur&&k==='NAME'&&!cur.id) cur.id=zstr(d).toLowerCase();
    else if(cur&&k==='XSCL') cur.scale=d.readFloatLE(0);
    else if(cur&&k==='DATA'&&d.length>=24){cur.pos=[0,4,8].map(o=>d.readFloatLE(o));cur.rot=[12,16,20].map(o=>d.readFloatLE(o));}
    else if(cur&&k==='DELE') cur.del=true;
  }
  flush(); if(!cell) continue;
  if(cell.flags&1){ if(!inter.has(name)) inter.set(name,[]); inter.get(name).push(...list); }
  else { const k=cell.x+','+cell.y; if(!ext.has(k)) ext.set(k,[]); ext.get(k).push(...list); names.set(k,name); }
}
// meshes -> parts (static shapes of one state merged, as the engine's optimizer does)
const meshCache=new Map(), texSeen=new Map();
const mul=(a,b)=>{const o=new Array(12);for(let r=0;r<3;r++){for(let c=0;c<4;c++)o[4*r+c]=a[4*r]*b[c]+a[4*r+1]*b[4+c]+a[4*r+2]*b[8+c]+(c===3?a[4*r+3]:0);}return o;};
const local=o=>{const s=o.scale??1,R=o.rot,t=o.trans;return [R[0]*s,R[1]*s,R[2]*s,t[0],R[3]*s,R[4]*s,R[5]*s,t[1],R[6]*s,R[7]*s,R[8]*s,t[2]];};
let nextPart=0;
function mesh(path){
  if(meshCache.has(path)) return meshCache.get(path);
  let out=null; const buf=vfs.files.has(path)?vfs.read(path):null;
  if(buf){ const nif=parseNif(buf), B=nif.blocks, at=i=>i>=0&&i<B.length?B[i]:undefined;
    const m=analyseNif(nif,()=>null,path); const groups=new Map(); let live=false;
    const tr=[];
    const walk=(o,M,props,d)=>{ if(!o||d>64) return; const X=mul(M,local(o)); const p=new Map(props);
      for(const q of o.props??[]){const pb=at(q); if(pb) p.set(pb.type,q);}
      if(o.kind==='node'){for(const c of o.children) walk(at(c),X,p,d+1);return;}
      const si=m.shapeInfo.get(o); if(!si) return; if(si.dynamic){live=true;return;}
      const da=at(o.data); if(!da||!da.verts) return;
      const tp=at(p.get('NiTexturingProperty')); const files=(tp?.slots??[]).map(s=>[s.slot,(at(s.src)?.file??'').toLowerCase()]);
      const ap=at(p.get('NiAlphaProperty'))?.flags??0; const kind=si.blended&&!si.testable?'blend':(ap&0x200)||si.testable?'test':'solid';
      const st=at(p.get('NiStencilProperty')); const key=[JSON.stringify(files),kind,at(p.get('NiMaterialProperty'))?.sig,at(p.get('NiVertexColorProperty'))?.sig,st?.sig].join('|');
      let g=groups.get(key); if(!g) groups.set(key,g={v:[],i:[],kind,base:(files.find(f=>f[0]===0)??[0,''])[1],more:files.length>1,mat:key,two:!!st});
      const b=g.v.length/3, V=da.verts;
      for(let i=0;i<da.nv;i++){const x=V[3*i],y=V[3*i+1],z=V[3*i+2]; g.v.push(X[0]*x+X[1]*y+X[2]*z+X[3],X[4]*x+X[5]*y+X[6]*z+X[7],X[8]*x+X[9]*y+X[10]*z+X[11]);}
      const T=(a,c,e)=>{if(a!==c&&c!==e&&a!==e)g.i.push(b+a,b+c,b+e);};
      if(da.strips) for(const s of da.stripList) for(let i=2;i<s.length;i++) i&1?T(s[i-1],s[i-2],s[i]):T(s[i-2],s[i-1],s[i]);
      else for(let i=0;i+2<da.tris.length;i+=3) T(da.tris[i],da.tris[i+1],da.tris[i+2]);
    };
    for(const r of nif.roots) walk(at(r),[1,0,0,0,0,1,0,0,0,0,1,0],new Map(),0);
    out={live,parts:[...groups.values()].filter(g=>g.i.length).map(g=>{
      const v=new Float32Array(g.v), i=new Uint32Array(g.i); const lo=[1e9,1e9,1e9],hi=[-1e9,-1e9,-1e9];
      for(let k=0;k<v.length;k++){const a=k%3;if(v[k]<lo[a])lo[a]=v[k];if(v[k]>hi[a])hi[a]=v[k];}
      const c=lo.map((x,k)=>(x+hi[k])/2); let r=0; for(let k=0;k<v.length;k+=3) r=Math.max(r,Math.hypot(v[k]-c[0],v[k+1]-c[1],v[k+2]-c[2]));
      const p={id:nextPart++,v,i,c,r,kind:g.kind,base:g.base,mat:g.mat,more:g.more,two:g.two,tris:i.length/3,verts:v.length/3};
      p.cl=clusters(p); return p; })};
  }
  meshCache.set(path,out); return out;
}
// clusters: triangles sorted by a Morton code of their centre, cut every 64; sphere and normal cone each
function clusters(p){
  const n=p.tris, code=new Float64Array(n), order=[...Array(n).keys()]; const s=1023/(2*p.r||1);
  const spread=x=>{x&=1023;x=(x|x<<16)&0x30000ff;x=(x|x<<8)&0x300f00f;x=(x|x<<4)&0x30c30c3;return (x|x<<2)&0x9249249;};
  for(let t=0;t<n;t++){let q=[0,0,0];for(let k=0;k<3;k++)for(let a=0;a<3;a++)q[a]+=p.v[3*p.i[3*t+k]+a]/3; code[t]=spread((q[0]-p.c[0]+p.r)*s)+2*spread((q[1]-p.c[1]+p.r)*s)+4*spread((q[2]-p.c[2]+p.r)*s);}
  order.sort((a,b)=>code[a]-code[b]); const out=[];
  for(let o=0;o<n;o+=64){const T=order.slice(o,o+64);const lo=[1e9,1e9,1e9],hi=[-1e9,-1e9,-1e9];const N=[0,0,0],ns=[];const vs=new Set();
    for(const t of T){const P=[0,1,2].map(k=>{const j=p.i[3*t+k];vs.add(j);return [p.v[3*j],p.v[3*j+1],p.v[3*j+2]];});for(const q of P)for(let a=0;a<3;a++){lo[a]=Math.min(lo[a],q[a]);hi[a]=Math.max(hi[a],q[a]);}
      const u=P[1].map((x,a)=>x-P[0][a]),w=P[2].map((x,a)=>x-P[0][a]);const m=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]];const l=Math.hypot(...m)||1;ns.push(m.map(x=>x/l));for(let a=0;a<3;a++)N[a]+=m[a]/l;}
    const l=Math.hypot(...N)||1, ax=N.map(x=>x/l); let cos=1; for(const m of ns) cos=Math.min(cos,m[0]*ax[0]+m[1]*ax[1]+m[2]*ax[2]);
    const c=lo.map((x,a)=>(x+hi[a])/2); out.push({t:T.length,nv:vs.size,c,r:Math.hypot(hi[0]-c[0],hi[1]-c[1],hi[2]-c[2]),ax,cos,T:Uint32Array.from(T)});}
  return out;
}
function refMat(r){const [x,y,z]=r.rot.map(a=>-a),s=r.scale;const cx=Math.cos(x),sx=Math.sin(x),cy=Math.cos(y),sy=Math.sin(y),cz=Math.cos(z),sz=Math.sin(z);
  const R=[cz*cy,cz*sy*sx-sz*cx,cz*sy*cx+sz*sx, sz*cy,sz*sy*sx+cz*cx,sz*sy*cx-cz*sx, -sy,cy*sx,cy*cx];
  return [R[0]*s,R[1]*s,R[2]*s,r.pos[0],R[3]*s,R[4]*s,R[5]*s,r.pos[1],R[6]*s,R[7]*s,R[8]*s,r.pos[2]];}
const X=(M,p)=>[M[0]*p[0]+M[1]*p[1]+M[2]*p[2]+M[3],M[4]*p[0]+M[5]*p[1]+M[6]*p[2]+M[7],M[8]*p[0]+M[9]*p[1]+M[10]*p[2]+M[11]];
function gather(refs,far,eye,minSize){const inst=[];let live=0;for(const r of refs){if(!TYPES.has(type.get(r.id)))continue;const mp=model.get(r.id);if(!mp||/marker/.test(mp)||/marker/.test(r.id))continue;const m=mesh(mp);if(!m)continue;if(m.live&&!far)live++;
    const d=Math.hypot(...r.pos.map((v,k)=>v-eye[k]));if(far&&d>24576+2000)continue;const M=refMat(r);let any=false;
    if(far){let R=0;for(const p of m.parts)R=Math.max(R,p.r+Math.hypot(...p.c));if(R*r.scale<d*minSize)continue;}
    for(const p of m.parts){inst.push({p,M,s:r.scale,c:X(M,p.c),r:p.r*r.scale,far,cell:Math.floor(r.pos[0]/8192)+','+Math.floor(r.pos[1]/8192)});}}
  return {inst,live};}
const q=(a,f)=>{if(!a.length)return 0;const s=[...a].sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.floor(f*s.length))];}; const med=a=>q(a,.5), sum=a=>a.reduce((x,y)=>x+y,0);
const WX=640,WY=360,FOV=60*Math.PI/180,VD=24576,NEAR=1; const f=1/Math.tan(FOV/2),asp=16/9;
function view(eye,yaw,pitch=0){const F=[Math.sin(yaw)*Math.cos(pitch),Math.cos(yaw)*Math.cos(pitch),Math.sin(pitch)],R=[Math.cos(yaw),-Math.sin(yaw),0],U=[R[1]*F[2]-R[2]*F[1],R[2]*F[0]-R[0]*F[2],R[0]*F[1]-R[1]*F[0]];
  const cam=p=>{const d=[p[0]-eye[0],p[1]-eye[1],p[2]-eye[2]];return [d[0]*R[0]+d[1]*R[1]+d[2]*R[2],d[0]*U[0]+d[1]*U[1]+d[2]*U[2],d[0]*F[0]+d[1]*F[1]+d[2]*F[2]];};
  const hx=Math.sqrt(1+(asp/f)**2),hy=Math.sqrt(1+(1/f)**2);
  const sph=(c,r)=>{const v=cam(c);if(v[2]<-r||v[2]>VD+r)return null;if(Math.abs(v[0])-v[2]*asp/f>r*hx||Math.abs(v[1])-v[2]/f>r*hy)return null;return v;};
  return {eye,cam,sph};}
const px=(r,z)=>2*r*Math.hypot(f*540,f*540,960,540)/Math.SQRT2/Math.max(z,1); // diameter at 1080p as OSG counts it (gen_cull_test.cpp)
// software depth (reversed: near/z, larger is nearer), solid parts only; then hierarchical max-distance (min value) test
function raster(V,vis){const Z=new Float32Array(WX*WY);const S=[];for(const o of vis){if(o.p.kind!=='solid')continue;const p=o.p,n=p.verts;if(S.length<3*n)S.length=3*n;for(let i=0;i<n;i++){const c=V.cam(X(o.M,[p.v[3*i],p.v[3*i+1],p.v[3*i+2]]));S[3*i]=c[2]>NEAR?(c[0]*f/asp/c[2]*.5+.5)*WX:NaN;S[3*i+1]=(c[1]*f/c[2]*.5+.5)*WY;S[3*i+2]=NEAR/c[2];}
    for(let t=0;t<p.i.length;t+=3){const a=3*p.i[t],b=3*p.i[t+1],c=3*p.i[t+2];const x0=S[a],x1=S[b],x2=S[c];if(!(x0===x0&&x1===x1&&x2===x2))continue;const y0=S[a+1],y1=S[b+1],y2=S[c+1];const A=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0);if(Math.abs(A)<1e-6)continue;
      const lx=Math.max(0,Math.ceil(Math.min(x0,x1,x2)-.5)),hx=Math.min(WX-1,Math.floor(Math.max(x0,x1,x2)-.5)),ly=Math.max(0,Math.ceil(Math.min(y0,y1,y2)-.5)),hy=Math.min(WY-1,Math.floor(Math.max(y0,y1,y2)-.5));
      for(let y=ly;y<=hy;y++)for(let x=lx;x<=hx;x++){const w1=((x+.5-x0)*(y2-y0)-(x2-x0)*(y+.5-y0))/A,w2=((x1-x0)*(y+.5-y0)-(x+.5-x0)*(y1-y0))/A,w0=1-w1-w2;if(w0<0||w1<0||w2<0)continue;const z=w0*S[a+2]+w1*S[b+2]+w2*S[c+2];const k=y*WX+x;if(z>Z[k])Z[k]=z;}}}
  const L=[{w:WX,h:WY,d:Z}];while(L.at(-1).w>1||L.at(-1).h>1){const A=L.at(-1),w=Math.max(1,(A.w+1)>>1),h=Math.max(1,(A.h+1)>>1),d=new Float32Array(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){let m=1e9;for(let j=0;j<2;j++)for(let i=0;i<2;i++)m=Math.min(m,A.d[Math.min(A.h-1,2*y+j)*A.w+Math.min(A.w-1,2*x+i)]);d[y*w+x]=m;}L.push({w,h,d});}
  return L;}
function hidden(L,V,c,r){const v=V.cam(c);if(v[2]-r<=NEAR)return false;let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;for(let i=0;i<8;i++){const X_=v[0]+(i&1?r:-r),Y_=v[1]+(i&2?r:-r),Z_=v[2]+(i&4?r:-r);const sx=(X_*f/asp/Z_*.5+.5)*WX,sy=(Y_*f/Z_*.5+.5)*WY;x0=Math.min(x0,sx);x1=Math.max(x1,sx);y0=Math.min(y0,sy);y1=Math.max(y1,sy);}
  x0=Math.max(0,Math.min(WX-1,x0));x1=Math.max(0,Math.min(WX-1,x1));y0=Math.max(0,Math.min(WY-1,y0));y1=Math.max(0,Math.min(WY-1,y1));const e=Math.max(x1-x0,y1-y0);const l=Math.min(L.length-1,Math.max(0,Math.ceil(Math.log2(Math.max(1,e)))));const A=L[l],k=2**l;let m=1e9;for(let y=Math.floor(y0/k);y<=Math.min(A.h-1,Math.floor(y1/k));y++)for(let x=Math.floor(x0/k);x<=Math.min(A.w-1,Math.floor(x1/k));x++)m=Math.min(m,A.d[y*A.w+x]);return NEAR/(v[2]-r)<m;}

// Today's merged chunks, as ObjectPaging::createChunk and the quadtree make them for one eye: chunk size by distance (2D, the
// height of the ground is left out), merge when shared states x 250 outweigh vertices x size, small objects dropped by minSize,
// one geometry per state in the merged part, sorted (blended) shapes merged only in chunks larger than 1/8 cell.
const C=8192;
function chunks(refs,eye,{vd,minSize,lod}){
  const g=[Math.floor(eye[0]/C),Math.floor(eye[1]/C)],leaf=[];const lg=n=>{n=Math.floor(n);let l=0;while(n>1){n=Math.floor(n/2);l++;}return l;};
  const go=(x,y,z)=>{const act=z<=1&&Math.abs(Math.floor(x+z/2)-g[0])<=1&&Math.abs(Math.floor(y+z/2)-g[1])<=1;const over=z>1&&x<g[0]+2&&x+z>g[0]-1&&y<g[1]+2&&y+z>g[1]-1;
    const dx=Math.max(x*C-eye[0],0,eye[0]-(x+z)*C),dy=Math.max(y*C-eye[1],0,eye[1]-(y+z)*C),d=Math.hypot(dx,dy);if(!over&&d>vd&&!act)return;
    if(!over&&(z<=.125||lg(z*8)<=lg(d/(C*.125*lod)))){leaf.push({x,y,z,act,refs:[]});return;}for(let i=0;i<4;i++)go(x+(i&1)*z/2,y+(i>>1)*z/2,z/2);};
  const x0=Math.floor((g[0]-4)/4)*4,y0=Math.floor((g[1]-4)/4)*4;for(let x=x0;x<=g[0]+4;x+=4)for(let y=y0;y<=g[1]+4;y+=4)go(x,y,4);
  const at=new Map();for(const l of leaf){for(let i=0;i<l.z*8;i++)for(let j=0;j<l.z*8;j++)at.set((l.x*8+i)+','+(l.y*8+j),l);}
  for(const r of refs){const l=at.get(Math.floor(r.pos[0]/C*8)+','+Math.floor(r.pos[1]/C*8));if(l)l.refs.push(r);}
  const out=[];
  for(const l of leaf){const nodes=new Map(),cnt=new Map();
    for(const r of l.refs){const ty=type.get(r.id);if(!TYPES.has(ty)||(l.z>=2&&ty==='CONT'))continue;const mp=model.get(r.id);if(!mp||/marker/.test(mp)||/marker/.test(r.id))continue;const m=mesh(mp);if(!m||(l.act&&m.live)||!m.parts.length)continue;
      const R=m.R??(m.R=Math.max(...m.parts.map(p=>p.r+Math.hypot(...p.c)))),d=Math.hypot(...r.pos.map((v,k)=>v-eye[k]));if(!l.act&&R*r.scale<d*minSize*.3)continue;
      let n=nodes.get(mp);if(!n)nodes.set(mp,n={m,R,v:sum(m.parts.map(p=>p.verts)),l:[]});n.l.push([r,d]);for(const p of m.parts)cnt.set(p.mat,(cnt.get(p.mat)||0)+1);}
    const G=new Map();let solo=0;
    for(const n of nodes.values()){const cost=n.v*l.z,ben=250*sum(n.m.parts.map(p=>cnt.get(p.mat)))/n.m.parts.length,merge=ben>cost,f2=Math.min(1,cost*25/ben),ms=minSize*((1-f2)*.3+f2);
      for(const [r,d] of n.l){if(!l.act&&n.R*r.scale<d*ms)continue;const M=refMat(r);for(const p of n.m.parts){const key=merge&&!(p.kind==='blend'&&l.z<=.125)?p.mat:'#'+(solo++);let q=G.get(key);if(!q)G.set(key,q={leaf:l,kind:p.kind,near:l.act,tris:0,verts:0,n:0,lo:[1e9,1e9,1e9],hi:[-1e9,-1e9,-1e9],mat:p.mat,solo:key[0]==='#'?p.id:0});q.tris+=p.tris;q.verts+=p.verts;q.n++;
        const c=X(M,p.c),R=p.r*r.scale;for(let a=0;a<3;a++){q.lo[a]=Math.min(q.lo[a],c[a]-R);q.hi[a]=Math.max(q.hi[a],c[a]+R);}}}}
    out.push(...G.values());l.full=G.size>0;}
  return {geo:out,chunks:leaf.filter(l=>l.full).length};}
function inView(V,q,vd){const k=[0,1,2,3,4,5,6,7].map(i=>V.cam([i&1?q.hi[0]:q.lo[0],i&2?q.hi[1]:q.lo[1],i&4?q.hi[2]:q.lo[2]]));const T=[v=>v[2]<0,v=>v[2]>vd,v=>v[0]>v[2]*asp/f,v=>-v[0]>v[2]*asp/f,v=>v[1]>v[2]/f,v=>-v[1]>v[2]/f];return !T.some(t=>k.every(t));}
const TIERS={high:{vd:24576,minSize:.003,lod:1.25},mid:{vd:12288,minSize:.005,lod:1},low:{vd:8192,minSize:.02,lod:1}};
let seed=7;const rnd=()=>(seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff;
const texInfo=b=>{if(!texSeen.has(b)){let k='?';const p=b?resolveTexture(b,n=>vfs.files.has(n)):null;if(p){const t=textureInfo(vfs.read(p,128)??Buffer.alloc(0),p);if(t)k=`${t.w}x${t.h} ${t.format}`;}texSeen.set(b,k);}return texSeen.get(b);};
function place(title,nearRefs,farRefs,npcs,eye0){
  const N=gather(nearRefs,false,eye0),Fz=gather(farRefs,true,eye0,0.003*0.3+0.0); const F2=gather(farRefs,true,eye0,0.003); const all=[...N.inst,...F2.inst];
  const desc=(L)=>{const u=new Map();for(const o of L)u.set(o.p.id,(u.get(o.p.id)||0)+1);const P=new Map();for(const o of L)P.set(o.p.id,o.p);const T=[...P.values()].map(p=>p.tris);const byKind={};for(const o of L)byKind[o.p.kind]=(byKind[o.p.kind]||0)+1;
    return {parts:L.length,kinds:byKind,different:u.size,tris:sum(L.map(o=>o.p.tris)),triPerDiff:[med(T),q(T,.9),Math.max(0,...T)],repeats:[med([...u.values()]),q([...u.values()],.9),Math.max(0,...u.values())],uniqueTris:sum(T),uniqueVerts:sum([...P.values()].map(p=>p.verts)),flatVerts:sum(L.map(o=>o.p.verts)),clusters:sum(L.map(o=>o.p.cl.length)),uniqueClusters:sum([...P.values()].map(p=>p.cl.length)),mats:new Set(L.map(o=>o.p.mat)).size,tex:new Set(L.map(o=>o.p.base)).size,texClasses:new Set(L.map(o=>texInfo(o.p.base))).size,cellMat:new Set(L.map(o=>o.cell+'|'+o.p.mat)).size,twoSided:L.filter(o=>o.p.two).length,multiTex:L.filter(o=>o.p.more).length,maxClusterVerts:Math.max(...L.flatMap(o=>o.p.cl.map(c=>c.nv))),shortClusters:+(sum(L.map(o=>o.p.tris))/sum(L.map(o=>o.p.cl.length))).toFixed(1),mirrored:L.filter(o=>o.s<0).length};};
  console.log('\n## '+title); console.log('near',JSON.stringify(desc(N.inst)),'live meshes',N.live); if(farRefs.length)console.log('far(minsize .003)',JSON.stringify(desc(F2.inst))); console.log('all',JSON.stringify(desc(all)));
  const rows=[];const cams=[];for(let i=0;i<8;i++){const n=npcs[Math.floor(rnd()*npcs.length)];cams.push([n.pos[0],n.pos[1],n.pos[2]+124]);}
  const paged=farRefs.length?cams.map(c=>Object.fromEntries(Object.entries(TIERS).map(([t,o])=>[t,chunks([...nearRefs,...farRefs],c,o)]))):null;
  for(let i=0;i<8;i++)for(let k=0;k<2;k++){const yaw=rnd()*2*Math.PI,V=view(cams[i],yaw);const R={};
    const fr=all.filter(o=>o.v=V.sph(o.c,o.r)); const vis=fr.filter(o=>px(o.r,o.v[2])>=3);
    R.frustum=fr.length;R.parts=vis.length;R.different=new Set(vis.map(o=>o.p.id)).size;R.cellMat=new Set(vis.map(o=>o.cell+'|'+o.p.mat)).size;R.buckets=new Set(vis.map(o=>o.p.kind+o.p.two+texInfo(o.p.base))).size;R.tris=sum(vis.map(o=>o.p.tris));
    const cmv=new Set(vis.map(o=>o.cell+'|'+o.p.mat));R.cellMatTris=sum(all.filter(o=>cmv.has(o.cell+'|'+o.p.mat)).map(o=>o.p.tris));R.solidParts=vis.filter(o=>o.p.kind==='solid').length;R.solidBuckets=new Set(vis.filter(o=>o.p.kind==='solid').map(o=>texInfo(o.p.base))).size;
    const sh=all.filter(o=>Math.hypot(...o.c.map((v,k)=>v-cams[i][k]))-o.r<4096&&2*o.r>4);R.shadowParts=sh.length;R.shadowTris=sum(sh.map(o=>o.p.tris));R.shadowDifferent=new Set(sh.map(o=>o.p.id)).size;
    const L=raster(V,vis);let op=0,ot=0,cn=0,ct=0,cft=0,cov=0,cv=0;const occDiff=new Set();
    for(const o of vis){const h=hidden(L,V,o.c,o.r);if(!h){op++;ot+=o.p.tris;occDiff.add(o.p.id);}
      for(const c of o.p.cl){const wc=X(o.M,c.c),wr=c.r*o.s;const v=V.sph(wc,wr);if(!v)continue;const ax=X([...o.M.slice(0,3),0,...o.M.slice(4,7),0,...o.M.slice(8,11),0],c.ax).map(x=>x/o.s);const d=[wc[0]-V.eye[0],wc[1]-V.eye[1],wc[2]-V.eye[2]],dl=Math.hypot(...d);
        if(!o.p.two&&c.cos>0&&(d[0]*ax[0]+d[1]*ax[1]+d[2]*ax[2])>=Math.sqrt(1-c.cos*c.cos)*dl+wr)continue;cft+=c.t;if(h||hidden(L,V,wc,wr))continue;cn++;ct+=c.t;cv+=c.nv;}}
    Object.assign(R,{occParts:op,occDifferent:occDiff.size,occTris:ot,clFrustumTris:cft,clusters:cn,clTris:ct,clVerts:cv});{const V2=view(cams[i],yaw+6*Math.PI/180);const was=new Set(vis.filter(o=>!hidden(L,V,o.c,o.r)));const v2=all.filter(o=>{const v=V2.sph(o.c,o.r);return v&&px(o.r,v[2])>=3;});const L2=raster(V2,v2);const now=v2.filter(o=>!hidden(L2,V2,o.c,o.r));R.newAfter6deg=now.filter(o=>!was.has(o)).length;R.newTris=sum(now.filter(o=>!was.has(o)).map(o=>o.p.tris));}
    if(paged)for(const t of Object.keys(TIERS)){const P=paged[i][t],S=P.geo.filter(g=>g.kind==='solid'),v=S.filter(g=>inView(V,g,TIERS[t].vd));
      Object.assign(R,{[t+' chunks']:P.chunks,[t+' recorded solid']:S.length,[t+' recorded near']:S.filter(g=>g.near).length,[t+' recorded blend']:P.geo.length-S.length,[t+' in view solid']:v.length,[t+' chunks seen']:new Set(v.map(g=>g.leaf)).size,[t+' solid of chunks seen']:(H=>S.filter(g=>H.has(g.leaf)).length)(new Set(v.map(g=>g.leaf))),[t+' tris of chunks seen']:(H=>sum(S.filter(g=>H.has(g.leaf)).map(g=>g.tris)))(new Set(v.map(g=>g.leaf))),[t+' materials in view']:new Set(v.map(g=>g.mat)).size,[t+' materials of chunks seen']:(H=>new Set(S.filter(g=>H.has(g.leaf)).map(g=>g.mat)).size)(new Set(v.map(g=>g.leaf))),[t+' largest part verts']:Math.max(...S.map(g=>g.verts)),[t+' pieces of 64 in view']:sum(v.map(g=>Math.ceil(g.tris/64))),[t+' not merged parts']:S.filter(g=>g.solo).length,[t+' not merged verts']:sum(S.filter(g=>g.solo).map(g=>g.verts)),[t+' not merged different']:new Set(S.filter(g=>g.solo).map(g=>g.solo)).size,[t+' not merged different verts']:sum([...new Map(S.filter(g=>g.solo).map(g=>[g.solo,g.verts])).values()]),[t+' in view near']:v.filter(g=>g.near).length,[t+' in view tris']:sum(v.map(g=>g.tris)),[t+' all solid tris']:sum(S.map(g=>g.tris)),[t+' all solid verts']:sum(S.map(g=>g.verts)),[t+' materials']:new Set(S.map(g=>g.mat)).size});}
    rows.push(R);}
  const keys=Object.keys(rows[0]);for(const k of keys){const a=rows.map(r=>r[k]);console.log('view',k.padEnd(20),'median',med(a),'max',Math.max(...a));}
}
const EXT=[['Balmora',-3,-2,/^Balmora/],['Vivec',3,-10,/^Vivec/],['Seyda Neen',-2,-9,/^Seyda Neen/]];
for(const [t,x,y,re] of EXT){const near=[],far=[],np=[];for(const [k,l] of ext){const [a,b]=k.split(',').map(Number);const d=Math.max(Math.abs(a-x),Math.abs(b-y));if(d<=1)near.push(...l);else if(d<=4)far.push(...l);if(d<=1&&re.test(names.get(k)))np.push(...l.filter(r=>type.get(r.id)==='NPC_'));}
  const e=[0,1,2].map(i=>sum(np.map(n=>n.pos[i]))/np.length);place(t,near,far,np,e);}
for(const t of ['Balmora, Guild of Mages','Ald-ruhn, Manor District','Vivec, Hlaalu Plaza']){const l=inter.get(t)??[];const np=l.filter(r=>type.get(r.id)==='NPC_');if(!np.length){console.log(t,'no npc');continue;}place(t,l,[],np,np[0].pos);}
console.log('rss MB',Math.round(process.memoryUsage().rss/1e6));
