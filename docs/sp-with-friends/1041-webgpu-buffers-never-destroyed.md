# 1041: on WebGPU the geometry of places left behind stayed on the graphics card until the browser cleaned up

**Where.** `wasm-build/webgpu/wgpu_scene.cpp`: `releaseBuffer`, `beginRingFrame`, `retireArenas`.

**What the player sees.** Nothing at once. Graphics memory rises with every place walked through and falls only when the
browser happens to clean up. On a machine whose graphics chip shares 8 GB with everything else, that is less memory for
the game, the browser and the system.

**Who.** Everyone on WebGPU, the default renderer. WebGL2 deletes its buffers itself.

**Severity.** Medium for a long session on a small machine.

**Cause.** The bridge let go of vertex, index and ring buffers with `wgpuBufferRelease` alone. In the browser that drops
only our reference. The memory goes when the garbage collector finds the object, and the collector does not count graphics
memory, so it has no reason to hurry. `GPUBuffer.destroy()` frees it at once. The bridge's textures already did this
(OT3-982).

**Fix.** `wg_graveyard.hpp`: a buffer that is let go while a frame is open waits until that frame's commands are on the
queue, then it is destroyed and released. Earlier would be wrong: a submit that names a destroyed buffer is refused and
the frame is lost. With no frame open it is destroyed at once. Each buffer has one owner, so none is destroyed twice.

**Proof.** `server/test/webgpu-bufferfree.test.ts` (failed before: released without `wgpuBufferDestroy`) and
`wasm-build/webgpu/test/graveyard_test.cpp`, which runs the waiting rule on the host. The older pins in
`webgpu-logic.test.ts` and `webgpu-perf.test.ts` name the new call. Needs an engine rebake.

**Not measured.** How much graphics memory waited, and for how long, in a real browser. The cause is read from the code
and from how WebGPU defines release and destroy.
