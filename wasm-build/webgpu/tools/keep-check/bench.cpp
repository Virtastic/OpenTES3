// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Finding 1322: ns a draw of wg_keep.hpp check() over a frame's records, for comparing two versions of the header
// on one machine (interleave the runs and take the least of each; a time by itself says nothing).
//   g++ -std=c++20 -O2 -I<dir of wg_keep.hpp> bench.cpp -o bench; ./bench <draws> <levels that move every frame>
#include "wg_keep.hpp"
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <random>
namespace K = omw::wg::keep;
struct Ops { mutable K::Shared* conflict=nullptr;
 const void* uniformAt(const void*, const std::string&) const { return nullptr; }
 std::uint32_t versionOf(const void* u) const { return *static_cast<const std::uint32_t*>(u); }
 bool textureCurrent(const K::TextureUse&) const { return true; }
 std::uint64_t pass() const { return 1; }
 bool syncShared(K::Shared&, const K::Chain&) const { return true; } };
int main(int argc,char**argv){
 const int N=atoi(argv[1]), movedLevels=atoi(argv[2]), F=300; const unsigned D=9;
 std::vector<K::Record> rec(N); std::vector<K::Chain> ch(40); static std::uint32_t u[40][D][3];
 for(int c=0;c<40;++c){ ch[c].depth=D; ch[c].structure=c+1; for(unsigned l=0;l<D;++l){ ch[c].sets[l]=&u[c][l]; ch[c].uniforms[l]=c*100+l; ch[c].versions[l]=1; } }
 for(int i=0;i<N;++i){ K::Record& r=rec[i]; const K::Chain& c=ch[i%40]; for(unsigned l=0;l<D;++l) for(int k=0;k<2;++k){ K::Source s; s.level=l; s.uniform=&u[i%40][l][k]; s.version=0; r.sources.push_back(s);} r.sortSources(); r.setChain(c); r.valid=true; }
 Ops ops; std::vector<std::uint32_t> changed; std::uint64_t ref=0; std::size_t kept=0;
 auto t0=std::chrono::steady_clock::now();
 for(int f=0;f<F;++f){ for(auto& c:ch) for(int l=0;l<movedLevels;++l) ++c.versions[l];
  for(int i=0;i<N;++i) kept+=K::check(rec[i],ch[i%40],0,0,ops,changed,ref)==K::Verdict::Keep; }
 double ns=std::chrono::duration<double,std::nano>(std::chrono::steady_clock::now()-t0).count()/F/N;
 printf("%.1f %zu\n",ns,kept/F/N); }
