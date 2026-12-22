# The host-check / em++ compile gap (OT3-1065, pass 219, 2026-12-04)

Two hotfix 13 engine bakes died on compile errors no host check saw: an inline TEST_HOOKS body in a header
(now caught by `~/opentes3-work/bin/syn-hooks.sh`) and an `EM_ASM` object literal with bare commas
(`8093645c3`, now caught by `server/test/emasm-args.test.ts`, `ca529b4c7`). Each cost a 15-35 min bake slot.
This note lists what still slips through and proposes one cheap check that closes most of it.

## What we have now

- `syn-hooks.sh`: host **g++ 15 / libstdc++**, `-fsyntax-only`, twice (with and without `-DOMW_TEST_HOOKS`),
  against `deps/wasm64/include` and stubs. It never defines `__EMSCRIPTEN__`, so every
  `#ifdef __EMSCRIPTEN__` branch (93 engine files have one; 25 use `EM_ASM`/`EM_JS`/`MAIN_THREAD_EM_ASM`)
  is preprocessed away and never parsed. It is also a different compiler and standard library.
- `emasm-args.test.ts`: lexical, only the bare-comma rule.
- No emsdk on the host (no `em++`, no host clang; `EMSDK_BIN` defaults to a macOS path). No `build-wasm64/`
  or `compile_commands.json` on the host: every real compile happens inside `openmw-builder64:1`.
  The `emscripten/emsdk:6.0.1` image (3.07 GB) is in the local docker store.

## What compiles on the host check but fails under em++ (the list)

1. **`__EMSCRIPTEN__`-only code is never compiled at all.** Any typo, missing include or wrong type in a
   browser-only branch (telemetry, `omw_*` exports, WebGPU glue, clipboard, audio EFX) is invisible. Biggest gap.
2. **EM_ASM / EM_JS / MAIN_THREAD_EM_ASM semantics**, beyond the bare-comma rule:
   - `EM_ASM_INT`/`_DOUBLE`/`_PTR` return types; `EM_ASM_PTR` returns a pointer that is **64-bit under wasm64**
     (BigInt on the JS side unless `-sWASM_BIGINT` conversions are matched); returning a JS number where a
     pointer is expected compiles but traps or truncates.
   - `MAIN_THREAD_EM_ASM_*` proxies synchronously: argument types are restricted (int/double/pointer), a struct
     or `int64_t` argument is a compile error only em++ reports.
   - `EM_JS` bodies are stored as a string; a C++ token inside (`::`, a template `<>`) or an unbalanced brace
     fails at em++ preprocess/link, never on g++ (which never sees the macro expanded).
   - `$0` index past the argument count is a link/runtime error.
3. **clang vs gcc front end:** gcc accepts things clang rejects and vice versa: VLAs in C++ (clang warns, with
   `-Werror` fails), missing `typename`/`template` disambiguators gcc forgives in some contexts, designated
   initializer order, `constexpr` evaluation limits, `-Wc++11-narrowing` is an error in clang by default
   (`{ size_t }` into `int`), lambdas capturing structured bindings (clang < 16 rejects).
4. **libc++ vs libstdc++:** transitive includes differ (`<algorithm>`, `<cstring>`, `<memory>` pulled in by
   libstdc++ but not by libc++ 20+: the classic "compiles on Linux, fails in emscripten"); removed C++17/20
   features (we set `_LIBCPP_ENABLE_CXX17/20_REMOVED_FEATURES`, but `std::char_traits<unsigned char>` and
   `std::is_pod` warnings-as-errors are libc++-only); `std::format`/`<ranges>` availability differs.
5. **wasm64 data model:** `size_t`/`uintptr_t`/`long` are 64-bit (same as x86_64 host, so the host is mostly a
   good proxy), BUT: `EM_ASM` passes `size_t`/pointers as BigInt-or-double; `emscripten_*` APIs that take
   `int` sizes; `printf("%d", size_t)` is `-Wformat` only; `static_assert(sizeof(void*)==4)` left in old
   code; `uint32_t` heap-offset math in JS (`HEAPU8[ptr]` must be `HEAPU8[Number(ptr)]` or `>>>`).
   The host check cannot see any JS-side wasm64 bug; em++ `-fsyntax-only` sees only the C++ side.
6. **`-fwasm-exceptions` / `-pthread` / `-msimd128`:** `thread_local` with non-trivial dtors, `std::thread`
   headers needing `-pthread`, SIMD intrinsics (`wasm_simd128.h`) only exist under em++; `noexcept` mismatch
   is the same on both.
7. **Emscripten-only headers:** `<emscripten.h>`, `<emscripten/html5.h>`, `<webgpu/webgpu_cpp.h>` from the
   emdawnwebgpu port (syn-hooks uses a copied `webgpu-include`, which drifts from the port version
   `--use-port=emdawnwebgpu` fetches).
