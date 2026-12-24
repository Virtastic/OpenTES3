# 1398: a view that is not a number froze the page for good

- **Where:** any cull of the scene: `mwrender/camera.cpp`, `sceneutil/mwshadowtechnique.cpp`, `terrain/viewdata.cpp`,
  and OSG's messages in `apps/openmw/main.cpp`.
- **What the player sees:** the picture stops and the page never answers again; only a reload helps.
- **Seen:** twice in the harness, never explained at the time: `s1481` on 2026-12-04 (hotfix 12, WebGL2, ten minutes after the
  client's second death) and `s131` on 2026-12-22 (fa9f1157, WebGPU, the host, idle, as the friend was moved to the sea bed). So neither the
  renderer nor script classes matter. The live log of the nine days before 2026-12-22 has no such line and no session that ended
  after a long silence; a page stuck like this cannot send its lines, so the count alone proves nothing.
- **Why it never ended (proved):**
  - OSG writes eight lines on the console for each object of each frame. In the two floods that took 1 to 7 ms an object, so a
    few thousand objects are a frame of many seconds, in every frame.
  - A terrain tile is at distance 0 from an eye that is not a number, and no earlier view is ever near enough to it to be used
    again: every tile of the island at full detail, anew in every frame (64 tiles became 65,536 of 65,536 in the host test).
  - The size of the sun's shadow map only grows: one frame without a real size would have kept it infinite for good.
- **Where the first bad number comes from: found on 2026-12-23, [1511](1511-blood-of-a-hidden-friend-froze-the-page.md)**, the blood of a
  friend whose body is hidden. What follows was written before. The first lines of both floods are lost to the log ring, and the message
  does not say which camera it was. The objects named are parts of tall trees and no terrain, which fits a shadow camera as well as
  the main one.
  - *Shown to be possible:* one object more than about 1e19 units away makes the scene's bounding sphere infinite, and the
    shadow view, which starts at the scene's edge, not a number, while the main picture is still right. Which object would be so
    far away is not known.
  - *The same symptoms from either side (proved with OSG on the host):* a shadow view that is not a number hands its own view
    point on as not a number, with a healthy main camera, so the full-detail island does not tell the main eye from the shadow's.
    One object with a bad place, or at 1e30, is enough: the old test for "nothing to shadow" lets it through.
  - *It repeats:* `s131` failed in both runs on fa9f1157 (script classes on and off) and passed on bada13b8 (2026-12-04). The host
    still answered when the friend had come into the world, and no more once the friend was moved to the sea bed.
  - *Checked, no bad number:* the camera's sphere cast (5 million casts of the idle camera through Seyda Neen and past every solid retail model, 61
    million hits on single retail triangles, on the real Bullet in double precision); the arcsine of head tracking (300 million);
    the retail files (357,692 placed
    objects, 7,319 meshes: none far away or broken), so it is made while playing; the camera's own smoothing and the sun's direction (read).
- **Fix:** a value that is not a number, or too large to be a coordinate, is refused where it enters, and the last good one stays:
  - the camera (place, angles, distance): the last good view stays on the screen, and what the camera carries from frame to frame
    is reset, so that one bad frame does not last;
  - bodies: a physics step, `moveObject` and `rotateObject`;
  - the shadow view: a scene without a size is replaced by the view's own reach; a frustum or a sun that is not a number draws no shadow;
  - the cameras of the water, the sky, the map and the doll, and the rain's: they are not walked, their last picture stays;
  - the angle of a head that follows somebody: it is blended into itself, so a bad one would have stayed (read; no source of one found);
  - terrain: such an eye builds nothing and keeps the tiles it had.
- **What the log says next time:** one line, at most once a minute, that begins `Refused, not a number:` and names the value: for the
  camera all its parts, for a body its id and place, for the scene the path down to the object without a size.
  When OSG itself finds one, a line `Not a number, found by OSG while it looked through the scene for <camera>` says whose view it was,
  once a minute for each camera, also when OSG's own lines are being dropped.
- **OSG's messages:** at most 200 in 10 seconds, then one line that says how many were not written. Fatal ones always pass.
- **Proof:** `viewnan1398.test.ts` with `wasm-build/nanview-hosttest` (the engine's own terrain files): 7 checks fail on the old
  code. The guards of the cameras, bodies, shadow view and head are pinned in the source and passed the syntax gate; in a browser: s2188, passed on `65b8c54f`,
  24 December, 11:27 UTC. No bad number came up there, so the guards themselves were not seen at work.
- **`s131` names it too, also on an old build** (`_viewwatch.mjs`, `viewwatch1398.test.ts`): the page takes the engine's call stack at
  the first bad line, and the run prints it with function names, the host's samples and the 70 lines before. Not run in a browser yet.
- **Needs:** an engine rebake and a peer rebuild. Then `s131` and `s1481`: search their client logs for `Refused, not a number`.
  Plane OT3-2601.
