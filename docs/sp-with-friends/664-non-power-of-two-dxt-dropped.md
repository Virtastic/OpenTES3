# 664: a compressed texture with odd sides never appeared on WebGL2

- **Where:** `openmw/components/resource/imagemanager.cpp`, `openmw/components/myguiplatform/myguitexture.cpp`.
- **What:** OSG will not upload a compressed texture unless both sides are powers of two. It logs "Compressed
  osg::Image not a power of two, cannot apply to texture" and draws nothing. WebGL2 also refuses sides that
  are no multiple of 4.
- **What the player sees:** in the free demo, a book or a scroll opens without its page: text over the bare
  window. A player's own mod can bring more such textures, in the world too.
- **Live, 2026-12-10..22:** the line in 16 sessions, all in the demo. A scan of every compressed file in the
  three retail archives, the asset pack and the demo finds two: `textures/scroll.dds` (600x406) and
  `textures/tx_menubook.dds` (500x256), both the demo's. Fifteen of the 16 ran WebGPU, which has its own upload
  path; whether the page was missing there too was not checked.
- **Reproduce:** `server/test/nos3tc.test.ts`; in the demo with `?renderer=webgl2`, open a book.
- **Who:** demo players and mod users on WebGL2. **Severity:** medium.
- **Fix:** on WebGL2 such a texture is decoded at load (finding 663's path), and the GUI keeps it at its own
  size instead of letting OSG rescale it.
- **Proof:** the test failed first. Not run in a browser. Needs an engine rebake. OT3-1983.
