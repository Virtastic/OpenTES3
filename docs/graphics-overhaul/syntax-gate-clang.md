# Syntax gate: a clang pass beside g++ (pass 301, 2026-12-10, head `0368350be`)

**Why.** `~/opentes3-work/bin/syn-hooks.sh` checked engine C++ with host g++ only. g++ accepted
`fast_uniforms.cpp` (explicit instantiation of an anonymous-namespace template from outside that namespace);
clang, i.e. the emscripten engine bake, rejected it (fixed in `cfa497a37`). That cost a hotfix 15 bake.

## What is in place now

- **Clang without an install.** No clang was on the host (no `clang++`, no `/usr/lib/llvm-*`, no emsdk tree outside
  docker). Clang 21.1.8 (Ubuntu) was unpacked into `~/opentes3-work/clang-host/root` with no root and no system change:
  ```
  mkdir -p ~/opentes3-work/clang-host/debs && cd ~/opentes3-work/clang-host/debs
  apt-get download clang-21 libclang-cpp21 libllvm21 libclang-common-21-dev libclang1-21
  cd .. && for d in debs/*.deb; do dpkg-deb -x "$d" root; done
  ```
  (~54 MB of debs. It uses the host's libstdc++ 15 headers, which g++ already uses.) Alternative: `sudo apt install clang-21`,
  then point `CL` in the script at `/`.
- **`SYN_CLANG=1`** in `syn-hooks.sh` (backup `syn-hooks.sh.pre301`): every mode (no hooks, `-DOMW_TEST_HOOKS`,
  `SYN_EXTRA_MODES`) also runs under `clang++ -std=c++20 -fsyntax-only` with the same flags, includes and the
  `gl_compat.h`/stub includes; lines are tagged `[clang]`. It sets `LD_LIBRARY_PATH` to the unpacked libs, exits 2 if
  the tree is missing. Default (unset) behaviour is unchanged. Cost: about 2x per file.
- **Regression check:** the pre-fix `fast_uniforms.cpp` (`cfa497a37^`): g++ ok/ok, **clang FAIL/FAIL**
  (`explicit instantiation of 'omw::fastuniforms::(anonymous namespace)::ExposeMember' must occur in namespace`).
  Fixed file: ok in all 4 runs. So the gate now catches exactly the error that broke the bake.

## Run over hotfix 16 (scratch copy only)

Scratch tree = `git archive 0368350be openmw wasm-build/{include,webgpu}` + `hf16-stack-r2.diff` (openmw/ and
wasm-build/ parts) + `openmw/apps/openmw/mwscript/{interpretercontext.cpp,ref.cpp,ref.hpp}` as of `e9727ce59`
(findings 297/298; it sits on `8924713bf`, the rebased twin of `e8fbb6775`, so both are in). The 297/298 diffs do not
`git apply` on head (their parent is not `0368350be`); taking the files whole is equivalent since the stack does not
touch mwscript.

Result: **14 files x 4 runs (g++ and clang, with and without hooks): all ok, no clang-only error** (log in the
scratch `syn.log`, summarised in SESSION-LOG pass 301).

## Limits (what this does not catch)

- Host clang 21 on x86_64 with libstdc++; the bake is emsdk 6.0.1 clang targeting wasm64 with libc++. Language-rule
  errors (namespaces, templates, two-phase lookup, narrowing, constexpr) match; libc++-only header gaps,
  `sizeof(long)`/pointer-width assumptions and emscripten builtins do not. Exact match needs the emsdk's clang:
  `docker create emscripten/emsdk:6.0.1` + `docker cp <id>:/emsdk/upstream ~/opentes3-work/emsdk-upstream` once (by the
  coordinator; agents may not run docker), then `--target=wasm64-unknown-emscripten --sysroot=.../emscripten/cache/sysroot`.
- `.hpp` files are still checked alone in a one-include TU, as before.

## Recommendation

Coordinator: use `SYN_CLANG=1 ~/opentes3-work/bin/syn-hooks.sh <tree> <files>` before every engine bake (add to
AGENTS.md "Gotchas" next to syn-hooks). Cost: effort done; 0 frame time; no rebake; no licence issue (LLVM Apache-2.0,
local tool only). Priority: high (one avoided failed bake pays for it).