8. **Link-only failures** (no compile check catches these): a new `omw_*` export missing from
   `-sEXPORTED_FUNCTIONS` in `link-openmw.sh`, an `openmw-lib` not rebuilt (AGENTS.md gotcha), duplicate
   `EM_JS` names across TUs, an undefined symbol only referenced on the `__EMSCRIPTEN__` path.

Items 1-4, 6 and 7 are caught by compiling the changed files with the real emscripten clang in
`-fsyntax-only` mode. Item 5 is half-caught (C++ side). Item 8 needs the real link (or a symbol diff, below).

## Status (pass 220, OT3-1674)

- **`~/opentes3-work/bin/em-syn.sh` is written** (outside the repo, beside syn-hooks.sh), `bash -n` clean, **not run
  yet**: the emsdk copy is not there. Without it the script prints the one-time setup (docker create / cp / rm) and
  exits 2. Flags: wasm64 target, emsdk sysroot + libc++, `__EMSCRIPTEN__` 6.0.1 macros, the bake's
  `-pthread -fwasm-exceptions -msimd128 -fno-strict-*` and libcpp/BT defines, syn-hooks' include list (deps from the
  main checkout, `OMW_MAIN` overrides), `.hpp` via a stub TU, twice (no hooks / `-DOMW_TEST_HOOKS`), exit 1 on any
  FAIL. Run as `ci/capped.sh 2 -- ~/opentes3-work/bin/em-syn.sh <tree> <files>`. First real use should be checked
  on 8093645c3^ renderingmanager.cpp (must FAIL) and 8093645c3 (must pass).
- **Item 8 is in the repo:** `server/test/emexports.test.ts` fails on a duplicate `EM_JS`/`EM_ASYNC_JS` name across
  `openmw/apps/openmw`, `openmw/components`, `wasm-build/webgpu` (osg-bench excluded), and on an
  `extern "C" ... omw_*() {` definition that is neither `EMSCRIPTEN_KEEPALIVE` nor in link-openmw.sh's
  `EXPORTED_FUNCTIONS`. Today's tree: 0 duplicates, 0 un-kept exports. Skips without the engine sources.

## Proposal: `~/opentes3-work/bin/em-syn.sh` (host em++ -fsyntax-only, no docker at use time)

**One-time setup** (needs the maintainer's ok for a single `docker create`/`docker cp`, outside any bake; not
done in this pass because the rule forbids docker while hotfix 13 bakes):

```
cid=$(docker create emscripten/emsdk:6.0.1)
docker cp "$cid:/emsdk/upstream" ~/opentes3-work/emsdk-6.0.1/upstream   # ~1.5-2 GB: clang, lld, emscripten + cache/sysroot
docker rm "$cid"
```
The `upstream/bin/clang++` in the image is a Linux x86_64 binary with no shared-lib deps beyond glibc, so it
runs on the host. Disk: the root has 14 GB free (88%); keep the copy only if >=20 GB stays free
(`disk-worktree-buildup` memory) -- prune merged worktrees first. The sysroot under
`upstream/emscripten/cache/sysroot` must already hold the libc++ headers (the image ships a populated cache;
if not, run `embuilder build sysroot` once inside the image).

**Use** (called with the changed files, like syn-hooks):
```
#!/bin/bash  # em-syn.sh <tree root> <file>...
E=$HOME/opentes3-work/emsdk-6.0.1/upstream
# call clang directly: no python, no node, no emcc driver startup (~0.3 s saved per file)
CXX=("$E/bin/clang++" --target=wasm64-unknown-emscripten --sysroot="$E/emscripten/cache/sysroot"
     -D__EMSCRIPTEN__ -DEMSCRIPTEN -D__EMSCRIPTEN_major__=6 -D__EMSCRIPTEN_minor__=0 -D__EMSCRIPTEN_tiny__=1
     -fwasm-exceptions -pthread -msimd128 -std=c++20 -fsyntax-only -Werror=c++11-narrowing
     -Xclang -iwithsysroot/include/compat -isystem "$E/emscripten/cache/sysroot/include/c++/v1"
     ...same -D and -I list as syn-hooks.sh, minus the host stubs that shadow emscripten headers...)
for f; do for d in "" -DOMW_TEST_HOOKS; do "${CXX[@]}" $d "$f" || fail=1; done; done
```
Simplest exact flags: take them once from the real bake (`em++ -### ...` or `-v` on one engine TU inside
`openmw-builder64:1`, or `CMAKE_EXPORT_COMPILE_COMMANDS=ON` in `configure-openmw.sh` and keep the
`compile_commands.json` the bake writes to `~/opentes3-work/`). Then em-syn reads the exact per-file flags
from that json, rewriting `/build` to the worktree path: no hand-maintained include list to drift.

