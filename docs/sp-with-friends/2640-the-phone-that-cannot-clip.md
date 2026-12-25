# 2640: a phone whose graphics driver refuses the shaders that cut the world off at the water

- **Where:** `play/index.html` (`omwGpuNoClip`, `omwGpuClipRefused`, `clipGuard`).
- **What:** for the reflection and the refraction the engine cuts the world off at the water's surface. Where WebGPU
  offers `clip-distances` it does so in the vertex shader (`<hash>.vert.clip.wgsl`). An Adreno 840 offers it, and its
  driver then refuses the pipeline: `CreateGraphicsPipelines failed with VK_ERROR_UNKNOWN`.
- **What the player sees:** the game starts, reloads, starts, reloads, and is there on WebGL2 after about 14 seconds.
  WebGPU is then off on that phone for 14 days.
- **Live:** once, 2026-12-25, 14 minutes after the Christmas release (Chrome on Android, the free demo).
- **Who:** phones that can run WebGPU here at all, which needs desktop textures (BC): newer Adreno and, as far as known, Samsung's Xclipse
  and some PowerVR. Of 45 live sessions without BC textures 40 were ARM Mali (663): those start on WebGL2 anyway.
  Whether Xclipse and PowerVR refuse the shader too is not known; no such chip is at hand.
- **Is there another path for every such shader?** Yes. A clip module is only ever made beside the plain one, and the
  fragment shaders are the same for both: objects, terrain (both kinds), grass and the two `bs` ones all drop what lies
  beyond the water themselves (`passClipDist`), as on WebGL2. The shipped list of prepared pipelines is rewritten for
  such a device as well (`shippedPrewarm`).
- **Fix (page only, no engine build):** the engine asks the browser for the graphics card; the page now changes the answer
  on its way and leaves `clip-distances` out
  - on the chips of Qualcomm, ARM, Imagination, Samsung and Broadcom, and on any Android whose browser hides the chip;
  - on any other card whose driver has refused such a shader once: remembered under the card's name
    (`opentes3.gpuNoClip`) for 90 days or until the player picks a renderer. That costs one reload, on WebGPU, instead of
    two and WebGL2.
  A phone that was put on WebGL2 for 14 days by a refused pipeline is asked again at once. Not one that asks for desktop
  sites: its browser does not say that it is a phone, and the chip is not known before the card is asked. It waits them out.
- **Cost:** the graphics card draws and then drops the part of the reflection beyond the water, as WebGL2 always does. Not
  measured. Laptops with a Snapdragon go without as well.
- **Switches:** `?wgclip=0` leaves the feature out on any card (tests), `?wgclip=1` takes it on any card (to see whether a
  driver has learnt it).
- **Proof:** `server/test/noclip3573.test.ts`, `s2416`: written, not run. OT3-3573.
- **Open:** if that phone refuses other pipelines too, it still ends on WebGL2 after two starts, and the log then names the
  next shader. Only a line from such a phone can tell: `[gpu] clip-distances left out: qualcomm`, then no fallback.
