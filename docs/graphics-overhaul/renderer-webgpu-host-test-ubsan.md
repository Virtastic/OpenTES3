# WebGPU host test: the scene_logic_test UBSan abort (pass 102)

Ticket: OT3-1570 (Backlog, P3, child of OT3-1065). Notes only; the diff below is not applied.

## What pass 101 saw

Built by hand in a scratchpad, `wasm-build/webgpu/test/scene_logic_test.cpp` aborted under
`-fsanitize=address,undefined -fno-sanitize-recover=all` (gcc 15.2):

```
/usr/include/c++/15/bits/stl_vector.h:1264:34: runtime error: reference binding to null pointer of type 'struct value_type'
  #0 std::vector<OmwWgpu::ReflectedBlock>::operator[]
  #1 operator() wasm-build/webgpu/test/scene_logic_test.cpp:1064
```

## Cause: in the test, not in the shipped renderer

- The "ripples compute modules" case reads its `.reflect` sidecars through a `read()` lambda that
  builds its path from `__FILE__`. `__FILE__` is the path the compiler was given. Compile with a
  relative path (`c++ ... wasm-build/webgpu/test/scene_logic_test.cpp`) and run from another
  directory, and every read comes back empty.
- `parseReflection` of the empty text leaves `r.blocks` empty. Line 1063,
  `CHECK_EQ(r.blocks.size(), 1u)`, only counts a failure (check.hpp does not return), so line 1064
  reads `r.blocks[0].size` on an empty vector. That is a null reference, which is UB.
- The shared `scene_logic.cpp`, the code the renderer ships, is not involved. With the sidecars
  found (absolute path), the same sanitizer build runs `8018 checks, 0 failed`, so these checks
  show no UB in scene logic.
- The GUI (WG11) case beside it uses the same `read()`, but it guards every index
  (`size() == 1 && [0]`, `i < size()`), so it fails cleanly.

## Does the server suite run it? Yes, and it passes

`server/test/webgpu-logic.test.ts` compiles every `wasm-build/webgpu/test/*_test.cpp` with
`-std=c++17 -O1 -Wall -Wextra -Werror` plus `-g -fsanitize=address,undefined
-fno-sanitize-recover=all`. A probe turns these on when the host can build with them, and
`OMW_WG_SANITIZE=0` turns them off. It passes `join(TESTS, file)`, an absolute path because `ROOT`
comes from `import.meta.dirname`, so the sidecars are found and the bad line is never reached
with an empty vector. Sanitizer flags do not explain the difference: the suite uses the same
flags. Only the path differs. The case is skipped where `wasm-build/` is absent (the peer image).

The same reasoning probably covers pass 101's other failure: `sun_query_grid_test` needs `openmw/`,
so it fails on a copy that lacks that directory.
Confirmed in pass 103: compiled the way `webgpu-logic.test.ts` does (absolute path into the real tree,
`-std=c++17 -O1 -Wall -Wextra -Werror`, ASan/UBSan, `-fno-sanitize-recover=all`), it builds and runs
29 checks, 0 failed.

## Fix (exact diff, test only)

The diff guards the index and makes a missing sidecar say so, so a wrong build directory gives
plain FAIL lines, not a sanitizer abort that looks like a renderer bug.

Verification on a copy of the tree at 264d4e9ae:
- `git apply --check` is clean.
- Patched, relative path, run from the scratchpad: `7993 checks, 26 failed`, with
  `FAIL  cannot open ...` lines and no sanitizer report (exit 1).
- Patched, absolute path: `8018 checks, 0 failed` (exit 0).

```diff
--- a/wasm-build/webgpu/test/scene_logic_test.cpp
+++ b/wasm-build/webgpu/test/scene_logic_test.cpp
@@ -1027,6 +1027,10 @@
         here = here.substr(0, here.find_last_of('/'));
         auto read = [&](const std::string& rel) {
             std::ifstream f(here + "/../wgsl/templates/" + rel);
+            // __FILE__ is the path the compiler was given: compile with an absolute path (as
+            // webgpu-logic.test.ts does) or from the repo root, or the sidecars are not found.
+            if (!f)
+                std::printf("FAIL  cannot open %s/../wgsl/templates/%s\n", here.c_str(), rel.c_str());
             std::stringstream ss;
             ss << f.rdbuf();
             return ss.str();
@@ -1061,7 +1065,8 @@
         const std::vector<std::uint32_t> off = layoutBlock(
             { { UType::Vec3, 100 }, { UType::Int, 0 }, { UType::Float, 0 }, { UType::Vec2, 0 } }, size);
         CHECK_EQ(r.blocks.size(), 1u);
-        CHECK_EQ(r.blocks[0].size, size);
+        if (!r.blocks.empty())
+            CHECK_EQ(r.blocks[0].size, size);
         CHECK_EQ(r.uniforms.size(), 4u);
         for (std::size_t i = 0; i < r.uniforms.size() && i < off.size(); ++i)
             CHECK_EQ(r.uniforms[i].offset, off[i]);
@@ -1072,6 +1077,10 @@
         here = here.substr(0, here.find_last_of('/'));
         auto read = [&](const std::string& rel) {
             std::ifstream f(here + "/../wgsl/templates/" + rel);
+            // __FILE__ is the path the compiler was given: compile with an absolute path (as
+            // webgpu-logic.test.ts does) or from the repo root, or the sidecars are not found.
+            if (!f)
+                std::printf("FAIL  cannot open %s/../wgsl/templates/%s\n", here.c_str(), rel.c_str());
             std::stringstream ss;
             ss << f.rdbuf();
             return ss.str();
```

Cost: none at runtime (test file only, no rebake). Risk: none. Priority P3.