Fallback if the copy is not wanted: the same command through `docker run --rm -v <wt>:/build:ro
emscripten/emsdk:6.0.1 em++ -fsyntax-only ...` (2-3 s container start, no build lock needed since it is
syntax-only and <1 GB RAM, but it is docker, so not while a bake holds the box tight).

**Cost:** setup 2 min + ~2 GB disk once; per file 2-8 s per pass (clang syntax-only, like syn-hooks),
~0.5 GB RAM; run via `ci/capped.sh 2 --`. Effort to write: ~1 h, plus 30 min to wire it next to syn-hooks in
the pre-bake checklist (`pick.sh` / the coordinator's cherry-pick step: run on `git diff --name-only` of the
`.cpp/.hpp/.h` files since the last baked head).

**Optional link-gap check (item 8, ~30 min):** grep new `extern "C" ... omw_` / `EMSCRIPTEN_KEEPALIVE` symbols
in the diff and fail if they are absent from `link-openmw.sh`'s export list; and grep `EM_JS(` names for
duplicates across the tree. Both are a node test like emasm-args.

**Not caught even then:** JS-side wasm64 BigInt/pointer bugs inside EM_ASM bodies (runtime only; a lint rule
"any `$n` used as a heap index must be wrapped in `Number()`" is a possible extension of emasm-args),
link-order/archive issues, and optimiser-only failures (-O2 codegen).

Risk: none for the browser or multiplayer (tooling only, no rebake, no assets, no licence issue: emscripten is
MIT/UIUC). Priority **P1**: each missed error costs a bake slot (15-35 min) and, today, a hotfix delay.
Ticket: OT3-1674 (Backlog, child of OT3-1065).

## 2026-12-04 pass 220: exact flags in em-syn.sh, compile_commands draft

**Where the bake's configure lives:** `configure-openmw.sh` at the repo root (tracked; the Dockerfile COPYs it
and runs `OMW_TEST_HOOKS=$TEST_HOOKS bash configure-openmw.sh $CCL` before `ninja components openmw-lib`).
The exact flags are its line 80 (`CMAKE_CXX_FLAGS`, `ARCH_FLAG=-m64` from line 21), confirmed verbatim by
the `emcmake: cmake ...` line of `~/opentes3-work/logs/bake-engine.log`. CMake adds `-std=c++20`,
Release `-O3 -DNDEBUG` and `__STDC_CONSTANT_MACROS` (openmw/CMakeLists.txt).

**em-syn.sh updated** (`~/opentes3-work/bin/em-syn.sh`, previous version `em-syn.sh.bak`; `bash -n` clean,
still unrun: no emsdk copy yet). Fixes against the bake: `-m64` (not a hand-picked target only), the missing
`-include mygui_char_traits_fix.h`, `-DNDEBUG`, `__STDC_CONSTANT_MACROS`, the bake's force-include rule (deps
copy wins, as configure-openmw.sh:58-59), and the bake's `-I` trio first. Dropped the guessed
`_LIBCPP_ENABLE_CXX20_REMOVED_FEATURES`, `-fno-strict-*`, `-Wno-invalid-utf8/-register` (not in the bake).
Per-target include dirs CMake adds are still approximated.

**compile_commands.json mode:** em-syn uses `EM_SYN_CC=<json>`, else `<tree>/build-wasm64/compile_commands.json`,
else `~/opentes3-work/compile_commands.json`. For a `.cpp` found there it takes that entry's argv (ccache,
`-o`, `-c`, the source dropped; `/build/deps` -> main checkout `deps/`, `/build` -> the tree), strips the
bake's `-DOMW_TEST_HOOKS` so both passes stay real, adds `-fsyntax-only`, and calls `em++`. Headers and files
not in the json fall back to the hand flags. Output lines say `[cc]` or `[hand]`.

**Draft, NOT applied** (configure-openmw.sh, the `emcmake cmake` call, and one Dockerfile line to keep it):

```diff
--- a/configure-openmw.sh
+++ b/configure-openmw.sh
@@ emcmake cmake -S "$ROOT/openmw" -B "$ROOT/$BUILD_DIR" -G Ninja \
+  -DCMAKE_EXPORT_COMPILE_COMMANDS=ON \
   -DMYGUI_STATIC=ON -DUSE_LUAJIT=OFF ...
--- a/Dockerfile
+++ b/Dockerfile
@@ after the ninja ... components openmw-lib step
+ && cp build-wasm64/compile_commands.json /build/compile_commands.json \
```

Configure-only flag: no object or wasm change, no cache bust beyond the configure layer it already reruns.
To harvest from an image: `docker run --rm --entrypoint cat morrowind:test /build/compile_commands.json >
~/opentes3-work/compile_commands.json` (only if the build stage's /build survives into the image; else copy it
in the runtime stage). Maintainer/coordinator decision; tooling only, no player effect.
