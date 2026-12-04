# Upstream removed the water refraction RTT: one whole scene pass less (OpenMW !5501)

Pass 60 (2026-12-04). Run-free: upstream MR text, our `openmw/` tree and `play/index.html`. Priority **P1**
(the largest CPU saving upstream made since our fork), **effort L**, port only after a look A/B.

## What we have now

- The web turns water refraction **on** for every tier (`play/index.html` ~3328, `?norefr=1` off; rtt size 1024).
- `apps/openmw/mwrender/water.cpp:287` `class Refraction : public SceneUtil::RTTNode`: a second camera that culls
  and draws the scene again (everything under its cull mask, `sDefaultCullMask`) into a 1024 colour + depth target,
  every frame the water is in view. On the web we are CPU-bound (`perf-budget.md`), so that pass costs a full extra
  cull plus a second round of OSG state application and draws (the uniform walk, `perf-webgl2-uniform-apply-walk.md`,
  is paid again per refraction leaf). It has never been timed alone; the Dec 1 profiles fold it into the frame.
- Known look faults that come from the RTT: refraction depth precision far away (#7853), refraction vs non-refraction
  water looking very different (#6359), blended objects under water wrong (#6153), artifacts (#4749, #2633).

## What upstream did

[OpenMW !5501 "Remove refraction RTT"](https://gitlab.com/OpenMW/openmw/-/merge_requests/5501), merged 2026-08-25
(`4fad38e10c`, 44 files; closes #7853, #6359, #6153, #4749, #2633, #6912, #7029):

1. the opaque depth blit moves into a new render bin that also copies colour;
2. the water shader reads that opaque colour/depth copy for refraction instead of a separate scene render;
3. the transparent bin is sandwich-sorted so the water plane draws in the middle; objects straddling the water are
   drawn twice with opposing clip planes (so blended objects still show through and under water).

Upstream follow-ups touch the same code: `!5678` (strict depth test for water, #8853) and `!5691` (no division by
zero in the first water normal layer). Port them together.

## Does it apply to the web?

- **WebGL2: yes.** A mid-frame colour+depth copy is `glBlitFramebuffer` (or a copy draw), both core in WebGL2; the
  web has MSAA 0, so no resolve trap. One copy of a canvas-sized colour/depth costs GPU bandwidth (HiDPI: up to the
  4 MP cap) against a whole CPU scene pass saved: a good trade for a CPU-bound client.
- **WebGPU: yes, with work.** Our renderer must map the new bin's copy to `copyTextureToTexture` (depth: only
  whole-subresource copies of depth formats, or a small copy draw) inside the pass sequence; the pass split at the
  bin boundary ends and restarts the render pass. Check the WebGPU backend's RTT/bin handling before estimating.
- **Multiplayer:** none (client look only). **Rebake:** engine rebake; shader edits ship in `openmw.data`.

## Port

- Effort **L** (2-4 days): 44 files upstream, our fork diverges in `water.cpp`, the water shaders and the light
  manager (OT3-1049 keys light StateSets by view matrix; refraction shares the main view, so that part simplifies).
  Take the MR's diff on top of our 0.52 base, keep `?norefr=1` as rollback, keep reflection detail 0 unchanged.
- Expected saving: the refraction camera's cull + draw. Order of magnitude: the interior reflection estimate
  (`water-interior-fake-sun-glint-lamps.md` IW2) and the scene pass share suggest **1.5-4 ms a frame on a coast or
  in Vivec**, zero where no water is in view. Measure with s989 coast frames before/after on both renderers.
- **Risks:** look change at the waterline (straddlers double-drawn, sandwich sort), underwater view (s-scenarios
  in `archive/underwater-view-diving.md`), the sea-glow lights SG6 note (no refraction pass to drop any more),
  WebGPU pass split cost. Needs a LOOK CALL screenshot set (coast, Vivec canals, underwater, Bitter Coast) on both
  renderers.
- Ticket: OT3-1529 (Backlog, LOOK CALL, child of OT3-1065).

**Re-checked at 84a1a3eba (pass 96).** `water.cpp` (:287 and the RTT setup) and `files/shaders/compatibility/water.frag` untouched since the note; the `?norefr=1` path is pending batch item 25 and still unrun. Tonight's merges: none touch water. OT3-1546's ?expfog=1 changes the fog the waterline blends into, so item 25's A/B must run with no look switch. OT3-1548's ?cacheexpiry is unrelated (mesh cache, not RTT).
