# mwmp_fuzz: the inbound-decode fuzz target (OT3-745)

`mwmp_fuzz_inbound` fuzzes the decode the sim peer and every client run on each server frame:

- `MWMP::decodeInbound` (`apps/openmw/mwmp/inbounddecode.cpp`), which is the body of
  `NetManager::pumpInboundToLua`. It covers the binary envelope, the 0x0101, 0x0103, 0x0200 and
  0x0102 batches, the event-name check, and the session text frames.
- `LuaUtil::deserialize` of the body that the decode hands to Lua, followed by `serialize` of
  the result, as `MWLua::LuaEvents` does.

A malformed frame, or a body that `deserialize` refuses with an exception, is the expected
outcome. A **finding** is one of these:

- a crash;
- an ASan or UBSan report;
- an `ORACLE FAILED` line, which means one of the following:
  - a body the decoder built itself does not deserialize;
  - an event name is not `MP_` followed by printable ASCII;
  - the stale-drop watermark went down.

The target is built only with `-DBUILD_MWMP_FUZZ=ON`, which is off by default. The engine bake
and the peer image never build it.

## Input format

Each input has three parts:

- byte 0 is the flags byte. Bit 0 set means a text (session JSON) frame.
- bytes 1-4 are the movement stale-drop watermark before the frame, as a u32 in little-endian
  order.
- the rest is the frame as the socket delivered it.

`server/tools/fuzz-corpus.ts` writes seeds in this format, and the harness frame capture writes
the same format.

## 1. Seed corpus

Run these commands from `server/`. They write the generated seeds, which are every OT3-391
peerfuzz event plus mutations, every binary type, session JSON and envelope edge cases:

```
mkdir -p ~/opentes3-work/fuzz/seeds
../ci/capped.sh 4 -- npx tsx tools/fuzz-corpus.ts ~/opentes3-work/fuzz/seeds
```

Real frames come from a harness run with the capture switched on. The server writes each
distinct frame it sends the sim peer, up to 5000 by default (`OMW_PEER_FRAME_CAPTURE_MAX`). Give
the server process `OMW_PEER_FRAME_CAPTURE=<dir>`, for example in the scenario's server
environment. Then merge the captured frames into the seeds:

```
../ci/capped.sh 4 -- npx tsx tools/fuzz-corpus.ts ~/opentes3-work/fuzz/seeds --capture <dir>
```

Never set the capture variable in production: the frames carry players' state.

## 2. Build (headless, in the peer toolchain)

The `build` stage of `server/Dockerfile.simpeer` has every dependency. libFuzzer needs clang.
Take the build lock and check memory first (CLAUDE.md):

```
flock /tmp/omw-build.lock docker build --network=host -f server/Dockerfile.simpeer --target build -t openmw-peer-build .
docker run --rm -it --memory=16g -v $PWD/openmw:/src/fuzz-openmw:ro -v ~/opentes3-work/fuzz:/fuzz-data \
  openmw-peer-build bash
# inside:
apt-get update && apt-get install -y --no-install-recommends clang
cmake -S /src/fuzz-openmw -B /fuzz -G Ninja -DCMAKE_BUILD_TYPE=RelWithDebInfo \
  -DCMAKE_C_COMPILER=clang -DCMAKE_CXX_COMPILER=clang++ \
  -DBUILD_OPENMW=OFF -DBUILD_LAUNCHER=OFF -DBUILD_WIZARD=OFF -DBUILD_OPENCS=OFF \
  -DBUILD_BSATOOL=OFF -DBUILD_ESMTOOL=OFF -DBUILD_NIFTEST=OFF -DBUILD_BULLETOBJECTTOOL=OFF \
  -DBUILD_ESSIMPORTER=OFF -DBUILD_MWINIIMPORTER=OFF -DBUILD_NAVMESHTOOL=OFF -DUSE_QT=OFF \
  -DCMAKE_POLICY_VERSION_MINIMUM=3.5 \
  -DBUILD_MWMP_FUZZ=ON \
  -DOPENMW_CXX_FLAGS="-fsanitize=fuzzer-no-link,address,undefined -fno-omit-frame-pointer"
cmake --build /fuzz --target mwmp_fuzz_inbound -j 12
```

