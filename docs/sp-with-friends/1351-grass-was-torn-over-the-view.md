# 1351: with grass on, huge flat shards stood from the ground into the sky

- **Where:** `wasm-build/webgpu/permutations.mjs` (the shaders that are baked), `wasm-build/webgpu/scene_logic.cpp`
  (`FallbackIndex::choose`), `openmw/apps/openmw/mwrender/groundcover.cpp`.
- **What a player sees:** with `?grass=1` or a grass mod, green and black plates as big as houses, and no grass.
- **Who:** only who turns grass on. **Not on by default:** grass is the only thing in the game drawn in instances
  (`setNumInstances` and `VertexAttribDivisor` occur in `groundcover.cpp` alone; the test fails on a second user).
  Other broken meshes that players report have another cause. **Severity:** high with grass, none without.
- **The pictures were WebGL2.** They were taken as WebGPU, but the page had left it. Two faults:
  1. **WebGPU had no shader for the grass.** The distance at which it fades was baked as 5529.600000. The engine
     multiplies two floats and writes 5529.599609, so the source was never the baked one ("wgsl miss:
     compatibility/groundcover.frag 23f0dfecc6dfefc8"), and a page without a shader for a mesh goes to WebGL2. The
     search for the nearest shader did not help: it tried the key with maps taken away, never the key itself.
  2. **On WebGL2 each clump was read a vertex at a time.** "One step a clump" (the divisor) is part of a mesh's vertex
     array object. OSG applies the state before it binds that object, so the mesh drawn before got the divisor.
- **Fix:** the bake writes the engine's number, also for clumps with a generated normal map; the search tries the key
  itself first; the divisor is set once in the mesh's own vertex array object (`instancedivisor.hpp`).
- **Proof:** the source of e737b718 with 5529.599609 has exactly the missing hash. `grassinstances.test.ts` and
  `scene_logic_test.cpp` failed first. Against the real OSG library with a recording GL, 9 of 9 grass draws had no
  divisor before and 0 of 9 after. **Not seen in the running game yet**, on either renderer.
- **Now noticed:** s2009 fails when the client is no longer on the renderer it should show, when a shader is
  missing, and when something stands in the open sky of the Grazelands view. It had compared two pictures that were
  broken in the same way.
- **Open:** half of each clump stands in the earth (OT3-2494, by reading; with the owner of the grass look).
- **Needs:** an engine rebake (with the shader bake). OT3-2494.