`OPENMW_CXX_FLAGS` instruments the `components` library as well, so libFuzzer gets coverage
from inside `serialization.cpp` and ASan checks it. Without that flag, only the target's own
two files are instrumented. With the flag, build only this target: the other targets would
need the sanitizer runtime at link time.

Without clang, add `-DMWMP_FUZZ_ENGINE=standalone` and leave out `OPENMW_CXX_FLAGS`. That
gives a replay driver instead: `mwmp_fuzz_inbound <files...>` or stdin. It is also an AFL++
target in file mode: `afl-fuzz -i seeds -o out -- ./mwmp_fuzz_inbound @@`.

## 2b. Build on the host with gcc (no clang, no container)

`host-gcc.sh` builds the same target with g++ alone, from the fetched deps sources (no CMake
configure and no OSG or LuaJIT install). It compiles Lua 5.4 (the version the browser clients
run; the peer runs LuaJIT, whose unchecked stack pushes behave the same way), sol3 from
`extern/`, the OSG headers of `deps/wasm64/include`, `components/lua/serialization.cpp`,
`components/esm/formid.cpp`, and `host_stubs.cpp` for the few out-of-line symbols those need.
Everything is built with ASan and UBSan, and Lua is built with ASan, so a push past the end of
the Lua stack is a heap-buffer-overflow report.

It gives two binaries:

- `mwmp_fuzz_gcc` is a coverage-guided driver (`gccfuzz.cpp`). It takes coverage from GCC's
  `-fsanitize-coverage=trace-pc,trace-cmp` on the target's three files, and the mutator writes
  the operands of recent comparisons and LSER tokens into inputs. Its flags are libFuzzer's
  (`-max_total_time`, `-runs`, `-seed`, `-max_len`, `-timeout`, `-artifact_prefix`). A finding
  writes `crash-<hash>` (or `timeout-<hash>`) under the artifact prefix.
- `mwmp_fuzz_replay` is the standalone replay driver.

From the repository root (memory-capped, CLAUDE.md):

```
ci/capped.sh 6 -- bash openmw/apps/mwmp_fuzz/host-gcc.sh ~/opentes3-work/fuzz/build
mkdir -p ~/opentes3-work/fuzz/work ~/opentes3-work/fuzz/crashes
ci/capped.sh 4 -- ~/opentes3-work/fuzz/build/mwmp_fuzz_gcc -max_total_time=600 -seed=1 \
  -artifact_prefix=$HOME/opentes3-work/fuzz/crashes/ ~/opentes3-work/fuzz/work \
  ~/opentes3-work/fuzz/seeds openmw/apps/mwmp_fuzz/regress
```

Run several workers with different `-seed` values to use more cores; each one needs its own
work directory or a shared one (inputs are named by a hash of their bytes).

## Regression inputs

`regress/` holds every input that was once a finding, minimised, one file per bug (the name says
which). Each must replay clean, under either build:

```
ci/capped.sh 2 -- ~/opentes3-work/fuzz/build/mwmp_fuzz_replay openmw/apps/mwmp_fuzz/regress/*
ci/capped.sh 2 -- ~/opentes3-work/fuzz/build/mwmp_serialization_check
```

`mwmp_serialization_check` (`serialization_check.cpp`) runs the serialize/deserialize cases of
those bugs on the host; the same cases are in `apps/components_tests/lua/testserialization.cpp`
for the gtest build.

## 3. Run

These commands run inside the same container. The acceptance run is 10 minutes from the seed
corpus with no finding:

```
mkdir -p /fuzz-data/work /fuzz-data/crashes
/fuzz/mwmp_fuzz_inbound -max_total_time=600 -rss_limit_mb=2048 -timeout=10 \
  -artifact_prefix=/fuzz-data/crashes/ /fuzz-data/work /fuzz-data/seeds
```

libFuzzer adds new inputs to `work/`, and the next run starts from both directories. A finding
leaves `crashes/crash-<sha1>`. Replay it with `/fuzz/mwmp_fuzz_inbound /fuzz-data/crashes/crash-...`.
Once it is fixed, add it to the seeds.

To replay the seeds once, as a smoke check: `/fuzz/mwmp_fuzz_inbound -runs=0 /fuzz-data/seeds`.
